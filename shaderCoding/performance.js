// Scale relative to the native drawing buffer, not the CSS size. Leave enough
// headroom for compositing and ignore the warm-up frames after reallocations.
export class AdaptiveScale {
    constructor(target = 0) {
        this.target = target;
        this.scale = 1;
        this.reset();
    }

    reset() {
        this.samples = 0;
        this.cost = 0;
        this.last = 0;
        this.nextChange = 0;
        this.overBudget = 0;
    }

    sample(now, gpuMs) {
        const interval = now - this.last;
        this.last = now;
        if (!this.target || interval <= 0) return false;
        const budget = 1000 / this.target;
        if (!this.samples) this.nextChange = now + 900;
        this.samples++;
        if (this.samples < 5) return false;
        // RAF is quantized to refresh intervals. Don't lower quality solely
        // because the display cannot present 120 Hz.
        const observed = this.target > 60 ? Math.max(16.67, budget) : budget;
        const late = interval > observed * 1.18;
        this.overBudget = this.overBudget * .88 + (late ? .12 : 0);
        let cost = gpuMs > 0 ? gpuMs : interval;
        if (gpuMs > 0 && this.overBudget < .2 && interval <= budget * 1.1) {
            cost = Math.min(cost, budget);
        }
        this.cost = this.cost ? this.cost * .88 + cost * .12 : cost;
        if (now < this.nextChange || this.samples < 12) return false;

        // CPU/display stalls don't improve by reducing GPU resolution.
        const overloaded = gpuMs > 0
            ? this.cost > budget * 1.15 || (this.overBudget > .55 && this.cost > budget * .9)
            : this.overBudget > .55;
        const spare = this.overBudget < .12 && (gpuMs > 0 ? this.cost < budget * .62 : interval <= observed * 1.05);
        if (!overloaded && !spare) return false;
        const ratio = overloaded ? Math.min(.88, Math.sqrt(budget * .85 / this.cost)) : 1.1;
        const next = Math.max(.25, Math.min(1, Math.round(this.scale * ratio * 20) / 20));
        if (next === this.scale) return false;
        this.scale = next;
        this.samples = 1;
        this.cost = this.overBudget = 0;
        this.nextChange = now + (overloaded ? 1600 : 3500);
        return true;
    }
}

// Never block on QUERY_RESULT. Query an entire frame for AUTO, or individual
// passes for the profiler (TIME_ELAPSED queries cannot be nested).
export class FrameProfiler {
    constructor(gl, webgl2) {
        this.gl = gl;
        this.ext = webgl2 && gl.getExtension('EXT_disjoint_timer_query_webgl2');
        this.enabled = false;
        this.compiles = new Map();
        this.pending = [];
        this.reset();
    }

    reset() {
        for (const batch of this.pending) {
            for (const { query } of batch) this.gl.deleteQuery(query);
        }
        this.pending.length = 0;
        this.gpu = null;
        this.passTimes = new Map();
        this.history = [];
        this.lastFrame = this.lastSample = 0;
        this.measurePasses = false;
        this.frameSamples = [];
        this.cpu = this.draws = this.hits = this.total = this.skipped = 0;
    }

    poll() {
        const { gl, ext, pending } = this;
        if (!pending.length) return;
        if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
            this.reset();
            return;
        }
        while (pending.length) {
            const batch = pending[0];
            if (!batch.every(({ query }) => gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE))) return;
            pending.shift();
            if (batch[0].id !== null) this.passTimes.clear();
            for (const { id, query } of batch) {
                const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
                gl.deleteQuery(query);
                if (id !== null) {
                    this.passTimes.set(id, ms);
                } else {
                    // GPU drivers may execute adjacent passes concurrently.
                    // Measure the whole frame separately rather than summing them.
                    this.frameSamples.push(ms);
                    if (this.frameSamples.length > 5) this.frameSamples.shift();
                    const times = [...this.frameSamples].sort((a, b) => a - b);
                    this.gpu = times[Math.floor((times.length - 1) / 2)];
                }
            }
        }
    }

    begin(now) {
        this.poll();
        this.started = now;
        this.draws = this.skipped = 0;
        this.batch = null;
        if (this.ext && this.pending.length < 3 && (!this.lastSample || now - this.lastSample >= 120)) {
            this.lastSample = now;
            this.batch = [];
            this.measurePasses = this.enabled && !this.measurePasses;
            if (!this.measurePasses) this.startQuery(null);
        }
    }

    startQuery(id) {
        const query = this.gl.createQuery();
        if (!query) return;
        this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
        this.batch.push({ id, query });
        this.active = true;
    }

    endQuery() {
        if (this.active) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
        this.active = false;
    }

    startPass(id) {
        this.draws++;
        if (this.batch && this.measurePasses) this.startQuery(id);
    }

    endPass() {
        if (this.batch && this.measurePasses) this.endQuery();
    }

    finish() {
        this.endQuery();
        if (this.batch?.length) this.pending.push(this.batch);
        const cpu = performance.now() - this.started;
        this.cpu = this.lastFrame ? this.cpu * .8 + cpu * .2 : cpu;
        this.hits += this.skipped;
        this.total += this.skipped + Math.max(0, this.draws - 1);
        if (this.enabled && this.lastFrame && this.started > this.lastFrame) {
            this.history.push(1000 / (this.started - this.lastFrame));
            if (this.history.length > 120) this.history.shift();
        }
        this.lastFrame = this.started;
    }
}

const MB = 1024 * 1024;
const windowKey = 'shader-profiler-window';
const bytes = { rgba8: 4, rgba16f: 8, rgba32f: 16 };
const ms = value => Number.isFinite(value) ? (value < .01 ? '<0.01' : value.toFixed(2)) : '—';

export class ProfilerPanel {
    constructor(app) {
        this.app = app;
        this.renderer = app.renderer;
        this.panel = document.getElementById('profiler');
        this.button = document.getElementById('profilerBtn');
        this.button.disabled = !this.renderer.profiler;
        this.button.onclick = () => this.toggle(this.panel.hidden);
        document.getElementById('profilerClose').onclick = () => this.toggle(false);
        this.setupWindow();
    }

    setupWindow() {
        const panel = this.panel;
        const handle = document.getElementById('profilerHandle');
        const opacity = document.getElementById('profilerOpacity');
        const output = document.getElementById('profilerOpacityValue');
        try {
            const saved = JSON.parse(localStorage.getItem(windowKey));
            if (Number.isFinite(saved?.opacity)) opacity.value = saved.opacity;
            if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) this.position = saved;
        } catch {
            // Storage is optional; the controls still work for this session.
        }
        const save = () => {
            try {
                localStorage.setItem(windowKey, JSON.stringify({ ...this.position, opacity: opacity.valueAsNumber }));
            } catch {
                // Keep the in-memory settings if storage is full or disabled.
            }
        };
        const applyOpacity = () => {
            panel.style.opacity = opacity.valueAsNumber / 100;
            output.value = `${opacity.value}%`;
        };
        applyOpacity();
        opacity.oninput = applyOpacity;
        opacity.onchange = save;

        let drag = null;
        handle.onpointerdown = event => {
            if (!event.isPrimary || event.button !== 0) return;
            const { left, top } = panel.getBoundingClientRect();
            drag = { id: event.pointerId, dx: event.clientX - left, dy: event.clientY - top };
            handle.setPointerCapture(event.pointerId);
        };
        handle.onpointermove = event => {
            if (drag?.id !== event.pointerId) return;
            this.place(event.clientX - drag.dx, event.clientY - drag.dy);
        };
        handle.onlostpointercapture = event => {
            if (drag?.id !== event.pointerId) return;
            drag = null;
            save();
        };
        handle.onkeydown = event => {
            const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
            const delta = directions[event.key];
            if (!delta) return;
            event.preventDefault();
            const step = event.shiftKey ? 1 : 10;
            this.place(panel.offsetLeft + delta[0] * step, panel.offsetTop + delta[1] * step);
            save();
        };
        this.keepInView = () => {
            if (!panel.hidden) this.place(this.position?.x ?? panel.offsetLeft, this.position?.y ?? panel.offsetTop);
        };
        window.addEventListener('resize', this.keepInView);
        this.resizeObserver = new ResizeObserver(this.keepInView);
        this.resizeObserver.observe(panel);
    }

    place(x, y) {
        const left = Math.max(0, Math.min(x, window.innerWidth - this.panel.offsetWidth));
        const top = Math.max(0, Math.min(y, window.innerHeight - this.panel.offsetHeight));
        this.position = { x: left, y: top };
        this.panel.style.left = `${left}px`;
        this.panel.style.top = `${top}px`;
    }

    toggle(open) {
        clearInterval(this.timer);
        this.panel.hidden = !open;
        this.button.setAttribute('aria-expanded', String(open));
        const profile = this.renderer.profiler;
        profile.reset();
        profile.enabled = open;
        if (open) {
            this.refresh();
            this.keepInView();
            this.timer = setInterval(() => this.refresh(), 250);
            if (!this.renderer.isPaused) this.renderer.schedule();
        } else {
            for (const { element } of this.app.nodeView.nodes.values()) {
                element.removeAttribute('data-cost');
                element.removeAttribute('data-expensive');
            }
        }
    }

    refresh() {
        const r = this.renderer;
        if (r.suspensions.size) return;
        const p = r.profiler;
        p.poll();
        const idle = !r.isRunning || r.isPaused || !r.plan?.animated;
        const state = !r.isRunning ? 'STOP' : r.isPaused ? 'PAUSE' : idle ? 'IDLE' : 'LIVE';
        document.getElementById('profileState').textContent = state;
        document.getElementById('profileFps').textContent = idle ? '0' : r.fps;
        document.getElementById('profileCpu').textContent = p.lastFrame ? ms(p.cpu) : '—';
        document.getElementById('profileGpu').textContent = ms(p.gpu ?? (p.draws === 1 ? p.passTimes.get('main') : null));
        const points = p.history.map((fps, i) =>
            `${(120 - p.history.length + i) * 320 / 119},${54 - Math.min(120, fps) * 53 / 120}`);
        document.getElementById('fpsTrace').setAttribute('points', points.join(' '));

        const rows = [];
        let memory = r.screenPrevWidth * r.screenPrevHeight * 4;
        for (const image of r.imageTextures.values()) memory += image.width * image.height * 4;
        for (const cube of r.cubeTextures.values()) memory += cube.width * cube.height * 24;
        for (const [id, buffer] of this.app.buffers) {
            if (buffer.isCommon) continue;
            const pass = r.renderBuffers.get(id);
            const { width, height } = pass || r.canvas;
            const format = pass?.format || 'rgba8';
            const size = width * height * bytes[format] * (pass?.targets.length || 1);
            memory += size;
            const gpu = p.passTimes.get(id);
            const active = r.plan?.passes.get(id);
            const cached = pass?.valid && active && !active.animated;
            const label = !active ? '未使用' : cached ? '已缓存' : gpu == null ? '—' : `${ms(gpu)} ms`;
            const node = this.app.nodeView.nodes.get(id);
            const expensive = !cached && gpu > 1000 / (r.adaptive.target || 60) * .5;
            if (node) {
                node.element.dataset.cost = label;
                node.element.toggleAttribute('data-expensive', expensive);
            }
            const row = document.createElement('div');
            const name = document.createElement('strong');
            name.textContent = buffer.name;
            const value = document.createElement('span');
            value.textContent = label;
            if (expensive) value.className = 'expensive';
            const info = document.createElement('small');
            info.textContent = `${width}×${height} · ${format.toUpperCase()} · ${(size / MB).toFixed(1)} MiB · 编译 ${ms(p.compiles.get(id))} ms`;
            row.append(name, value, info);
            rows.push(row);
        }
        document.getElementById('profilePasses').replaceChildren(...rows);
        const hitRate = p.total ? `${Math.round(p.hits / p.total * 100)}%` : '—';
        document.getElementById('profileSummary').textContent =
            `绘制 ${p.draws} 次  ·  缓存命中 ${hitRate}  ·  约 ${(memory / MB).toFixed(1)} MiB`;
        document.getElementById('profileNote').textContent =
            `${p.ext ? 'GPU 异步采样' : '当前设备不支持 GPU 计时'} · CPU 为渲染提交耗时 · 显存按纹理估算`;
    }

    dispose() {
        clearInterval(this.timer);
        this.resizeObserver.disconnect();
        window.removeEventListener('resize', this.keepInView);
    }
}

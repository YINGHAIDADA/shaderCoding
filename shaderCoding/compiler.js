// Project imports need an immediate success/failure for rollback. Editor
// compiles can leave the last linked program running until the new one is ready.
export class ShaderCompiler {
    constructor(gl, webgl2) {
        this.gl = gl;
        this.parallel = gl.getExtension('KHR_parallel_shader_compile');
        this.pending = new Map();
        const header = webgl2 ? '#version 300 es\nin' : 'attribute';
        this.vertex = this.compile(gl.VERTEX_SHADER,
            `${header} vec2 position;\nvoid main(){gl_Position=vec4(position,0.,1.);}`);
    }

    compile(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        return shader;
    }

    cancel(id) {
        const job = this.pending.get(id);
        if (!job) return;
        this.pending.delete(id);
        cancelAnimationFrame(job.frame);
        this.gl.deleteShader(job.fragment);
        this.gl.deleteProgram(job.program);
        job.resolve({ cancelled: true });
    }

    cancelAll() {
        for (const id of this.pending.keys()) this.cancel(id);
    }

    link(id, source, install, defer) {
        this.cancel(id);
        const gl = this.gl;
        const start = performance.now();
        const fragment = this.compile(gl.FRAGMENT_SHADER, source);
        const program = gl.createProgram();
        gl.attachShader(program, this.vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        const finish = () => {
            const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
            const elapsed = performance.now() - start;
            const log = linked ? '' : gl.getShaderInfoLog(fragment) || gl.getProgramInfoLog(program);
            gl.detachShader(program, fragment);
            gl.deleteShader(fragment);
            if (!linked) {
                gl.deleteProgram(program);
                return { success: false, error: (log || 'Shader 编译失败').replace(/\0/g, '').trim() };
            }
            install(program, elapsed);
            return { success: true };
        };
        if (!defer || !this.parallel) return finish();
        return new Promise(resolve => {
            const job = { fragment, program, resolve };
            this.pending.set(id, job);
            const poll = () => {
                if (gl.isContextLost()) return this.cancel(id);
                if (!gl.getProgramParameter(program, this.parallel.COMPLETION_STATUS_KHR)) {
                    job.frame = requestAnimationFrame(poll);
                    return;
                }
                this.pending.delete(id);
                resolve(finish());
            };
            poll();
        });
    }

    dispose() {
        this.cancelAll();
        this.gl.deleteShader(this.vertex);
    }
}

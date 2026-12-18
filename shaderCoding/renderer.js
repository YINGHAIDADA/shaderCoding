// WebGL渲染引擎核心
const MAX_TEXTURE_EDGE = 2048;

export class WebGLRenderer {
    constructor(canvas, { keyboard = true } = {}) {
        this.canvas = canvas;
        this.stage = canvas.parentElement;
        this.gl = null;
        this.isWebGL2 = false;
        this.program = null;
        this.positionLocation = -1;
        this.buffers = new Map();
        this.isRunning = false;
        this.isPaused = false;
        this.startTime = 0;
        this.currentTime = 0;
        this.pausedTime = 0;
        this.timeDelta = 0;
        this.frameCount = 0;
        this.lastFrameTime = 0;
        this.fps = 0;
        this.fpsFrames = 0;
        this.fpsTime = 0;
        this.mousePos = { x: 0, y: 0, z: 0, w: 0 };
        this.mouseDown = false;
        this.uniforms = {};
        this.renderBuffers = new Map();
        this.passConfigs = new Map();
        this.imageTextures = new Map();
        this.imageLoads = new Map();
        this.samplers = new Map();
        this.errorCallback = null;
        this.renderCallback = null;
        this.aspectRatio = 16 / 9;
        this.renderScale = 1;
        this.sampleRate = 44100;
        this.blackTexture = null;
        this.blackCube = null;
        this.cubeTextures = new Map();
        this.cubeLoads = new Map();
        this.captureRequested = false;
        this.captureCallback = null;
        this.stepOnce = false;
        this.keyboardTexture = null;
        this.keyDown = new Uint8Array(256);
        this.keyToggle = new Uint8Array(256);
        this.keyEdge = new Uint8Array(256);
        this.keyboardDirty = true;
        this.screenPrev = null;
        this.screenPrevWidth = 0;
        this.screenPrevHeight = 0;

        this.initWebGL();
        this.setupMouseTracking();
        if (keyboard) this.setupKeyboard();
        this.setupContextLoss();
    }

    initWebGL() {
        try {
            this.gl = this.canvas.getContext("webgl2", {
                alpha: false,
                antialias: false,
                preserveDrawingBuffer: false,
                powerPreference: "high-performance",
            });
            this.isWebGL2 = !!this.gl;

            if (!this.gl) {
                this.gl = this.canvas.getContext("webgl", {
                    alpha: false,
                    antialias: false,
                    preserveDrawingBuffer: false,
                    powerPreference: "high-performance",
                });
                this.isWebGL2 = false;
            }

            if (!this.gl) {
                throw new Error("浏览器不支持WebGL");
            }

            const gl = this.gl;
            const floatColor = this.isWebGL2 && gl.getExtension("EXT_color_buffer_float");
            this.targetFormats = new Map([["rgba8", [gl.RGBA, gl.UNSIGNED_BYTE]]]);
            if (floatColor || (this.isWebGL2 && gl.getExtension("EXT_color_buffer_half_float"))) {
                this.targetFormats.set("rgba16f", [gl.RGBA16F, gl.HALF_FLOAT]);
            }
            if (floatColor) this.targetFormats.set("rgba32f", [gl.RGBA32F, gl.FLOAT]);
            this.floatLinear = !!(floatColor && gl.getExtension("OES_texture_float_linear"));
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.BLEND);
            this.createQuad();
            this.blackTexture = this.createSolidTexture(0, 0, 0, 255);
            this.blackCube = this.createBlackCube();
            this.createKeyboardTexture();
            this.resizeCanvas();

            console.log("WebGL初始化成功 -", this.isWebGL2 ? "WebGL2" : "WebGL1");
        } catch (error) {
            console.error("WebGL初始化失败:", error);
            if (this.errorCallback) {
                this.errorCallback("WebGL初始化失败: " + error.message);
            }
        }
    }

    createQuad() {
        const gl = this.gl;
        const positions = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
        const positionBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
        this.buffers.set("position", positionBuffer);
    }

    createSolidTexture(r, g, b, a) {
        const gl = this.gl;
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        this.setTextureComplete(texture);
        gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            1,
            1,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            new Uint8Array([r, g, b, a])
        );
        return texture;
    }

    createBlackCube() {
        const gl = this.gl;
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
        const pixel = new Uint8Array([0, 0, 0, 255]);
        for (let face = 0; face < 6; face++) {
            gl.texImage2D(
                gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
                0,
                gl.RGBA,
                1,
                1,
                0,
                gl.RGBA,
                gl.UNSIGNED_BYTE,
                pixel
            );
        }
        this.setCubeComplete(texture);
        return texture;
    }

    setCubeComplete(texture) {
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (this.isWebGL2) {
            gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
        }
    }

    setTextureComplete(texture) {
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    createKeyboardTexture() {
        const gl = this.gl;
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            256,
            3,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            new Uint8Array(256 * 3 * 4)
        );
        this.keyboardTexture = texture;
    }

    compileShader(source, type) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const info = gl.getShaderInfoLog(shader);
            gl.deleteShader(shader);
            throw new Error(info);
        }
        return shader;
    }

    linkProgram(vertexShader, fragmentShader) {
        const gl = this.gl;
        const program = gl.createProgram();
        gl.attachShader(program, vertexShader);
        gl.attachShader(program, fragmentShader);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const info = gl.getProgramInfoLog(program);
            gl.deleteProgram(program);
            throw new Error(info);
        }
        return program;
    }

    setShader(fragmentSource, bufferName = "main") {
        const gl = this.gl;
        try {
            const vertexSource = this.isWebGL2
                ? `#version 300 es
in vec2 position;
void main() {
    gl_Position = vec4(position, 0.0, 1.0);
}
`
                : `
attribute vec2 position;
void main() {
    gl_Position = vec4(position, 0.0, 1.0);
}
`;
            const vertexShader = this.compileShader(vertexSource, gl.VERTEX_SHADER);
            let fragmentShader, program;
            try {
                fragmentShader = this.compileShader(fragmentSource, gl.FRAGMENT_SHADER);
                program = this.linkProgram(vertexShader, fragmentShader);
            } finally {
                gl.deleteShader(vertexShader);
                if (fragmentShader) gl.deleteShader(fragmentShader);
            }

            const positionLocation = gl.getAttribLocation(program, "position");
            const programInfo = {
                program,
                positionLocation,
                uniforms: this.getUniformLocations(program),
            };

            if (this.renderBuffers.has(bufferName)) {
                const renderBuffer = this.renderBuffers.get(bufferName);
                if (renderBuffer.program) {
                    gl.deleteProgram(renderBuffer.program);
                }
                renderBuffer.program = program;
                renderBuffer.programInfo = programInfo;
            } else {
                if (this.program) {
                    gl.deleteProgram(this.program);
                }
                this.program = program;
                this.positionLocation = positionLocation;
                this.uniforms = programInfo.uniforms;
            }
            return { success: true };
        } catch (error) {
            console.error("Shader编译失败:", error);
            return { success: false, error: String(error.message || error).replace(/\0/g, '').trim() };
        }
    }

    getUniformLocations(program) {
        const gl = this.gl;
        const uniforms = {};
        const uniformCount = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < uniformCount; i++) {
            const info = gl.getActiveUniform(program, i);
            if (!info) continue;
            const bracket = info.name.indexOf("[");
            const name = bracket === -1 ? info.name : info.name.slice(0, bracket);
            if (uniforms[name] === undefined) {
                uniforms[name] = gl.getUniformLocation(program, name);
            }
        }
        return uniforms;
    }

    setUniforms(programInfo, pass) {
        const gl = this.gl;
        const uniforms = programInfo.uniforms;
        const set1f = (name, value) => {
            if (uniforms[name]) gl.uniform1f(uniforms[name], value);
        };
        const frameRate = this.timeDelta > 1e-4
            ? 1 / this.timeDelta
            : (this.fps || 60);

        set1f("iTime", this.currentTime);
        set1f("iTimeDelta", this.timeDelta);
        set1f("iFrameRate", frameRate);
        set1f("iSampleRate", this.sampleRate);

        if (uniforms.iResolution) {
            gl.uniform3f(uniforms.iResolution, pass.width, pass.height, 1);
        }
        if (uniforms.iFrame) {
            gl.uniform1i(uniforms.iFrame, this.frameCount);
        }
        if (uniforms.iMouse) {
            gl.uniform4f(
                uniforms.iMouse,
                this.mousePos.x,
                this.mousePos.y,
                this.mousePos.z,
                this.mousePos.w
            );
        }
        if (uniforms.iDate) {
            const date = this.currentDate();
            gl.uniform4f(uniforms.iDate, date[0], date[1], date[2], date[3]);
        }
        if (uniforms.iChannelTime && pass.metrics) {
            gl.uniform1fv(uniforms.iChannelTime, pass.metrics.times);
        }
        if (uniforms.iChannelResolution && pass.metrics) {
            gl.uniform3fv(uniforms.iChannelResolution, pass.metrics.resolutions);
        }
        for (let i = 0; i < 4; i++) {
            const name = `iChannel${i}`;
            if (uniforms[name]) {
                gl.uniform1i(uniforms[name], i);
            }
        }
    }

    currentDate() {
        const now = new Date();
        const seconds = now.getHours() * 3600
            + now.getMinutes() * 60
            + now.getSeconds()
            + now.getMilliseconds() / 1000;
        return [now.getFullYear(), now.getMonth() + 1, now.getDate(), seconds];
    }

    render() {
        const gl = this.gl;
        if (!this.program && this.renderBuffers.size === 0) {
            return;
        }

        if (!this.isPaused) {
            const nextTime = (performance.now() - this.startTime) / 1000;
            this.timeDelta = Math.max(0, nextTime - this.currentTime);
            this.currentTime = nextTime;
            this.frameCount++;
        } else if (this.stepOnce) {
            this.timeDelta = 0;
            this.frameCount++;
            this.stepOnce = false;
        } else {
            this.timeDelta = 0;
        }

        this.updateFPS();
        this.uploadKeyboard();

        // Freeze history before any pass swaps its ping-pong targets.
        for (const buffer of this.renderBuffers.values()) {
            buffer.previousIndex = buffer.readIndex;
        }
        this.topologicalSort().forEach((name) => {
            this.renderBuffer(name);
        });

        if (this.program) {
            const channels = this.channelsFor("main");
            const metrics = this.measureChannels(channels, "main");
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, this.canvas.width, this.canvas.height);
            gl.clearColor(0, 0, 0, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.useProgram(this.program);
            this.bindPosition(this.positionLocation);
            this.bindChannelTextures(channels, "main");
            this.setUniforms(
                { uniforms: this.uniforms },
                { width: this.canvas.width, height: this.canvas.height, metrics }
            );
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            this.copyScreenHistory();
            this.consumeCapture();
        }

        if (this.renderCallback) {
            this.renderCallback({
                fps: this.fps,
                time: this.currentTime,
                frame: this.frameCount,
                width: this.canvas.width,
                height: this.canvas.height,
            });
        }
    }

    renderBuffer(bufferName) {
        const gl = this.gl;
        const renderBuffer = this.renderBuffers.get(bufferName);
        if (!renderBuffer || !renderBuffer.program) {
            return;
        }

        const target = renderBuffer.targets[renderBuffer.writeIndex];
        const channels = this.channelsFor(bufferName);
        const metrics = this.measureChannels(channels, bufferName);

        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, renderBuffer.width, renderBuffer.height);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(renderBuffer.program);
        this.bindPosition(renderBuffer.programInfo.positionLocation);
        this.bindChannelTextures(channels, bufferName);
        this.setUniforms(renderBuffer.programInfo, {
            width: renderBuffer.width,
            height: renderBuffer.height,
            metrics,
        });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        renderBuffer.readIndex = renderBuffer.writeIndex;
        renderBuffer.writeIndex = 1 - renderBuffer.writeIndex;
    }

    bindPosition(location) {
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.get("position"));
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    }

    channelsFor(name) {
        const config = this.passConfigs.get(name);
        return config && config.channels ? config.channels : [];
    }

    measureChannels(channels, selfName) {
        const times = new Float32Array(4);
        const resolutions = new Float32Array(12);
        for (let i = 0; i < 4; i++) {
            const slot = channels[i] || { type: "none" };
            const size = this.channelSize(slot, selfName);
            times[i] = size.time;
            resolutions[i * 3] = size.width;
            resolutions[i * 3 + 1] = size.height;
            resolutions[i * 3 + 2] = 1;
        }
        return { times, resolutions };
    }

    channelSize(slot, selfName) {
        if (slot.type === "buffer" && slot.id) {
            if (slot.id === "main") {
                return {
                    width: this.screenPrevWidth || this.canvas.width || 1,
                    height: this.screenPrevHeight || this.canvas.height || 1,
                    time: this.currentTime,
                };
            }
            const buffer = this.renderBuffers.get(slot.id);
            if (buffer) {
                return { width: buffer.width, height: buffer.height, time: this.currentTime };
            }
        }
        if (slot.type === "cubemap" && slot.cubemapId && this.cubeTextures.has(slot.cubemapId)) {
            const cube = this.cubeTextures.get(slot.cubemapId);
            return { width: cube.width, height: cube.height, time: 0 };
        }
        if (slot.type === "image" && slot.imageUrl && this.imageTextures.has(slot.imageUrl)) {
            const image = this.imageTextures.get(slot.imageUrl);
            return { width: image.width, height: image.height, time: 0 };
        }
        if (slot.type === "keyboard") {
            return { width: 256, height: 3, time: this.currentTime };
        }
        return { width: 1, height: 1, time: 0 };
    }

    bindChannelTextures(channels, selfName) {
        const gl = this.gl;
        for (let i = 0; i < 4; i++) {
            const slot = channels[i] || { type: "none" };
            let texture = this.blackTexture;
            let target = gl.TEXTURE_2D;
            let wrap = slot.wrap === "repeat" ? "repeat" : "clamp";
            let filter = slot.filter === "nearest" ? "nearest" : "linear";
            let width = 1;
            let height = 1;

            if (slot.type === "buffer" && slot.id) {
                if (slot.id === "main") {
                    if (this.screenPrev) {
                        texture = this.screenPrev;
                        width = this.screenPrevWidth;
                        height = this.screenPrevHeight;
                    }
                } else if (this.renderBuffers.has(slot.id)) {
                    const buffer = this.renderBuffers.get(slot.id);
                    const history = slot.previous || slot.id === selfName;
                    texture = buffer.targets[history ? buffer.previousIndex : buffer.readIndex].texture;
                    if (buffer.format === "rgba32f" && !this.floatLinear) filter = "nearest";
                    width = buffer.width;
                    height = buffer.height;
                }
            } else if (slot.type === "image" && slot.imageUrl && this.imageTextures.has(slot.imageUrl)) {
                const image = this.imageTextures.get(slot.imageUrl);
                texture = image.texture;
                width = image.width;
                height = image.height;
            } else if (slot.type === "keyboard") {
                texture = this.keyboardTexture;
                width = 256;
                height = 3;
                filter = "nearest";
            } else if (slot.type === "cubemap") {
                target = gl.TEXTURE_CUBE_MAP;
                texture = this.blackCube;
                wrap = "clamp";
                const cube = slot.cubemapId ? this.cubeTextures.get(slot.cubemapId) : null;
                if (cube) {
                    texture = cube.texture;
                    width = cube.width;
                    height = cube.height;
                }
            }

            if (!this.isWebGL2 && wrap === "repeat" && (!this.isPowerOfTwo(width) || !this.isPowerOfTwo(height))) {
                wrap = "clamp";
            }

            gl.activeTexture(gl.TEXTURE0 + i);
            if (target === gl.TEXTURE_CUBE_MAP) {
                gl.bindTexture(gl.TEXTURE_2D, null);
                gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
            } else {
                gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
                gl.bindTexture(gl.TEXTURE_2D, texture);
            }
            this.applySampler(i, wrap, filter);
        }
    }

    applySampler(unit, wrap, filter) {
        const gl = this.gl;
        const wrapMode = wrap === "repeat" ? gl.REPEAT : gl.CLAMP_TO_EDGE;
        const filterMode = filter === "nearest" ? gl.NEAREST : gl.LINEAR;
        if (this.isWebGL2) {
            const key = wrap + ":" + filter;
            let sampler = this.samplers.get(key);
            if (!sampler) {
                sampler = gl.createSampler();
                gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, filterMode);
                gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, filterMode);
                gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, wrapMode);
                gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, wrapMode);
                this.samplers.set(key, sampler);
            }
            gl.bindSampler(unit, sampler);
            return;
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filterMode);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filterMode);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapMode);
    }

    isPowerOfTwo(value) {
        return value > 0 && (value & (value - 1)) === 0;
    }

    dependenciesOf(name) {
        const deps = [];
        this.channelsFor(name).forEach((slot) => {
            if (
                slot
                && slot.type === "buffer"
                && slot.id
                && !slot.previous
                && slot.id !== name
                && slot.id !== "main"
                && this.renderBuffers.has(slot.id)
                && !deps.includes(slot.id)
            ) {
                deps.push(slot.id);
            }
        });
        return deps;
    }

    topologicalSort() {
        const sorted = [];
        const visited = new Set();
        const visiting = new Set();

        const visit = (name) => {
            if (visited.has(name) || !this.renderBuffers.has(name)) return;
            if (visiting.has(name)) {
                console.warn("检测到循环依赖:", name);
                return;
            }
            visiting.add(name);
            this.dependenciesOf(name).forEach((dep) => visit(dep));
            visiting.delete(name);
            visited.add(name);
            sorted.push(name);
        };

        for (const name of this.renderBuffers.keys()) {
            visit(name);
        }
        return sorted;
    }

    updateFPS() {
        const now = performance.now();
        this.fpsFrames++;
        if (now - this.fpsTime >= 1000) {
            this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsTime));
            this.fpsFrames = 0;
            this.fpsTime = now;
        }
    }

    renderLoop() {
        if (!this.isRunning) return;
        this.render();
        requestAnimationFrame(() => this.renderLoop());
    }

    start() {
        if (this.isRunning) {
            if (this.isPaused) this.resume();
            return;
        }
        this.isRunning = true;
        this.isPaused = false;
        this.startTime = performance.now() - this.pausedTime * 1000;
        this.fpsTime = performance.now();
        this.fpsFrames = 0;
        this.renderLoop();
    }

    pause() {
        if (!this.isRunning || this.isPaused) return;
        this.isPaused = true;
        this.pausedTime = this.currentTime;
    }

    resume() {
        if (!this.isPaused) return;
        this.isPaused = false;
        this.startTime = performance.now() - this.pausedTime * 1000;
    }

    setTime(time) {
        const next = Math.max(0, time);
        this.currentTime = next;
        this.pausedTime = next;
        this.startTime = performance.now() - next * 1000;
        this.timeDelta = 0;
    }

    resetTime() {
        this.setTime(0);
        this.frameCount = 0;
        this.clearOutputs();
    }

    stop() {
        this.isRunning = false;
        this.isPaused = false;
        this.resetTime();
        if (!this.gl) return;
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
    }

    setRenderScale(scale) {
        const next = scale === 2 ? 2 : scale === 0.5 ? 0.5 : 1;
        if (next === this.renderScale) {
            this.resizeCanvas();
            return;
        }
        this.renderScale = next;
        this.resizeCanvas();
    }

    setAspectRatio(ratioString) {
        const ratios = {
            "16:9": 16 / 9,
            "1:1": 1,
            "4:3": 4 / 3,
            "21:9": 21 / 9,
            "9:16": 9 / 16,
            "3:2": 3 / 2,
            "2:1": 2,
        };
        if (!ratios[ratioString]) return;
        this.aspectRatio = ratios[ratioString];
        if (this.stage) {
            this.stage.style.setProperty("--aspect", String(this.aspectRatio));
        }
        this.resizeCanvas();
    }

    resizeCanvas() {
        const stage = this.stage || this.canvas.parentElement;
        const cssWidth = stage ? stage.clientWidth : 0;
        const cssHeight = stage ? stage.clientHeight : 0;
        if (cssWidth < 2 || cssHeight < 2 || !this.gl) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        let width = Math.max(1, Math.floor(cssWidth * dpr * this.renderScale));
        let height = Math.max(1, Math.floor(cssHeight * dpr * this.renderScale));
        const edge = Math.max(width, height);
        if (edge > MAX_TEXTURE_EDGE) {
            const fit = MAX_TEXTURE_EDGE / edge;
            width = Math.max(1, Math.floor(width * fit));
            height = Math.max(1, Math.floor(height * fit));
        }

        this.canvas.style.width = "100%";
        this.canvas.style.height = "100%";
        if (this.canvas.width === width && this.canvas.height === height) {
            return;
        }

        this.canvas.width = width;
        this.canvas.height = height;
        this.gl.viewport(0, 0, width, height);
        this.ensureScreenPrev(width, height);

        for (const [name, buffer] of this.renderBuffers) {
            const config = this.passConfigs.get(name);
            if (!config || !config.resolution) {
                this.resizeRenderBuffer(name, width, height);
            }
        }
    }

    resolveSize(resolution) {
        if (resolution && resolution.width && resolution.height) {
            return [
                Math.max(1, Math.min(MAX_TEXTURE_EDGE, Math.floor(resolution.width))),
                Math.max(1, Math.min(MAX_TEXTURE_EDGE, Math.floor(resolution.height))),
            ];
        }
        return [
            Math.max(1, this.canvas.width || 1),
            Math.max(1, this.canvas.height || 1),
        ];
    }

    ensureScreenPrev(width, height) {
        if (this.screenPrev && this.screenPrevWidth === width && this.screenPrevHeight === height) {
            return;
        }
        const gl = this.gl;
        if (this.screenPrev) gl.deleteTexture(this.screenPrev);
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        this.setTextureComplete(texture);
        // The default framebuffer has alpha:false. WebGL2 disallows copying RGB into RGBA.
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, width, height, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
        this.screenPrev = texture;
        this.screenPrevWidth = width;
        this.screenPrevHeight = height;
    }

    copyScreenHistory() {
        if (!this.screenPrev) {
            this.ensureScreenPrev(this.canvas.width, this.canvas.height);
        }
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, this.screenPrev);
        gl.copyTexSubImage2D(
            gl.TEXTURE_2D,
            0,
            0,
            0,
            0,
            0,
            this.canvas.width,
            this.canvas.height
        );
    }

    pointerToResolution(event) {
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = rect.width > 0 ? this.canvas.width / rect.width : 1;
        const scaleY = rect.height > 0 ? this.canvas.height / rect.height : 1;
        return {
            x: (event.clientX - rect.left) * scaleX,
            y: (rect.bottom - event.clientY) * scaleY,
        };
    }

    setupMouseTracking() {
        const move = (event) => {
            const point = this.pointerToResolution(event);
            this.mousePos.x = point.x;
            this.mousePos.y = point.y;
            if (this.mouseDown) {
                this.mousePos.z = point.x;
                this.mousePos.w = point.y;
            }
        };
        this.canvas.addEventListener("pointermove", move);
        this.canvas.addEventListener("pointerdown", (event) => {
            this.canvas.setPointerCapture(event.pointerId);
            this.mouseDown = true;
            const point = this.pointerToResolution(event);
            this.mousePos.x = point.x;
            this.mousePos.y = point.y;
            this.mousePos.z = Math.abs(point.x);
            this.mousePos.w = point.y;
        });
        const release = () => {
            if (!this.mouseDown) return;
            this.mouseDown = false;
            this.mousePos.z = -Math.abs(this.mousePos.z);
        };
        this.canvas.addEventListener("lostpointercapture", release);
    }

    setupKeyboard() {
        window.addEventListener("keydown", (event) => {
            if (this.isTypingTarget(event.target) || event.repeat) return;
            const code = event.keyCode & 255;
            if (!code) return;
            if (!this.keyDown[code]) {
                this.keyEdge[code] = 255;
                this.keyToggle[code] = this.keyToggle[code] ? 0 : 255;
            }
            this.keyDown[code] = 255;
            this.keyboardDirty = true;
        });
        window.addEventListener("keyup", (event) => {
            if (this.isTypingTarget(event.target)) return;
            const code = event.keyCode & 255;
            if (!code) return;
            this.keyDown[code] = 0;
            this.keyEdge[code] = 0;
            this.keyboardDirty = true;
        });
    }

    isTypingTarget(target) {
        if (!target || !target.tagName) return false;
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
        if (target.isContentEditable) return true;
        return !!(target.closest && target.closest(".CodeMirror"));
    }

    uploadKeyboard() {
        if (!this.keyboardDirty || !this.keyboardTexture) return;
        const data = new Uint8Array(256 * 3 * 4);
        for (let i = 0; i < 256; i++) {
            data[i * 4] = this.keyDown[i];
            data[i * 4 + 3] = 255;
            data[(256 + i) * 4] = this.keyToggle[i];
            data[(256 + i) * 4 + 3] = 255;
            data[(512 + i) * 4] = this.keyEdge[i];
            data[(512 + i) * 4 + 3] = 255;
        }
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, this.keyboardTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 3, gl.RGBA, gl.UNSIGNED_BYTE, data);
        this.keyEdge.fill(0);
        this.keyboardDirty = false;
    }

    setupContextLoss() {
        this.canvas.addEventListener("webglcontextlost", (event) => {
            event.preventDefault();
            this.isRunning = false;
            if (this.errorCallback) {
                this.errorCallback("WebGL上下文丢失，请刷新页面");
            }
        });
        this.canvas.addEventListener("webglcontextrestored", () => {
            this.initWebGL();
        });
    }

    allocTarget(width, height, format) {
        const gl = this.gl;
        const [internalFormat, type] = this.targetFormats.get(format);
        const texture = gl.createTexture();
        if (!texture) return null;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        this.setTextureComplete(texture);
        if (format === "rgba32f" && !this.floatLinear) {
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);

        const framebuffer = gl.createFramebuffer();
        if (!framebuffer) {
            gl.deleteTexture(texture);
            return null;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
            gl.deleteTexture(texture);
            gl.deleteFramebuffer(framebuffer);
            console.error("帧缓冲创建失败:", status);
            return null;
        }
        return { texture, framebuffer };
    }

    destroyTarget(target) {
        if (!target) return;
        const gl = this.gl;
        if (target.texture) gl.deleteTexture(target.texture);
        if (target.framebuffer) gl.deleteFramebuffer(target.framebuffer);
    }

    createRenderBuffer(name, width, height, format = "rgba8") {
        const buffer = this.renderBuffers.get(name) || { program: null, programInfo: null };
        if (!this.targetFormats.has(format)) return false;
        width = Math.max(1, Math.floor(width));
        height = Math.max(1, Math.floor(height));
        if (buffer.width === width && buffer.height === height && buffer.format === format) {
            return true;
        }
        const targets = [this.allocTarget(width, height, format), this.allocTarget(width, height, format)];
        if (!targets[0] || !targets[1]) {
            this.destroyTarget(targets[0]);
            this.destroyTarget(targets[1]);
            if (this.errorCallback) this.errorCallback("帧缓冲创建失败");
            return false;
        }
        buffer.targets?.forEach((target) => this.destroyTarget(target));
        this.renderBuffers.set(name, {
            ...buffer,
            targets,
            readIndex: 0,
            previousIndex: 0,
            writeIndex: 1,
            width,
            height,
            format,
        });
        return true;
    }

    resizeRenderBuffer(name, width, height) {
        const buffer = this.renderBuffers.get(name);
        if (!buffer) return false;
        return this.createRenderBuffer(name, width, height, buffer.format);
    }

    deleteRenderBuffer(name) {
        const buffer = this.renderBuffers.get(name);
        if (!buffer) return;
        buffer.targets.forEach((target) => this.destroyTarget(target));
        if (buffer.program) this.gl.deleteProgram(buffer.program);
        this.renderBuffers.delete(name);
        this.passConfigs.delete(name);
    }

    clearPasses() {
        // Deleting a bound program alone keeps it alive until the next draw.
        if (this.gl) this.gl.useProgram(null);
        for (const name of this.renderBuffers.keys()) this.deleteRenderBuffer(name);
        this.passConfigs.clear();
        if (this.program) this.gl.deleteProgram(this.program);
        this.program = null;
        this.uniforms = {};
    }

    clearOutputs() {
        const gl = this.gl;
        if (!gl) return;
        for (const buffer of this.renderBuffers.values()) {
            buffer.targets.forEach((target) => {
                gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
                gl.viewport(0, 0, buffer.width, buffer.height);
                gl.clearColor(0, 0, 0, 1);
                gl.clear(gl.COLOR_BUFFER_BIT);
            });
            buffer.readIndex = 0;
            buffer.previousIndex = 0;
            buffer.writeIndex = 1;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (this.screenPrev) {
            gl.bindTexture(gl.TEXTURE_2D, this.screenPrev);
            gl.texImage2D(
                gl.TEXTURE_2D,
                0,
                gl.RGB,
                this.screenPrevWidth,
                this.screenPrevHeight,
                0,
                gl.RGB,
                gl.UNSIGNED_BYTE,
                null
            );
            this.setTextureComplete(this.screenPrev);
        }
    }

    setPassConfig(id, channels, resolution) {
        this.passConfigs.set(id, {
            channels: channels || [],
            resolution: resolution || null,
        });
    }

    ensureImage(url) {
        if (!url) return Promise.resolve(null);
        if (this.imageTextures.has(url)) return Promise.resolve(this.imageTextures.get(url));
        if (this.imageLoads.has(url)) return this.imageLoads.get(url);

        const pending = new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => {
                const gl = this.gl;
                const texture = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D, texture);
                gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
                gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
                this.setTextureComplete(texture);
                const record = { texture, width: image.naturalWidth || image.width, height: image.naturalHeight || image.height };
                this.imageTextures.set(url, record);
                resolve(record);
            };
            image.onerror = () => {
                this.imageLoads.delete(url);
                reject(new Error("图片加载失败"));
            };
            image.src = url;
        });
        this.imageLoads.set(url, pending);
        return pending;
    }

    ensureCubemap(id, faces) {
        if (!id || !faces || faces.length < 6) return Promise.resolve(null);
        if (this.cubeTextures.has(id)) return Promise.resolve(this.cubeTextures.get(id));
        if (this.cubeLoads.has(id)) return this.cubeLoads.get(id);
        const pending = Promise.all(faces.slice(0, 6).map((url) => new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error("立方体贴图加载失败"));
            image.src = url;
        }))).then((images) => {
            const gl = this.gl;
            const texture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            images.forEach((image, face) => {
                gl.texImage2D(
                    gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
                    0,
                    gl.RGBA,
                    gl.RGBA,
                    gl.UNSIGNED_BYTE,
                    image
                );
            });
            this.setCubeComplete(texture);
            const record = {
                texture,
                width: images[0].naturalWidth || images[0].width,
                height: images[0].naturalHeight || images[0].height
            };
            this.cubeTextures.set(id, record);
            return record;
        });
        this.cubeLoads.set(id, pending);
        pending.catch(() => this.cubeLoads.delete(id));
        return pending;
    }

    stepFrame() {
        if (!this.gl) return;
        this.stepOnce = true;
        const wasRunning = this.isRunning;
        if (!wasRunning) this.isRunning = true;
        this.render();
        if (!wasRunning) this.isRunning = false;
    }

    requestCapture() {
        this.captureRequested = true;
        if (!this.isRunning) this.render();
    }

    consumeCapture() {
        if (!this.captureRequested) return;
        this.captureRequested = false;
        try {
            const url = this.canvas.toDataURL("image/png");
            if (this.captureCallback) this.captureCallback(url);
        } catch (error) {
            console.error("截图失败:", error);
        }
    }

    setCaptureCallback(callback) {
        this.captureCallback = callback;
    }

    setErrorCallback(callback) {
        this.errorCallback = callback;
    }

    setRenderCallback(callback) {
        this.renderCallback = callback;
    }

    dispose() {
        this.stop();
        const gl = this.gl;
        if (!gl) return;
        if (this.program) gl.deleteProgram(this.program);
        for (const buffer of this.buffers.values()) gl.deleteBuffer(buffer);
        for (const name of Array.from(this.renderBuffers.keys())) this.deleteRenderBuffer(name);
        if (this.blackTexture) gl.deleteTexture(this.blackTexture);
        if (this.blackCube) gl.deleteTexture(this.blackCube);
        for (const cube of this.cubeTextures.values()) gl.deleteTexture(cube.texture);
        if (this.keyboardTexture) gl.deleteTexture(this.keyboardTexture);
        if (this.screenPrev) gl.deleteTexture(this.screenPrev);
        for (const image of this.imageTextures.values()) gl.deleteTexture(image.texture);
        if (this.isWebGL2) {
            for (const sampler of this.samplers.values()) gl.deleteSampler(sampler);
        }
        this.buffers.clear();
        this.renderBuffers.clear();
    }
}

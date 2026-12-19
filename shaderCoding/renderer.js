// WebGL渲染引擎核心
import { buildRenderPlan } from './render-plan.js';
import { AdaptiveScale, FrameProfiler } from './performance.js';
import { ShaderCompiler } from './compiler.js';

const MAX_TEXTURE_EDGE = 2048;

// Shadertoy 键盘是 256×3：第 0 行按住，第 1 行本帧刚按下，第 2 行开关。
export function keyboardTextureData(keyDown, keyToggle, keyEdge) {
    const data = new Uint8Array(256 * 3 * 4);
    for (let i = 0; i < 256; i++) {
        data[i * 4] = keyDown[i];
        data[i * 4 + 3] = 255;
        data[(256 + i) * 4] = keyEdge[i];
        data[(256 + i) * 4 + 3] = 255;
        data[(512 + i) * 4] = keyToggle[i];
        data[(512 + i) * 4 + 3] = 255;
    }
    return data;
}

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
        this.plan = null;
        this.raf = null;
        this.suspensions = new Set();
        this.maxFPS = 0;
        this.metrics = { times: new Float32Array(4), resolutions: new Float32Array(12) };
        this.boundSamplers = [];
        this.onVisibility = () => this.suspend('page', document.hidden);
        document.addEventListener('visibilitychange', this.onVisibility);
        this.onVisibility();
        this.imageTextures = new Map();
        this.imageLoads = new Map();
        this.samplers = new Map();
        this.errorCallback = null;
        this.renderCallback = null;
        this.aspectRatio = 16 / 9;
        this.renderScale = 1;
        this.adaptive = new AdaptiveScale();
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
            this.profiler = new FrameProfiler(gl, this.isWebGL2);
            this.compiler = new ShaderCompiler(gl, this.isWebGL2);
            this.boundSamplers.fill(null);
            this.boundPosition = -1;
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

    setShader(fragmentSource, bufferName = "main", defer = false) {
        const gl = this.gl;
        if (!this.compiler) return { success: false, error: 'WebGL 不可用' };
        return this.compiler.link(bufferName, fragmentSource, (program, elapsed) => {
            this.profiler.compiles.set(bufferName, elapsed);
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
            this.invalidate();
        }, defer);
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
                // WebGL requires the [0] suffix; a bare array name returns null.
                uniforms[name] = gl.getUniformLocation(program, info.name);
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
            const sx = pass.width / this.canvas.width;
            const sy = pass.height / this.canvas.height;
            gl.uniform4f(
                uniforms.iMouse,
                this.mousePos.x * sx,
                this.mousePos.y * sy,
                this.mousePos.z * sx,
                this.mousePos.w * sy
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
        if (!this.program && this.renderBuffers.size === 0) {
            return;
        }

        const plan = this.getPlan();
        if (!plan) return;
        const profile = this.profiler?.enabled || this.adaptive?.target ? this.profiler : null;
        profile?.begin(performance.now());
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
        for (const name of plan.order) {
            const buffer = this.renderBuffers.get(name);
            const pass = plan.passes.get(name);
            if (buffer.valid && !pass.animated) {
                if (profile) profile.skipped++;
                continue;
            }
            profile?.startPass(name);
            this.renderBuffer(name);
            profile?.endPass();
            buffer.valid = true;
        }

        if (this.program) {
            profile?.startPass('main');
            this.drawMain(null, this.canvas.width, this.canvas.height);
            if (plan.history.has('main')) this.copyScreenHistory();
            profile?.endPass();
            this.consumeCapture();
        }
        profile?.finish();

        const now = performance.now();
        if (this.renderCallback && (this.isPaused || !plan.animated || !this.lastInfo || now - this.lastInfo >= 120)) {
            this.lastInfo = now;
            this.renderCallback({
                fps: this.isPaused || !plan.animated ? 0 : this.fps,
                time: this.currentTime,
                frame: this.frameCount,
                width: this.canvas.width,
                height: this.canvas.height,
            });
        }
    }

    drawMain(framebuffer, width, height) {
        const gl = this.gl;
        const channels = this.channelsFor("main");
        const metrics = this.measureChannels(channels, this.uniforms);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.viewport(0, 0, width, height);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(this.program);
        this.bindPosition(this.positionLocation);
        this.bindChannelTextures(channels, "main", this.uniforms);
        this.setUniforms(this, { width, height, metrics });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    renderBuffer(bufferName) {
        const gl = this.gl;
        const renderBuffer = this.renderBuffers.get(bufferName);
        if (!renderBuffer || !renderBuffer.program) {
            return;
        }

        const target = renderBuffer.targets[renderBuffer.writeIndex];
        const channels = this.channelsFor(bufferName);
        const metrics = this.measureChannels(channels, renderBuffer.programInfo.uniforms);

        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, renderBuffer.width, renderBuffer.height);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(renderBuffer.program);
        this.bindPosition(renderBuffer.programInfo.positionLocation);
        this.bindChannelTextures(channels, bufferName, renderBuffer.programInfo.uniforms);
        this.setUniforms(renderBuffer.programInfo, {
            width: renderBuffer.width,
            height: renderBuffer.height,
            metrics,
        });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        renderBuffer.readIndex = renderBuffer.writeIndex;
        if (renderBuffer.targets.length === 2) renderBuffer.writeIndex = 1 - renderBuffer.writeIndex;
    }

    bindPosition(location) {
        if (this.boundPosition === location) return;
        this.boundPosition = location;
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.get("position"));
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    }

    channelsFor(name) {
        const config = this.passConfigs.get(name);
        return config && config.channels ? config.channels : [];
    }

    measureChannels(channels, uniforms) {
        if (!uniforms.iChannelTime && !uniforms.iChannelResolution) return null;
        const { times, resolutions } = this.metrics;
        for (let i = 0; i < 4; i++) {
            const slot = channels[i] || { type: "none" };
            const size = this.channelSize(slot);
            times[i] = size.time;
            resolutions[i * 3] = size.width;
            resolutions[i * 3 + 1] = size.height;
            resolutions[i * 3 + 2] = 1;
        }
        return this.metrics;
    }

    channelSize(slot) {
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

    bindChannelTextures(channels, selfName, uniforms) {
        const gl = this.gl;
        for (let i = 0; i < 4; i++) {
            if (uniforms && !uniforms[`iChannel${i}`]) continue;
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
            if (this.boundSamplers[unit] !== sampler) {
                gl.bindSampler(unit, sampler);
                this.boundSamplers[unit] = sampler;
            }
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

    invalidate(input) {
        if (input && this.plan && !this.plan[input]) return;
        for (const [id, buffer] of this.renderBuffers) {
            if (!input || this.plan?.passes.get(id)?.[input]) buffer.valid = false;
        }
        if (!input) this.plan = null;
        this.schedule();
    }

    getPlan() {
        if (this.plan) return this.plan;
        const plan = buildRenderPlan(this.renderBuffers, this.passConfigs, this.program ? this.uniforms : null);
        for (const [id, buffer] of this.renderBuffers) {
            if (plan.history.has(id) && buffer.targets.length === 1) {
                const extra = this.allocTarget(buffer.width, buffer.height, buffer.format);
                if (!extra) {
                    this.errorCallback?.("历史帧分配失败，请降低渲染倍率");
                    return null;
                }
                buffer.targets.push(extra);
                buffer.writeIndex = 1;
            } else if (!plan.history.has(id) && buffer.targets.length === 2) {
                this.destroyTarget(buffer.targets[buffer.writeIndex]);
                buffer.targets = [buffer.targets[buffer.readIndex]];
                buffer.readIndex = buffer.writeIndex = 0;
            }
        }
        if (plan.history.has('main')) {
            this.ensureScreenPrev(this.canvas.width, this.canvas.height);
        } else if (this.screenPrev) {
            this.gl.deleteTexture(this.screenPrev);
            this.screenPrev = null;
            this.screenPrevWidth = this.screenPrevHeight = 0;
        }
        this.plan = plan;
        return plan;
    }

    dependenciesOf(name) {
        return this.getPlan()?.passes.get(name)?.inputs || [];
    }

    topologicalSort() {
        return this.getPlan()?.order || [];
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

    schedule() {
        if (!this.isRunning || this.suspensions.size || this.raf !== null) return;
        this.raf = requestAnimationFrame(now => {
            this.raf = null;
            if (this.maxFPS && !this.isPaused && now < this.nextDraw - 1) {
                this.schedule();
                return;
            }
            if (this.maxFPS) {
                const period = 1000 / this.maxFPS;
                this.nextDraw = now + period - Math.min(period / 2, Math.max(0, now - (this.nextDraw || now)));
            }
            if (this.adaptive.target && !this.isPaused && this.plan?.animated &&
                this.adaptive.sample(now, this.profiler.gpu)) {
                this.resizeCanvas();
            }
            this.render();
            if (!this.isPaused && this.plan?.animated) this.schedule();
        });
    }

    cancelFrame() {
        if (this.raf != null) cancelAnimationFrame(this.raf);
        this.raf = null;
        this.nextDraw = 0;
        this.adaptive?.reset();
        if (this.profiler) this.profiler.lastFrame = 0;
    }

    suspend(reason, suspended) {
        if (this.suspensions.has(reason) === suspended) return;
        if (suspended) {
            this.suspensions.add(reason);
            this.cancelFrame();
        } else {
            this.suspensions.delete(reason);
            if (!this.suspensions.size && this.isRunning) {
                this.startTime = performance.now() - this.currentTime * 1000;
                this.fpsTime = performance.now();
                this.fpsFrames = 0;
                if (!this.isPaused || !this.plan) this.schedule();
            }
        }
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
        this.schedule();
    }

    pause() {
        if (!this.isRunning || this.isPaused) return;
        this.isPaused = true;
        this.pausedTime = this.currentTime;
        this.cancelFrame();
        this.fps = 0;
        this.renderCallback?.({ fps: 0, time: this.currentTime, frame: this.frameCount,
            width: this.canvas.width, height: this.canvas.height });
    }

    resume() {
        if (!this.isPaused) return;
        this.isPaused = false;
        this.startTime = performance.now() - this.pausedTime * 1000;
        this.fpsTime = performance.now();
        this.fpsFrames = 0;
        this.schedule();
    }

    setTime(time) {
        const next = Math.max(0, time);
        this.currentTime = next;
        this.pausedTime = next;
        this.startTime = performance.now() - next * 1000;
        this.timeDelta = 0;
        this.schedule();
    }

    resetTime() {
        this.setTime(0);
        this.frameCount = 0;
        this.clearOutputs();
        this.lastInfo = 0;
        this.invalidate();
    }

    stop() {
        this.cancelFrame();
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
        const target = ['auto30', 'auto60', 'auto120'].includes(scale) ? Number(scale.slice(4)) : 0;
        this.renderScale = target ? scale : Math.max(.25, Math.min(2, Number(scale) || 1));
        this.adaptive = new AdaptiveScale(target);
        this.maxFPS = target;
        this.nextDraw = 0;
        this.profiler?.reset();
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
        const edge = Math.max(cssWidth, cssHeight);
        const factor = this.adaptive.target
            ? Math.min(dpr, MAX_TEXTURE_EDGE / edge) * this.adaptive.scale
            : Math.min(dpr * this.renderScale, MAX_TEXTURE_EDGE / edge);
        const width = Math.max(1, Math.floor(cssWidth * factor));
        const height = Math.max(1, Math.floor(cssHeight * factor));

        this.canvas.style.width = "100%";
        this.canvas.style.height = "100%";
        if (this.canvas.width === width && this.canvas.height === height) {
            return;
        }

        // An independent fixed-size lookup texture has no dependency on the
        // output dimensions. Keep it warm through adaptive size changes.
        const reusable = [];
        for (const [id, buffer] of this.renderBuffers) {
            const pass = this.plan?.passes.get(id);
            if (buffer.valid && this.passConfigs.get(id)?.resolution?.width && pass && !pass.inputs.length &&
                !pass.mouse && !pass.keyboard && !pass.animated && !buffer.programInfo?.uniforms.iChannelResolution) {
                reusable.push(buffer);
            }
        }
        const sx = width / this.canvas.width;
        const sy = height / this.canvas.height;
        this.mousePos.x *= sx;
        this.mousePos.y *= sy;
        this.mousePos.z *= sx;
        this.mousePos.w *= sy;
        this.canvas.width = width;
        this.canvas.height = height;
        this.gl.viewport(0, 0, width, height);
        this.profiler?.reset();
        this.invalidate();

        for (const [name, buffer] of this.renderBuffers) {
            const config = this.passConfigs.get(name);
            if (!config?.resolution?.width) {
                this.resizeRenderBuffer(name, ...this.resolveSize(config?.resolution));
            }
        }
        for (const buffer of reusable) buffer.valid = true;
    }

    resolveSize(resolution, output = this.canvas) {
        if (resolution && resolution.width && resolution.height) {
            return [
                Math.max(1, Math.min(MAX_TEXTURE_EDGE, Math.floor(resolution.width))),
                Math.max(1, Math.min(MAX_TEXTURE_EDGE, Math.floor(resolution.height))),
            ];
        }
        const scale = resolution?.scale || 1;
        return [
            Math.max(1, Math.floor(output.width * scale)),
            Math.max(1, Math.floor(output.height * scale)),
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
            this.syncModifiers(event);
            const point = this.pointerToResolution(event);
            this.mousePos.x = point.x;
            this.mousePos.y = point.y;
            if (this.mouseDown) {
                this.mousePos.z = point.x;
                this.mousePos.w = point.y;
            }
            this.invalidate('mouse');
        };
        this.canvas.addEventListener("pointermove", move);
        this.canvas.tabIndex = 0;
        this.canvas.addEventListener("pointerdown", (event) => {
            this.canvas.focus({ preventScroll: true });
            this.canvas.setPointerCapture(event.pointerId);
            this.syncModifiers(event);
            this.mouseDown = true;
            const point = this.pointerToResolution(event);
            this.mousePos.x = point.x;
            this.mousePos.y = point.y;
            this.mousePos.z = Math.abs(point.x);
            this.mousePos.w = point.y;
            this.invalidate('mouse');
        });
        const release = () => {
            if (!this.mouseDown) return;
            this.mouseDown = false;
            this.mousePos.z = -Math.abs(this.mousePos.z);
            this.invalidate('mouse');
        };
        this.canvas.addEventListener("lostpointercapture", release);
    }

    setKey(code, down) {
        const value = down ? 255 : 0;
        if (this.keyDown[code] === value) return;
        if (down) {
            this.keyEdge[code] = 255;
            this.keyToggle[code] = this.keyToggle[code] ? 0 : 255;
        } else {
            this.keyEdge[code] = 0;
        }
        this.keyDown[code] = value;
        this.keyboardDirty = true;
        this.invalidate("keyboard");
    }

    syncModifiers(event) {
        this.setKey(16, !!event.shiftKey);
        this.setKey(17, !!event.ctrlKey);
        this.setKey(18, !!event.altKey);
    }

    setupKeyboard() {
        window.addEventListener("keydown", (event) => {
            if (this.isTypingTarget(event.target) || event.repeat) return;
            if (event.target === this.canvas && (event.key === "Backspace" || event.key === " " || event.key.startsWith("Arrow"))) {
                event.preventDefault();
            }
            const code = event.keyCode & 255;
            if (!code) return;
            this.setKey(code, true);
        });
        window.addEventListener("keyup", (event) => {
            const code = event.keyCode & 255;
            if (!code || !this.keyDown[code]) return;
            this.setKey(code, false);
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
        const data = keyboardTextureData(this.keyDown, this.keyToggle, this.keyEdge);
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, this.keyboardTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 3, gl.RGBA, gl.UNSIGNED_BYTE, data);
        const replay = this.keyEdge.some((value) => value !== 0);
        this.keyEdge.fill(0);
        // The press bit is only valid for the frame that was just uploaded.
        this.keyboardDirty = replay;
        if (replay) this.schedule();
    }

    setupContextLoss() {
        this.canvas.addEventListener("webglcontextlost", (event) => {
            event.preventDefault();
            this.isRunning = false;
            this.cancelFrame();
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

    copyRenderedTargets(buffer, targets, width, height) {
        const gl = this.gl;
        if (!this.isWebGL2 || !gl.blitFramebuffer || !buffer.targets?.length) return false;
        const filter = buffer.format === "rgba32f" && !this.floatLinear ? gl.NEAREST : gl.LINEAR;
        gl.getError();
        const count = Math.min(buffer.targets.length, targets.length);
        for (let i = 0; i < count; i++) {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, buffer.targets[i].framebuffer);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, targets[i].framebuffer);
            gl.blitFramebuffer(
                0, 0, buffer.width, buffer.height,
                0, 0, width, height,
                gl.COLOR_BUFFER_BIT, filter
            );
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return gl.getError() === gl.NO_ERROR;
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
        const targets = [this.allocTarget(width, height, format)];
        if (buffer.targets?.length === 2) targets.push(this.allocTarget(width, height, format));
        if (targets.some(target => !target)) {
            this.destroyTarget(targets[0]);
            this.destroyTarget(targets[1]);
            if (this.errorCallback) this.errorCallback("帧缓冲创建失败");
            return false;
        }
        const sameFormat = buffer.format === format && buffer.targets?.length;
        const preserved = sameFormat && this.copyRenderedTargets(buffer, targets, width, height);
        // A wiped feedback buffer never reinitializes while iFrame stays above 1.
        if (buffer.targets?.length && !preserved) this.frameCount = 0;
        const readIndex = preserved ? Math.min(buffer.readIndex || 0, targets.length - 1) : 0;
        buffer.targets?.forEach((target) => this.destroyTarget(target));
        this.renderBuffers.set(name, {
            ...buffer,
            targets,
            readIndex,
            previousIndex: readIndex,
            writeIndex: targets.length > 1 && preserved ? 1 - readIndex : targets.length - 1,
            width,
            height,
            format,
        });
        this.invalidate();
        return true;
    }

    resizeRenderBuffer(name, width, height) {
        const buffer = this.renderBuffers.get(name);
        if (!buffer) return false;
        return this.createRenderBuffer(name, width, height, buffer.format);
    }

    deleteRenderBuffer(name) {
        this.compiler?.cancel(name);
        this.profiler?.compiles.delete(name);
        const buffer = this.renderBuffers.get(name);
        if (!buffer) return;
        buffer.targets.forEach((target) => this.destroyTarget(target));
        if (buffer.program) this.gl.deleteProgram(buffer.program);
        this.renderBuffers.delete(name);
        this.passConfigs.delete(name);
        this.invalidate();
    }

    clearPasses() {
        this.compiler?.cancelAll();
        this.profiler?.reset();
        this.profiler?.compiles.clear();
        this.adaptive.reset();
        this.adaptive.scale = 1;
        // Deleting a bound program alone keeps it alive until the next draw.
        if (this.gl) this.gl.useProgram(null);
        for (const name of this.renderBuffers.keys()) this.deleteRenderBuffer(name);
        this.passConfigs.clear();
        if (this.program) this.gl.deleteProgram(this.program);
        if (this.screenPrev) this.gl.deleteTexture(this.screenPrev);
        this.screenPrev = null;
        this.screenPrevWidth = this.screenPrevHeight = 0;
        this.program = null;
        this.uniforms = {};
        this.invalidate();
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
            buffer.writeIndex = buffer.targets.length - 1;
            buffer.valid = false;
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
        this.invalidate();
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
                this.invalidate();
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
            this.invalidate();
            return record;
        });
        this.cubeLoads.set(id, pending);
        pending.catch(() => this.cubeLoads.delete(id));
        return pending;
    }

    stepFrame() {
        if (!this.gl) return;
        if (this.isPaused) this.cancelFrame();
        this.stepOnce = true;
        const wasRunning = this.isRunning;
        if (!wasRunning) this.isRunning = true;
        this.render();
        if (!wasRunning) this.isRunning = false;
    }

    requestCapture(scale) {
        if (scale && this.stage && this.program) {
            const edge = Math.max(this.stage.clientWidth, this.stage.clientHeight);
            const ratio = Math.min(scale * Math.min(window.devicePixelRatio || 1, 2), MAX_TEXTURE_EDGE / edge);
            const width = Math.floor(this.stage.clientWidth * ratio);
            const height = Math.floor(this.stage.clientHeight * ratio);
            if (width && height && (width !== this.canvas.width || height !== this.canvas.height)) {
                this.captureSized(width, height);
                return;
            }
        }
        this.captureRequested = true;
        if (!this.isRunning) this.render();
        else this.schedule();
    }

    // Render a one-off still using existing programs and read-only history.
    // Never resize the live targets or advance their ping-pong indices.
    captureSized(width, height) {
        const gl = this.gl;
        const plan = this.getPlan();
        if (!plan) return;
        const live = this.renderBuffers;
        const temporary = [];
        const allocate = (w, h, format) => {
            const target = this.allocTarget(w, h, format);
            if (!target) throw new Error("截图显存不足，请降低截图倍率");
            temporary.push(target);
            return target;
        };
        try {
            this.renderBuffers = new Map(live);
            for (const id of plan.order) {
                const pass = live.get(id);
                const [w, h] = this.resolveSize(this.passConfigs.get(id)?.resolution, { width, height });
                if (pass.valid && !plan.passes.get(id).animated && pass.width === w && pass.height === h) continue;
                const targets = [pass.targets[pass.readIndex], allocate(w, h, pass.format)];
                this.renderBuffers.set(id, { ...pass, targets, width: w, height: h, previousIndex: 0, readIndex: 0, writeIndex: 1 });
            }
            for (const id of plan.order) {
                if (this.renderBuffers.get(id) !== live.get(id)) this.renderBuffer(id);
            }
            this.drawMain(allocate(width, height, "rgba8").framebuffer, width, height);
            const pixels = new Uint8Array(width * height * 4);
            gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            const image = ctx.createImageData(width, height);
            const stride = width * 4;
            for (let y = 0; y < height; y++) {
                image.data.set(pixels.subarray(y * stride, (y + 1) * stride), (height - 1 - y) * stride);
            }
            // The live context is opaque, even when the shader outputs alpha=0.
            for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
            ctx.putImageData(image, 0, 0);
            this.captureCallback?.(canvas.toDataURL('image/png'));
        } catch (error) {
            this.errorCallback?.(error.message);
        } finally {
            this.renderBuffers = live;
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            temporary.forEach(target => this.destroyTarget(target));
        }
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
        document.removeEventListener('visibilitychange', this.onVisibility);
        this.compiler?.dispose();
        this.profiler?.reset();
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

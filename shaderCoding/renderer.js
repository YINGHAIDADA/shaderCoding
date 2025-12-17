// WebGL渲染引擎核心
export class WebGLRenderer {
    constructor(canvas) {
        this.canvas = canvas;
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
        this.frameCount = 0;
        this.lastFrameTime = 0;
        this.fps = 0;
        this.fpsFrames = 0;
        this.fpsTime = 0;
        this.mousePos = { x: 0, y: 0, z: 0, w: 0 };
        this.uniforms = {};
        this.renderBuffers = new Map();
        this.activeBuffer = null;
        this.errorCallback = null;
        this.renderCallback = null;
        this.aspectRatio = 16 / 9; // 默认16:9

        this.initWebGL();
        this.setupMouseTracking();
        this.setupContextLoss();
    }

    // 初始化WebGL上下文
    initWebGL() {
        try {
            // 尝试获取WebGL2上下文
            this.gl = this.canvas.getContext("webgl2", {
                alpha: false,
                antialias: true,
                preserveDrawingBuffer: false,
                powerPreference: "high-performance",
            });

            this.isWebGL2 = !!this.gl;

            if (!this.gl) {
                // 降级到WebGL1
                this.gl = this.canvas.getContext("webgl", {
                    alpha: false,
                    antialias: true,
                    preserveDrawingBuffer: false,
                    powerPreference: "high-performance",
                });
                this.isWebGL2 = false;
            }

            if (!this.gl) {
                throw new Error("浏览器不支持WebGL");
            }

            // 设置视口
            this.resizeCanvas();

            // 创建全屏四边形
            this.createQuad();

            console.log(
                "WebGL初始化成功 -",
                this.isWebGL2 ? "WebGL2" : "WebGL1"
            );
        } catch (error) {
            console.error("WebGL初始化失败:", error);
            if (this.errorCallback) {
                this.errorCallback("WebGL初始化失败: " + error.message);
            }
        }
    }

    // 创建全屏四边形
    createQuad() {
        const gl = this.gl;

        // 顶点位置
        const positions = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);

        const positionBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);

        this.buffers.set("position", positionBuffer);
    }

    // 编译shader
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

    // 链接程序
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

    // 编译并设置shader程序
    setShader(fragmentSource, bufferName = "main") {
        const gl = this.gl;

        try {
            // 根据WebGL版本选择顶点shader
            let vertexSource;
            if (this.isWebGL2) {
                vertexSource = `#version 300 es
                in vec2 position;
                void main() {
                    gl_Position = vec4(position, 0.0, 1.0);
                }
                `;
            } else {
                vertexSource = `
                attribute vec2 position;
                void main() {
                    gl_Position = vec4(position, 0.0, 1.0);
                }
                `;
            }

            // 处理片段着色器：如果是WebGL2且着色器未声明版本，自动添加版本声明
            let processedFragmentSource = fragmentSource;
            if (this.isWebGL2) {
                // 检查是否已经有版本声明
                if (!fragmentSource.trim().startsWith("#version")) {
                    console.log("为WebGL2着色器添加版本声明");

                    // 提取precision声明（如果有的话）
                    const precisionMatch = fragmentSource.match(
                        /^\s*precision\s+\w+\s+float\s*;/m
                    );
                    let versionHeader = "#version 300 es\n";

                    if (precisionMatch) {
                        // 如果有precision声明，将其移到版本声明之后
                        versionHeader += precisionMatch[0] + "\n";
                        // 从原始代码中移除precision声明
                        processedFragmentSource = fragmentSource.replace(
                            precisionMatch[0],
                            ""
                        );
                    } else {
                        // 如果没有precision声明，添加默认的
                        versionHeader += "precision highp float;\n";
                    }

                    processedFragmentSource =
                        versionHeader + processedFragmentSource;
                }

                // WebGL2需要将texture2D替换为texture
                processedFragmentSource = processedFragmentSource.replace(
                    /texture2D\s*\(/g,
                    "texture("
                );

                // 替换varying为in（片段着色器）
                processedFragmentSource = processedFragmentSource.replace(
                    /\bvarying\b/g,
                    "in"
                );

                // 添加out变量如果使用了gl_FragColor
                if (processedFragmentSource.includes("gl_FragColor")) {
                    // 在precision之后添加out声明
                    const lines = processedFragmentSource.split("\n");
                    let insertIndex = 0;

                    // 找到precision声明之后的位置
                    for (let i = 0; i < lines.length; i++) {
                        if (lines[i].includes("precision")) {
                            insertIndex = i + 1;
                            break;
                        }
                    }

                    // 如果找不到precision，在version之后插入
                    if (insertIndex === 0) {
                        for (let i = 0; i < lines.length; i++) {
                            if (lines[i].includes("#version")) {
                                insertIndex = i + 1;
                                break;
                            }
                        }
                    }

                    // 插入out声明
                    lines.splice(insertIndex, 0, "out vec4 fragColor;");
                    processedFragmentSource = lines.join("\n");

                    // 替换gl_FragColor为fragColor
                    processedFragmentSource = processedFragmentSource.replace(
                        /gl_FragColor/g,
                        "fragColor"
                    );
                }
            }

            // 编译shader
            const vertexShader = this.compileShader(
                vertexSource,
                gl.VERTEX_SHADER
            );
            const fragmentShader = this.compileShader(
                processedFragmentSource,
                gl.FRAGMENT_SHADER
            );

            // 链接程序
            const program = this.linkProgram(vertexShader, fragmentShader);

            // 清理shader对象
            gl.deleteShader(vertexShader);
            gl.deleteShader(fragmentShader);

            // 获取attribute和uniform位置
            const positionLocation = gl.getAttribLocation(program, "position");

            // 存储程序信息
            const programInfo = {
                program: program,
                positionLocation: positionLocation,
                uniforms: this.getUniformLocations(program),
            };

            // 如果是渲染缓存，存储到对应的缓存中
            if (this.renderBuffers.has(bufferName)) {
                const renderBuffer = this.renderBuffers.get(bufferName);
                if (renderBuffer.program) {
                    gl.deleteProgram(renderBuffer.program);
                }
                renderBuffer.program = program;
                renderBuffer.programInfo = programInfo;
                console.log(
                    "设置渲染缓存程序:",
                    bufferName,
                    "programInfo:",
                    programInfo
                );
            } else {
                // 主程序
                if (this.program) {
                    gl.deleteProgram(this.program);
                }
                this.program = program;
                this.positionLocation = positionLocation;
                this.uniforms = programInfo.uniforms;
            }

            console.log(
                "Shader编译成功:",
                bufferName,
                "Program:",
                program,
                "PositionLocation:",
                positionLocation
            );
            return { success: true };
        } catch (error) {
            console.error("Shader编译失败:", error);
            return { success: false, error: error.message };
        }
    }

    // 获取所有uniform位置
    getUniformLocations(program) {
        const gl = this.gl;
        const uniforms = {};

        const uniformCount = gl.getProgramParameter(
            program,
            gl.ACTIVE_UNIFORMS
        );
        console.log("活跃 uniform 数量:", uniformCount);
        for (let i = 0; i < uniformCount; i++) {
            const info = gl.getActiveUniform(program, i);
            console.log(
                "Uniform:",
                info.name,
                "类型:",
                info.type,
                "大小:",
                info.size
            );
            const location = gl.getUniformLocation(program, info.name);
            uniforms[info.name] = location;
        }

        return uniforms;
    }

    // 设置uniform值
    setUniforms(programInfo) {
        const gl = this.gl;
        const uniforms = programInfo.uniforms;

        // iTime
        if (uniforms.iTime !== undefined) {
            gl.uniform1f(uniforms.iTime, this.currentTime);
        }

        // iResolution
        if (uniforms.iResolution !== undefined) {
            gl.uniform3f(
                uniforms.iResolution,
                this.canvas.width,
                this.canvas.height,
                1.0
            );
        }

        // iFrame
        if (uniforms.iFrame !== undefined) {
            gl.uniform1i(uniforms.iFrame, this.frameCount);
        }

        // iMouse
        if (uniforms.iMouse !== undefined) {
            gl.uniform4f(
                uniforms.iMouse,
                this.mousePos.x,
                this.mousePos.y,
                this.mousePos.z,
                this.mousePos.w
            );
        }

        // iChannelN (渲染缓存纹理)
        for (let i = 0; i < 4; i++) {
            const uniformName = `iChannel${i}`;
            if (uniforms[uniformName] !== undefined) {
                gl.uniform1i(uniforms[uniformName], i);
            }
        }
    }

    // 渲染单帧
    render() {
        const gl = this.gl;

        if (!this.program && this.renderBuffers.size === 0) {
            console.warn("没有可用的shader程序");
            return;
        }

        // 更新时间和帧数（只在非暂停状态下更新）
        if (!this.isPaused) {
            this.currentTime = (performance.now() - this.startTime) / 1000.0;
            this.frameCount++;
        }

        // 更新FPS
        this.updateFPS();

        // 渲染所有缓存（按依赖顺序）
        const sortedBuffers = this.topologicalSort();
        sortedBuffers.forEach((bufferName, index) => {
            this.renderBuffer(bufferName, index);
        });

        // 渲染主画布
        if (this.program) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, this.canvas.width, this.canvas.height);

            // 清空画布
            gl.clearColor(0.0, 0.0, 0.0, 1.0);
            gl.clear(gl.COLOR_BUFFER_BIT);

            gl.useProgram(this.program);

            // 设置顶点属性
            const positionBuffer = this.buffers.get("position");
            gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);

            gl.enableVertexAttribArray(this.positionLocation);
            gl.vertexAttribPointer(
                this.positionLocation,
                2,
                gl.FLOAT,
                false,
                0,
                0
            );

            // 设置uniforms
            this.setUniforms({ uniforms: this.uniforms });

            // 绑定渲染缓存纹理
            this.bindBufferTextures();

            // 绘制
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }

        // 调用渲染回调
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

    // 渲染单个缓存
    renderBuffer(bufferName, bufferIndex = -1) {
        const gl = this.gl;
        const renderBuffer = this.renderBuffers.get(bufferName);

        if (!renderBuffer || !renderBuffer.program) {
            return;
        }

        // 绑定帧缓冲
        gl.bindFramebuffer(gl.FRAMEBUFFER, renderBuffer.framebuffer);
        gl.viewport(0, 0, renderBuffer.width, renderBuffer.height);

        // 使用程序
        gl.useProgram(renderBuffer.program);

        // 设置顶点属性
        const positionBuffer = this.buffers.get("position");
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);

        gl.enableVertexAttribArray(renderBuffer.programInfo.positionLocation);
        gl.vertexAttribPointer(
            renderBuffer.programInfo.positionLocation,
            2,
            gl.FLOAT,
            false,
            0,
            0
        );

        // 设置uniforms
        this.setUniforms(renderBuffer.programInfo);

        // 绑定依赖的缓存纹理
        this.bindBufferTextures(
            renderBuffer.dependencies,
            bufferName,
            renderBuffer.programInfo,
            bufferIndex
        );

        // 绘制
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        // 如果使用了iChannel{bufferIndex}，复制当前帧到prevTexture用于temporal accumulation
        if (
            renderBuffer.programInfo.uniforms[`iChannel${bufferIndex}`] !==
            undefined
        ) {
            gl.bindTexture(gl.TEXTURE_2D, renderBuffer.prevTexture);
            gl.copyTexSubImage2D(
                gl.TEXTURE_2D,
                0,
                0,
                0,
                0,
                0,
                renderBuffer.width,
                renderBuffer.height
            );
        }
    }

    // 绑定渲染缓存纹理
    bindBufferTextures(
        dependencies = [],
        bufferName = null,
        programInfo = null,
        bufferIndex = -1
    ) {
        const gl = this.gl;

        if (bufferName) {
            // 绑定其他纹理
            let texturesToBind = [];

            if (dependencies.length > 0) {
                dependencies.forEach((dep) => {
                    if (this.renderBuffers.has(dep) && dep !== bufferName) {
                        texturesToBind.push(
                            this.renderBuffers.get(dep).texture
                        );
                    }
                });
            } else {
                for (const [name, buffer] of this.renderBuffers) {
                    if (name !== bufferName) {
                        texturesToBind.push(buffer.texture);
                    }
                }
            }

            texturesToBind.forEach((tex, index) => {
                if (index < 4) {
                    gl.activeTexture(gl.TEXTURE0 + index);
                    gl.bindTexture(gl.TEXTURE_2D, tex);
                }
            });

            // 如果使用了iChannel{bufferIndex}，绑定prevTexture用于temporal accumulation
            if (
                programInfo &&
                bufferIndex >= 0 &&
                programInfo.uniforms[`iChannel${bufferIndex}`] !== undefined
            ) {
                gl.activeTexture(gl.TEXTURE0 + bufferIndex);
                gl.bindTexture(
                    gl.TEXTURE_2D,
                    this.renderBuffers.get(bufferName).prevTexture
                );
            }
        } else {
            // 对于主渲染，绑定所有纹理
            let index = 0;
            for (const [name, buffer] of this.renderBuffers) {
                if (index < 4) {
                    gl.activeTexture(gl.TEXTURE0 + index);
                    gl.bindTexture(gl.TEXTURE_2D, buffer.texture);
                    index++;
                }
            }
        }
    }

    // 拓扑排序（处理缓存依赖）
    topologicalSort() {
        const sorted = [];
        const visited = new Set();
        const visiting = new Set();

        const visit = (name) => {
            if (visited.has(name)) return;
            if (visiting.has(name)) {
                console.warn("检测到循环依赖:", name);
                return;
            }

            visiting.add(name);

            const buffer = this.renderBuffers.get(name);
            if (buffer && buffer.dependencies) {
                for (const dep of buffer.dependencies) {
                    if (this.renderBuffers.has(dep)) {
                        visit(dep);
                    }
                }
            }

            visiting.delete(name);
            visited.add(name);
            sorted.push(name);
        };

        for (const name of this.renderBuffers.keys()) {
            visit(name);
        }

        return sorted;
    }

    // 更新FPS
    updateFPS() {
        const now = performance.now();
        this.fpsFrames++;

        if (now - this.fpsTime >= 1000) {
            this.fps = Math.round(
                (this.fpsFrames * 1000) / (now - this.fpsTime)
            );
            this.fpsFrames = 0;
            this.fpsTime = now;
        }
    }

    // 渲染循环
    renderLoop() {
        if (!this.isRunning) return;

        this.render();
        requestAnimationFrame(() => this.renderLoop());
    }

    // 开始渲染
    start() {
        if (this.isRunning) return;

        this.isRunning = true;
        this.isPaused = false;
        this.startTime = performance.now() - this.pausedTime * 1000;
        this.fpsTime = performance.now();
        this.fpsFrames = 0;

        this.renderLoop();
    }

    // 暂停渲染
    pause() {
        this.isPaused = true;
        this.pausedTime = this.currentTime;
    }

    // 继续渲染
    resume() {
        if (!this.isPaused) return;

        this.isPaused = false;
        this.startTime = performance.now() - this.pausedTime * 1000;
    }

    // 停止渲染
    stop() {
        this.isRunning = false;
        this.isPaused = false;
        this.currentTime = 0;
        this.pausedTime = 0;
        this.frameCount = 0;
        this.startTime = performance.now();

        // 清空画布
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
    }

    // 调整画布大小
    resizeCanvas() {
        // 使用父容器的尺寸
        const container = this.canvas.parentElement;
        const containerWidth = container
            ? container.clientWidth
            : window.innerWidth;
        const containerHeight = container
            ? container.clientHeight
            : window.innerHeight;

        let width, height;

        // 根据容器尺寸和当前宽高比计算最佳画布尺寸
        const containerAspectRatio = containerWidth / containerHeight;

        if (containerAspectRatio > this.aspectRatio) {
            // 容器更宽，以高度为基准
            height = containerHeight;
            width = Math.floor(height * this.aspectRatio);
        } else {
            // 容器更高或相等，以宽度为基准
            width = containerWidth;
            height = Math.floor(width / this.aspectRatio);
        }

        // 确保尺寸不为0且不超过容器
        width = Math.max(Math.min(Math.floor(width), containerWidth), 1);
        height = Math.max(Math.min(Math.floor(height), containerHeight), 1);

        console.log(
            "调整画布大小 (" + this.getAspectRatioString() + "):",
            width,
            "x",
            height,
            "容器:",
            containerWidth,
            "x",
            containerHeight
        );

        if (this.canvas.width !== width || this.canvas.height !== height) {
            this.canvas.width = width;
            this.canvas.height = height;

            // 设置canvas的CSS样式以居中显示，并确保不超出容器
            this.canvas.style.width = width + "px";
            this.canvas.style.height = height + "px";
            this.canvas.style.maxWidth = "100%";
            this.canvas.style.maxHeight = "100%";
            this.canvas.style.margin = "auto";
            this.canvas.style.display = "block";

            if (this.gl) {
                this.gl.viewport(0, 0, width, height);
            }
        }
    }

    // 设置画布宽高比
    setAspectRatio(ratioString) {
        const ratios = {
            "16:9": 16 / 9,
            "1:1": 1 / 1,
            "4:3": 4 / 3,
            "21:9": 21 / 9,
            "9:16": 9 / 16,
            "3:2": 3 / 2,
            "2:1": 2 / 1,
        };

        if (ratios[ratioString]) {
            this.aspectRatio = ratios[ratioString];
            this.resizeCanvas();
            console.log("设置画布比例:", ratioString, "=", this.aspectRatio);
        } else {
            console.warn("不支持的宽高比:", ratioString);
        }
    }

    // 获取当前宽高比字符串
    getAspectRatioString() {
        const ratios = {
            [16 / 9]: "16:9",
            [1 / 1]: "1:1",
            [4 / 3]: "4:3",
            [21 / 9]: "21:9",
            [9 / 16]: "9:16",
            [3 / 2]: "3:2",
            [2 / 1]: "2:1",
        };

        // 查找最接近的比例
        let closestRatio = "16:9";
        let minDiff = Infinity;

        for (const [ratio, name] of Object.entries(ratios)) {
            const diff = Math.abs(parseFloat(ratio) - this.aspectRatio);
            if (diff < minDiff) {
                minDiff = diff;
                closestRatio = name;
            }
        }

        return closestRatio;
    }

    // 设置鼠标追踪
    setupMouseTracking() {
        let isMouseDown = false;

        this.canvas.addEventListener("mousemove", (e) => {
            const rect = this.canvas.getBoundingClientRect();
            this.mousePos.x = e.clientX - rect.left;
            this.mousePos.y = this.canvas.height - (e.clientY - rect.top);

            if (isMouseDown) {
                this.mousePos.z = this.mousePos.x;
                this.mousePos.w = this.mousePos.y;
            }
        });

        this.canvas.addEventListener("mousedown", (e) => {
            isMouseDown = true;
            const rect = this.canvas.getBoundingClientRect();
            this.mousePos.z = e.clientX - rect.left;
            this.mousePos.w = this.canvas.height - (e.clientY - rect.top);
        });

        this.canvas.addEventListener("mouseup", () => {
            isMouseDown = false;
            this.mousePos.z = 0;
            this.mousePos.w = 0;
        });
    }

    // 设置上下文丢失处理
    setupContextLoss() {
        this.canvas.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            console.warn("WebGL上下文丢失");
            this.isRunning = false;

            if (this.errorCallback) {
                this.errorCallback("WebGL上下文丢失，请刷新页面");
            }
        });

        this.canvas.addEventListener("webglcontextrestored", () => {
            console.log("WebGL上下文恢复");
            this.initWebGL();
        });
    }

    // 创建渲染缓存
    createRenderBuffer(name, width, height, dependencies = []) {
        const gl = this.gl;

        // 创建纹理
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);

        // 设置纹理参数（先设置参数再分配存储）
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        // 分配纹理存储
        gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            width,
            height,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            null
        );

        // 创建 prevTexture
        const prevTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, prevTexture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            width,
            height,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            null
        );

        // 创建帧缓冲
        const framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);

        // 附加纹理到帧缓冲
        gl.framebufferTexture2D(
            gl.FRAMEBUFFER,
            gl.COLOR_ATTACHMENT0,
            gl.TEXTURE_2D,
            texture,
            0
        );

        // 创建深度缓冲区（可选，但有助于某些情况）
        const depthBuffer = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);
        gl.renderbufferStorage(
            gl.RENDERBUFFER,
            gl.DEPTH_COMPONENT16,
            width,
            height
        );
        gl.framebufferRenderbuffer(
            gl.FRAMEBUFFER,
            gl.DEPTH_ATTACHMENT,
            gl.RENDERBUFFER,
            depthBuffer
        );

        // 检查帧缓冲状态
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
            console.error("帧缓冲创建失败:", status);

            // 提供更详细的错误信息
            let errorMsg = "帧缓冲创建失败: ";
            switch (status) {
                case gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT:
                    errorMsg += "FRAMEBUFFER_INCOMPLETE_ATTACHMENT (36054)";
                    break;
                case gl.FRAMEBUFFER_INCOMPLETE_MISSING_ATTACHMENT:
                    errorMsg += "FRAMEBUFFER_INCOMPLETE_MISSING_ATTACHMENT";
                    break;
                case gl.FRAMEBUFFER_INCOMPLETE_DIMENSIONS:
                    errorMsg += "FRAMEBUFFER_INCOMPLETE_DIMENSIONS";
                    break;
                case gl.FRAMEBUFFER_UNSUPPORTED:
                    errorMsg += "FRAMEBUFFER_UNSUPPORTED";
                    break;
                default:
                    errorMsg += "UNKNOWN ERROR (" + status + ")";
            }

            console.error(errorMsg);

            // 清理资源
            gl.deleteTexture(texture);
            gl.deleteTexture(prevTexture);
            gl.deleteFramebuffer(framebuffer);
            gl.deleteRenderbuffer(depthBuffer);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);

            if (this.errorCallback) {
                this.errorCallback(errorMsg);
            }

            return false;
        }

        // 存储渲染缓存
        this.renderBuffers.set(name, {
            texture: texture,
            prevTexture: prevTexture,
            framebuffer: framebuffer,
            depthBuffer: depthBuffer,
            width: width,
            height: height,
            dependencies: dependencies,
            program: null,
            programInfo: null,
        });

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);

        console.log("创建渲染缓存:", name);
        return true;
    }

    // 删除渲染缓存
    deleteRenderBuffer(name) {
        const gl = this.gl;
        const buffer = this.renderBuffers.get(name);

        if (buffer) {
            if (buffer.texture) gl.deleteTexture(buffer.texture);
            if (buffer.prevTexture) gl.deleteTexture(buffer.prevTexture);
            if (buffer.framebuffer) gl.deleteFramebuffer(buffer.framebuffer);
            if (buffer.depthBuffer) gl.deleteRenderbuffer(buffer.depthBuffer);
            if (buffer.program) gl.deleteProgram(buffer.program);

            this.renderBuffers.delete(name);
            console.log("删除渲染缓存:", name);
        }
    }

    // 更新渲染缓存依赖
    updateBufferDependencies(name, dependencies) {
        const buffer = this.renderBuffers.get(name);
        if (buffer) {
            buffer.dependencies = dependencies;
        }
    }

    // 设置错误回调
    setErrorCallback(callback) {
        this.errorCallback = callback;
    }

    // 设置渲染回调
    setRenderCallback(callback) {
        this.renderCallback = callback;
    }

    // 清理资源
    dispose() {
        const gl = this.gl;

        // 停止渲染
        this.stop();

        // 删除程序
        if (this.program) {
            gl.deleteProgram(this.program);
        }

        // 删除缓冲
        for (const buffer of this.buffers.values()) {
            gl.deleteBuffer(buffer);
        }

        // 删除渲染缓存
        for (const name of this.renderBuffers.keys()) {
            this.deleteRenderBuffer(name);
        }

        this.buffers.clear();
        this.renderBuffers.clear();
    }
}

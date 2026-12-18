// 主应用程序
import { WebGLRenderer } from './renderer.js?v=20261219c';
import { ShaderLibrary } from './library.js?v=20261219c';
import { ProfilerPanel } from './profiler-panel.js';
import { CodeEditor } from './editor.js?v=20261217c';
import { TabManager } from './tabs.js?v=20261217c';
import { NodeView } from './nodeview.js?v=20261219b';

const DRAFT_KEY = 'shader-library-original-draft';

function emptyChannel() {
    return {
        type: 'none',
        id: null,
        previous: false,
        wrap: 'clamp',
        filter: 'linear',
        imageUrl: null,
        textureId: null,
        cubemapId: null,
        faces: null
    };
}

function channelsFromIds(ids) {
    const channels = [0, 1, 2, 3].map(() => emptyChannel());
    ids.slice(0, 4).forEach((id, index) => {
        if (!id) return;
        channels[index] = { ...emptyChannel(), type: 'buffer', id };
    });
    return channels;
}

function letterSlot(value) {
    const compact = String(value || '').toLowerCase().replace(/[\s_]/g, '');
    const match = compact.match(/^buffer([abcd])$/);
    if (!match) return -1;
    return 'abcd'.indexOf(match[1]);
}

function currentDependencies(channels, id) {
    return channels.filter((channel) => channel.type === 'buffer' && channel.id
        && !channel.previous && channel.id !== id && channel.id !== 'main').map((channel) => channel.id);
}

function inferSharedChannels(records, idOf) {
    const slots = [null, null, null, null];
    const rest = [];
    records.forEach((buffer) => {
        const id = buffer.id || idOf(buffer.name);
        if (id === 'common' || id === 'main') return;
        const named = letterSlot(buffer.name);
        const fromId = letterSlot(id);
        const index = named >= 0 ? named : fromId;
        if (index >= 0 && !slots[index]) slots[index] = id;
        else rest.push(id);
    });
    rest.forEach((id) => {
        const empty = slots.findIndex((slot) => !slot);
        if (empty >= 0) slots[empty] = id;
    });
    return channelsFromIds(slots);
}

function cloneChannels(channels) {
    return channels.map((channel) => ({
        ...channel,
        faces: channel.faces ? channel.faces.slice() : null
    }));
}

function normalizeChannels(channels) {
    if (!Array.isArray(channels)) return null;
    return [0, 1, 2, 3].map((index) => {
        const src = channels[index] || {};
        const type = src.type === 'buffer' || src.type === 'image' || src.type === 'keyboard' || src.type === 'cubemap'
            ? src.type
            : 'none';
        return {
            type,
            id: src.id || null,
            previous: type === 'buffer' && src.previous === true,
            wrap: src.wrap === 'repeat' ? 'repeat' : 'clamp',
            filter: src.filter === 'nearest' ? 'nearest' : 'linear',
            imageUrl: src.imageUrl || null,
            textureId: src.textureId || null,
            cubemapId: src.cubemapId || null,
            faces: Array.isArray(src.faces) ? src.faces.slice(0, 6) : null
        };
    });
}

function normalizeResolution(resolution) {
    if ([.25, .5, .75].includes(resolution?.scale)) return { scale: resolution.scale };
    if (!resolution || !resolution.width || !resolution.height) return null;
    const width = Math.max(1, Math.min(2048, Math.floor(Number(resolution.width))));
    const height = Math.max(1, Math.min(2048, Math.floor(Number(resolution.height))));
    if (!width || !height) return null;
    return { width, height };
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

class ShaderApp {
    constructor() {
        this.canvas = document.getElementById('glCanvas');
        this.stage = document.getElementById('canvasStage');
        this.workspace = document.getElementById('workspace');
        this.editorWrapper = document.getElementById('editorWrapper');
        this.tabsContainer = document.getElementById('tabsContainer');
        this.nodeViewContainer = document.getElementById('nodeViewContainer');
        this.nodeViewSvg = document.getElementById('nodeViewSvg');
        this.nodesWrapper = document.getElementById('nodesWrapper');
        this.canvasContainer = document.getElementById('canvasContainer');
        this.editorContainer = document.getElementById('editorContainer');
        this.resizer = document.getElementById('resizer');
        this.channelRows = document.getElementById('channelRows');
        this.channelPassName = document.getElementById('channelPassName');
        this.bufferResControls = document.getElementById('bufferResControls');
        this.bufferFormat = document.getElementById('bufferFormat');
        this.bufferResMode = document.getElementById('bufferResMode');
        this.bufferResW = document.getElementById('bufferResW');
        this.bufferResH = document.getElementById('bufferResH');
        this.errorDock = document.getElementById('errorDock');
        this.timeSlider = document.getElementById('timeSlider');
        this.timeReadout = document.getElementById('timeReadout');
        this.exportName = document.getElementById('exportName');
        this.newBufferName = document.getElementById('newBufferName');
        this.channelFile = document.getElementById('channelFile');
        this.cubemapFile = document.getElementById('cubemapFile');
        this.stepBtn = document.getElementById('stepBtn');
        this.shotBtn = document.getElementById('shotBtn');
        this.fullBtn = document.getElementById('fullBtn');

        this.fpsDisplay = document.getElementById('fpsDisplay');
        this.timeDisplay = document.getElementById('timeDisplay');
        this.frameDisplay = document.getElementById('frameDisplay');
        this.resolutionDisplay = document.getElementById('resolutionDisplay');
        this.compileStatus = document.getElementById('compileStatus');

        this.playBtn = document.getElementById('playBtn');
        this.pauseBtn = document.getElementById('pauseBtn');
        this.stopBtn = document.getElementById('stopBtn');
        this.resetBtn = document.getElementById('resetBtn');
        this.resetTimeBtn = document.getElementById('resetTimeBtn');
        this.compileBtn = document.getElementById('compileBtn');
        this.autoCompile = document.getElementById('autoCompile');
        this.toggleViewBtn = document.getElementById('toggleViewBtn');
        this.toggleCRTBtn = document.getElementById('toggleCRTBtn');
        this.toggleEditorBtn = document.getElementById('toggleEditorBtn');
        this.saveBtn = document.getElementById('saveBtn');
        this.exportBtn = document.getElementById('exportBtn');
        this.importBtn = document.getElementById('importBtn');
        this.importFile = document.getElementById('importFile');
        this.aspectRatioSelect = document.getElementById('aspectRatioSelect');
        this.renderScaleSelect = document.getElementById('renderScaleSelect');
        this.customScale = document.getElementById('customScale');
        this.autoScale = document.getElementById('autoScale');

        this.renderer = null;
        this.editor = null;
        this.tabManager = null;
        this.nodeView = null;

        this.buffers = new Map();
        this.textures = [];
        this.cubemaps = [];
        this.isNodeView = false;
        this.autoCompileEnabled = true;
        this.compileTimeout = null;
        this.currentAspectRatio = '16:9';
        this.crtEnabled = true;
        this.editorVisible = true;
        this.splitRatio = 0.5;
        this.timeScrubbing = false;
        this.pendingChannelSlot = 0;
        this.pendingProjectLayout = null;

        this.init();
    }

    async init() {
        this.renderer = new WebGLRenderer(this.canvas);
        this.renderer.stage = this.stage;
        this.renderer.setErrorCallback((error) => this.showErrorList([{ line: 0, message: error }], error));
        this.renderer.setRenderCallback((info) => this.updateInfo(info));

        this.editor = new CodeEditor(this.editorWrapper);
        this.editor.setChangeCallback((content) => this.handleCodeChange(content));
        this.editor.setCompileCallback(() => this.compileCurrentShader());

        this.tabManager = new TabManager(this.tabsContainer);
        this.tabManager.setTabChangeCallback((id) => this.handleTabChange(id));
        this.tabManager.setTabCloseCallback((id) => this.handleTabClose(id));

        this.nodeView = new NodeView(this.nodesWrapper, this.nodeViewSvg);
        this.nodeView.setNodeClickCallback((id) => this.tabManager.switchTab(id));
        this.nodeView.setNodeDoubleClickCallback((id) => {
            if (this.isNodeView) this.toggleView();
            this.tabManager.switchTab(id);
        });
        this.nodeView.setWireCallback((fromId, toId, slot) => this.connectChannel(fromId, toId, slot));

        this.buildChannelRows();
        this.setupEventListeners();
        this.setupResizer();
        this.setupWindowResize();

        await this.createDefaultBuffer();
        this.ensureCommonBuffer();
        this.loadFromStorage();
        this.loadCRTState();
        this.loadEditorState();
        this.loadLayoutPreference();
        this.applySplit();
        this.library = new ShaderLibrary(this);
        this.profilerPanel = new ProfilerPanel(this);
        this.restoreDraftBtn = document.getElementById('restoreDraftBtn');
        this.restoreDraftBtn.onclick = () => this.restoreDraft();
        try {
            if (sessionStorage.getItem(DRAFT_KEY)) {
                this.restoreDraftBtn.classList.remove('hidden');
                this.exampleBaseline = this.projectContent();
            }
        } catch {
            // The library can still be browsed with storage disabled.
        }

        setTimeout(() => {
            this.renderer.resizeCanvas();
            this.editor.refresh();
            if (this.buffers.has('main') && !this.renderer.program) {
                const result = this.compileShader('main');
                if (result.success) this.renderer.start();
            } else if (this.renderer.program) {
                this.renderer.start();
            }
        }, 50);
    }

    bufferId(name) {
        return String(name || '').toLowerCase().replace(/\s+/g, '_');
    }

    setupEventListeners() {
        this.playBtn.addEventListener('click', () => {
            this.renderer.start();
            this.updatePlayButtons();
        });
        this.pauseBtn.addEventListener('click', () => {
            if (this.renderer.isPaused) this.renderer.resume();
            else this.renderer.pause();
            this.updatePlayButtons();
        });
        this.stopBtn.addEventListener('click', () => {
            this.renderer.stop();
            this.updatePlayButtons();
            this.updateInfo({ fps: 0, time: 0, frame: 0, width: this.canvas.width, height: this.canvas.height });
        });
        this.resetBtn.addEventListener('click', () => this.resetTime());
        this.resetTimeBtn.addEventListener('click', () => this.resetTime());

        this.compileBtn.addEventListener('click', () => this.compileCurrentShader());
        this.autoCompile.addEventListener('change', (event) => {
            this.autoCompileEnabled = event.target.checked;
        });

        document.getElementById('newBufferForm').addEventListener('submit', (event) => {
            event.preventDefault();
            this.createNewBuffer();
        });
        this.toggleViewBtn.addEventListener('click', () => this.toggleView());
        this.toggleCRTBtn.addEventListener('click', () => this.toggleCRT());
        this.toggleEditorBtn.addEventListener('click', () => this.toggleEditor());

        this.saveBtn.addEventListener('click', () => this.saveToStorage());
        this.exportBtn.addEventListener('click', () => this.exportProject());
        this.importBtn.addEventListener('click', () => this.importFile.click());
        this.importFile.addEventListener('change', (event) => {
            this.importProject(event.target.files[0]);
        });

        this.aspectRatioSelect.addEventListener('change', (event) => {
            this.currentAspectRatio = event.target.value;
            this.renderer.setAspectRatio(this.currentAspectRatio);
            requestAnimationFrame(() => this.renderer.resizeCanvas());
            this.saveLayoutPreference();
        });
        const changeScale = () => {
            const custom = this.renderScaleSelect.value === 'custom';
            this.applyScale(custom ? this.customScale.value : this.renderScaleSelect.value, custom);
            this.saveLayoutPreference();
        };
        this.renderScaleSelect.addEventListener('change', changeScale);
        this.customScale.addEventListener('change', changeScale);

        this.timeSlider.addEventListener('pointerdown', () => {
            this.timeScrubbing = true;
        });
        this.timeSlider.addEventListener('input', () => {
            this.timeScrubbing = true;
            const value = parseFloat(this.timeSlider.value);
            this.renderer.setTime(value);
            this.timeReadout.textContent = value.toFixed(2);
            this.timeDisplay.textContent = value.toFixed(2);
        });
        const endScrub = () => {
            this.timeScrubbing = false;
        };
        this.timeSlider.addEventListener('change', endScrub);
        window.addEventListener('pointerup', endScrub);

        for (const option of this.bufferFormat.options) {
            option.disabled = !this.renderer.targetFormats?.has(option.value);
        }
        this.bufferFormat.addEventListener('change', () => this.commitBufferResolution());
        this.bufferResMode.addEventListener('change', () => this.commitBufferResolution());
        this.bufferResW.addEventListener('change', () => this.commitBufferResolution());
        this.bufferResH.addEventListener('change', () => this.commitBufferResolution());
        this.channelFile.addEventListener('change', (event) => {
            const file = event.target.files && event.target.files[0];
            event.target.value = '';
            if (file) this.loadChannelImage(this.pendingChannelSlot, file);
        });
        this.cubemapFile.addEventListener('change', (event) => {
            const files = Array.from(event.target.files || []);
            event.target.value = '';
            if (files.length) this.loadChannelCubemap(this.pendingChannelSlot, files);
        });
        this.stepBtn.addEventListener('click', () => this.stepFrame());
        this.shotBtn.addEventListener('click', () => this.captureFrame());
        this.fullBtn.addEventListener('click', () => this.togglePreviewFullscreen());
        this.renderer.setCaptureCallback((url) => this.downloadCapture(url));

        window.addEventListener('keydown', (event) => {
            if (event.code !== 'Space' || event.repeat) return;
            if (this.renderer.isTypingTarget(event.target)) return;
            if (event.target !== document.body) return;
            event.preventDefault();
            if (!this.renderer.isRunning) this.renderer.start();
            else if (this.renderer.isPaused) this.renderer.resume();
            else this.renderer.pause();
            this.updatePlayButtons();
        });
    }

    buildChannelRows() {
        this.channelRows.innerHTML = '';
        for (let slot = 0; slot < 4; slot++) {
            const row = document.createElement('div');
            row.className = 'channel-row';
            row.dataset.slot = String(slot);
            row.innerHTML = `
                <span class="retro-label">CH${slot}</span>
                <select class="retro-select channel-type" data-slot="${slot}">
                    <option value="none">NONE</option>
                    <option value="buffer">BUFFER</option>
                    <option value="image">IMAGE</option>
                    <option value="cubemap">CUBE</option>
                    <option value="keyboard">KEY</option>
                </select>
                <select class="retro-select channel-buffer" data-slot="${slot}"></select>
                <select class="retro-select channel-frame" aria-label="CH${slot} 采样帧" title="NOW：当前帧；PREV：上一帧。自身和 Main 只能读取上一帧。">
                    <option value="now">NOW</option>
                    <option value="prev">PREV</option>
                </select>
                <select class="retro-select channel-texture" data-slot="${slot}"></select>
                <button type="button" class="retro-btn retro-btn-gray channel-file-btn" data-slot="${slot}">FILE</button>
                <select class="retro-select channel-wrap" data-slot="${slot}">
                    <option value="clamp">CLAMP</option>
                    <option value="repeat">REPEAT</option>
                </select>
                <select class="retro-select channel-filter" data-slot="${slot}">
                    <option value="linear">LINEAR</option>
                    <option value="nearest">NEAR</option>
                </select>
            `;
            row.querySelector('.channel-type').addEventListener('change', () => this.commitChannels());
            row.querySelector('.channel-buffer').addEventListener('change', () => this.commitChannels());
            row.querySelector('.channel-frame').addEventListener('change', () => this.commitChannels());
            row.querySelector('.channel-wrap').addEventListener('change', () => this.commitChannels());
            row.querySelector('.channel-filter').addEventListener('change', () => this.commitChannels());
            row.querySelector('.channel-texture').addEventListener('change', () => this.commitChannels());
            row.querySelector('.channel-file-btn').addEventListener('click', () => {
                this.pendingChannelSlot = slot;
                const type = row.querySelector('.channel-type').value;
                if (type === 'cubemap') this.cubemapFile.click();
                else this.channelFile.click();
            });
            this.channelRows.appendChild(row);
        }
    }

    setupResizer() {
        let isResizing = false;
        let resizeFrame = null;

        this.resizer.addEventListener('mousedown', (event) => {
            if (!this.editorVisible) return;
            isResizing = true;
            document.body.style.cursor = 'col-resize';
            event.preventDefault();
        });

        window.addEventListener('mousemove', (event) => {
            if (!isResizing) return;
            if (resizeFrame) cancelAnimationFrame(resizeFrame);
            resizeFrame = requestAnimationFrame(() => {
                const rect = this.workspace.getBoundingClientRect();
                if (rect.width <= 0) return;
                this.splitRatio = clamp((event.clientX - rect.left) / rect.width, 0.2, 0.8);
                this.applySplit();
            });
        });

        window.addEventListener('mouseup', () => {
            if (!isResizing) return;
            isResizing = false;
            document.body.style.cursor = '';
            if (resizeFrame) cancelAnimationFrame(resizeFrame);
            this.saveLayoutPreference();
            this.renderer.resizeCanvas();
            this.editor.refresh();
        });
    }

    setupWindowResize() {
        let resizeTimeout = null;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(() => {
                this.renderer.resizeCanvas();
                this.editor.refresh();
            }, 50);
        });

        if (typeof ResizeObserver !== 'undefined') {
            let frame = null;
            this.canvasResizeObserver = new ResizeObserver(() => {
                if (frame) cancelAnimationFrame(frame);
                frame = requestAnimationFrame(() => this.renderer.resizeCanvas());
            });
            this.canvasResizeObserver.observe(this.stage);
        }
    }

    applySplit() {
        if (!this.editorVisible) {
            this.workspace.style.gridTemplateColumns = 'minmax(0, 1fr) 0px 0px';
            this.editorContainer.style.display = 'none';
            this.resizer.style.display = 'none';
        } else {
            const left = this.splitRatio;
            const right = 1 - left;
            this.workspace.style.gridTemplateColumns = `minmax(0, ${left}fr) 8px minmax(0, ${right}fr)`;
            this.editorContainer.style.display = '';
            this.resizer.style.display = '';
        }
        this.toggleEditorBtn.querySelector('span:last-child').textContent = this.editorVisible ? 'EDITOR' : 'SHOW';
    }

    async createDefaultBuffer() {
        try {
            const response = await fetch('./defalut.shader');
            if (!response.ok) throw new Error(response.statusText);
            this.createBuffer('Main', await response.text(), [], { activate: true });
        } catch (error) {
            console.error('加载默认着色器失败:', error);
            const fallbackShader = `void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 color = vec3(
        0.5 + 0.5 * sin(uv.x * 3.14159 + iTime),
        0.5 + 0.5 * sin(uv.y * 3.14159 + iTime + 2.0),
        0.5 + 0.5 * sin((uv.x + uv.y) * 3.14159 + iTime + 4.0)
    );
    fragColor = vec4(color, 1.0);
}`;
            this.createBuffer('Main', fallbackShader, [], { activate: true });
        }
    }

    ensureCommonBuffer() {
        if (this.buffers.has('common')) return;
        this.createBuffer('common', `// 公共函数写在这里，会自动注入到所有 Buffer（含 main）中。
// 版本声明写在具体 Buffer 顶部，这里的版本行会被去掉。
`, [], {
            isCommon: true,
            activate: false
        });
    }

    getCommonCode(common) {
        if (!common || !common.code) return '';
        return common.code
            .replace(/^\s*#version[^\n]*\n?/i, '')
            .replace(/#version\b/gi, 'version')
            .trim();
    }

    buildPrelude(body, hasPrecision) {
        const usesMainImage = /\bmainImage\s*\(/.test(body);
        const hasMain = /\bvoid\s+main\s*\(/.test(body);
        if (!usesMainImage || hasMain) return '';

        const lines = [];
        if (!hasPrecision) {
            lines.push('precision highp float;');
        }
        const declarations = [
            ['iResolution', 'uniform vec3 iResolution;'],
            ['iTimeDelta', 'uniform float iTimeDelta;'],
            ['iTime', 'uniform float iTime;'],
            ['iFrameRate', 'uniform float iFrameRate;'],
            ['iFrame', 'uniform int iFrame;'],
            ['iChannelTime', 'uniform float iChannelTime[4];'],
            ['iChannelResolution', 'uniform vec3 iChannelResolution[4];'],
            ['iMouse', 'uniform vec4 iMouse;'],
            ['iDate', 'uniform vec4 iDate;'],
            ['iSampleRate', 'uniform float iSampleRate;']
        ];
        declarations.forEach(([name, declaration]) => {
            const pattern = new RegExp(`\\buniform\\b[^;]*\\b${name}\\b`);
            if (!pattern.test(body)) lines.push(declaration);
        });
        for (let index = 0; index < 4; index++) {
            const name = `iChannel${index}`;
            const declared = new RegExp(`\\buniform\\b[^;]*\\b${name}\\b`);
            if (declared.test(body)) continue;
            const cube = new RegExp(`\\bsamplerCube\\s+${name}\\b`).test(body);
            lines.push(cube ? `uniform samplerCube ${name};` : `uniform sampler2D ${name};`);
        }
        lines.push('void mainImage(out vec4 fragColor, in vec2 fragCoord);');
        lines.push('void main() {');
        lines.push('    vec4 color = vec4(0.0);');
        lines.push('    mainImage(color, gl_FragCoord.xy);');
        lines.push('    gl_FragColor = color;');
        lines.push('}');
        return lines.join('\n');
    }

    applyWebGL2Lines(lines, userStart) {
        const hasVersion = /^\s*#version\b/.test(lines[0] || '');
        const hasPrecision = lines.some((line) => /^\s*precision\s+\w+\s+float\s*;/.test(line));
        if (!hasVersion) {
            if (!hasPrecision) {
                lines.unshift('precision highp float;');
                userStart += 1;
            }
            lines.unshift('#version 300 es');
            userStart += 1;
        } else if (!hasPrecision) {
            lines.splice(1, 0, 'precision highp float;');
            userStart += 1;
        }

        lines = lines.map((line) => line
            .replace(/texture2D\s*\(/g, 'texture(')
            .replace(/\bvarying\b/g, 'in'));

        if (lines.some((line) => line.includes('gl_FragColor'))) {
            lines = lines.map((line) => line.replace(/gl_FragColor/g, 'shaderOutput'));
            let insertAt = /^\s*#version\b/.test(lines[0] || '') ? 1 : 0;
            if (/^\s*precision\s+\w+\s+float\s*;/.test(lines[insertAt] || '')) {
                insertAt += 1;
            }
            lines.splice(insertAt, 0, 'out vec4 shaderOutput;');
            if (insertAt < userStart) userStart += 1;
        }
        return { lines, userStart };
    }

    buildShaderSource(buffer, common = this.buffers.get('common'), webGL2 = this.renderer.isWebGL2) {
        const original = buffer.code || '';
        const hasPrecision = /precision\s+\w+\s+float\s*;/.test(original);
        const userLines = original.split('\n');
        const headerLines = [];
        let userStartEditor = 1;
        if (/^\s*#version\b/.test(userLines[0] || '')) {
            headerLines.push(userLines.shift());
            userStartEditor += 1;
        }
        if (/^\s*precision\s+\w+\s+float\s*;/.test(userLines[0] || '')) {
            headerLines.push(userLines.shift());
            userStartEditor += 1;
        }

        const commonCode = buffer.isCommon ? '' : this.getCommonCode(common);
        const declaredIn = userLines.join('\n') + '\n' + commonCode;
        const prelude = buffer.isCommon
            ? ''
            : this.buildPrelude(declaredIn, hasPrecision || /precision\s+\w+\s+float\s*;/.test(commonCode));
        if (prelude) {
            headerLines.push(...prelude.split('\n'), '');
        }
        if (commonCode) {
            headerLines.push(...commonCode.split('\n'), '');
        }

        let lines = headerLines.concat(userLines);
        let userStartCompiled = headerLines.length + 1;
        if (webGL2) {
            const adjusted = this.applyWebGL2Lines(lines, userStartCompiled);
            lines = adjusted.lines;
            userStartCompiled = adjusted.userStart;
        }
        return {
            source: lines.join('\n'),
            userStartCompiled,
            userStartEditor
        };
    }

    createBuffer(name, code, dependencies = [], options = {}) {
        const id = this.bufferId(name);
        const isCommon = options.isCommon || id === 'common';
        if (this.buffers.has(id)) return null;

        const explicit = normalizeChannels(options.channels);
        const channels = explicit || (
            dependencies.length > 0
                ? channelsFromIds(dependencies)
                : [0, 1, 2, 3].map(() => emptyChannel())
        );
        const resolution = isCommon || id === 'main' ? null : normalizeResolution(options.resolution);
        const depIds = currentDependencies(channels, id);
        const format = options.format || 'rgba8';
        if (!isCommon && id !== 'main') {
            const [width, height] = this.renderer.resolveSize(resolution);
            if (!this.renderer.createRenderBuffer(id, width, height, format)) {
                throw new Error(`${name} 无法分配 ${format.toUpperCase()} 缓存`);
            }
        }
        const buffer = {
            id,
            name,
            code: code || '',
            dependencies: depIds,
            channels,
            resolution,
            format,
            isCommon
        };
        this.buffers.set(id, buffer);
        if (!isCommon) {
            this.nodeView.createNode(id, name, depIds, null, channels);
            this.renderer.setPassConfig(id, channels, resolution);
            this.preloadChannelImages(buffer);
        }
        this.tabManager.createTab(id, name, code || '');
        if (options.activate !== false) {
            this.tabManager.switchTab(id);
        }
        return buffer;
    }

    createNewBuffer() {
        const typed = this.newBufferName.value.trim();
        const name = typed || ('Buffer' + (this.buffers.size + 1));
        const id = this.bufferId(name);
        if (!name || this.buffers.has(id)) {
            this.showCompileStatus('名称已存在', 'error');
            return;
        }
        const defaultCode = `void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 color = 0.5 + 0.5 * cos(iTime + uv.xyx + vec3(0.0, 2.0, 4.0));
    fragColor = vec4(color, 1.0);
}`;
        try {
            this.createBuffer(name, defaultCode, [], { activate: true });
        } catch (error) {
            this.showCompileStatus(error.message, 'error');
            return;
        }
        this.newBufferName.value = '';
        this.compileShader(id);
    }

    handleTabChange(id) {
        const buffer = this.buffers.get(id);
        if (!buffer) return;
        this.syncEditorMode();
        this.editor.setValueSilently(buffer.code || '');
        this.nodeView.selectNode(id);
        this.renderChannelPanel(buffer);
        if (this.editorVisible && !this.isNodeView) this.editor.refresh();
    }

    handleTabClose(id) {
        if (id === 'common') {
            this.showCompileStatus('COMMON 固定', 'error');
            return false;
        }
        const buffer = this.buffers.get(id);
        if (!buffer) return true;
        this.renderer.compiler?.cancel(id);
        this.buffers.delete(id);
        this.nodeView.deleteNode(id);
        if (id !== 'main') this.renderer.deleteRenderBuffer(id);
        if (id === 'main' && this.renderer.program) {
            this.renderer.gl.deleteProgram(this.renderer.program);
            this.renderer.program = null;
            this.renderer.passConfigs.delete('main');
            this.renderer.invalidate();
        }
        if (this.buffers.size === 0) {
            this.editor.clear();
            this.editorVisible = false;
            this.applySplit();
        }
        return true;
    }

    handleCodeChange(content) {
        const activeTab = this.tabManager.getActiveTab();
        if (!activeTab) return;
        const buffer = this.buffers.get(activeTab.id);
        if (!buffer) return;
        if (buffer.isCommon) this.renderer.compiler?.cancelAll();
        else this.renderer.compiler?.cancel(buffer.id);
        buffer.code = content;
        this.tabManager.updateTabContent(activeTab.id, content);
        this.tabManager.setTabModified(activeTab.id, true);
        if (this.autoCompileEnabled) {
            clearTimeout(this.compileTimeout);
            this.compileTimeout = setTimeout(() => this.compileInteractive(buffer), 500);
        }
    }

    compileCurrentShader() {
        clearTimeout(this.compileTimeout);
        const activeTab = this.tabManager.getActiveTab();
        if (activeTab) this.compileInteractive(this.buffers.get(activeTab.id));
    }

    async compileInteractive(buffer) {
        if (!buffer || this.buffers.get(buffer.id) !== buffer) return;
        const passes = buffer.isCommon ? [...this.buffers.values()].filter(pass => !pass.isCommon) : [buffer];
        this.showCompileStatus('COMPILING', 'success');
        const results = await Promise.all(passes.map(async pass => {
            const built = this.buildShaderSource(pass);
            const result = await this.renderer.setShader(built.source, pass.id, true);
            return { pass, result, built };
        }));
        if (results.some(({ result, pass }) => result.cancelled || this.buffers.get(pass.id) !== pass)) return;
        const failed = results.find(({ result }) => !result.success);
        if (failed) return this.reportCompilation(failed.pass.id, failed.result, failed.built);
        this.tabManager.setTabModified(buffer.id, false);
        this.hideErrors();
        this.showCompileStatus(buffer.isCommon ? 'COMMON OK' : 'OK', 'success');
    }

    compileShader(bufferId) {
        const buffer = this.buffers.get(bufferId);
        if (!buffer || buffer.isCommon) return { success: false, error: '不是可渲染的缓存' };
        const built = this.buildShaderSource(buffer);
        const result = this.renderer.setShader(built.source, bufferId);
        return this.reportCompilation(bufferId, result, built);
    }

    reportCompilation(bufferId, result, built) {
        if (result.success) {
            this.hideErrors();
            this.showCompileStatus('OK', 'success');
            this.tabManager.setTabModified(bufferId, false);
        } else {
            this.showCompileStatus('ERROR', 'error');
            const mapped = this.mapShaderErrors(result.error, built);
            if (this.tabManager.activeTab === bufferId) {
                this.editor.showErrorLines(mapped);
            }
            this.showErrorList(mapped, result.error);
        }
        return result;
    }

    mapShaderErrors(message, built) {
        const raw = this.editor.parseShaderError(message || '');
        if (raw.length === 0) {
            return [{ line: 0, message: message || '编译失败' }];
        }
        const maxLine = this.editor.lineCount();
        return raw.map((error) => {
            const editorLine = error.line - built.userStartCompiled + built.userStartEditor;
            if (editorLine >= built.userStartEditor && editorLine <= maxLine) {
                return { line: editorLine, message: error.message };
            }
            return { line: 0, message: '注入代码 ' + error.message };
        });
    }

    showCompileStatus(message, type) {
        if (!this.compileStatus) return;
        const statusDiv = this.compileStatus.querySelector('div');
        if (!statusDiv) return;
        statusDiv.textContent = message;
        statusDiv.className = type === 'success' ? 'success' : 'error';
        this.compileStatus.classList.remove('hidden');
    }

    showErrorList(errors, fallback) {
        if (!this.errorDock) return;
        const items = errors && errors.length ? errors : [{ line: 0, message: fallback || '编译失败' }];
        this.errorDock.classList.remove('hidden');
        this.errorDock.innerHTML = '';
        items.forEach((error) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'error-jump';
            button.textContent = error.line > 0 ? `L${error.line}  ${error.message}` : error.message;
            button.addEventListener('click', () => {
                if (error.line > 0) {
                    this.editor.setCursor(error.line - 1, 0);
                    this.editor.focus();
                }
            });
            this.errorDock.appendChild(button);
        });
    }

    hideErrors() {
        if (this.editor) this.editor.clearErrorLines();
        if (!this.errorDock) return;
        this.errorDock.classList.add('hidden');
        this.errorDock.innerHTML = '';
    }

    updateInfo(info) {
        if (this.renderer.adaptive.target) {
            this.autoScale.textContent = `${Math.round(this.renderer.adaptive.scale * 100)}%`;
        }
        const active = this.activeBuffer();
        if (active && !active.isCommon && active.id !== 'main' && !active.resolution?.width) {
            const target = this.renderer.renderBuffers.get(active.id);
            if (target && this.bufferResW.valueAsNumber !== target.width) this.bufferResW.value = target.width;
            if (target && this.bufferResH.valueAsNumber !== target.height) this.bufferResH.value = target.height;
        }
        this.fpsDisplay.textContent = Math.round(info.fps || 0);
        this.timeDisplay.textContent = (info.time || 0).toFixed(2);
        this.frameDisplay.textContent = info.frame || 0;
        this.resolutionDisplay.textContent = (info.width || 0) + 'x' + (info.height || 0);
        if (!this.timeScrubbing) {
            const time = info.time || 0;
            if (time > parseFloat(this.timeSlider.max)) {
                this.timeSlider.max = String(Math.ceil(time + 10));
            }
            this.timeSlider.value = String(time);
            this.timeReadout.textContent = time.toFixed(2);
        }
    }

    updatePlayButtons() {
        const label = this.pauseBtn.querySelector('span:last-child');
        if (this.renderer.isRunning && this.renderer.isPaused) label.textContent = 'RESUME';
        else label.textContent = 'PAUSE';
    }

    resetTime() {
        this.renderer.resetTime();
        this.timeSlider.value = '0';
        this.timeReadout.textContent = '0.00';
        this.timeDisplay.textContent = '0.00';
        this.frameDisplay.textContent = '0';
    }

    syncEditorMode() {
        if (this.isNodeView) {
            this.editorWrapper.classList.add('hidden');
            this.nodeViewContainer.classList.remove('hidden');
        } else {
            this.editorWrapper.classList.remove('hidden');
            this.nodeViewContainer.classList.add('hidden');
        }
    }

    toggleView() {
        if (!this.editorVisible) {
            this.editorVisible = true;
            this.applySplit();
            this.restoreClosedTabs();
        }
        this.isNodeView = !this.isNodeView;
        this.syncEditorMode();
        this.toggleViewBtn.querySelector('span:last-child').textContent = this.isNodeView ? 'CODE' : 'NODE';
        if (this.isNodeView) this.nodeView.relayout();
        else this.editor.refresh();
        requestAnimationFrame(() => this.renderer.resizeCanvas());
    }

    restoreClosedTabs() {
        try {
            const closedTabs = localStorage.getItem('shader-renderer-closed-tabs');
            if (!closedTabs || this.buffers.size > 0) return;
            const buffers = JSON.parse(closedTabs);
            this.loadProjectBuffers(buffers);
            localStorage.removeItem('shader-renderer-closed-tabs');
        } catch (error) {
            console.error('恢复关闭的标签页失败:', error);
        }
    }

    toggleCRT() {
        this.crtEnabled = !this.crtEnabled;
        this.canvasContainer.classList.toggle('crt-disabled', !this.crtEnabled);
        this.toggleCRTBtn.querySelector('span:last-child').textContent = this.crtEnabled ? 'CRT ON' : 'CRT OFF';
        localStorage.setItem('shader-renderer-crt-enabled', String(this.crtEnabled));
    }

    toggleEditor() {
        this.editorVisible = !this.editorVisible;
        this.applySplit();
        localStorage.setItem('shader-renderer-editor-visible', String(this.editorVisible));
        requestAnimationFrame(() => {
            this.renderer.resizeCanvas();
            if (this.editorVisible) this.editor.refresh();
        });
    }

    renderChannelPanel(buffer) {
        this.channelPassName.textContent = buffer.name.toUpperCase();
        const editable = !buffer.isCommon;
        this.channelRows.hidden = !editable;
        this.bufferResControls.hidden = !editable || buffer.id === 'main';
        if (!editable) {
            this.channelPassName.textContent = 'COMMON 注入到每个 PASS';
            return;
        }

        if (buffer.id !== 'main') {
            const custom = !!buffer.resolution?.width;
            this.bufferFormat.value = buffer.format;
            this.bufferResMode.value = custom ? 'custom' : String(buffer.resolution?.scale || 'follow');
            const [width, height] = this.renderer.resolveSize(buffer.resolution);
            this.bufferResW.value = width;
            this.bufferResH.value = height;
            this.bufferResW.disabled = !custom;
            this.bufferResH.disabled = !custom;
        }

        const options = [];
        this.buffers.forEach((item) => {
            if (!item.isCommon) options.push(item);
        });
        this.channelRows.querySelectorAll('.channel-row').forEach((row) => {
            const slot = Number(row.dataset.slot);
            const channel = buffer.channels[slot] || emptyChannel();
            const typeSelect = row.querySelector('.channel-type');
            const bufferSelect = row.querySelector('.channel-buffer');
            const textureSelect = row.querySelector('.channel-texture');
            const fileButton = row.querySelector('.channel-file-btn');
            typeSelect.value = channel.type;
            bufferSelect.innerHTML = '';
            options.forEach((item) => {
                const option = document.createElement('option');
                option.value = item.id;
                option.textContent = item.name;
                bufferSelect.appendChild(option);
            });
            if (channel.id && channel.type === 'buffer' && !options.some((item) => item.id === channel.id)) {
                const option = document.createElement('option');
                option.value = channel.id;
                option.textContent = channel.id;
                bufferSelect.appendChild(option);
            }
            if (channel.type === 'buffer' && channel.id) bufferSelect.value = channel.id;
            textureSelect.innerHTML = '';
            this.textures.forEach((texture) => {
                const option = document.createElement('option');
                option.value = texture.id;
                option.textContent = texture.name;
                textureSelect.appendChild(option);
            });
            if (channel.textureId) textureSelect.value = channel.textureId;
            bufferSelect.hidden = channel.type !== 'buffer';
            const frame = row.querySelector('.channel-frame');
            frame.hidden = bufferSelect.hidden;
            frame.disabled = channel.id === buffer.id || channel.id === 'main';
            frame.value = frame.disabled || channel.previous ? 'prev' : 'now';
            textureSelect.hidden = channel.type !== 'image';
            fileButton.hidden = channel.type !== 'image' && channel.type !== 'cubemap';
            if (channel.type === 'cubemap') {
                const count = channel.faces && channel.faces.length === 6 ? 6 : 0;
                fileButton.textContent = count === 6 ? 'CUBE' : '6 IMG';
            } else {
                fileButton.textContent = this.channelImageUrl(channel) ? 'IMG' : 'FILE';
            }
            row.querySelector('.channel-wrap').value = channel.wrap;
            row.querySelector('.channel-filter').value = channel.filter;
        });
    }

    activeBuffer() {
        const active = this.tabManager.getActiveTab();
        return active ? this.buffers.get(active.id) : null;
    }

    commitChannels() {
        const buffer = this.activeBuffer();
        if (!buffer || buffer.isCommon) return;
        this.channelRows.querySelectorAll('.channel-row').forEach((row) => {
            const slot = Number(row.dataset.slot);
            const previous = buffer.channels[slot] || emptyChannel();
            const type = row.querySelector('.channel-type').value;
            const frame = row.querySelector('.channel-frame');
            const id = type === 'buffer' ? row.querySelector('.channel-buffer').value : previous.id;
            const textureId = type === 'image' ? (row.querySelector('.channel-texture').value || previous.textureId) : previous.textureId;
            buffer.channels[slot] = {
                type,
                id,
                previous: type === 'buffer' && (id === buffer.id || id === 'main'
                    || (id === previous.id && frame.value === 'prev')),
                wrap: row.querySelector('.channel-wrap').value === 'repeat' ? 'repeat' : 'clamp',
                filter: row.querySelector('.channel-filter').value === 'nearest' ? 'nearest' : 'linear',
                imageUrl: previous.imageUrl,
                textureId,
                cubemapId: previous.cubemapId,
                faces: previous.faces
            };
        });
        this.applyPassConfig(buffer);
        this.renderChannelPanel(buffer);
    }

    commitBufferResolution() {
        const buffer = this.activeBuffer();
        if (!buffer || buffer.isCommon || buffer.id === 'main') return;
        const format = this.bufferFormat.value;
        const mode = this.bufferResMode.value;
        const resolution = mode === 'custom'
            ? normalizeResolution({ width: this.bufferResW.value, height: this.bufferResH.value }) || { width: 512, height: 512 }
            : normalizeResolution({ scale: Number(mode) });
        const [width, height] = this.renderer.resolveSize(resolution);
        if (this.renderer.createRenderBuffer(buffer.id, width, height, format)) {
            buffer.format = format;
            buffer.resolution = resolution;
            this.renderer.setPassConfig(buffer.id, buffer.channels, resolution);
            this.resetTime();
        } else {
            this.showCompileStatus('缓存分配失败', 'error');
        }
        this.renderChannelPanel(buffer);
    }

    loadChannelImage(slot, file) {
        const buffer = this.activeBuffer();
        if (!buffer || buffer.isCommon) return;
        const reader = new FileReader();
        reader.onload = () => {
            const texture = {
                id: 'tex_' + Date.now().toString(36),
                name: file.name.replace(/\.[^.]+$/, '') || 'image',
                imageUrl: reader.result
            };
            this.textures.push(texture);
            const channel = buffer.channels[slot] || emptyChannel();
            channel.type = 'image';
            channel.textureId = texture.id;
            channel.imageUrl = texture.imageUrl;
            buffer.channels[slot] = channel;
            this.renderer.ensureImage(texture.imageUrl).catch((error) => {
                this.showCompileStatus('图片失败', 'error');
                console.error(error);
            });
            this.applyPassConfig(buffer);
            this.renderChannelPanel(buffer);
        };
        reader.readAsDataURL(file);
    }

    loadChannelCubemap(slot, files) {
        const buffer = this.activeBuffer();
        if (!buffer || buffer.isCommon) return;
        const selected = files.slice(0, 6);
        if (selected.length < 6) {
            this.showCompileStatus('需要 6 张面', 'error');
            return;
        }
        Promise.all(selected.map((file) => new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        }))).then((faces) => {
            const cube = {
                id: 'cube_' + Date.now().toString(36),
                name: 'cubemap',
                faces
            };
            this.cubemaps.push(cube);
            const channel = buffer.channels[slot] || emptyChannel();
            channel.type = 'cubemap';
            channel.cubemapId = cube.id;
            channel.faces = faces;
            buffer.channels[slot] = channel;
            return this.renderer.ensureCubemap(cube.id, faces);
        }).then(() => {
            this.applyPassConfig(buffer);
            this.renderChannelPanel(buffer);
        }).catch((error) => {
            this.showCompileStatus('立方体失败', 'error');
            console.error(error);
        });
    }

    connectChannel(fromId, toId, slot) {
        const buffer = this.buffers.get(toId);
        if (!buffer || buffer.isCommon || !buffer.channels || slot < 0 || slot > 3) return;
        const previous = buffer.channels[slot] || emptyChannel();
        buffer.channels[slot] = {
            ...previous,
            type: 'buffer',
            previous: previous.id === fromId && previous.previous,
            id: fromId
        };
        this.applyPassConfig(buffer);
        if (this.activeBuffer() && this.activeBuffer().id === toId) {
            this.renderChannelPanel(buffer);
        }
    }

    stepFrame() {
        if (!this.renderer.isPaused) {
            this.showCompileStatus('先暂停', 'error');
            return;
        }
        this.renderer.stepFrame();
    }

    captureFrame() {
        const scale = document.getElementById('shotScale').value;
        this.renderer.requestCapture(scale === 'view' ? null : Number(scale));
    }

    downloadCapture(url) {
        const link = document.createElement('a');
        link.href = url;
        link.download = (this.exportName.value || 'shader-frame').replace(/\.json$/, '') + '.png';
        link.click();
        this.showCompileStatus('SHOT', 'success');
    }

    togglePreviewFullscreen() {
        this.previewFullscreen = !this.previewFullscreen;
        document.body.classList.toggle('preview-fullscreen', this.previewFullscreen);
        this.fullBtn.textContent = this.previewFullscreen ? 'EXIT' : 'FULL';
        requestAnimationFrame(() => this.renderer.resizeCanvas());
    }

    applyPassConfig(buffer) {
        buffer.channels.forEach((channel) => {
            if (channel.type === 'image') {
                const url = this.channelImageUrl(channel);
                if (url) channel.imageUrl = url;
            }
        });
        const depIds = currentDependencies(buffer.channels, buffer.id);
        buffer.dependencies = depIds;
        if (buffer.isCommon) return;
        const resolution = buffer.id === 'main' ? null : buffer.resolution;
        this.renderer.setPassConfig(buffer.id, buffer.channels, resolution);
        this.nodeView.updateNode(buffer.id, buffer.name, depIds, buffer.channels);
        this.preloadChannelImages(buffer);
    }

    channelImageUrl(channel) {
        if (channel.textureId) {
            const texture = this.textures.find((item) => item.id === channel.textureId);
            if (texture && texture.imageUrl) return texture.imageUrl;
        }
        return channel.imageUrl || null;
    }

    preloadChannelImages(buffer) {
        buffer.channels.forEach((channel) => {
            if (channel.type === 'image') {
                const url = this.channelImageUrl(channel);
                if (url) this.renderer.ensureImage(url).catch((error) => console.error(error));
            }
            if (channel.type === 'cubemap' && channel.cubemapId) {
                const cube = this.cubemaps.find((item) => item.id === channel.cubemapId);
                const faces = cube ? cube.faces : channel.faces;
                if (faces && faces.length === 6) {
                    this.renderer.ensureCubemap(channel.cubemapId, faces).catch((error) => console.error(error));
                }
            }
        });
    }

    preloadAllImages() {
        this.buffers.forEach((buffer) => this.preloadChannelImages(buffer));
    }

    projectData() {
        return {
            version: '1.4',
            buffers: Array.from(this.buffers.values()),
            textures: this.textures,
            cubemaps: this.cubemaps,
            layout: this.layoutData()
        };
    }

    layoutData() {
        return {
            splitRatio: this.splitRatio,
            aspectRatio: this.currentAspectRatio,
            renderScale: this.renderer.renderScale
        };
    }

    projectContent() {
        const { buffers, textures, cubemaps } = this.projectData();
        return JSON.stringify({ buffers, textures, cubemaps });
    }

    canLeaveExample() {
        return !this.exampleBaseline || this.exampleBaseline === this.projectContent()
            || confirm('当前副本有改动，继续会丢弃这些改动。需要保留时请先导出。确定继续？');
    }

    workspaceSnapshot() {
        return {
            project: this.projectData(),
            active: this.tabManager.activeTab,
            name: this.exportName.value,
            editorVisible: this.editorVisible,
            nodeView: this.isNodeView,
            fullscreen: !!this.previewFullscreen,
            running: this.renderer.isRunning,
            paused: this.renderer.isPaused,
            time: this.renderer.currentTime
        };
    }

    applySnapshot(snapshot) {
        const { project } = snapshot;
        this.applyLayout(project.layout);
        this.editorVisible = snapshot.editorVisible;
        this.applySplit();
        if (this.isNodeView !== snapshot.nodeView) {
            this.isNodeView = snapshot.nodeView;
            this.syncEditorMode();
            this.toggleViewBtn.querySelector('span:last-child').textContent = this.isNodeView ? 'CODE' : 'NODE';
        }
        if (!!this.previewFullscreen !== snapshot.fullscreen) this.togglePreviewFullscreen();
        this.exportName.value = snapshot.name;
        // A broken shader is still a valid draft. Restore the text even if it won't compile.
        this.loadProjectBuffers(project.buffers, project.textures, project.cubemaps);
        if (snapshot.active) this.tabManager.switchTab(snapshot.active);
        if (this.isNodeView) this.nodeView.relayout();
        this.resetTime();
        if (snapshot.running) {
            this.renderer.start();
            this.renderer.setTime(snapshot.time);
            if (snapshot.paused) this.renderer.pause();
        } else {
            this.renderer.stop();
        }
        this.updatePlayButtons();
    }

    loadExample(project, title) {
        if (!this.canLeaveExample()) return false;
        const previous = this.workspaceSnapshot();
        const first = !this.exampleBaseline;
        if (first) {
            try {
                // A tab-local backup survives reloads and never overwrites SAVE.
                sessionStorage.setItem(DRAFT_KEY, JSON.stringify(previous));
            } catch {
                throw new Error('无法备份原草稿，请先导出项目并释放浏览器存储空间。');
            }
        }
        this.restoreDraftBtn.classList.remove('hidden');
        try {
            const compiled = this.loadProjectBuffers(project.buffers, project.textures, project.cubemaps);
            if (!compiled || !this.renderer.program) throw new Error('主画布编译失败');
            if (!this.renderer.getPlan()) throw new Error('主画布显存不足，请降低渲染倍率');
            this.exportName.value = title;
            this.editorVisible = true;
            this.applySplit();
            if (this.isNodeView) this.toggleView();
            if (this.previewFullscreen) this.togglePreviewFullscreen();
            this.editor.refresh();
            this.renderer.resizeCanvas();
            this.resetTime();
            this.renderer.start();
            this.updatePlayButtons();
            this.exampleBaseline = this.projectContent();
            return true;
        } catch (error) {
            this.applySnapshot(previous);
            if (first) this.clearDraft();
            throw error;
        }
    }

    clearDraft() {
        sessionStorage.removeItem(DRAFT_KEY);
        this.exampleBaseline = null;
        this.restoreDraftBtn.classList.add('hidden');
    }

    restoreDraft() {
        if (!this.canLeaveExample()) return;
        try {
            const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
            if (!draft?.project?.buffers) throw new Error('找不到原草稿');
            this.applySnapshot(draft);
            this.clearDraft();
        } catch (error) {
            this.showCompileStatus('草稿恢复失败', 'error');
            console.error(error);
        }
    }

    saveToStorage() {
        try {
            localStorage.setItem('shader-renderer-project', JSON.stringify(this.projectData()));
            if (this.exampleBaseline) this.exampleBaseline = this.projectContent();
            this.saveLayoutPreference();
            this.showCompileStatus('SAVED', 'success');
        } catch (error) {
            this.showCompileStatus('SAVE FAIL', 'error');
            console.error(error);
        }
    }

    loadFromStorage() {
        try {
            const data = localStorage.getItem('shader-renderer-project');
            if (!data) return;
            const project = JSON.parse(data);
            if (project.buffers && project.buffers.length > 0) {
                this.loadProjectBuffers(project.buffers, project.textures, project.cubemaps);
            }
            this.pendingProjectLayout = project.layout || null;
        } catch (error) {
            console.error('从LocalStorage加载失败:', error);
        }
    }

    projectPasses(records, renderer = this.renderer) {
        const shared = inferSharedChannels(records, (name) => this.bufferId(name));
        return records.map((record) => {
            const id = record.id || this.bufferId(record.name);
            const format = record.format || 'rgba8';
            if (!renderer.targetFormats.has(format)) {
                throw new Error(`${record.name}：当前设备不支持 ${format} 渲染缓存`);
            }
            const channels = normalizeChannels(record.channels) || (record.dependencies?.length
                ? channelsFromIds(record.dependencies)
                : cloneChannels(shared));
            return {
                ...record, id, channels, format,
                resolution: normalizeResolution(record.resolution),
                isCommon: record.isCommon || id === 'common'
            };
        });
    }

    prepareExample(project, renderer) {
        if (!Array.isArray(project?.buffers)) throw new Error('示例文件缺少渲染步骤');
        const passes = this.projectPasses(project.buffers, renderer);
        const ids = new Set(passes.map((pass) => pass.id));
        if (!ids.has('main') || ids.size !== passes.length || passes.some((pass) =>
            !pass.id || pass.id !== this.bufferId(pass.name) || typeof pass.code !== 'string'
            || pass.isCommon !== (pass.id === 'common')
            || pass.channels.some((channel) => channel.type !== 'none' &&
                (channel.type !== 'buffer' || !ids.has(channel.id) || channel.id === 'common'))
        )) throw new Error('示例的渲染步骤或通道无效');

        // Never inherit the editor's common code when previewing an older demo.
        const common = passes.find((pass) => pass.isCommon) || null;
        for (const pass of passes) {
            if (pass.isCommon) continue;
            if (pass.id !== 'main' && !renderer.createRenderBuffer(pass.id, ...renderer.resolveSize(pass.resolution), pass.format)) {
                throw new Error('预览显存不足');
            }
            renderer.setPassConfig(pass.id, pass.channels, pass.resolution);
            const { source } = this.buildShaderSource(pass, common, renderer.isWebGL2);
            const result = renderer.setShader(source, pass.id);
            if (!result.success) throw new Error(`${pass.name} 编译失败：${result.error.split('\n')[0]}`);
        }
        if (!renderer.getPlan()) throw new Error('预览显存不足');
    }

    loadProjectBuffers(records, textures, cubemaps) {
        const list = this.projectPasses(records || []);
        clearTimeout(this.compileTimeout);
        this.textures = Array.isArray(textures) ? textures.map((texture) => ({
            id: texture.id,
            name: texture.name || texture.id,
            imageUrl: texture.imageUrl || null
        })).filter((texture) => texture.id && texture.imageUrl) : [];
        this.cubemaps = Array.isArray(cubemaps) ? cubemaps.map((cube) => ({
            id: cube.id,
            name: cube.name || cube.id,
            faces: Array.isArray(cube.faces) ? cube.faces.slice(0, 6) : []
        })).filter((cube) => cube.id && cube.faces.length === 6) : [];
        this.textures.forEach((texture) => {
            this.renderer.ensureImage(texture.imageUrl).catch((error) => console.error(error));
        });
        this.cubemaps.forEach((cube) => {
            this.renderer.ensureCubemap(cube.id, cube.faces).catch((error) => console.error(error));
        });
        this.buffers.clear();
        this.tabManager.clear();
        this.nodeView.clear();
        this.renderer.clearPasses();

        list.forEach((buffer) => {
            this.createBuffer(buffer.name, buffer.code, buffer.dependencies || [], {
                channels: buffer.channels,
                format: buffer.format,
                resolution: buffer.resolution || null,
                isCommon: buffer.isCommon,
                activate: false
            });
        });
        this.ensureCommonBuffer();
        this.preloadAllImages();
        const first = list[0];
        if (first) this.tabManager.switchTab(first.id || this.bufferId(first.name));

        let compiled = true;
        for (const { id } of list) {
            if (id === 'main' || id === 'common') continue;
            if (!this.renderer.renderBuffers.has(id) || !this.compileShader(id).success) compiled = false;
        }
        if (this.buffers.has('main') && !this.compileShader('main').success) compiled = false;
        return compiled;
    }

    loadCRTState() {
        const crtState = localStorage.getItem('shader-renderer-crt-enabled');
        if (crtState === null) return;
        this.crtEnabled = crtState === 'true';
        this.canvasContainer.classList.toggle('crt-disabled', !this.crtEnabled);
        this.toggleCRTBtn.querySelector('span:last-child').textContent = this.crtEnabled ? 'CRT ON' : 'CRT OFF';
    }

    loadEditorState() {
        const editorState = localStorage.getItem('shader-renderer-editor-visible');
        if (editorState === null) return;
        this.editorVisible = editorState === 'true';
    }

    parseSplit(layout) {
        if (!layout) return 0.5;
        if (typeof layout.splitRatio === 'number' && !Number.isNaN(layout.splitRatio)) {
            return clamp(layout.splitRatio, 0.2, 0.8);
        }
        if (typeof layout.canvasWidth === 'string') {
            const value = parseFloat(layout.canvasWidth);
            if (!Number.isNaN(value)) {
                return clamp(value > 1 ? value / 100 : value, 0.2, 0.8);
            }
        }
        return 0.5;
    }

    loadLayoutPreference() {
        let layout = null;
        try {
            const raw = localStorage.getItem('shader-renderer-layout');
            if (raw) layout = JSON.parse(raw);
        } catch (error) {
            layout = null;
        }
        this.applyLayout(layout || this.pendingProjectLayout);
    }

    applyLayout(layout) {
        if (!layout) return;
        this.splitRatio = this.parseSplit(layout);
        if (layout.aspectRatio && this.aspectRatioSelect.querySelector(`option[value="${layout.aspectRatio}"]`)) {
            this.currentAspectRatio = layout.aspectRatio;
            this.aspectRatioSelect.value = layout.aspectRatio;
            this.renderer.setAspectRatio(layout.aspectRatio);
        }
        if (layout.renderScale) this.applyScale(layout.renderScale);
    }

    applyScale(value, custom = false) {
        this.renderer.setRenderScale(value);
        const scale = String(this.renderer.renderScale);
        const preset = [...this.renderScaleSelect.options].some(option => option.value === scale);
        this.renderScaleSelect.value = custom || !preset ? 'custom' : scale;
        this.customScale.hidden = this.renderScaleSelect.value !== 'custom';
        if (!this.customScale.hidden) this.customScale.value = scale;
        this.autoScale.hidden = !this.renderer.adaptive.target;
        this.autoScale.textContent = `${Math.round(this.renderer.adaptive.scale * 100)}%`;
    }

    saveLayoutPreference() {
        try {
            const layout = this.layoutData();
            localStorage.setItem('shader-renderer-layout', JSON.stringify(layout));
            if (this.exampleBaseline) return;
            const data = localStorage.getItem('shader-renderer-project');
            if (data) {
                const project = JSON.parse(data);
                project.layout = layout;
                localStorage.setItem('shader-renderer-project', JSON.stringify(project));
            }
        } catch (error) {
            console.error('保存布局偏好失败:', error);
        }
    }

    exportProject() {
        const json = JSON.stringify(this.projectData(), null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const typed = (this.exportName.value || 'shader-project').trim() || 'shader-project';
        const fileName = typed.endsWith('.json') ? typed : typed + '.json';
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.click();
        URL.revokeObjectURL(url);
        this.showCompileStatus('EXPORTED', 'success');
    }

    importProject(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = JSON.parse(event.target.result);
                if (!data.buffers) throw new Error('缺少 buffers');
                this.loadProjectBuffers(data.buffers, data.textures, data.cubemaps);
                if (data.layout?.renderScale) this.applyScale(data.layout.renderScale);
                this.showCompileStatus('IMPORTED', 'success');
            } catch (error) {
                this.showCompileStatus('IMPORT FAIL', 'error');
                console.error(error);
            }
        };
        reader.readAsText(file);
        this.importFile.value = '';
    }

    dispose() {
        if (this.canvasResizeObserver) this.canvasResizeObserver.disconnect();
        this.profilerPanel?.dispose();
        if (this.library) this.library.dispose();
        if (this.editor) this.editor.dispose();
        if (this.renderer) this.renderer.dispose();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.app = new ShaderApp();
});

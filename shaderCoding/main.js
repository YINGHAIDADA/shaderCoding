// 主应用程序
import { WebGLRenderer } from './renderer.js';
import { CodeEditor } from './editor.js';
import { TabManager } from './tabs.js';
import { NodeView } from './nodeview.js';

class ShaderApp {
    constructor() {
        // DOM元素
        this.canvas = document.getElementById('glCanvas');
        this.editorWrapper = document.getElementById('editorWrapper');
        this.tabsContainer = document.getElementById('tabsContainer');
        this.nodeViewContainer = document.getElementById('nodeViewContainer');
        this.nodeViewSvg = document.getElementById('nodeViewSvg');
        this.nodesWrapper = document.getElementById('nodesWrapper');
        this.canvasContainer = document.getElementById('canvasContainer');
        this.editorContainer = document.getElementById('editorContainer');
        this.resizer = document.getElementById('resizer');
        
        // 信息显示元素
        this.fpsDisplay = document.getElementById('fpsDisplay');
        this.timeDisplay = document.getElementById('timeDisplay');
        this.frameDisplay = document.getElementById('frameDisplay');
        this.resolutionDisplay = document.getElementById('resolutionDisplay');
        this.errorOverlay = document.getElementById('errorOverlay');
        this.compileStatus = document.getElementById('compileStatus');
        
        // 按钮元素
        this.playBtn = document.getElementById('playBtn');
        this.pauseBtn = document.getElementById('pauseBtn');
        this.stopBtn = document.getElementById('stopBtn');
        this.compileBtn = document.getElementById('compileBtn');
        this.autoCompile = document.getElementById('autoCompile');
        this.newBufferBtn = document.getElementById('newBufferBtn');
        this.toggleViewBtn = document.getElementById('toggleViewBtn');
        this.toggleCRTBtn = document.getElementById('toggleCRTBtn');
        this.toggleEditorBtn = document.getElementById('toggleEditorBtn');
        this.saveBtn = document.getElementById('saveBtn');
        this.exportBtn = document.getElementById('exportBtn');
        this.importBtn = document.getElementById('importBtn');
        this.importFile = document.getElementById('importFile');
        this.aspectRatioSelect = document.getElementById('aspectRatioSelect');
        
        // 核心组件
        this.renderer = null;
        this.editor = null;
        this.tabManager = null;
        this.nodeView = null;
        
        // 状态
        this.buffers = new Map();
        this.isNodeView = false;
        this.autoCompileEnabled = true;
        this.compileTimeout = null;
        this.currentAspectRatio = '16:9';
        this.crtEnabled = true;
        this.editorVisible = true;
        
        this.init();
    }
    
    // 初始化应用
    async init() {
        // 初始化渲染器
        this.renderer = new WebGLRenderer(this.canvas);
        this.renderer.setErrorCallback((error) => this.showError(error));
        this.renderer.setRenderCallback((info) => this.updateInfo(info));
        
        // 初始化编辑器
        this.editor = new CodeEditor(this.editorWrapper);
        this.editor.setChangeCallback((content) => this.handleCodeChange(content));
        
        // 初始化标签页管理器
        this.tabManager = new TabManager(this.tabsContainer);
        this.tabManager.setTabChangeCallback((id, tab) => this.handleTabChange(id, tab));
        this.tabManager.setTabCloseCallback((id, tab) => this.handleTabClose(id, tab));
        
        // 初始化节点视图
        this.nodeView = new NodeView(this.nodesWrapper, this.nodeViewSvg);
        this.nodeView.setNodeClickCallback((id, node) => this.handleNodeClick(id, node));
        this.nodeView.setNodeDoubleClickCallback((id, node) => this.handleNodeDoubleClick(id, node));
        
        // 设置事件监听
        this.setupEventListeners();
        
        // 设置分隔条
        this.setupResizer();
        
        // 设置窗口大小监听
        this.setupWindowResize();
        
        // 创建默认缓存（异步加载）
        await this.createDefaultBuffer();
        this.ensureCommonBuffer();
        
        // 从LocalStorage加载
        this.loadFromStorage();
        
        // 加载CRT状态
        this.loadCRTState();
        
        // 加载编辑器显隐状态
        this.loadEditorState();
        
        // 延迟初始化，确保DOM已完全渲染
        setTimeout(() => {
            // 调整画布大小
            this.renderer.resizeCanvas();
            
            // 编译默认shader
            if (this.buffers.has('main')) {
                console.log('开始编译main shader...');
                const buffer = this.buffers.get('main');
                console.log('Main buffer code:', buffer.code.substring(0, 100) + '...');
                const result = this.compileShader('main');
                console.log('Main shader编译结果:', result);
                
                if (result.success) {
                    console.log('Shader编译成功，准备启动渲染器');
                    console.log('当前program:', this.renderer.program);
                    console.log('画布尺寸:', this.canvas.width, 'x', this.canvas.height);
                    
                    // 启动渲染器
                    this.renderer.start();
                } else {
                    console.error('Shader编译失败，无法启动渲染器');
                }
            } else {
                console.warn('未找到main缓存！');
            }
        }, 200);
        
        console.log('Shader应用初始化成功');
    }
    
    // 设置事件监听
    setupEventListeners() {
        // 播放控制
        this.playBtn.addEventListener('click', () => {
            this.renderer.start();
            this.updatePlayButtons();
        });
        
        this.pauseBtn.addEventListener('click', () => {
            if (this.renderer.isPaused) {
                this.renderer.resume();
            } else {
                this.renderer.pause();
            }
            this.updatePlayButtons();
        });
        
        this.stopBtn.addEventListener('click', () => {
            this.renderer.stop();
            this.updatePlayButtons();
            this.updateInfo({ fps: 0, time: 0, frame: 0 });
        });
        
        // 编译
        this.compileBtn.addEventListener('click', () => {
            this.compileCurrentShader();
        });
        
        this.autoCompile.addEventListener('change', (e) => {
            this.autoCompileEnabled = e.target.checked;
        });
        
        // 缓存管理
        this.newBufferBtn.addEventListener('click', () => {
            this.createNewBuffer();
        });
        
        // 视图切换
        this.toggleViewBtn.addEventListener('click', () => {
            this.toggleView();
        });
        
        // CRT效果切换
        this.toggleCRTBtn.addEventListener('click', () => {
            this.toggleCRT();
        });
        
        // 编辑器显隐切换
        this.toggleEditorBtn.addEventListener('click', () => {
            this.toggleEditor();
        });
        
        // 保存和导入导出
        this.saveBtn.addEventListener('click', () => {
            this.saveToStorage();
        });
        
        this.exportBtn.addEventListener('click', () => {
            this.exportProject();
        });
        
        this.importBtn.addEventListener('click', () => {
            this.importFile.click();
        });
        
        this.importFile.addEventListener('change', (e) => {
            this.importProject(e.target.files[0]);
        });
        
        // 画布比例切换
        this.aspectRatioSelect.addEventListener('change', (e) => {
            this.currentAspectRatio = e.target.value;
            this.renderer.setAspectRatio(this.currentAspectRatio);
            this.saveLayoutPreference();
        });
    }
    
    // 设置分隔条
    setupResizer() {
        let isResizing = false;
        let resizeFrame = null;
        
        this.resizer.addEventListener('mousedown', (e) => {
            isResizing = true;
            document.body.style.cursor = 'col-resize';
            e.preventDefault();
        });
        
        const handleMouseMove = (e) => {
            if (!isResizing) return;
            
            // 使用 requestAnimationFrame 来节流，提高性能
            if (resizeFrame) {
                cancelAnimationFrame(resizeFrame);
            }
            
            resizeFrame = requestAnimationFrame(() => {
                // 获取主容器的位置和尺寸
                const mainContainer = this.canvasContainer.parentElement;
                const containerRect = mainContainer.getBoundingClientRect();
                
                // 计算鼠标相对于主容器的位置
                const offsetX = e.clientX - containerRect.left;
                const totalWidth = containerRect.width;
                
                // 计算左侧容器的百分比
                let leftPercentage = (offsetX / totalWidth) * 100;
                
                // 限制拖动范围（20% - 80%）
                leftPercentage = Math.max(20, Math.min(80, leftPercentage));
                const rightPercentage = 100 - leftPercentage;
                
            // 使用flex比例，分隔条固定8px
            this.canvasContainer.style.flex = `${leftPercentage} 1 0%`;
            this.editorContainer.style.flex = `${rightPercentage} 1 0%`;
            this.resizer.style.flex = `0 0 8px`;
                
            });
        };
        
        const handleMouseUp = () => {
            if (isResizing) {
                isResizing = false;
                document.body.style.cursor = '';
                
                // 清理最后一个动画帧
                if (resizeFrame) {
                    cancelAnimationFrame(resizeFrame);
                    resizeFrame = null;
                }
                
                
                // 保存布局偏好
                this.saveLayoutPreference();
            }
        };
        
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    }
    
    // 设置窗口大小监听
    setupWindowResize() {
        let resizeTimeout;
        
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(() => {
                this.renderer.resizeCanvas();
                this.editor.refresh();
            }, 100);
        });
        
        // 为 canvasContainer 添加 ResizeObserver，监听容器尺寸变化
        if (typeof ResizeObserver !== 'undefined') {
            let canvasResizeTimeout = null;
            
            this.canvasResizeObserver = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    const width = entry.contentRect.width;
                    const height = entry.contentRect.height;
                    
                    console.log(`canvasContainer 尺寸变化: ${width}x${height}`);
                    
                    if (width > 0 && height > 0) {
                        // 使用防抖，避免过多的刷新调用
                        if (canvasResizeTimeout) {
                            clearTimeout(canvasResizeTimeout);
                        }
                        
                        canvasResizeTimeout = setTimeout(() => {
                            console.log('ResizeObserver 触发画布刷新');
                            this.renderer.resizeCanvas();
                        }, 100);
                    }
                }
            });
            
            // 观察 canvasContainer
            this.canvasResizeObserver.observe(this.canvasContainer);
            console.log('canvasContainer ResizeObserver 已启动');
        } else {
            console.warn('浏览器不支持 ResizeObserver');
        }
        
        // 初始调整大小
        this.renderer.resizeCanvas();
    }
    
    // 创建默认缓存
    async createDefaultBuffer() {
        try {
            // 从本地文件加载默认着色器
            const response = await fetch('./defalut.shader');
            
            if (!response.ok) {
                throw new Error(`加载默认着色器失败: ${response.status} ${response.statusText}`);
            }
            
            const defaultShader = await response.text();
            console.log('成功从 defalut.shader 加载默认着色器');
            
            this.createBuffer('Main', defaultShader, []);
            return true;
        } catch (error) {
            console.error('加载默认着色器失败:', error);
            
            // 如果加载失败，使用内置的fallback着色器
            const fallbackShader = `precision highp float;

uniform vec3 iResolution;
uniform float iTime;
uniform int iFrame;
uniform vec4 iMouse;

void main() {
    // 归一化坐标
    vec2 uv = gl_FragCoord.xy / iResolution.xy;
    
    // 简单的彩虹渐变
    vec3 color = vec3(
        0.5 + 0.5 * sin(uv.x * 3.14159 + iTime),
        0.5 + 0.5 * sin(uv.y * 3.14159 + iTime + 2.0),
        0.5 + 0.5 * sin((uv.x + uv.y) * 3.14159 + iTime + 4.0)
    );
    
    gl_FragColor = vec4(color, 1.0);
}`;
            
            console.log('使用内置的fallback着色器');
            this.createBuffer('Main', fallbackShader, []);
            return false;
        }
    }
    
    // 确保存在 common 缓存
    ensureCommonBuffer() {
        if (this.buffers.has('common')) {
            return;
        }
        const defaultCommonCode = `// 公共函数写在这里，会自动注入到所有 Buffer（含 main）中。
// 注意：#version 会被忽略，版本声明请放在具体 Buffer 顶部。
`;
        this.createBuffer('common', defaultCommonCode, [], {
            isCommon: true,
            skipNode: true,
            skipRenderBuffer: true
        });
    }
    
    // 获取公共代码（去掉 #version 以避免冲突）
    getCommonCode() {
        const common = this.buffers.get('common');
        if (!common || !common.code) return '';
        return common.code.replace(/^\s*#version[^\n]*\n?/i, '').trim();
    }
    
    // 组合最终着色器源码：#version 在最前，其次 common，最后当前 buffer 代码
    buildShaderSource(buffer) {
        const commonCode = this.getCommonCode();
        const original = buffer.code || '';
        let versionLine = '';
        let body = original;
        const versionMatch = original.match(/^\s*#version[^\n]*\n?/);
        if (versionMatch) {
            versionLine = versionMatch[0].trim();
            body = original.slice(versionMatch[0].length);
        }
        const parts = [];
        if (versionLine) parts.push(versionLine);
        if (commonCode) parts.push(commonCode);
        parts.push(body.trimStart());
        return parts.filter(Boolean).join('\n\n');
    }
    
    // 创建缓存
    createBuffer(name, code, dependencies = [], options = {}) {
        const id = name.toLowerCase().replace(/\s+/g, '_');
        const isCommon = options.isCommon || id === 'common';
        const skipNode = options.skipNode || isCommon;
        const skipRenderBuffer = options.skipRenderBuffer || isCommon;
        
        if (this.buffers.has(id)) {
            console.warn('缓存已存在:', id);
            return;
        }
        
        const buffer = {
            id: id,
            name: name,
            code: code,
            dependencies: dependencies,
            isCommon: isCommon
        };
        
        this.buffers.set(id, buffer);
        
        // 创建标签页
        this.tabManager.createTab(id, name, code);
        
        // 创建节点
        if (!skipNode) {
            this.nodeView.createNode(id, name, dependencies);
        }
        
        // 如果不是主缓存且需要渲染缓存，创建渲染缓存
        if (id !== 'main' && !skipRenderBuffer) {
            this.renderer.createRenderBuffer(id, this.canvas.width, this.canvas.height, dependencies);
        }
        
        console.log('创建缓存:', id, name);
    }
    
    // 创建新缓存
    createNewBuffer() {
        const name = prompt('请输入缓存名称:', 'Buffer' + (this.buffers.size + 1));
        
        if (!name) return;
        
        const defaultCode = `precision highp float;

uniform vec3 iResolution;
uniform float iTime;
uniform int iFrame;
uniform vec4 iMouse;

// 可以使用 iChannel0, iChannel1 等采样其他缓存
// uniform sampler2D iChannel0;

void main() {
    vec2 uv = gl_FragCoord.xy / iResolution.xy;
    
    vec3 color = vec3(uv, 0.5);
    
    gl_FragColor = vec4(color, 1.0);
}`;
        
        this.createBuffer(name, defaultCode, []);
        
        // 切换到新缓存
        const id = name.toLowerCase().replace(/\s+/g, '_');
        this.tabManager.switchTab(id);
    }
    
    // 处理标签页切换
    handleTabChange(id, tab) {
        const buffer = this.buffers.get(id);
        
        if (buffer) {
            // 显示编辑器容器和分隔条（如果之前被隐藏）
            if (this.editorContainer.style.display === 'none') {
                this.editorContainer.style.display = '';
                this.resizer.style.display = '';
                
                // 恢复之前的布局比例（如果有保存）
                const savedLayout = localStorage.getItem('shader-renderer-layout');
                if (savedLayout) {
                    const layout = JSON.parse(savedLayout);
                    if (layout.canvasWidth) {
                        this.canvasContainer.style.flex = layout.canvasWidth;
                    } else {
                        this.canvasContainer.style.flex = '1';
                    }
                    if (layout.editorWidth) {
                        this.editorContainer.style.flex = layout.editorWidth;
                    }
                } else {
                    // 默认各占一半
                    this.canvasContainer.style.flex = '1';
                    this.editorContainer.style.flex = '1';
                }
                
                // 调整画布大小
                setTimeout(() => {
                    this.renderer.resizeCanvas();
                    this.editor.refresh();
                }, 100);
            }
            
            // 显示对应的编辑器视图
            if (!this.isNodeView) {
                this.editorWrapper.style.display = '';
                this.nodeViewContainer.classList.add('hidden');
            } else {
                this.editorWrapper.style.display = 'none';
                this.nodeViewContainer.classList.remove('hidden');
            }
            
            // 使用 setValueSilently 避免触发 change 回调，因为这不是用户编辑导致的
            this.editor.setValueSilently(buffer.code);
            this.nodeView.selectNode(id);
        }
    }
    
    // 处理标签页关闭
    handleTabClose(id, tab) {
        if (id === 'common') {
            this.showCompileStatus('Common 标签不可关闭', 'error');
            return;
        }
        // 在删除之前，检查删除后是否还有标签页，如果没有则保存所有缓存
        if (this.buffers.size === 1) {
            // 这是最后一个标签页，保存所有缓存信息到localStorage
            try {
                const allBuffers = Array.from(this.buffers.values());
                localStorage.setItem('shader-renderer-closed-tabs', JSON.stringify(allBuffers));
                console.log('保存关闭的标签页:', allBuffers);
            } catch (error) {
                console.error('保存关闭的标签页失败:', error);
            }
        }
        
        const buffer = this.buffers.get(id);
        
        if (buffer) {
            // 删除缓存
            this.buffers.delete(id);
            
            // 删除节点
            this.nodeView.deleteNode(id);
            
            // 删除渲染缓存
            if (id !== 'main') {
                this.renderer.deleteRenderBuffer(id);
            }
        }
        
        // 检查是否还有标签页
        if (this.buffers.size === 0) {
            // 清空编辑器
            this.editor.clear();
            
            // 隐藏整个编辑器容器和分隔条
            this.editorContainer.style.display = 'none';
            this.resizer.style.display = 'none';
            
            // 让渲染窗口占满全部空间，使用flex: 1确保自适应
            this.canvasContainer.style.flex = '1 1 100%';
            
            // 调整画布大小以适应新的容器尺寸
            setTimeout(() => {
                this.renderer.resizeCanvas();
            }, 100);
        }
    }
    
    // 处理代码变化
    handleCodeChange(content) {
        const activeTab = this.tabManager.getActiveTab();
        
        if (activeTab) {
            const buffer = this.buffers.get(activeTab.id);
            
            if (buffer) {
                buffer.code = content;
                this.tabManager.updateTabContent(activeTab.id, content);
                this.tabManager.setTabModified(activeTab.id, true);
                
                // 自动编译
                if (this.autoCompileEnabled) {
                    clearTimeout(this.compileTimeout);
                    this.compileTimeout = setTimeout(() => {
                        this.compileShader(activeTab.id);
                    }, 500);
                }
            }
        }
    }
    
    // 编译当前shader
    compileCurrentShader() {
        const activeTab = this.tabManager.getActiveTab();
        
        if (activeTab) {
            this.compileShader(activeTab.id);
        }
    }
    
    // 编译shader
    compileShader(bufferId) {
        const buffer = this.buffers.get(bufferId);
        
        if (!buffer) {
            console.warn('缓存不存在:', bufferId);
            return { success: false, error: '缓存不存在' };
        }
        
        // 清除之前的错误
        this.editor.clearErrorLines();
        this.hideError();
        
        // common 仅用于注入，不单独编译
        if (buffer.isCommon) {
            this.showCompileStatus('Common Saved', 'success');
            this.tabManager.setTabModified(bufferId, false);
            return { success: true, skipped: true };
        }
        
        const finalSource = this.buildShaderSource(buffer);
        
        // 编译shader
        const result = this.renderer.setShader(finalSource, bufferId);
        
        if (result.success) {
            this.showCompileStatus('Compiled Successfully', 'success');
            this.tabManager.setTabModified(bufferId, false);
        } else {
            this.showCompileStatus('Compile Error: ' + result.error, 'error');
            
            // 显示错误
            const errors = this.editor.showShaderError(result.error);
            this.showError(result.error);
        }
        
        return result;
    }
    
    // 显示编译状态
    showCompileStatus(message, type) {
        const statusDiv = this.compileStatus.querySelector('div');
        statusDiv.textContent = message;
        
        if (type === 'success') {
            statusDiv.className = 'success';
        } else {
            statusDiv.className = 'error';
        }
        
        this.compileStatus.classList.remove('hidden');
        
        setTimeout(() => {
            this.compileStatus.classList.add('hidden');
        }, 1000);
    }
    
    // 显示错误
    showError(message) {
        this.errorOverlay.textContent = message;
        this.errorOverlay.classList.remove('hidden');
    }
    
    // 隐藏错误
    hideError() {
        this.errorOverlay.classList.add('hidden');
    }
    
    // 更新信息显示
    updateInfo(info) {
        this.fpsDisplay.textContent = info.fps;
        this.timeDisplay.textContent = info.time.toFixed(2);
        this.frameDisplay.textContent = info.frame;
        this.resolutionDisplay.textContent = info.width + 'x' + info.height;
    }
    
    // 更新播放按钮状态
    updatePlayButtons() {
        // 简化：不需要改变按钮样式，复古风格已经定义好了
        if (this.renderer.isRunning) {
            if (this.renderer.isPaused) {
                this.pauseBtn.querySelector('span:last-child').textContent = '继续';
            } else {
                this.pauseBtn.querySelector('span:last-child').textContent = 'PAUSE';
            }
        }
    }
    
    // 切换视图
    toggleView() {
        // 如果编辑器容器被隐藏了，先显示它并恢复标签页
        if (this.editorContainer.style.display === 'none') {
            this.editorContainer.style.display = '';
            this.resizer.style.display = '';
            
            // 恢复到50%的布局比例，确保各占一半
            this.canvasContainer.style.flex = '50 1 0%';
            this.editorContainer.style.flex = '50 1 0%';
            // 确保分隔条固定宽度
            this.resizer.style.flex = '0 0 8px';
            
            // 恢复之前关闭的标签页
            try {
                const closedTabs = localStorage.getItem('shader-renderer-closed-tabs');
                if (closedTabs) {
                    const buffers = JSON.parse(closedTabs);
                    console.log('恢复关闭的标签页:', buffers);
                    
                    // 重新创建所有缓存和标签页
                    buffers.forEach(buffer => {
                        this.createBuffer(buffer.name, buffer.code, buffer.dependencies || []);
                    });
                    
                    // 确保存在 common
                    this.ensureCommonBuffer();
                    
                    // 编译非 main 的 buffer（跳过 common）
                    buffers.forEach(buffer => {
                        if (buffer.id !== 'main' && buffer.id !== 'common') {
                            this.compileShader(buffer.id);
                        }
                    });
                    
                    // 最后编译 main
                    const mainBuffer = buffers.find(buffer => buffer.id === 'main');
                    if (mainBuffer) {
                        this.compileShader(mainBuffer.id);
                    }
                    
                    // 切换到第一个标签页
                    if (buffers.length > 0) {
                        this.tabManager.switchTab(buffers[0].id);
                    }
                    
                    // 清除保存的关闭标签页信息
                    localStorage.removeItem('shader-renderer-closed-tabs');
                }
            } catch (error) {
                console.error('恢复关闭的标签页失败:', error);
            }
            
            // 调整画布大小
            setTimeout(() => {
                this.renderer.resizeCanvas();
                this.editor.refresh();
            }, 100);
        }
        
        // 切换视图模式
        this.isNodeView = !this.isNodeView;
        
        if (this.isNodeView) {
            this.editorWrapper.style.display = 'none';
            this.nodeViewContainer.classList.remove('hidden');
            this.toggleViewBtn.querySelector('span:last-child').textContent = 'CODE';
            
            // 重新布局节点
            this.nodeView.relayout();
        } else {
            this.editorWrapper.style.display = '';
            this.nodeViewContainer.classList.add('hidden');
            this.toggleViewBtn.querySelector('span:last-child').textContent = 'NODE';
            
            // 刷新编辑器
            this.editor.refresh();
        }
    }
    
    // 切换CRT效果
    toggleCRT() {
        this.crtEnabled = !this.crtEnabled;
        
        if (this.crtEnabled) {
            this.canvasContainer.classList.remove('crt-disabled');
            this.toggleCRTBtn.querySelector('span:last-child').textContent = 'CRT ON';
        } else {
            this.canvasContainer.classList.add('crt-disabled');
            this.toggleCRTBtn.querySelector('span:last-child').textContent = 'CRT OFF';
        }
        
        // 保存CRT状态
        try {
            localStorage.setItem('shader-renderer-crt-enabled', this.crtEnabled);
        } catch (error) {
            console.error('保存CRT状态失败:', error);
        }
    }
    
    // 切换编辑器显隐
    toggleEditor() {
        this.editorVisible = !this.editorVisible;
        
        if (this.editorVisible) {
            console.log('显示编辑器...');
            
            // 显示编辑器
            this.editorContainer.style.display = '';
            this.resizer.style.display = '';
            
            // 恢复布局比例
            const savedLayout = localStorage.getItem('shader-renderer-layout');
            if (savedLayout) {
                const layout = JSON.parse(savedLayout);
                if (layout.canvasWidth) {
                    this.canvasContainer.style.flex = layout.canvasWidth;
                } else {
                    this.canvasContainer.style.flex = '50 1 0%';
                }
                if (layout.editorWidth) {
                    this.editorContainer.style.flex = layout.editorWidth;
                } else {
                    this.editorContainer.style.flex = '50 1 0%';
                }
            } else {
                this.canvasContainer.style.flex = '50 1 0%';
                this.editorContainer.style.flex = '50 1 0%';
            }
            this.resizer.style.flex = '0 0 8px';
            
            this.toggleEditorBtn.querySelector('span:last-child').textContent = 'EDITOR';
            
            // 强制触发布局重排和刷新
            // 使用多层延迟确保 CodeMirror 完全恢复
            requestAnimationFrame(() => {
                console.log('requestAnimationFrame: 第一次刷新');
                this.renderer.resizeCanvas();
                this.editor.refresh();
                
                // 第二次刷新
                setTimeout(() => {
                    console.log('setTimeout 50ms: 第二次刷新');
                    this.editor.refresh();
                    
                    // 第三次刷新，确保滚动条完全恢复
                    setTimeout(() => {
                        console.log('setTimeout 150ms: 第三次刷新');
                        this.editor.refresh();
                    }, 150);
                }, 50);
            });
        } else {
            console.log('隐藏编辑器...');
            
            // 隐藏编辑器
            this.editorContainer.style.display = 'none';
            this.resizer.style.display = 'none';
            this.canvasContainer.style.flex = '1 1 100%';
            
            this.toggleEditorBtn.querySelector('span:last-child').textContent = 'SHOW';
            
            // 调整画布大小
            requestAnimationFrame(() => {
                this.renderer.resizeCanvas();
            });
        }
        
        // 保存编辑器显隐状态
        try {
            localStorage.setItem('shader-renderer-editor-visible', this.editorVisible);
        } catch (error) {
            console.error('保存编辑器显隐状态失败:', error);
        }
    }
    
    // 处理节点点击
    handleNodeClick(id, node) {
        // 切换到对应的标签页
        this.tabManager.switchTab(id);
    }
    
    // 处理节点双击
    handleNodeDoubleClick(id, node) {
        // 切换到代码模式
        if (this.isNodeView) {
            this.toggleView();
        }
        
        // 切换到对应的标签页
        this.tabManager.switchTab(id);
    }
    
    // 保存到LocalStorage
    saveToStorage() {
        const data = {
            buffers: Array.from(this.buffers.values()),
            layout: {
                canvasWidth: this.canvasContainer.style.flex,
                editorWidth: this.editorContainer.style.flex
            }
        };
        
        try {
            localStorage.setItem('shader-renderer-project', JSON.stringify(data));
            this.showCompileStatus('Saved Success', 'success');
            console.log('保存到LocalStorage成功');
        } catch (error) {
            this.showCompileStatus('Save Failed: ' + error.message, 'error');
            console.error('保存到LocalStorage失败:', error);
        }
    }
    
    // 从LocalStorage加载
    loadFromStorage() {
        try {
            const data = localStorage.getItem('shader-renderer-project');
            
            if (data) {
                const project = JSON.parse(data);
                
                // 清空现有缓存
                this.buffers.clear();
                this.tabManager.clear();
                this.nodeView.clear();
                
                // 加载缓存
                if (project.buffers && project.buffers.length > 0) {
                    // 先创建所有 buffer（包括渲染缓存）
                    project.buffers.forEach(buffer => {
                        this.createBuffer(buffer.name, buffer.code, buffer.dependencies || []);
                    });
                    
                    // 确保存在 common
                    this.ensureCommonBuffer();
                    
                    // 然后编译非 main 的 buffer（跳过 common）
                    project.buffers.forEach(buffer => {
                        if (buffer.id !== 'main' && buffer.id !== 'common') {
                            this.compileShader(buffer.id);
                        }
                    });
                    
                    // 最后编译 main（会自动注入 common）
                    const mainBuffer = project.buffers.find(buffer => buffer.id === 'main');
                    if (mainBuffer) {
                        this.compileShader(mainBuffer.id);
                    }
                    
                    // 切换到第一个标签页
                    const firstBuffer = project.buffers[0];
                    this.tabManager.switchTab(firstBuffer.id);
                } else {
                    // 没有缓存时也要确保 common 存在
                    this.ensureCommonBuffer();
                }
                
                // 加载布局
                if (project.layout) {
                    if (project.layout.canvasWidth) {
                        this.canvasContainer.style.flex = project.layout.canvasWidth;
                    }
                    if (project.layout.editorWidth) {
                        this.editorContainer.style.flex = project.layout.editorWidth;
                    }
                    if (project.layout.aspectRatio) {
                        this.currentAspectRatio = project.layout.aspectRatio;
                        this.aspectRatioSelect.value = this.currentAspectRatio;
                        this.renderer.setAspectRatio(this.currentAspectRatio);
                    }
                }
                
                console.log('从LocalStorage加载成功');
            }
        } catch (error) {
            console.error('从LocalStorage加载失败:', error);
        }
    }
    
    // 加载CRT状态
    loadCRTState() {
        try {
            const crtState = localStorage.getItem('shader-renderer-crt-enabled');
            if (crtState !== null) {
                this.crtEnabled = crtState === 'true';
                
                if (this.crtEnabled) {
                    this.canvasContainer.classList.remove('crt-disabled');
                    this.toggleCRTBtn.querySelector('span:last-child').textContent = 'CRT ON';
                } else {
                    this.canvasContainer.classList.add('crt-disabled');
                    this.toggleCRTBtn.querySelector('span:last-child').textContent = 'CRT OFF';
                }
            }
        } catch (error) {
            console.error('加载CRT状态失败:', error);
        }
    }
    
    // 加载编辑器显隐状态
    loadEditorState() {
        try {
            const editorState = localStorage.getItem('shader-renderer-editor-visible');
            if (editorState !== null) {
                this.editorVisible = editorState === 'true';
                
                if (!this.editorVisible) {
                    // 隐藏编辑器
                    this.editorContainer.style.display = 'none';
                    this.resizer.style.display = 'none';
                    this.canvasContainer.style.flex = '1 1 100%';
                    this.toggleEditorBtn.querySelector('span:last-child').textContent = 'SHOW';
                }
            }
        } catch (error) {
            console.error('加载编辑器显隐状态失败:', error);
        }
    }
    
    // 保存布局偏好
    saveLayoutPreference() {
        try {
            // 保存到单独的布局配置中
            const layout = {
                canvasWidth: this.canvasContainer.style.flex,
                editorWidth: this.editorContainer.style.flex,
                aspectRatio: this.currentAspectRatio
            };
            localStorage.setItem('shader-renderer-layout', JSON.stringify(layout));
            
            // 同时保存到项目配置中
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
    
    // 导出项目
    exportProject() {
        const data = {
            version: '1.0',
            buffers: Array.from(this.buffers.values())
        };
        
        const json = JSON.stringify(data, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        
        // 弹出输入框让用户自定义文件名
        const fileName = prompt('请输入导出文件名:', 'shader-project');
        
        if (!fileName) {
            // 用户取消输入
            URL.revokeObjectURL(url);
            return;
        }
        
        // 确保文件名以 .json 结尾
        const finalFileName = fileName.endsWith('.json') ? fileName : fileName + '.json';
        
        const a = document.createElement('a');
        a.href = url;
        a.download = finalFileName;
        a.click();
        
        URL.revokeObjectURL(url);
        
        this.showCompileStatus('Export Success', 'success');
        console.log('导出项目成功:', finalFileName);
    }
    
    // 导入项目
    importProject(file) {
        if (!file) return;
        
        const reader = new FileReader();
        
        reader.onload = (e) => {
            try {
                const data = JSON.parse(e.target.result);
                
                // 清空现有缓存
                this.buffers.clear();
                this.tabManager.clear();
                this.nodeView.clear();
                
                // 加载缓存
                if (data.buffers && data.buffers.length > 0) {
                    // 先创建所有 buffer（包括渲染缓存）
                    data.buffers.forEach(buffer => {
                        this.createBuffer(buffer.name, buffer.code, buffer.dependencies || []);
                    });
                    
                    // 确保存在 common
                    this.ensureCommonBuffer();
                    
                    // 然后编译非 main 的 buffer（跳过 common）
                    data.buffers.forEach(buffer => {
                        if (buffer.id !== 'main' && buffer.id !== 'common') {
                            this.compileShader(buffer.id);
                        }
                    });
                    
                    // 最后编译 main（会自动注入 common）
                    const mainBuffer = data.buffers.find(buffer => buffer.id === 'main');
                    if (mainBuffer) {
                        this.compileShader(mainBuffer.id);
                    }
                    
                    // 切换到第一个标签页
                    const firstBuffer = data.buffers[0];
                    this.tabManager.switchTab(firstBuffer.id);
                } else {
                    this.ensureCommonBuffer();
                }
                
                this.showCompileStatus('Import Success', 'success');
                console.log('导入项目成功');
            } catch (error) {
                this.showCompileStatus('Import Failed: ' + error.message, 'error');
                console.error('导入项目失败:', error);
            }
        };
        
        reader.readAsText(file);
        
        // 清空文件选择
        this.importFile.value = '';
    }
    
    // 清理资源
    dispose() {
        // 断开 ResizeObserver
        if (this.canvasResizeObserver) {
            this.canvasResizeObserver.disconnect();
            this.canvasResizeObserver = null;
            console.log('canvasContainer ResizeObserver 已断开');
        }
        
        // 清理其他资源
        if (this.editor) {
            this.editor.dispose();
        }
        
        if (this.renderer) {
            this.renderer.stop();
        }
        
        console.log('ShaderApp 资源已清理');
    }
}

// 启动应用
document.addEventListener('DOMContentLoaded', async () => {
    window.app = new ShaderApp();
});
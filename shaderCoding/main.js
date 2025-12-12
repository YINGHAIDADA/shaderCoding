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
        
        this.init();
    }
    
    // 初始化应用
    init() {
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
        
        // 创建默认缓存
        this.createDefaultBuffer();
        
        // 从LocalStorage加载
        this.loadFromStorage();
        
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
        
        this.resizer.addEventListener('mousedown', (e) => {
            isResizing = true;
            document.body.style.cursor = 'col-resize';
            e.preventDefault();
        });
        
        document.addEventListener('mousemove', (e) => {
            if (!isResizing) return;
            console.log('鼠标移动', e.clientX, e.clientY);
            const containerRect = this.canvasContainer.parentElement.getBoundingClientRect();
            console.log('鼠标偏移', containerRect.left, containerRect.top);
            const offsetX = e.clientX - containerRect.left;
            const totalWidth = containerRect.width - 4;
            
            // 计算左侧容器的百分比
            let leftPercentage = (offsetX / totalWidth) * 100;
            
            // 限制拖动范围（20% - 80%）
            leftPercentage = Math.max(20, Math.min(80, leftPercentage));
            console.log('左侧容器百分比', leftPercentage);
            const rightPercentage = 100 - leftPercentage;
            
            // 使用flex比例，分隔条固定4px
            this.canvasContainer.style.flex = `${leftPercentage} 1 0%`;
            this.editorContainer.style.flex = `${rightPercentage} 1 0%`;
            this.resizer.style.flex = `0 0 4px`;
            
            // 调整画布大小
            this.renderer.resizeCanvas();
            this.editor.refresh();
        });
        
        document.addEventListener('mouseup', () => {
            if (isResizing) {
                isResizing = false;
                document.body.style.cursor = '';
                
                // 保存布局偏好
                this.saveLayoutPreference();
            }
        });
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
        
        // 初始调整大小
        this.renderer.resizeCanvas();
    }
    
    // 创建默认缓存
    createDefaultBuffer() {
        const defaultShader = `precision highp float;

uniform vec3 iResolution;
uniform float iTime;
uniform int iFrame;
uniform vec4 iMouse;

void main() {
    // 归一化坐标，并修正宽高比
    vec2 uv = gl_FragCoord.xy / iResolution.xy;
    
    // 修正宽高比，使圆形在任何比例下都是正圆
    vec2 aspectRatio = vec2(iResolution.x / iResolution.y, 1.0);
    vec2 correctedUV = (uv - 0.5) * aspectRatio + 0.5;
    
    // 创建渐变色
    vec3 color = vec3(0.0);
    
    // 时间动画
    float t = iTime * 0.5;
    
    // 彩虹渐变
    color.r = 0.5 + 0.5 * sin(uv.x * 3.14159 + t);
    color.g = 0.5 + 0.5 * sin(uv.y * 3.14159 + t + 2.0);
    color.b = 0.5 + 0.5 * sin((uv.x + uv.y) * 3.14159 + t + 4.0);
    
    // 鼠标位置高亮效果
    if (iMouse.z >= 0.0) {  // 鼠标按下时生效
        // 将鼠标坐标转换为归一化坐标
        vec2 mousePos = vec2(iMouse.x, iMouse.y) / iResolution.xy;
        
        // 修正鼠标坐标的宽高比
        vec2 correctedMousePos = (mousePos - 0.5) * aspectRatio + 0.5;
        
        // 计算当前像素到鼠标位置的距离
        float mouseDist = length(correctedUV - correctedMousePos);
        
        // 创建圆形高亮区域
        float highlightRadius = 0.2;  // 高亮半径
        float highlightFalloff = 0.1; // 衰减范围
        
        // 使用smoothstep创建平滑的高亮效果
        float highlight = smoothstep(highlightRadius + highlightFalloff, 
                                   highlightRadius, mouseDist);
        
        // 添加脉冲动画效果（随时间变化）
        float pulse = 0.5 + 0.5 * sin(iTime * 3.0);
        highlight *= pulse;
        
        // 高亮颜色（金色）
        vec3 highlightColor = vec3(1.0, 0.8, 0.2);
        
        // 混合高亮效果
        color = mix(color, highlightColor, highlight * 0.8);
        
        // 添加边缘光晕效果
        float glow = smoothstep(highlightRadius + highlightFalloff * 2.0, 
                              highlightRadius + highlightFalloff, mouseDist);
        color = mix(color, vec3(1.0), glow * 0.3);
    }
    
    // 添加固定的圆形图案（使用修正后的坐标）
    vec2 center = vec2(0.5, 0.5);
    float dist = length(correctedUV - center);
    float circle = smoothstep(0.300, 0.298, dist);
    
    // 混合固定圆形
    color = mix(color, vec3(1.0), circle * 0.5);
    
    gl_FragColor = vec4(color, 1.0);
}`;
        
        this.createBuffer('Main', defaultShader, []);
    }
    
    // 创建缓存
    createBuffer(name, code, dependencies = []) {
        const id = name.toLowerCase().replace(/\s+/g, '_');
        
        if (this.buffers.has(id)) {
            console.warn('缓存已存在:', id);
            return;
        }
        
        const buffer = {
            id: id,
            name: name,
            code: code,
            dependencies: dependencies
        };
        
        this.buffers.set(id, buffer);
        
        // 创建标签页
        this.tabManager.createTab(id, name, code);
        
        // 创建节点
        this.nodeView.createNode(id, name, dependencies);
        
        // 如果不是主缓存，创建渲染缓存
        if (id !== 'main') {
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
                this.nodeViewContainer.style.display = 'none';
            } else {
                this.editorWrapper.style.display = 'none';
                this.nodeViewContainer.style.display = '';
            }
            
            this.editor.setValue(buffer.code);
            this.nodeView.selectNode(id);
        }
    }
    
    // 处理标签页关闭
    handleTabClose(id, tab) {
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
        
        // 编译shader
        const result = this.renderer.setShader(buffer.code, bufferId);
        
        if (result.success) {
            this.showCompileStatus('编译成功', 'success');
            this.tabManager.setTabModified(bufferId, false);
        } else {
            this.showCompileStatus('编译失败: ' + result.error, 'error');
            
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
            statusDiv.className = 'px-4 py-2 rounded-lg text-sm bg-green-100 text-green-800';
        } else {
            statusDiv.className = 'px-4 py-2 rounded-lg text-sm bg-red-100 text-red-800';
        }
        
        this.compileStatus.classList.remove('hidden');
        
        setTimeout(() => {
            this.compileStatus.classList.add('hidden');
        }, 3000);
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
        if (this.renderer.isRunning) {
            this.playBtn.classList.remove('bg-green-500', 'hover:bg-green-600');
            this.playBtn.classList.add('bg-gray-400');
            
            if (this.renderer.isPaused) {
                this.pauseBtn.classList.remove('bg-gray-400');
                this.pauseBtn.classList.add('bg-yellow-500', 'hover:bg-yellow-600');
                this.pauseBtn.querySelector('span:last-child').textContent = '继续';
            } else {
                this.pauseBtn.classList.remove('bg-gray-400');
                this.pauseBtn.classList.add('bg-yellow-500', 'hover:bg-yellow-600');
                this.pauseBtn.querySelector('span:last-child').textContent = '暂停';
            }
        } else {
            this.playBtn.classList.remove('bg-gray-400');
            this.playBtn.classList.add('bg-green-500', 'hover:bg-green-600');
            
            this.pauseBtn.classList.remove('bg-yellow-500', 'hover:bg-yellow-600');
            this.pauseBtn.classList.add('bg-gray-400');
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
            this.resizer.style.flex = '0 0 4px';
            
            // 恢复之前关闭的标签页
            try {
                const closedTabs = localStorage.getItem('shader-renderer-closed-tabs');
                if (closedTabs) {
                    const buffers = JSON.parse(closedTabs);
                    console.log('恢复关闭的标签页:', buffers);
                    
                    // 重新创建所有缓存和标签页
                    buffers.forEach(buffer => {
                        this.createBuffer(buffer.name, buffer.code, buffer.dependencies || []);
                        this.compileShader(buffer.id);
                    });
                    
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
            this.nodeViewContainer.style.display = '';
            this.toggleViewBtn.querySelector('span:last-child').textContent = '代码模式';
            
            // 重新布局节点
            this.nodeView.relayout();
        } else {
            this.editorWrapper.style.display = '';
            this.nodeViewContainer.style.display = 'none';
            this.toggleViewBtn.querySelector('span:last-child').textContent = '节点模式';
            
            // 刷新编辑器
            this.editor.refresh();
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
            this.showCompileStatus('保存成功', 'success');
            console.log('保存到LocalStorage成功');
        } catch (error) {
            this.showCompileStatus('保存失败: ' + error.message, 'error');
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
                    project.buffers.forEach(buffer => {
                        this.createBuffer(buffer.name, buffer.code, buffer.dependencies || []);
                        this.compileShader(buffer.id);
                    });
                    
                    // 切换到第一个标签页
                    const firstBuffer = project.buffers[0];
                    this.tabManager.switchTab(firstBuffer.id);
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
        
        const a = document.createElement('a');
        a.href = url;
        a.download = 'shader-project.json';
        a.click();
        
        URL.revokeObjectURL(url);
        
        this.showCompileStatus('导出成功', 'success');
        console.log('导出项目成功');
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
                    data.buffers.forEach(buffer => {
                        this.createBuffer(buffer.name, buffer.code, buffer.dependencies || []);
                        this.compileShader(buffer.id);
                    });
                    
                    // 切换到第一个标签页
                    const firstBuffer = data.buffers[0];
                    this.tabManager.switchTab(firstBuffer.id);
                }
                
                this.showCompileStatus('导入成功', 'success');
                console.log('导入项目成功');
            } catch (error) {
                this.showCompileStatus('导入失败: ' + error.message, 'error');
                console.error('导入项目失败:', error);
            }
        };
        
        reader.readAsText(file);
        
        // 清空文件选择
        this.importFile.value = '';
    }
}

// 启动应用
document.addEventListener('DOMContentLoaded', () => {
    window.app = new ShaderApp();
});
// 代码编辑器模块
export class CodeEditor {
    constructor(container) {
        this.container = container;
        this.editor = null;
        this.errorLines = [];
        this.changeCallback = null;
        this.resizeObserver = null;
        
        this.init();
    }
    
    // 初始化编辑器
    init() {
        this.editor = CodeMirror(this.container, {
            mode: 'text/x-c++src', // GLSL语法类似C++
            theme: 'monokai',
            lineNumbers: true,
            indentUnit: 4,
            tabSize: 4,
            indentWithTabs: false,
            lineWrapping: false,
            matchBrackets: true,
            autoCloseBrackets: true,
            viewportMargin: 10, // 限制渲染的行数，防止无限扩展
            extraKeys: {
                'Tab': (cm) => {
                    if (cm.somethingSelected()) {
                        cm.indentSelection('add');
                    } else {
                        cm.replaceSelection('    ', 'end');
                    }
                },
                'Shift-Tab': (cm) => {
                    cm.indentSelection('subtract');
                },
                'Ctrl-Z': (cm) => {
                    cm.undo();
                },
                'Ctrl-Y': (cm) => {
                    cm.redo();
                },
                'Ctrl-/': (cm) => {
                    this.toggleComment(cm);
                }
            }
        });
        
        // 监听内容变化
        this.editor.on('change', () => {
            if (this.changeCallback) {
                this.changeCallback(this.getValue());
            }
        });
        
        // 使用 ResizeObserver 监听容器尺寸变化
        this.setupResizeObserver();
        
        console.log('代码编辑器初始化成功');
    }
    
    // 设置 ResizeObserver 监听容器尺寸变化
    setupResizeObserver() {
        if (typeof ResizeObserver !== 'undefined') {
            // 使用防抖来避免过多的刷新调用
            let refreshTimeout = null;
            
            this.resizeObserver = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    // 检查容器是否可见（width 和 height 都大于 0）
                    const width = entry.contentRect.width;
                    const height = entry.contentRect.height;
                    
                    console.log(`ResizeObserver 检测到尺寸变化: ${width}x${height}`);
                    
                    if (width > 0 && height > 0) {
                        // 清除之前的定时器
                        if (refreshTimeout) {
                            clearTimeout(refreshTimeout);
                        }
                        
                        // 使用防抖，在尺寸变化停止后刷新
                        refreshTimeout = setTimeout(() => {
                            console.log('ResizeObserver 执行刷新');
                            this.refresh();
                        }, 100);
                    }
                }
            });
            
            // 观察实际的 CodeMirror 元素
            const codeMirrorElement = this.container.querySelector('.CodeMirror');
            if (codeMirrorElement) {
                this.resizeObserver.observe(codeMirrorElement);
                console.log('ResizeObserver 已启动，监听 CodeMirror 元素尺寸变化');
            } else {
                // 如果 CodeMirror 元素还没创建，观察容器
                this.resizeObserver.observe(this.container);
                console.log('ResizeObserver 已启动，监听编辑器容器尺寸变化');
            }
        } else {
            console.warn('浏览器不支持 ResizeObserver');
        }
    }
    
    // 获取编辑器内容
    getValue() {
        return this.editor.getValue();
    }
    
    // 设置编辑器内容
    setValue(value) {
        this.editor.setValue(value);
    }
    
    // 静默设置编辑器内容（不触发 change 事件回调）
    setValueSilently(value) {
        // 临时禁用 change 回调
        const callback = this.changeCallback;
        this.changeCallback = null;
        
        // 设置值
        this.editor.setValue(value);
        
        // 恢复回调
        this.changeCallback = callback;
    }
    
    // 清空错误行高亮
    clearErrorLines() {
        this.errorLines.forEach(lineHandle => {
            this.editor.removeLineClass(lineHandle, 'background', 'error-line');
        });
        this.errorLines = [];
    }
    
    // 高亮错误行
    highlightErrorLine(lineNumber) {
        if (lineNumber > 0 && lineNumber <= this.editor.lineCount()) {
            const lineHandle = this.editor.addLineClass(lineNumber - 1, 'background', 'error-line');
            this.errorLines.push(lineHandle);
            
            // 滚动到错误行
            this.editor.scrollIntoView({ line: lineNumber - 1, ch: 0 }, 100);
        }
    }
    
    // 解析shader错误信息
    parseShaderError(errorMessage) {
        const errors = [];
        const lines = errorMessage.split('\n');
        
        for (const line of lines) {
            // 匹配错误行号，支持多种格式
            // 格式1: ERROR: 0:10: 'xxx' : syntax error
            // 格式2: ERROR: 10: 'xxx' : syntax error
            const match1 = line.match(/ERROR:\s*\d+:(\d+):/);
            const match2 = line.match(/ERROR:\s*(\d+):/);
            
            if (match1) {
                const lineNum = parseInt(match1[1]);
                errors.push({
                    line: lineNum,
                    message: line
                });
            } else if (match2) {
                const lineNum = parseInt(match2[1]);
                errors.push({
                    line: lineNum,
                    message: line
                });
            }
        }
        
        return errors;
    }
    
    // 显示shader错误
    showShaderError(errorMessage) {
        this.clearErrorLines();
        
        const errors = this.parseShaderError(errorMessage);
        
        if (errors.length > 0) {
            // 高亮所有错误行
            errors.forEach(error => {
                this.highlightErrorLine(error.line);
            });
            
            // 滚动到第一个错误行
            if (errors[0].line > 0) {
                this.editor.scrollIntoView({ line: errors[0].line - 1, ch: 0 }, 100);
            }
        }
        
        return errors;
    }
    
    // 切换注释
    toggleComment(cm) {
        const selections = cm.listSelections();
        
        selections.forEach(selection => {
            const from = selection.from();
            const to = selection.to();
            
            // 如果是单行
            if (from.line === to.line) {
                const line = cm.getLine(from.line);
                const trimmed = line.trim();
                
                if (trimmed.startsWith('//')) {
                    // 取消注释
                    const newLine = line.replace(/\/\/\s?/, '');
                    cm.replaceRange(newLine, { line: from.line, ch: 0 }, { line: from.line, ch: line.length });
                } else {
                    // 添加注释
                    const indent = line.match(/^\s*/)[0];
                    const newLine = indent + '// ' + line.trim();
                    cm.replaceRange(newLine, { line: from.line, ch: 0 }, { line: from.line, ch: line.length });
                }
            } else {
                // 多行注释
                for (let i = from.line; i <= to.line; i++) {
                    const line = cm.getLine(i);
                    const trimmed = line.trim();
                    
                    if (trimmed.startsWith('//')) {
                        const newLine = line.replace(/\/\/\s?/, '');
                        cm.replaceRange(newLine, { line: i, ch: 0 }, { line: i, ch: line.length });
                    } else {
                        const indent = line.match(/^\s*/)[0];
                        const newLine = indent + '// ' + line.trim();
                        cm.replaceRange(newLine, { line: i, ch: 0 }, { line: i, ch: line.length });
                    }
                }
            }
        });
    }
    
    // 设置内容变化回调
    setChangeCallback(callback) {
        this.changeCallback = callback;
    }
    
    // 刷新编辑器
    refresh() {
        console.log('调用 editor.refresh()');
        
        // 先刷新 CodeMirror，让它重新计算布局
        this.editor.refresh();
        
        // 等待两帧以确保 flex 布局完全完成（特别是从 display:none 切换时）
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                const codeMirrorElement = this.container.querySelector('.CodeMirror');
                const scrollElement = this.container.querySelector('.CodeMirror-scroll');
                
                if (codeMirrorElement && scrollElement) {
                    // 计算编辑器应该占用的高度
                    const parent = this.container.parentElement; // editorContainer
                    const tabsContainer = document.getElementById('tabsContainer');
                    
                    if (!parent || !tabsContainer) {
                        console.warn('找不到父容器或标签页容器');
                        return;
                    }
                    
                    // 正确计算高度：editorContainer 高度 - tabsContainer 高度
                    const parentHeight = parent.clientHeight;
                    const tabsHeight = tabsContainer.clientHeight;
                    const availableHeight = parentHeight - tabsHeight;
                    
                    console.log(`计算高度: editorContainer(${parentHeight}px) - tabs(${tabsHeight}px) = ${availableHeight}px`);
                    
                    // 如果计算出的高度为 0 或负数，跳过刷新
                    if (availableHeight <= 0) {
                        console.warn('可用高度无效，跳过刷新');
                        return;
                    }
                    
                    // 首先重置 editorWrapper 的高度，让它使用 flex
                    this.container.style.height = '';
                    
                    // 强制 CodeMirror 使用计算出的精确高度
                    codeMirrorElement.style.setProperty('height', availableHeight + 'px', 'important');
                    scrollElement.style.setProperty('height', availableHeight + 'px', 'important');
                    scrollElement.style.setProperty('max-height', availableHeight + 'px', 'important');
                    
                    // 强制重排
                    void scrollElement.offsetHeight;
                    
                    // 再次刷新 CodeMirror
                    this.editor.refresh();
                    
                    // 验证滚动条状态
                    requestAnimationFrame(() => {
                        const scrollHeight = scrollElement.scrollHeight;
                        const clientHeight = scrollElement.clientHeight;
                        console.log(`验证 - clientHeight: ${clientHeight}px, scrollHeight: ${scrollHeight}px`);
                        
                        if (clientHeight < scrollHeight) {
                            console.log('✓ 滚动条正常显示');
                        } else {
                            console.warn('⚠ 滚动条未显示');
                        }
                    });
                }
            });
        });
    }
    
    // 聚焦编辑器
    focus() {
        this.editor.focus();
    }
    
    // 获取光标位置
    getCursor() {
        return this.editor.getCursor();
    }
    
    // 设置光标位置
    setCursor(line, ch) {
        this.editor.setCursor({ line, ch });
    }
    
    // 获取选中文本
    getSelection() {
        return this.editor.getSelection();
    }
    
    // 替换选中文本
    replaceSelection(text) {
        this.editor.replaceSelection(text);
    }
    
    // 撤销
    undo() {
        this.editor.undo();
    }
    
    // 重做
    redo() {
        this.editor.redo();
    }
    
    // 清空编辑器
    clear() {
        this.editor.setValue('');
    }
    
    // 销毁编辑器
    dispose() {
        // 断开 ResizeObserver
        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
            this.resizeObserver = null;
        }
        
        if (this.editor) {
            this.editor.toTextArea();
            this.editor = null;
        }
    }
}
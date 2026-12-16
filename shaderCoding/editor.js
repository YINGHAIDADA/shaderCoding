// 代码编辑器模块
export class CodeEditor {
    constructor(container) {
        this.container = container;
        this.editor = null;
        this.errorLines = [];
        this.changeCallback = null;
        this.compileCallback = null;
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
                },
                'Ctrl-Enter': () => {
                    if (this.compileCallback) this.compileCallback();
                },
                'Cmd-Enter': () => {
                    if (this.compileCallback) this.compileCallback();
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
                    const width = entry.contentRect.width;
                    const height = entry.contentRect.height;
                    if (width > 0 && height > 0) {
                        if (refreshTimeout) {
                            clearTimeout(refreshTimeout);
                        }
                        refreshTimeout = setTimeout(() => {
                            this.refresh();
                        }, 50);
                    }
                }
            });

            this.resizeObserver.observe(this.container);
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
    
    lineCount() {
        return this.editor.lineCount();
    }

    showErrorLines(errors) {
        this.clearErrorLines();
        errors.forEach(error => {
            if (error.line > 0) {
                this.highlightErrorLine(error.line);
            }
        });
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

    setCompileCallback(callback) {
        this.compileCallback = callback;
    }
    
    // 刷新编辑器，高度由外层网格决定
    refresh() {
        if (!this.editor) return;
        this.editor.refresh();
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
// 标签页管理模块
export class TabManager {
    constructor(container) {
        this.container = container;
        this.tabs = new Map();
        this.activeTab = null;
        this.tabChangeCallback = null;
        this.tabCloseCallback = null;
        this.draggedTab = null;
        
        this.init();
    }
    
    // 初始化
    init() {
        // 设置拖拽事件
        this.container.addEventListener('dragover', (e) => {
            e.preventDefault();
        });
        
        this.container.addEventListener('drop', (e) => {
            e.preventDefault();
            this.handleDrop(e);
        });
        
        console.log('标签页管理器初始化成功');
    }
    
    // 创建标签页
    createTab(id, name, content = '') {
        if (this.tabs.has(id)) {
            console.warn('标签页已存在:', id);
            return;
        }
        
        const tab = {
            id: id,
            name: name,
            content: content,
            element: null,
            modified: false
        };
        
        // 创建标签页元素
        const tabElement = document.createElement('div');
        tabElement.className = 'tab';
        tabElement.draggable = true;
        tabElement.dataset.tabId = id;
        tabElement.style.display = 'flex';
        tabElement.style.alignItems = 'center';
        tabElement.style.gap = '8px';
        tabElement.style.userSelect = 'none';
        
        // 标签页名称
        const nameSpan = document.createElement('span');
        nameSpan.textContent = name;
        tabElement.appendChild(nameSpan);
        
        // 修改标记
        const modifiedSpan = document.createElement('span');
        modifiedSpan.className = 'modified-indicator';
        modifiedSpan.textContent = '●';
        modifiedSpan.style.display = 'none';
        modifiedSpan.style.fontSize = '12px';
        tabElement.appendChild(modifiedSpan);
        
        // 关闭按钮
        const closeBtn = document.createElement('button');
        closeBtn.className = 'close-btn';
        closeBtn.innerHTML = '×';
        closeBtn.style.background = 'none';
        closeBtn.style.border = 'none';
        closeBtn.style.cursor = 'pointer';
        closeBtn.style.fontSize = '18px';
        closeBtn.style.padding = '0';
        closeBtn.style.color = 'var(--retro-text-dim)';
        closeBtn.onclick = (e) => {
            e.stopPropagation();
            this.closeTab(id);
        };
        closeBtn.onmouseover = () => {
            closeBtn.style.color = 'var(--retro-red)';
        };
        closeBtn.onmouseout = () => {
            closeBtn.style.color = 'var(--retro-text-dim)';
        };
        
        // common 标签不可关闭
        if (id === 'common') {
            closeBtn.disabled = true;
            closeBtn.style.display = 'none';
        }
        
        tabElement.appendChild(closeBtn);
        
        // 点击切换标签页
        tabElement.onclick = () => {
            this.switchTab(id);
        };
        
        // 拖拽事件
        tabElement.addEventListener('dragstart', (e) => {
            this.draggedTab = id;
            tabElement.style.opacity = '0.5';
        });
        
        tabElement.addEventListener('dragend', (e) => {
            tabElement.style.opacity = '1';
            this.draggedTab = null;
        });
        
        tabElement.addEventListener('dragenter', (e) => {
            if (this.draggedTab && this.draggedTab !== id) {
                tabElement.style.borderLeft = '3px solid var(--retro-blue)';
            }
        });
        
        tabElement.addEventListener('dragleave', (e) => {
            tabElement.style.borderLeft = '';
        });
        
        tab.element = tabElement;
        this.tabs.set(id, tab);
        this.container.appendChild(tabElement);
        
        // 如果是第一个标签页，自动激活
        if (this.tabs.size === 1) {
            this.switchTab(id);
        }
        
        console.log('创建标签页:', id, name);
    }
    
    // 切换标签页
    switchTab(id) {
        if (!this.tabs.has(id)) {
            console.warn('标签页不存在:', id);
            return;
        }
        
        // 取消之前的激活状态
        if (this.activeTab) {
            const prevTab = this.tabs.get(this.activeTab);
            if (prevTab && prevTab.element) {
                prevTab.element.classList.remove('active');
            }
        }
        
        // 激活新标签页
        this.activeTab = id;
        const tab = this.tabs.get(id);
        tab.element.classList.add('active');
        
        // 调用回调
        if (this.tabChangeCallback) {
            this.tabChangeCallback(id, tab);
        }
        
        console.log('切换到标签页:', id);
    }
    
    // 关闭标签页
    closeTab(id) {
        if (id === 'common') {
            alert('common 标签页不可关闭');
            return;
        }
        if (!this.tabs.has(id)) {
            return;
        }
        
        const tab = this.tabs.get(id);
        
        // 如果有未保存的修改，提示用户
        if (tab.modified) {
            const confirmed = confirm(`标签页 "${tab.name}" 有未保存的修改，确定要关闭吗？`);
            if (!confirmed) {
                return;
            }
        }
        
        // 调用关闭回调
        if (this.tabCloseCallback) {
            this.tabCloseCallback(id, tab);
        }
        
        // 移除元素
        if (tab.element) {
            this.container.removeChild(tab.element);
        }
        
        // 如果关闭的是当前激活的标签页，切换到其他标签页
        if (this.activeTab === id) {
            this.activeTab = null;
            
            // 切换到下一个标签页
            const tabIds = Array.from(this.tabs.keys());
            const currentIndex = tabIds.indexOf(id);
            
            if (tabIds.length > 1) {
                const nextIndex = currentIndex < tabIds.length - 1 ? currentIndex + 1 : currentIndex - 1;
                const nextId = tabIds[nextIndex];
                
                if (nextId !== id) {
                    this.switchTab(nextId);
                }
            }
        }
        
        // 删除标签页
        this.tabs.delete(id);
        
        console.log('关闭标签页:', id);
    }
    
    // 更新标签页内容
    updateTabContent(id, content) {
        if (!this.tabs.has(id)) {
            return;
        }
        
        const tab = this.tabs.get(id);
        tab.content = content;
    }
    
    // 标记标签页为已修改
    setTabModified(id, modified) {
        if (!this.tabs.has(id)) {
            return;
        }
        
        const tab = this.tabs.get(id);
        tab.modified = modified;
        
        // 更新修改标记显示
        const modifiedIndicator = tab.element.querySelector('.modified-indicator');
        if (modifiedIndicator) {
            modifiedIndicator.style.display = modified ? 'inline' : 'none';
            modifiedIndicator.style.color = 'var(--retro-yellow)';
        }
    }
    
    // 重命名标签页
    renameTab(id, newName) {
        if (!this.tabs.has(id)) {
            return;
        }
        
        const tab = this.tabs.get(id);
        tab.name = newName;
        
        // 更新显示
        const nameSpan = tab.element.querySelector('span');
        if (nameSpan) {
            nameSpan.textContent = newName;
        }
    }
    
    // 获取标签页
    getTab(id) {
        return this.tabs.get(id);
    }
    
    // 获取当前激活的标签页
    getActiveTab() {
        return this.activeTab ? this.tabs.get(this.activeTab) : null;
    }
    
    // 获取所有标签页
    getAllTabs() {
        return Array.from(this.tabs.values());
    }
    
    // 处理拖拽放置
    handleDrop(e) {
        if (!this.draggedTab) {
            return;
        }
        
        // 获取目标标签页
        let targetElement = e.target;
        while (targetElement && !targetElement.dataset.tabId) {
            targetElement = targetElement.parentElement;
        }
        
        if (!targetElement || !targetElement.dataset.tabId) {
            return;
        }
        
        const targetId = targetElement.dataset.tabId;
        
        if (this.draggedTab === targetId) {
            return;
        }
        
        // 重新排序标签页
        this.reorderTabs(this.draggedTab, targetId);
        
        // 清除边框
        targetElement.style.borderLeft = '';
    }
    
    // 重新排序标签页
    reorderTabs(draggedId, targetId) {
        const draggedTab = this.tabs.get(draggedId);
        const targetTab = this.tabs.get(targetId);
        
        if (!draggedTab || !targetTab) {
            return;
        }
        
        // 在DOM中移动元素
        this.container.insertBefore(draggedTab.element, targetTab.element);
        
        console.log('重新排序标签页:', draggedId, '->', targetId);
    }
    
    // 设置标签页切换回调
    setTabChangeCallback(callback) {
        this.tabChangeCallback = callback;
    }
    
    // 设置标签页关闭回调
    setTabCloseCallback(callback) {
        this.tabCloseCallback = callback;
    }
    
    // 清空所有标签页
    clear() {
        for (const id of this.tabs.keys()) {
            const tab = this.tabs.get(id);
            if (tab.element) {
                this.container.removeChild(tab.element);
            }
        }
        
        this.tabs.clear();
        this.activeTab = null;
    }
    
    // 销毁
    dispose() {
        this.clear();
    }
}
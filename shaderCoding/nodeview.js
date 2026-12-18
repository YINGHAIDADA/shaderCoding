// 节点视图模块
export class NodeView {
    constructor(container, svgContainer) {
        this.container = container;
        this.svgContainer = svgContainer;
        this.nodes = new Map();
        this.nodeClickCallback = null;
        this.nodeDoubleClickCallback = null;
        this.selectedNode = null;
        this.draggedNode = null;
        this.dragOffset = { x: 0, y: 0 };
        this.wiring = null;
        this.wireCallback = null;
        
        this.init();
    }
    
    // 初始化
    init() {
        // 设置拖拽事件
        this.container.addEventListener('mousemove', (e) => {
            this.handleMouseMove(e);
        });
        
        this.container.addEventListener('mouseup', (e) => {
            this.handleMouseUp(e);
        });
        
        console.log('节点视图初始化成功');
    }
    
    // 创建节点
    createNode(id, name, dependencies = [], position = null, channels = null) {
        if (this.nodes.has(id)) {
            console.warn('节点已存在:', id);
            return;
        }
        
        // 如果没有指定位置，自动计算位置
        if (!position) {
            position = this.calculateNodePosition(id, dependencies);
        }
        
        const node = {
            id: id,
            name: name,
            dependencies: dependencies,
            channels: channels,
            position: position,
            element: null
        };
        
        // 创建节点元素
        const nodeElement = document.createElement('div');
        nodeElement.className = 'node';
        nodeElement.style.left = position.x + 'px';
        nodeElement.style.top = position.y + 'px';
        nodeElement.style.width = '180px';
        nodeElement.style.minHeight = '110px';
        nodeElement.style.paddingBottom = '28px';
        nodeElement.style.userSelect = 'none';
        nodeElement.dataset.nodeId = id;
        
        // 节点标题
        const title = document.createElement('div');
        title.className = 'node-title';
        title.style.fontWeight = 'bold';
        title.style.marginBottom = '8px';
        title.style.color = 'var(--retro-text)';
        title.style.textTransform = 'uppercase';
        title.textContent = name;
        nodeElement.appendChild(title);
        this.renderDependencyList(nodeElement, dependencies);
        
        for (let slot = 0; slot < 4; slot++) {
            const inputPort = document.createElement('div');
            inputPort.className = 'node-port node-input';
            inputPort.dataset.nodeId = id;
            inputPort.dataset.slot = String(slot);
            inputPort.style.position = 'absolute';
            inputPort.style.width = '12px';
            inputPort.style.height = '12px';
            inputPort.style.background = 'var(--retro-blue)';
            inputPort.style.borderRadius = '50%';
            inputPort.style.left = '-6px';
            inputPort.style.top = (28 + slot * 18) + 'px';
            inputPort.style.border = '2px solid var(--retro-border-dark)';
            inputPort.style.boxShadow = '0 2px 4px rgba(0,0,0,0.3)';
            inputPort.title = 'CH' + slot;
            inputPort.addEventListener('mousedown', (event) => event.stopPropagation());
            nodeElement.appendChild(inputPort);
        }

        const outputPort = document.createElement('div');
        outputPort.className = 'node-port node-output';
        outputPort.dataset.nodeId = id;
        outputPort.style.position = 'absolute';
        outputPort.style.width = '12px';
        outputPort.style.height = '12px';
        outputPort.style.background = 'var(--retro-green)';
        outputPort.style.borderRadius = '50%';
        outputPort.style.right = '-6px';
        outputPort.style.top = '46px';
        outputPort.style.border = '2px solid var(--retro-border-dark)';
        outputPort.style.boxShadow = '0 2px 4px rgba(0,0,0,0.3)';
        outputPort.title = 'OUTPUT';
        outputPort.addEventListener('mousedown', (event) => {
            event.stopPropagation();
            event.preventDefault();
            this.wiring = { fromId: id };
        });
        nodeElement.appendChild(outputPort);
        
        // 点击事件
        nodeElement.addEventListener('click', (e) => {
            e.stopPropagation();
            this.selectNode(id);
            
            if (this.nodeClickCallback) {
                this.nodeClickCallback(id, node);
            }
        });
        
        // 双击事件
        nodeElement.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            
            if (this.nodeDoubleClickCallback) {
                this.nodeDoubleClickCallback(id, node);
            }
        });
        
        // 拖拽事件
        nodeElement.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            if (e.target.closest && e.target.closest('.node-port')) return;
            this.startDrag(id, e);
        });
        
        node.element = nodeElement;
        this.nodes.set(id, node);
        this.container.appendChild(nodeElement);
        
        // 绘制连接线
        this.drawConnections();
        
        console.log('创建节点:', id, name);
    }
    
    // 计算节点位置
    calculateNodePosition(id, dependencies) {
        const nodeCount = this.nodes.size;
        const baseX = 50;
        const baseY = 50;
        const offsetX = 200;
        const offsetY = 150;
        
        // 根据依赖关系计算层级
        let level = 0;
        if (dependencies.length > 0) {
            dependencies.forEach(depId => {
                if (this.nodes.has(depId)) {
                    const depNode = this.nodes.get(depId);
                    const depLevel = Math.floor((depNode.position.x - baseX) / offsetX);
                    level = Math.max(level, depLevel + 1);
                }
            });
        }
        
        // 计算同一层级的节点数量
        let sameLevel = 0;
        for (const node of this.nodes.values()) {
            const nodeLevel = Math.floor((node.position.x - baseX) / offsetX);
            if (nodeLevel === level) {
                sameLevel++;
            }
        }
        
        return {
            x: baseX + level * offsetX,
            y: baseY + sameLevel * offsetY
        };
    }
    
    // 选中节点
    selectNode(id) {
        // 取消之前的选中状态
        if (this.selectedNode) {
            const prevNode = this.nodes.get(this.selectedNode);
            if (prevNode && prevNode.element) {
                prevNode.element.classList.remove('selected');
            }
        }
        
        // 选中新节点
        this.selectedNode = id;
        const node = this.nodes.get(id);
        if (node && node.element) {
            node.element.classList.add('selected');
        }
    }
    
    // 开始拖拽
    startDrag(id, e) {
        const node = this.nodes.get(id);
        if (!node) return;
        
        this.draggedNode = id;
        
        const rect = node.element.getBoundingClientRect();
        const containerRect = this.container.getBoundingClientRect();
        
        this.dragOffset = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top
        };
        
        node.element.style.zIndex = '1000';
        
        e.preventDefault();
    }
    
    // 处理鼠标移动
    handleMouseMove(e) {
        if (!this.draggedNode) return;
        
        const node = this.nodes.get(this.draggedNode);
        if (!node) return;
        
        const containerRect = this.container.getBoundingClientRect();
        
        const x = e.clientX - containerRect.left - this.dragOffset.x;
        const y = e.clientY - containerRect.top - this.dragOffset.y;
        
        node.position.x = Math.max(0, x);
        node.position.y = Math.max(0, y);
        
        node.element.style.left = node.position.x + 'px';
        node.element.style.top = node.position.y + 'px';
        
        // 重绘连接线
        this.drawConnections();
    }
    
    // 处理鼠标释放
    handleMouseUp(e) {
        if (this.wiring) {
            const target = document.elementFromPoint(e.clientX, e.clientY);
            const port = target && target.closest ? target.closest('.node-input') : null;
            if (port && this.wireCallback) {
                this.wireCallback(this.wiring.fromId, port.dataset.nodeId, Number(port.dataset.slot));
            }
            this.wiring = null;
            this.drawConnections();
        }
        if (this.draggedNode) {
            const node = this.nodes.get(this.draggedNode);
            if (node) {
                node.element.style.zIndex = '';
            }
            
            this.draggedNode = null;
        }
    }
    
    // 绘制连接线
    drawConnections() {
        // 清空SVG
        this.svgContainer.innerHTML = '';
        
        // 为每个节点绘制到其依赖的连接线
        for (const node of this.nodes.values()) {
            if (node.channels && node.channels.length) {
                node.channels.forEach((channel, slot) => {
                    if (channel && channel.type === 'buffer' && channel.id && this.nodes.has(channel.id)) {
                        const previous = channel.previous || channel.id === node.id || channel.id === 'main';
                        this.drawConnection(channel.id, node.id, slot, previous);
                    }
                });
            } else if (node.dependencies.length > 0) {
                node.dependencies.forEach((depId, slot) => {
                    if (this.nodes.has(depId)) {
                        this.drawConnection(depId, node.id, slot);
                    }
                });
            }
        }
    }
    
    // 绘制单条连接线
    drawConnection(fromId, toId, slot = 0, previous = false) {
        const fromNode = this.nodes.get(fromId);
        const toNode = this.nodes.get(toId);
        
        if (!fromNode || !toNode) return;
        
        // 计算起点和终点（端口位置）
        const fromX = fromNode.position.x + 180;
        const fromY = fromNode.position.y + 52;
        
        const toX = toNode.position.x;
        const toY = toNode.position.y + 34 + slot * 18;
        
        // 创建贝塞尔曲线路径
        const midX = (fromX + toX) / 2;
        const path = `M ${fromX} ${fromY} C ${midX} ${fromY}, ${midX} ${toY}, ${toX} ${toY}`;
        
        // 创建路径元素
        const pathElement = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        pathElement.setAttribute('d', path);
        pathElement.setAttribute('stroke', previous ? 'var(--retro-yellow)' : '#3b82f6');
        if (previous) pathElement.setAttribute('stroke-dasharray', '6 4');
        pathElement.setAttribute('stroke-width', '2');
        pathElement.setAttribute('fill', 'none');
        pathElement.setAttribute('marker-end', 'url(#arrowhead)');
        
        this.svgContainer.appendChild(pathElement);
        
        // 添加箭头标记（如果还没有）
        if (!this.svgContainer.querySelector('#arrowhead')) {
            const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
            const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
            marker.setAttribute('id', 'arrowhead');
            marker.setAttribute('markerWidth', '10');
            marker.setAttribute('markerHeight', '10');
            marker.setAttribute('refX', '9');
            marker.setAttribute('refY', '3');
            marker.setAttribute('orient', 'auto');
            
            const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
            polygon.setAttribute('points', '0 0, 10 3, 0 6');
            polygon.setAttribute('fill', '#3b82f6');
            
            marker.appendChild(polygon);
            defs.appendChild(marker);
            this.svgContainer.insertBefore(defs, this.svgContainer.firstChild);
        }
    }
    
    // 更新节点
    updateNode(id, name, dependencies, channels = null) {
        if (!this.nodes.has(id)) {
            return;
        }
        
        const node = this.nodes.get(id);
        node.name = name;
        node.dependencies = dependencies;
        if (channels) node.channels = channels;
        
        const title = node.element.querySelector('.node-title');
        if (title) {
            title.textContent = name;
        }
        this.renderDependencyList(node.element, dependencies);
        
        // 重绘连接线
        this.drawConnections();
    }
    
    renderDependencyList(nodeElement, dependencies) {
        const existing = nodeElement.querySelector('.node-deps');
        if (existing) {
            existing.remove();
        }
        if (!dependencies || dependencies.length === 0) {
            return;
        }
        const depList = document.createElement('div');
        depList.className = 'node-deps';
        depList.style.fontSize = '8px';
        depList.style.color = 'var(--retro-text-dim)';
        depList.innerHTML = '<div style="margin-bottom: 4px;">INPUT:</div>';
        dependencies.forEach(dep => {
            const depItem = document.createElement('div');
            depItem.style.marginLeft = '8px';
            depItem.textContent = '> ' + dep;
            depList.appendChild(depItem);
        });
        const title = nodeElement.querySelector('.node-title');
        if (title && title.nextSibling) {
            nodeElement.insertBefore(depList, title.nextSibling);
        } else {
            nodeElement.appendChild(depList);
        }
    }

    // 删除节点
    deleteNode(id) {
        if (!this.nodes.has(id)) {
            return;
        }
        
        const node = this.nodes.get(id);
        
        if (node.element) {
            this.container.removeChild(node.element);
        }
        
        this.nodes.delete(id);
        
        // 重绘连接线
        this.drawConnections();
        
        console.log('删除节点:', id);
    }
    
    // 获取节点
    getNode(id) {
        return this.nodes.get(id);
    }
    
    // 获取所有节点
    getAllNodes() {
        return Array.from(this.nodes.values());
    }
    
    // 设置节点点击回调
    setNodeClickCallback(callback) {
        this.nodeClickCallback = callback;
    }
    
    // 设置节点双击回调
    setNodeDoubleClickCallback(callback) {
        this.nodeDoubleClickCallback = callback;
    }

    setWireCallback(callback) {
        this.wireCallback = callback;
    }
    
    // 清空所有节点
    clear() {
        for (const id of this.nodes.keys()) {
            const node = this.nodes.get(id);
            if (node.element) {
                this.container.removeChild(node.element);
            }
        }
        
        this.nodes.clear();
        this.selectedNode = null;
        this.svgContainer.innerHTML = '';
    }
    
    // 重新布局
    relayout() {
        const nodes = Array.from(this.nodes.values());
        
        // 按依赖关系排序
        const sorted = this.topologicalSort(nodes);
        
        // 重新计算位置
        const baseX = 50;
        const baseY = 50;
        const offsetX = 200;
        const offsetY = 150;
        
        const levels = new Map();
        
        sorted.forEach(node => {
            let level = 0;
            
            if (node.dependencies.length > 0) {
                node.dependencies.forEach(depId => {
                    if (levels.has(depId)) {
                        level = Math.max(level, levels.get(depId) + 1);
                    }
                });
            }
            
            levels.set(node.id, level);
            
            // 计算同一层级的节点数量
            let sameLevel = 0;
            for (const [id, l] of levels) {
                if (l === level && id !== node.id) {
                    sameLevel++;
                }
            }
            
            node.position.x = baseX + level * offsetX;
            node.position.y = baseY + sameLevel * offsetY;
            
            node.element.style.left = node.position.x + 'px';
            node.element.style.top = node.position.y + 'px';
        });
        
        // 重绘连接线
        this.drawConnections();
    }
    
    // 拓扑排序
    topologicalSort(nodes) {
        const sorted = [];
        const visited = new Set();
        const visiting = new Set();
        
        const visit = (node) => {
            if (visited.has(node.id)) return;
            if (visiting.has(node.id)) return;
            
            visiting.add(node.id);
            
            if (node.dependencies) {
                node.dependencies.forEach(depId => {
                    const depNode = nodes.find(n => n.id === depId);
                    if (depNode) {
                        visit(depNode);
                    }
                });
            }
            
            visiting.delete(node.id);
            visited.add(node.id);
            sorted.push(node);
        };
        
        nodes.forEach(node => visit(node));
        
        return sorted;
    }
    
    // 销毁
    dispose() {
        this.clear();
    }
}
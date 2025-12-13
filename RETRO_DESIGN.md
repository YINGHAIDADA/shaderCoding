# 🎮 复古拟物风格设计文档

## 设计概览

本项目采用了完整的**复古拟物风格**（Retro Skeuomorphic Design），灵感来源于90年代的电脑界面和像素游戏美学。

---

## 🎨 配色方案

### 主色板

```css
--retro-bg: #2a2438          /* 深紫灰色背景 */
--retro-panel: #3d3654       /* 面板基础色 */
--retro-panel-light: #4a4360 /* 面板高光 */
--retro-border-dark: #1a1625 /* 暗边框 */
--retro-border-light: #5a526e /* 亮边框 */
--retro-text: #e0dde8        /* 文本色 */
--retro-text-dim: #a69eb5    /* 次要文本 */
```

### 功能色

```css
--retro-green: #4ecca3   /* 播放/成功 */
--retro-blue: #4e9fca    /* 编译/信息 */
--retro-yellow: #cabd4e  /* 暂停/警告 */
--retro-red: #ca4e4e     /* 停止/错误 */
--retro-purple: #9b4eca  /* 新建/特殊 */
--retro-orange: #ca8c4e  /* 切换/次要 */
```

---

## 📝 字体设计

### 像素字体（界面元素）

```css
font-family: 'Press Start 2P', cursive;
```

- **用途**：按钮、标签、标题
- **特点**：8位像素风格，怀旧感强
- **大小**：9-10px（保持像素清晰）

### 等宽字体（代码/数据）

```css
font-family: 'VT323', monospace;
```

- **用途**：代码编辑器、FPS显示、日志
- **特点**：VT终端风格
- **大小**：16-18px（便于阅读）

---

## 🔲 拟物化按钮设计

### 3D立体效果

所有按钮采用**多层阴影**和**渐变**营造立体感：

```css
/* 基础结构 */
background: linear-gradient(180deg, 
    亮色顶部,
    中间色,
    暗色底部
);

/* 3D边框 */
border: 3px solid;
border-color: 亮边 暗边 暗边 亮边;

/* 投影 */
box-shadow: 
    0 4px 0 深色投影,           /* 按钮底部厚度 */
    0 6px 8px rgba(0,0,0,0.4),  /* 柔和阴影 */
    inset 0 1px 0 高光;         /* 内部高光 */
```

### 按压效果

```css
.retro-btn:active {
    transform: translate(2px, 2px);  /* 向下右移动 */
    box-shadow: 缩小阴影;             /* 压扁效果 */
}
```

### 按钮颜色语义

| 颜色 | 用途 | 示例 |
|------|------|------|
| 🟢 绿色 | 启动/播放 | PLAY按钮 |
| 🟡 黄色 | 暂停/等待 | PAUSE按钮 |
| 🔴 红色 | 停止/危险 | STOP按钮 |
| 🔵 蓝色 | 编译/处理 | COMPILE按钮 |
| 🟣 紫色 | 创建/添加 | NEW BUF按钮 |
| 🟠 橙色 | 切换/模式 | NODE按钮 |
| ⚫ 灰色 | 通用/次要 | SAVE/EXPORT按钮 |

---

## 📦 面板与容器

### 凸起面板（retro-panel）

```css
background: var(--retro-panel);
border: 4px solid;
border-color: 亮边 暗边 暗边 亮边;  /* 左上亮，右下暗 */
box-shadow: 
    inset 2px 2px 0 高光,
    inset -2px -2px 0 暗影,
    外部投影;
```

**效果**：看起来从屏幕突出

### 凹陷面板（retro-panel-inset）

```css
background: var(--retro-bg);
border: 3px solid;
border-color: 暗边 亮边 亮边 暗边;  /* 与凸起相反 */
box-shadow: 
    inset 2px 2px 4px 暗影,
    inset -1px -1px 0 高光;
```

**效果**：看起来凹陷进屏幕

---

## 🖥️ CRT显示器效果

### 画布容器特效

1. **扫描线**
```css
repeating-linear-gradient(
    0deg,
    rgba(0, 0, 0, 0.15),  /* 暗线 */
    rgba(0, 0, 0, 0.15) 1px,
    transparent 1px,
    transparent 2px
);
```

2. **晕影效果**
```css
radial-gradient(ellipse at center,
    transparent 0%,
    rgba(0, 0, 0, 0.3) 100%
);
```

3. **屏幕辉光**
```css
box-shadow: 
    0 0 20px rgba(78, 204, 163, 0.3),  /* 绿色荧光 */
    0 0 40px rgba(78, 204, 163, 0.2);
```

---

## 📑 标签页设计

### 未激活状态

```css
background: var(--retro-panel);
color: var(--retro-text-dim);
border: 3px solid;
border-bottom: none;  /* 底部无边框 */
```

### 激活状态

```css
background: var(--retro-bg);  /* 与内容区相同 */
color: var(--retro-green);    /* 高亮文字 */
z-index: 10;                  /* 置于最前 */
```

**特殊处理**：激活标签页底部用背景色遮盖边框，产生"连通"效果

---

## ⚙️ 交互元素

### 复选框

```css
/* 未选中 */
background: var(--retro-bg);
border: 3px solid 凹陷边框;
box-shadow: inset 阴影;

/* 选中 */
::after {
    content: '✓';
    color: var(--retro-green);
    font-size: 14px;
}
```

### 下拉框

```css
background: var(--retro-panel-light);
border: 3px solid 凹陷边框;
font-family: var(--pixel-font);
font-size: 9px;
```

### 分隔条

```css
/* 渐变背景 */
background: linear-gradient(90deg,
    暗色边缘,
    面板色,
    高光中央,
    面板色,
    暗色边缘
);

/* 握持纹理 */
::before {
    width: 2px;
    height: 40px;
    background: 暗影;
    box-shadow: 高光偏移;
}
```

---

## 📊 信息显示

### FPS/时间叠加层

```css
background: rgba(42, 36, 56, 0.95);  /* 半透明面板 */
color: var(--retro-green);           /* 绿色荧光文字 */
font-family: var(--mono-font);
font-size: 18px;
letter-spacing: 2px;
text-shadow: 0 0 5px currentColor;   /* 发光效果 */
border: 3px solid var(--retro-border-dark);
```

### 错误提示

```css
background: rgba(202, 78, 78, 0.95); /* 红色警告背景 */
border: 3px solid #8a2d2d;
animation: blink-border 1s infinite;  /* 闪烁边框 */
```

---

## 🎯 节点视图

### 节点卡片

```css
background: var(--retro-panel);
border: 4px solid 凸起边框;
padding: 16px;
box-shadow: 0 4px 8px rgba(0,0,0,0.4);
```

### 端口设计

```css
/* 输入端口（蓝色） */
background: var(--retro-blue);
border-radius: 50%;
width: 12px;
height: 12px;
border: 2px solid var(--retro-border-dark);
position: left;

/* 输出端口（绿色） */
background: var(--retro-green);
/* 其他相同 */
position: right;
```

### 悬浮效果

```css
.node:hover {
    transform: translate(-2px, -2px);  /* 向左上浮起 */
    box-shadow: 
        0 6px 12px rgba(0,0,0,0.5),
        2px 2px 0 var(--retro-blue);   /* 投影偏移 */
}
```

---

## 📜 滚动条

### 轨道

```css
background: var(--retro-bg);
border: 2px solid var(--retro-border-dark);
width: 16px;  /* 复古宽滚动条 */
```

### 滑块

```css
background: var(--retro-panel);
border: 2px solid 凸起边框;
```

---

## 🎬 动画效果

### 编译状态动画

```css
@keyframes blink-border {
    0%, 50%, 100% { border-color: 暗色; }
    25%, 75% { border-color: 亮色; }
}
```

### 按钮按压

```css
transition: all 0.1s;  /* 快速响应 */
```

### 标签页切换

```css
transition: all 0.1s;  /* 即时切换 */
```

---

## 💡 设计原则

### 1. 像素完美对齐

- 所有尺寸使用偶数像素
- 边框统一为2px或4px
- 间距以4px为基准单位

### 2. 拟物化深度

- 使用多层阴影模拟真实厚度
- 渐变方向统一（180deg）
- 边框亮暗对应光源方向（左上光源）

### 3. 配色一致性

- 所有功能色遵循色板
- 灰度层次清晰（暗→中→亮）
- 高对比度文字（满足可读性）

### 4. 交互反馈

- 按钮有明显按压感
- 悬浮状态有视觉变化
- 过渡动画快速（0.1s）

### 5. 怀旧美学

- 像素字体保持锯齿感
- CRT屏幕扫描线
- 绿色荧光效果
- 厚重的边框和阴影

---

## 🔧 技术实现

### CSS变量系统

```css
:root {
    --retro-*: 颜色值;
    --pixel-font: 字体名;
    --mono-font: 字体名;
}
```

**优势**：
- 统一管理配色
- 便于主题切换
- 代码可维护性高

### 渐进增强

```css
/* 基础样式 */
.button { ... }

/* 高级效果 */
.button::before { ... }
.button:hover { ... }
.button:active { ... }
```

### 响应式处理

```css
@media (max-width: 768px) {
    .retro-btn {
        font-size: 8px;   /* 更小字体 */
        padding: 8px 12px; /* 更小内边距 */
    }
}
```

---

## 📸 视觉参考

### 灵感来源

- 🎮 任天堂FC/SFC游戏界面
- 💻 Windows 95/98 拟物设计
- 🖥️ CRT绿屏终端
- 🕹️ 街机游戏机面板

### 设计关键词

- Retro（复古）
- Skeuomorphic（拟物化）
- Pixel Art（像素艺术）
- 8-bit / 16-bit Aesthetic
- CRT Effect（阴极射线管效果）
- Arcade Style（街机风格）

---

## 🎨 定制建议

### 修改配色

1. 编辑 `:root` 中的CSS变量
2. 保持明暗对比度
3. 测试所有交互状态

### 添加新按钮样式

```css
.retro-btn-custom {
    background: linear-gradient(180deg, 亮色, 中间色, 暗色);
    color: 文字色;
    box-shadow: 0 4px 0 投影色, ...;
}

.retro-btn-custom::before {
    border-color: 边框色排列;
}
```

### 调整字体大小

```css
/* 界面元素 */
.retro-btn { font-size: 10px; }
.retro-label { font-size: 9px; }

/* 代码编辑器 */
.CodeMirror { font-size: 16px; }
```

---

## 🚀 未来改进

- [ ] 主题切换系统（多种配色方案）
- [ ] 音效反馈（按钮点击声）
- [ ] 更多CRT效果（色差、曲面）
- [ ] 自定义像素图标库
- [ ] 启动动画（BIOS风格）

---

**设计哲学**：让现代Web应用拥有90年代的灵魂 🎮✨


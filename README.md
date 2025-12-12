# Shader Coding

一个基于WebGL的实时shader编辑和渲染工具，支持多缓存管理和节点视图。

## 功能特性

- 🎨 **实时渲染**：WebGL 2.0/WebGL 1.0 兼容，实时预览shader效果
- 📝 **代码编辑**：基于CodeMirror的GLSL代码编辑器，语法高亮和错误提示
- 🎯 **交互式**：支持鼠标交互，实现动态效果
- 🔄 **多缓存**：支持创建多个渲染缓存，实现复杂shader链
- 📊 **节点视图**：可视化节点编辑模式，直观管理shader依赖关系
- 💾 **项目管理**：支持保存、导入、导出项目
- 📱 **响应式**：自适应不同屏幕尺寸和宽高比

## 快速开始

### 安装依赖

```bash
# 克隆项目
git clone <repository-url>
cd shaderCoding

# 启动本地服务器（推荐使用Python 3）
python3 -m http.server 8000

# 或者使用Python 2
python -m SimpleHTTPServer 8000
```

### 访问应用

打开浏览器访问：`http://localhost:8000/shaderCoding/`

## 项目结构

```
shaderCoding/
├── index.html          # 主页面文件
├── main.js             # 主应用逻辑
├── renderer.js         # WebGL渲染引擎
├── editor.js           # 代码编辑器组件
├── tabs.js             # 标签页管理器
├── nodeview.js         # 节点视图组件
├── package.json        # 项目配置
├── README.md           # 项目说明
└── .gitignore          # Git忽略文件
```

## 使用说明

### 基本操作

1. **播放控制**：使用播放、暂停、停止按钮控制渲染
2. **画布比例**：选择不同的宽高比适应不同显示需求
3. **代码编辑**：在编辑器中编写GLSL代码，支持自动编译
4. **鼠标交互**：在画布上按下鼠标移动，查看交互效果

### 缓存管理

- **新建缓存**：点击"新建缓存"创建新的渲染缓存
- **切换缓存**：点击标签页在不同缓存间切换
- **依赖管理**：在节点视图中设置缓存间的依赖关系

### 项目操作

- **保存**：将当前项目保存到浏览器本地存储
- **导出**：将项目导出为JSON文件
- **导入**：从JSON文件导入项目

## GLSL Uniform变量

在shader代码中可以使用以下uniform变量：

- `iResolution` - 画布分辨率 (vec3)
- `iTime` - 运行时间 (float)
- `iFrame` - 帧计数器 (int)
- `iMouse` - 鼠标位置和状态 (vec4)
- `iChannel0-3` - 渲染缓存纹理 (sampler2D)

## 开发说明

### 技术栈

- **前端**：原生JavaScript (ES6+ modules)
- **图形**：WebGL 2.0 / WebGL 1.0
- **编辑器**：CodeMirror
- **样式**：Tailwind CSS
- **构建**：无需构建，直接使用ES6模块

### 浏览器支持

- Chrome 60+
- Firefox 55+
- Safari 11+
- Edge 79+

## 许可证

MIT License
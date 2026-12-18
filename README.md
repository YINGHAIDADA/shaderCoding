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
- **采样帧**：`NOW` 读取本帧结果，`PREV` 读取上一帧。自反馈与 Main 输入始终使用上一帧，节点中以虚线表示。
- **格式**：默认 `RGBA8`。带符号或大范围数据可选 `RGBA16F`，相机矩阵等高精度数据可选 `RGBA32F`。浮点格式取决于浏览器的 WebGL 2 扩展支持。

### 渲染性能

- `SCALE` 默认 `1x`。`CUSTOM` 支持 0.25–2 倍；`AUTO 30/60/120` 按目标帧率在原始尺寸的 25%–100% 间调整，最长边为 2048 像素。实际帧率仍受屏幕刷新率和 GPU 负载限制。
- 在 Buffer 的 `RES` 中选择跟随画布、75% / 50% / 25% 或固定尺寸。`iResolution` 和 `iMouse` 使用当前 Pass 的像素坐标。跨尺寸采样优先用归一化 UV；使用 `texelFetch` 时需按来源纹理尺寸换算坐标。改变尺寸会重建对应历史纹理，依赖连续状态的模拟建议使用固定尺寸。
- `PROFILER` 展示帧率曲线、CPU 提交耗时、GPU 帧耗时、各 Pass 耗时、编译时间、绘制次数、缓存命中率和纹理显存估算。GPU 整帧与各 Pass 分开异步抽样，不能直接相加；不支持 GPU 计时的设备显示 `—`。开启时节点也显示耗时。
- 未被 Main 采样的 Buffer 不参与绘制。静态内容在输入改变时更新；`IDLE` 表示画面无需持续更新。暂停后可用 `STEP` 绘制单帧，打开示例库或切到后台会挂起主画布。
- `SHOT` 可按当前画质截图，也可独立选择 `1x` / `2x` 输出 PNG，项目 JSON 保留画质设置。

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
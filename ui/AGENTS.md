# ui/ — WebView 前端（零依赖原生 HTML/CSS/JS）

> 父级：[项目根 AGENTS.md](../AGENTS.md)。文件增删改名必须同步本清单。

## 成员清单

| 文件 | 职责 |
|---|---|
| index.html | 主窗口模板：标题栏与引擎徽章、工具栏、应用网格、空态、运行时引导卡、状态栏、拖拽覆盖层、右键菜单、toast 容器、欢迎弹窗 |
| settings.html | 设置窗口模板：运行时、MCP 服务、通用、诊断四组与保存按钮 |
| screen.html | 投屏窗口模板：画布、隐形输入框、断开按钮 |
| css/main.css | 三个窗口共用的样式：token、基础组件、设置表单、投屏、引导卡与下载条 |
| css/launcher.css | 主窗口专用样式：工具栏、网格与卡片、徽章、状态栏、toast、右键菜单、拖拽覆盖层、欢迎弹窗 |
| js/main.js | 主窗口编排：拖入与文件选择安装、`--launch` 与深链接启动流、引擎状态轮询、引导卡、创建投屏窗口与设置窗口 |
| js/launcher.js | 启动器渲染：应用网格、搜索、右键菜单、toast、欢迎弹窗 |
| js/settings.js | 设置窗口：读写设置、MCP 卡片、诊断区、开机自启 |
| js/screen.js | 投屏窗口：WebSocket 收帧、AnnexB 转 AVCC、WebCodecs 解码、鼠标与键盘注入、尺寸记忆、断线重连 |
| core/apk.js | 上游 apk.js 移植：解析编排，产出包名、版本、入口 Activity、图标、ABI |
| core/zip.js | 上游 zip.js 移植：只读 ZIP，按需解压单条目 |
| core/axml.js | 上游 axml.js 移植：二进制 AndroidManifest 解析 |
| core/arsc.js | 上游 arsc.js 移植：resources.arsc 精简解析 |
| core/pkgname.js | 上游 pkgname.js 移植：包名校验 |
| core/buf.js | Buffer 读面 shim，上游解析器的字节读取依赖它 |
| core/inflate.js | `DecompressionStream('deflate-raw')` 封装，替代 Node zlib |
| core/apksys.js | fs 唯一出口：Tauri invoke 桥的适配层，可注入 Node 实现做 parity |

## 对外接口

- 本目录被 `src-tauri/tauri.conf.json` 的 `build.frontendDist` 引用为静态资源根，没有构建步骤。
- 解析链入口：`core/apk.js` 的 `parseApk(path)`。fs 只经 `core/apksys.js` 访问。
- 窗口清单：

| 窗口 label | 模板与脚本 | 创建者 |
|---|---|---|
| `main` | index.html，加载 main.js 与 launcher.js | tauri.conf.json |
| `settings-main` | settings.html，加载 settings.js | 托盘菜单或 main.js |
| `screen-main` | screen.html，加载 screen.js | main.js |

- 窗口间事件 `screen-restart`：main.js 的 openScreenWindow() 聚焦已存在的投屏窗口时发出。screen.js 收到后，若没有进行中的会话就重建一路。引擎停机或崩溃后没关的投屏窗口靠它恢复画面。
- 取已存在的窗口用 `WebviewWindow.getByLabel(label)`，不存在返回 null。打包进应用的 API 没有 `fromLabel`，调用它会抛 TypeError，界面无任何提示。

- 调用的 Rust 命令与监听的事件，见 [src-tauri/AGENTS.md](../src-tauri/AGENTS.md)。

## 约定

- 零依赖：不引框架、不建打包链。单文件 ≤ 800 行。
- 样式 token 定义在 `css/main.css` 的 `:root`，命名 `--类型-名称-状态`（如 `--color-primary-hover`），禁止硬编码魔法值。
- core/ 的移植文件与上游逐行对齐，只做 async 化与 ESM 改写。上游修 bug 时可以直接 diff 同步。
- 上游 png.js、store.js 没有移植，对应能力在 Rust 的 `launcher.rs`、`apps.rs`、`settings.rs`。container.js（会话裁剪）也没有移植。不要误以为文件缺失。
- 改 `core/` 后跑 parity 回归：`node tools/m1-parity/parity.mjs <apk>`。需要 Node.js 22 或更高版本，且先把上游 clone 到 `upstream/`。

## 已知限制

- 界面只有一个投屏窗口（label `screen-main`），对应一路投屏会话（label `main`）。Rust 侧的多会话能力界面没有用上。
- WebCodecs 只接 H.264（`avc1`）。
- 投屏窗口的尺寸按窗口记忆，不分应用。
- `.xapk`、`.apks` 没有 `AndroidManifest.xml`，`parseApk` 直接报错。
- 鼠标只支持单点触摸，没有双指缩放。

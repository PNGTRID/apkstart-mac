# 路线图 M0-M8

> M0-M8 全部完成。M7、M8 是 M6 之后追加的两个里程碑。
> 新需求先登记到「遗留待办清单」，再排期实现。

## 进度总览（2026-12-10 校订）

| 里程碑 | 状态 |
|---|---|
| M0 脚手架 | ✅ 完成（CI 绿） |
| M1 壳层移植 | ✅ 完成（抖音 365MB/47162 条目 parity PASS） |
| M2 运行时引擎 | ✅ 完成（冷启约 12 秒，adb 可用。本地快照存盘不可用，见 `engine.rs` 头注释。规划项的落地差异见 M2 节） |
| M3 投屏窗口层 | ✅ 完成（34fps 峰值、注入实证、多会话双路 PASS。黑屏三连根因已修，键盘文本注入含中文已修） |
| M4 Mac 原生体验 | ✅ 完成（包装器、深链接、自启、文件关联、托盘经用户点验。共享目录同步随 M6 落地） |
| M5 MCP 服务端 | ✅ 完成（rmcp 3.11 + Streamable HTTP 7715 + token 鉴权 + 15 工具 A/B 分级 + 审计。M8 增至 16 工具） |
| M6 打磨分发 | ✅ 完成（GitHub Release 流水线、ad-hoc 签名、Gatekeeper 与 x86 文案、统一设置页、空闲看门狗、sharer 双向同步、MCP scrcpy 快路径。ad-hoc 签名 v0.1.1 起生效，v0.1.0 漏配，见遗留清单 #1；updater 待有账号后启） |
| M7 启动器对齐 | ✅ 完成（主窗口升级为应用启动器：apps.json 持久化、应用网格、拖入即装、搜索、徽章、状态栏、右键菜单、欢迎弹窗） |
| M8 启动器精简 | ✅ 完成（三模板拆分、主窗口瘦身、安装进度反馈、剪贴板双向同步、MCP `get_clipboard`） |

发布对应关系：v0.1.0（2026-11-18）对应 M7。

## 遗留待办清单

> 跨里程碑的零散项统一收敛于此。完成一项删一行。

### 发布

1. **v0.1.1 待发版**（[#1](https://github.com/PNGTRID/apkstart-mac/issues/1)）。版本内容三块：签名修复、M7 的三处启动器缺陷、M3 的三处投屏缺陷，后两块的清单见各里程碑的「落地差异」。签名修复已落盘，本地打包验收通过：`codesign --verify --deep --strict` 通过，flags 为 `adhoc,runtime`。v0.1.0 的发布包仍然未签名，在 v0.1.1 发出之前，新下载的用户会继续遇到「已损坏」。发版后回复 issue 报告者并关闭 issue。根因见 [docs/02 §6](02-architecture.md#6-分发与签名)。

### 待用户点验

2. M8 的设置窗口布局。
3. M8 的安装进度提示。触发方式是把 APK 拖进主窗口；MCP 安装不发进度事件。
4. M4、M7 的操作手感，归日常使用反馈。

### 规划过、未实现

> 未排期。做不做由用户拍板。

9. 复用本机 Android Studio SDK（[docs/01 §6](01-research-apkstart.md#6-轻量化结论)，README 决策 4）。
10. 运行时镜像源测速选优。现为 `dl.google.com` 单源。
11. Intel Mac 与 x86_64 镜像。运行时与镜像固定 arm64。
12. Rust 侧 ffmpeg 软解降级。触发条件是「WebCodecs 不达标」，未发生。
13. Android freeform 多窗口，一应用一窗。现为单实例单 AVD，一个投屏窗口。
14. `.xapk`、`.apks` 拆分包安装。现已在解析阶段报错。
15. MCP `list_changed` 实时通知。A/B 切换现在是「下次 `tools/list` 生效」，调用点即时拒绝已生效。rmcp `LocalSessionHandle` 的通知链路复杂度不成比例，暂缓。
16. MCP token 重置命令与可配置端口。端口现在是常量 7715。

### 真机点验新发现的缺陷

> 2026-12-10 修启动器缺陷时真机点验发现。未修的留在这里，做不做由用户拍板。

20. **没有单实例保护**（已复现）。主程序在运行时再次执行主程序，会起第二个实例。桌面快捷方式包装器的启动脚本 `exec 主程序 --launch 包名` 就是这种启动方式。已实测：第二个实例的 MCP 服务因端口冲突起不来。按代码推断，托盘会出现两个图标，任一实例「退出」都会关掉共用的模拟器。修复要引入单实例插件，属新依赖，先征得同意。

## M0 脚手架（0.5 天）

- clone 上游到 `upstream/`（只读参考：不改、不提交、写进 .gitignore）
- Tauri 2 init（Rust + 静态 UI）、目录骨架、CI（lint + build）
- 补 AGENTS.md 知识图谱表

验收：`tauri dev` 起一个空窗口；CI 绿。

## M1 壳层移植（2-3 天）

- 移植 zip / axml / arsc / png / apk / store 到 webview 上下文
- Rust 侧 fs 桥（文件块读取 IPC）
- 安装流水线打通：解析 APK → 展示名称/图标/ABI

验收：解析真实 APK 与上游结果一致（拿同一个 APK 两边对比）。

落地差异：实际移植的是 zip / axml / arsc / pkgname / apk，另加 buf / inflate / apksys 三个基建文件。png.js、store.js 没有移植，图标转换与清单持久化改由 Rust 模块承担。

## M2 运行时引擎（3-5 天）

- Rust engine：emulator 进程托管、HVF 探测、AVD/快照、/data 建盘（参考上游自造 ext4 逻辑：4KB block + FBE + SELinux 标签）
- 下载器：整包下载 + 断点续传 + 源测速；Android Studio SDK 复用检测
- arm64-v8a / x86_64 镜像选择逻辑

验收：headless 冷启动进安卓桌面，adb 连通；命中快照启动 ≤ 上游量级。

落地差异：

- `/data` 建盘没做。emulator 首启用镜像自带的 `userdata.img` 生成数据盘。
- 源测速与 SDK 复用检测没做。运行时固定从 `dl.google.com` 下载到自有目录。
- 镜像只落了 arm64-v8a，x86_64 没做。

## M3 投屏窗口层（1-2 周，风险大头）

- scrcpy 协议接入：video stream + control socket
- WebCodecs 解码渲染进 WebviewWindow；freeform 多窗
- 输入注入 + 延迟调优；窗口模式拖拽缩放、按应用记忆尺寸、全屏居中

验收：≥30fps、输入体感 <100ms、多窗互不干扰。
不达标降级路径：Rust 侧软解（ffmpeg）再上屏。

落地差异：

- freeform 多窗没做。验收里的「多窗」实测为多会话双路并发。
- 窗口尺寸按窗口记忆，不分应用。
- ffmpeg 降级没做。WebCodecs 达标，降级条件未触发。
- 真机点验发现的三处缺陷已修复——「断开投屏」按钮关不掉窗口、引擎停机后旧投屏窗口停在最后一帧、已打开的投屏窗口不会被主窗口聚焦。v0.1.0 带着这三处缺陷发布，v0.1.1 起修复。现在视频流结束时回收会话，主窗口聚焦旧投屏窗口时通知它重建会话。

## M4 Mac 原生体验（2-3 天）

- .app 包装器生成器 + ICNS 转换（桌面图标）
- Info.plist 文件关联（双击 .apk/.xapk/.apks 即装）
- URL scheme、托盘、开机自启（SMAppService）、菜单栏规范
- 共享目录双向同步

验收：装 APK 出桌面图标，双击直达独立窗口；Spotlight 搜应用名可直达。

落地差异：

- 开机自启经 tauri-plugin-autostart 的 LaunchAgent 实现，没用 SMAppService。
- `.xapk`、`.apks` 已声明文件关联，但只有单个 `.apk` 能安装。
- 投屏窗口全局一个，所有应用共用。

## M5 MCP 服务端（2-3 天）

- rmcp + Streamable HTTP + 127.0.0.1 + token 鉴权
- 15 工具按 A/B 分级，设置页降级开关，审计日志

验收：见 [docs/03 §6](03-mcp-design.md#6-验收)。Agent 零人工干预完成「装 → 启 → 看 → 点 → 确认」闭环。

落地差异：M8 增加 `get_clipboard`，工具总数变为 16。

## M6 打磨分发（2-3 天）

- 打包：ad-hoc 签名 DMG（2026-11-18 拍板：无 Apple Developer 账号，公证/updater 推迟）、GitHub Release CI
- Gatekeeper 中文引导文案；x86-only 应用不支持的中文说明（UI 警告 + 安装错误翻译）
- 统一设置页（GPU 模式 / 内存 / 空闲自动关机 / 共享目录 / MCP 权限收拢）；空闲回收看门狗
- 共享目录双向同步 sharer（~/ApkStartShared ↔ /sdcard/ApkStartShared，上游双 mtime 增量语义）
- MCP 输入快路径（scrcpy control）；输入延迟采样；wrapper 日志迁 logs_dir

验收：另一台干净 Mac 下载 DMG → Gatekeeper 放行 → 首启下载运行时跑通；深链接 / 文件关联在打包产物上实证生效。

落地差异：

- ad-hoc 签名在 v0.1.0 没有生效：漏配 `signingIdentity`，打包器静默跳过签名。v0.1.1 起生效，见遗留清单 #1。
- x86-only 应用在安装前直接拦截，不只是警告。

## M7 启动器对齐（P0+P1+P2，2026-11-18 完成）

- 对比上游截图与源码后拍板：主窗口从解析壳升级为应用启动器（上游 15 设置分组 / 网格 / 欢迎弹窗的 Mac 对齐版）
- apps.json 持久化（apps.rs：原子写 / upsert 保用户态 / 排序在数据层 / 前台 running / 设备清单自动补录）
- 主流程闭环补齐：解析 → 安装（install_core 共享 + 中文错误翻译 + 全局互斥）→ 网格卡片 → 单击启动（引擎自动点火 + 投屏联动）
- 启动器体验：搜索 / 标题栏徽章五态 / 底部状态栏 / 空态引导 / 文件选择器（tauri-plugin-dialog）/ toast
- 增强：右键菜单七项（打开/关闭/快捷方式/置顶/定位 APK/清数据/卸载）/ 欢迎弹窗（时段问候+统计+提示+一天一次）
- 明确不做：APK 备份副本、按键映射（游戏向）、软件更新提示（无账号）

验收：拖入 APK 即装出卡片、单击自动开机启动、MCP 与 UI 安装清单一致、右键七项全通。

落地差异：M7 引入的三处缺陷已修复——`stopped` 态点卡片不点火、右键「关闭应用」缺 Rust 命令、网格图标不显示。v0.1.0 带着这三处缺陷发布，v0.1.1 起修复。设备清单补录的条目没有图标，网格显示首字母。

## M8 启动器精简（2026-11-18 完成）

> 起因：用户反馈「上游安装/启动页面好使，我们太复杂」+ 投屏窗口浮出 MCP 卡
> （CSS 隐藏清单第二次翻车：launcher.css 与 main.css 各管一半清单，mcp-card 两边都没藏）。

- **三模板拆分**（根治类）：index.html（启动器）/ settings.html（设置+MCP+诊断）/
  screen.html（投屏）各一 html，窗口只含自己的元素；两份「display:none 隐藏清单」
  全废，body class 只留布局钩子；screen/settings.js 自启动（不再经 main.js 分流）
- **主窗口瘦身**（对齐上游「运行时隐形」）：runtime-card 六按钮调试台 → 三态引导卡
  （未部署引导/下载进度/失败重试；正常态整卡隐藏，状态栏承载文案）；「启动安卓」
  删（自动点火覆盖）；「检查环境/日志/停止」迁设置页；「投屏」缩为状态栏小按钮；
  pid/phase 调试文案删
- **设置页扩充**：MCP 服务卡（端点/Token/权限）+ 诊断区（probe 清单/日志/停止引擎）
- **安装进度反馈**：install_core 拆 push+pm install（apps.rs），push 阶段流式解析
  adb `[NN%]` 行发 install-progress 事件（≥1% 节流）；toast 升级（进度条/不确定态
  条纹/sticky 句柄/多文件 (n/m) 序号）；MCP 调用传 None 不发事件
- **剪贴板双向同步**（用户痛点追加项）：control socket 拆读写半 + 剪贴板泵——
  安卓复制（clipboard_autosync 推送）→ pbcopy 进本机剪贴板；投屏窗 Cmd/Ctrl+V →
  pbpaste → SET_CLIPBOARD(paste=1) server 自动粘贴；last 缓存防回环；零新依赖
  （macOS 自带 pbcopy/pbpaste，纯文本）；实测 type_text 中文链路 pbpaste 同步成功
- 托盘设置窗口 URL 改 settings.html；窗口高度 560→720（诊断区占位）

验收：clippy -D warnings + cargo build + geb-lint + node --check 全绿；运行时点验归用户。

点验记录：主窗口、投屏窗口、MCP 闭环（`launch_app` → `screenshot`）、剪贴板同步已实测通过。设置窗口布局与安装进度提示待用户点验（遗留清单 #2、#3）。

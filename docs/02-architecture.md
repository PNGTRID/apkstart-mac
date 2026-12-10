# apkstart-mac 架构

> 本文只写已落地的结构。决策见 [README「已拍板的决策」](../README.md#已拍板的决策)。规划过但未实现的事项见 [docs/04 遗留待办清单](04-roadmap.md#遗留待办清单)。

## 1. 技术栈

- 框架：Tauri 2。Rust 主进程 + WKWebView 渲染。
- UI：原生 HTML / CSS / JS，零依赖，无构建步骤。`tauri.conf.json` 的 `frontendDist` 直接指向 `ui/`。
- Rust 依赖（`src-tauri/Cargo.toml`）：

| crate | 用途 |
|---|---|
| tauri 2（tray-icon、protocol-asset） | 应用框架、托盘、asset 协议 |
| tauri-plugin-deep-link / autostart / dialog | 深链接、开机自启、文件选择器 |
| tokio | 异步运行时与子进程 |
| rmcp 3.11 + axum 0.8 | MCP 服务端。axum 承载 rmcp 的 Streamable HTTP 服务 |
| reqwest 0.12（rustls） | HTTP 下载 |
| serde / serde_json | 序列化 |
| tracing / tracing-subscriber | 日志 |

- 直接调用的系统工具：`adb`、`emulator`、`sips`、`iconutil`、`pbcopy`、`pbpaste`、`ditto`、`shasum`、`df`、`sysctl`、`pgrep`、`ps`、`pkill`、`open`。

## 2. 进程与分层

```text
┌─ WKWebView（三个窗口，见 §3）
│    ui/        原生 HTML / CSS / JS
│    ui/core/   APK 解析器，移植自上游：zip / axml / arsc / pkgname / apk
│    WebCodecs 解码投屏视频帧
│    经 tauri invoke（命令）与 event（事件）访问 Rust
├─ Rust 主进程（src-tauri/src/）
│    lib.rs       组装层：命令注册、常驻任务、托盘、退出兜底
│    fsbridge.rs  只读文件桥，供 APK 解析器读文件
│    apps.rs      应用清单 apps.json、安装核心、图标落盘
│    launcher.rs  .app 包装器生成、按包名启动应用
│    engine.rs    AVD 配置、emulator 进程托管、adb 原语
│    scrcpy.rs    投屏桥：scrcpy-server 托管、视频帧推送、控制注入、剪贴板同步
│    ws.rs        最小 WebSocket 服务端
│    dl.rs        运行时下载器
│    doctor.rs    环境探测
│    sharer.rs    共享目录双向同步
│    settings.rs  统一设置 settings.json
│    mcp/         MCP 服务端（见 docs/03）
│    layout.rs    数据目录布局、运行时组件坐标
│    error.rs     统一错误类型 AppError
│    util.rs      SHA-1、base64
└─ 外部进程
     emulator（QEMU，headless）
     adb
     scrcpy-server（运行在安卓内）
```

**JS 解析器留在 WebView 的理由**：APK 解析只读 ZIP 中央目录，数据量小，IPC 开销可忽略。这些解析器是上游最经测试的资产，不值得为省一层 IPC 把它们重写成 Rust。

**Rust 层的职责**：文件读写、外部进程、网络下载、MCP 服务。Rust 层不做 APK 语义解析。

**第二个可执行文件 `m2ctl`**：`src-tauri/src/bin/m2ctl.rs` 与主程序共用同一个 lib crate，不经 GUI 直接调用引擎与投屏模块，供脚本化验收使用。打包时随主程序进入 `Contents/MacOS/`。

## 3. 窗口层

上游用 SetParent 把模拟器窗口嵌进应用窗口。macOS 不允许跨进程嵌入 NSWindow，本项目改为「headless 模拟器 + scrcpy 投屏」。

### 3.1 三个窗口

| 窗口 label | 模板 | 创建者 | 说明 |
|---|---|---|---|
| `main` | `index.html` | `tauri.conf.json` | 启动器。960×640，最小 720×480 |
| `settings-main` | `settings.html` | 托盘菜单「设置…」或主窗口脚本 | 设置。560×720，不可缩放，单例 |
| `screen-main` | `screen.html` | 主窗口脚本 | 投屏。默认 480×854，最小 270×480 |

每个窗口加载自己的脚本：`main.js` + `launcher.js`、`settings.js`、`screen.js`。三个模板不共享 DOM。

### 3.2 投屏链路

1. 主窗口调用 `scrcpy_start`。Rust 把 `scrcpy-server` 推进安卓，用 `adb reverse` 建立反向通道。
2. 安卓内的 scrcpy-server 用 MediaCodec 编出 H.264 视频。参数：`max_size=1280`、`video_bit_rate=8000000`、`max_fps=60`、`audio=false`、`clipboard_autosync=true`。
3. Rust 收帧、剥掉协议头，经本机 WebSocket（`127.0.0.1` 随机端口）推给投屏窗口。每帧的格式是 8 字节大端 pts 加 AnnexB 数据。
4. 投屏窗口把 AnnexB 转成 AVCC，用 `VideoDecoder`（`avc1` + `avcC`）解码，画到 canvas。

设备分辨率 720×1280。界面只用一路投屏会话（label `main`）。Rust 侧的会话表按 label 区分多路会话，每路只接一个客户端。

### 3.3 输入注入

投屏窗口经同一条 WebSocket 发 JSON 指令，Rust 编码成 scrcpy control 消息：

| 指令 `t` | scrcpy 消息类型 | 用途 |
|---|---|---|
| `touch` | TOUCH | 鼠标按下、移动、松开 |
| `scroll` | SCROLL | 滚轮 |
| `key` | KEYCODE | 映射键按下、松开 |
| `text` | INJECT_TEXT 或 SET_CLIPBOARD | 键盘输入 |
| `setclip` | SET_CLIPBOARD | Cmd/Ctrl+V 粘贴 |

文本注入按字符分流：纯 ASCII 走 INJECT_TEXT。含非 ASCII 字符时走 SET_CLIPBOARD 并触发粘贴，副作用是覆盖安卓剪贴板。

投屏窗口的键位：F11 切换全屏。Cmd/Ctrl+V 粘贴。Backspace、Delete、Enter、Tab、Esc、Home、方向键映射到对应的 Android 键码。其余按键进入隐形输入框，中文输入法组合结束后整串下发。

### 3.4 窗口行为

- 投屏窗口记住上次的尺寸，存在 localStorage 的 `screen-win-size` 键。
- 关闭投屏窗口时先停止投屏会话，模拟器继续运行。
- WebSocket 断开后自动重连，最多 5 次，间隔依次是 2、4、6、8、10 秒。
- 模拟器停机或崩溃时视频流结束。Rust 回收这一路会话并关闭 WebSocket，投屏窗口因此进入自动重连。设备不在时重连失败，窗口显示「模拟器未运行」的提示。
- 主窗口聚焦已打开的投屏窗口时发 `screen-restart` 事件。投屏窗口没有进行中的会话就重建一路。停机后重新开机，旧投屏窗口靠它恢复画面。

## 4. Mac 原生体验

- **桌面快捷方式**：`launcher.rs` 为每个应用生成 `~/Applications/ApkStart/<应用名>.app`。包内的 `launch` 脚本执行主程序并带 `--launch <包名>`。图标用 `sips` 缩放出 iconset，再用 `iconutil` 打包成 `.icns`。`~/Applications` 被 Spotlight 索引。
- **文件关联**：`tauri.conf.json` 的 `fileAssociations` 声明 `.apk`、`.xapk`、`.apks`。只有单个 `.apk` 能安装，拆分包在解析阶段报错。
- **深链接**：scheme 是 `apkstart`。应用运行期间收到 `apkstart://launch/<包名>`，转成 `launch-request` 事件交给主窗口。
- **启动参数**：`--launch <包名>` 启动指定应用。`--screen` 启动后直接打开投屏窗口。位置参数传 APK 路径。
- **托盘**：菜单三项，「显示主界面」「设置…」「退出」。
- **开机自启**：`tauri-plugin-autostart`，在 macOS 上用 LaunchAgent 实现。
- **共享目录**：`~/ApkStartShared` 与 `/sdcard/ApkStartShared` 双向同步。每 15 秒巡检一次，先推后拉，按大小与修改时间判断增量。冲突时本地优先。删除不传播。单文件上限 512 MB，目录深度上限 6。
- **空闲自动关机**：默认关闭。开启后，没有投屏会话且 MCP 设备操作超过设定分钟数时自动停机。每 60 秒检查一次。
- **停机**：一律走 `adb emu kill`，保证用户数据完整落盘。禁止对 qemu 发 SIGTERM 或 SIGINT。emulator 的 gRPC 清理线程会因此竞态崩溃，还可能损坏磁盘镜像。

## 5. 运行时与数据目录

### 5.1 运行时组件

运行时从 `dl.google.com` 单一下载源下载到数据目录，不依赖本机是否装有 Android SDK。

| 组件 | 版本 | 下载体积 | 校验 |
|---|---|---|---|
| platform-tools | r37.0.1 | 16 MB | SHA-1 |
| emulator | build 16740729，darwin-aarch64 | 416 MB | SHA-1 |
| 系统镜像 | android-35，google_apis_playstore，arm64-v8a，r08 | 1.8 GB | 无清单摘要，靠 zip 完整性与 emulator 启动自校验 |
| scrcpy-server | v2.4，首次投屏时从 GitHub Releases 下载 | 69 KB | 字节数 |

组件坐标与 SHA-1 定义在 `layout.rs`。升级运行时先改这里。

下载器（`dl.rs`）：4 分块并行，Range 请求断点续传，每块最多重试 5 次，`ditto` 解压后落位。

### 5.2 安卓虚拟设备

`engine.rs` 每次启动重写 AVD 配置，不依赖 Java 工具链。

| 项 | 值 |
|---|---|
| AVD 名 | `apkstart` |
| CPU | 4 核，arm64 |
| 内存 | 默认 3072 MB，可改为 2048 MB 或 4096 MB |
| 屏幕 | 720×1280，320 dpi |
| data 分区 | 6 GB |
| GPU | `-gpu host`。「自动」档启动失败时降级为 `swiftshader_indirect` |
| 网络 | `-netdelay none -netspeed full`。DNS 指向 223.5.5.5 与 119.29.29.29 |
| 摄像头与麦克风 | 关闭 |

emulator 以 `-no-window -no-boot-anim -snapshot apkstart` 启动。emulator 37.2 在 headless 模式下不保存本地 quickboot 快照，启动依赖镜像自带的 downloadable snapshot。

单实例单 AVD：主程序只托管一台模拟器。主程序启动时发现存活的 qemu 进程会直接接管。

### 5.3 数据目录

根目录是 `~/Library/Application Support/apkstart-mac/`。程序目录与数据目录分离，更新应用不丢数据。

```text
~/Library/Application Support/apkstart-mac/
├─ runtime/            emulator、platform-tools、system-images、scrcpy-server.jar
├─ avd/                apkstart.ini 与 apkstart.avd/（含 snapshots）
├─ android-user/       emulator 的 ANDROID_USER_HOME
├─ downloads/          下载临时文件。MCP install_apk 的 URL 下载也落在这里
├─ logs/               emulator.log、mcp-audit.jsonl、wrapper.log
├─ icons/              应用图标
├─ apps.json           应用清单
├─ settings.json       设置
├─ mcp-token           MCP token，权限 0600
└─ shared-state.json   共享目录同步状态
```

数据目录之外有两个目录：桌面快捷方式在 `~/Applications/ApkStart/`，共享目录在 `~/ApkStartShared/`。

## 6. 分发与签名

- **渠道**：GitHub Release。推送 `v*` tag 触发 `.github/workflows/release.yml`，tauri-action 打包并上传。
- **持续集成**：`.github/workflows/ci.yml` 在 macOS 上跑 clippy 与 build。
- **平台**：只发 aarch64 产物。`minimumSystemVersion` 是 13.3。
- **签名**：没有 Apple Developer 账号，不走 Developer ID 签名与公证。`tauri.conf.json` 的 `bundle.macOS.signingIdentity` 设为 `"-"`，tauri-bundler 以 ad-hoc 身份签名，产物带 hardened runtime。ad-hoc 签名的包首次打开仍需用户在「系统设置 → 隐私与安全性」里点「仍要打开」。
- **签名验收**：`codesign --verify --deep --strict <app>` 通过，且 `codesign -dvv <app>` 的 `flags` 不含 `linker-signed`。`signingIdentity` 不能删：不配该字段时 tauri-bundler 静默跳过签名，构建照样成功，包只有链接器自动打上的裸签名（`flags=adhoc,linker-signed`），带隔离标记打开时被 Gatekeeper 判为「已损坏」。v0.1.0 因此中招（[#1](https://github.com/PNGTRID/apkstart-mac/issues/1)），v0.1.1 起修复。
- **更新**：Tauri updater 推迟。ad-hoc 签名下不可用，待有 Apple Developer 账号后再启用。

## 7. 明确不做

- Windows 版。上游已有。
- SwiftUI / AppKit 全重写。
- 自造 Agent 协议。统一用 MCP。
- iOS 侧功能。

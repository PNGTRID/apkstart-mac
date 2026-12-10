# ApkStart for Mac

[![CI](https://github.com/PNGTRID/apkstart-mac/actions/workflows/ci.yml/badge.svg)](https://github.com/PNGTRID/apkstart-mac/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/PNGTRID/apkstart-mac)](https://github.com/PNGTRID/apkstart-mac/releases)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

在 Mac 上运行安卓应用的桌面运行器，移植自 Windows 项目 [apkstart](https://github.com/RoutineMiku/apkstart)（MIT 协议）。把 APK 拖进窗口即完成安装，应用在独立的投屏窗口里运行。内置 MCP 服务端，AI Agent 连接后能安装应用、查看屏幕、点按操作。

## 功能特性

| 能力 | 说明 |
|---|---|
| 拖入即装 | 拖进主窗口、点「安装 APK」选择文件、在 Finder 双击，三种入口走同一条安装流程，推送阶段显示百分比 |
| 应用启动器 | 主窗口是应用网格，支持搜索（Cmd/Ctrl+F）、置顶、右键菜单 |
| 投屏窗口 | 安卓画面显示在独立窗口：鼠标点击拖动即触摸，滚轮即滑动，键盘直接打字，支持本机输入法，F11 全屏 |
| 桌面快捷方式 | 右键卡片生成 `~/Applications/ApkStart/<应用名>.app`，双击直达，Spotlight 可搜 |
| 剪贴板互通 | 安卓复制的内容自动写入 Mac 剪贴板；投屏窗口按 Cmd/Ctrl+V 把 Mac 剪贴板粘贴进安卓 |
| 共享目录 | `~/ApkStartShared` 与安卓 `/sdcard/ApkStartShared` 双向增量同步 |
| 系统集成 | 托盘常驻、开机自启、空闲自动关机、GPU 渲染模式与内存设置 |
| 自动化入口 | 深链接 `apkstart://launch/<包名>`、启动参数 `--launch <包名>`、MCP 服务端 |

右键菜单包含：打开应用、关闭应用、创建桌面快捷方式、固定到顶部、打开 APK 所在位置、清除应用数据、卸载。

## 系统要求

- Apple Silicon Mac。运行时与系统镜像固定为 arm64，不支持 Intel Mac。
- macOS 13.3 或更高版本。
- 首次准备运行时下载约 2.2 GB：系统镜像 1.8 GB、模拟器 416 MB、platform-tools 16 MB。磁盘预留约 12 GB。
- 网络能访问 `dl.google.com`（运行时）和 `github.com`（投屏组件 scrcpy-server）。

## 下载与安装

1. 从 [Releases](https://github.com/PNGTRID/apkstart-mac/releases) 下载 `.dmg`，把 `apkstart-mac.app` 拖进「应用程序」。
2. 首次打开会被 Gatekeeper 拦截，因为应用没有 Apple 公证。按系统版本放行：
   - **macOS 15 及以上**：先双击应用触发拦截，再打开「系统设置 → 隐私与安全性」，在「安全性」一栏点「仍要打开」。
   - **macOS 13 / 14**：右键点击应用，选「打开」，在弹窗里再点「打开」。
3. 启动后主窗口显示「安卓运行时未部署」引导卡，点「准备运行时」开始下载。下载支持断点续传。

> [!IMPORTANT]
> v0.1.0 的安装包没有做代码签名，首次打开会被 Gatekeeper 判为「已损坏，无法打开」，看不到上面的验证弹窗。v0.1.1 起已修复，重新下载最新版即可。仍要用 v0.1.0 的话，在终端执行下面的命令解除隔离，之后可以正常打开：
>
> ```bash
> xattr -dr com.apple.quarantine /Applications/apkstart-mac.app
> ```
>
> 根因见 [#1](https://github.com/PNGTRID/apkstart-mac/issues/1)。

## 快速开始

1. **安装应用**：把 APK 拖进主窗口。安装完成后应用出现在网格里。
2. **打开应用**：单击应用卡片。安卓未开机时自动开机，冷启约 12~40 秒，随后弹出投屏窗口。
3. **创建快捷方式**：右键卡片，选「创建桌面快捷方式」。
4. **传文件**：把文件放进 `~/ApkStartShared`，下一轮巡检同步进安卓。
5. **调整设置**：点托盘图标，选「设置…」。
6. **停机**：在设置窗口点「停止引擎」只关闭安卓，应用继续常驻；托盘「退出」会关闭安卓并退出应用。关掉投屏窗口不会关机，下次打开应用更快。

## 接入 AI Agent（MCP）

主程序运行时内置一个 MCP 服务端。AI Agent 连接后能安装应用、启动应用、截屏看画面、点按滑动输入文字，全程无需人工操作。

| 项 | 值 |
|---|---|
| 传输 | Streamable HTTP |
| 端点 | `http://127.0.0.1:7715/mcp`，仅本机可达 |
| 鉴权 | 请求头 `Authorization: Bearer <token>` |
| Token | 打开「设置 → MCP 服务」，点「复制 Token」 |

Claude Code 的 `.mcp.json` 与 ZCode 的 `~/.agents/mcp.json` 都读取下面这种形态：

```json
{
  "mcpServers": {
    "apkstart-mac": {
      "type": "http",
      "url": "http://127.0.0.1:7715/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Claude Code 也可以用命令行添加：

```bash
claude mcp add --transport http apkstart-mac http://127.0.0.1:7715/mcp --header "Authorization: Bearer <token>"
```

### 工具（16 个）

| 工具 | 级别 | 作用 |
|---|---|---|
| `install_apk` | A | 安装 APK。`source` 传本地绝对路径或 http(s) 直链 |
| `list_apps` | A | 列出已安装的第三方应用包名 |
| `uninstall`、`launch_app`、`stop_app` | A | 按包名卸载、启动、强制停止 |
| `screenshot` | A | 截取安卓屏幕，返回 PNG 图像 |
| `runtime_status`、`boot_runtime`、`shutdown_runtime` | A | 查询、启动、关闭模拟器 |
| `push_file`、`pull_file` | A | 与安卓互传文件 |
| `get_clipboard` | A | 读取 Mac 剪贴板文本 |
| `tap`、`swipe` | B | 点击、滑动 |
| `type_text`、`press_key` | B | 输入文字（支持中文）、发送按键 |

**A 级**是管理操作，不改动安卓内的用户数据。**B 级**在 A 级之上增加输入控制。默认 B 级全开。在设置窗口取消勾选「MCP 允许 AI 操控屏幕」并保存，即降为 A 级，4 个 B 级工具对 Agent 隐藏。入参、返回值与实现见 [docs/03-mcp-design.md](docs/03-mcp-design.md)。

## 工作原理

```mermaid
flowchart LR
  subgraph app["ApkStart for Mac（Tauri 2）"]
    UI["WebView 窗口<br/>启动器 / 设置 / 投屏"]
    RS["Rust 主进程"]
    MCP["MCP 服务端<br/>127.0.0.1:7715"]
  end
  EMU["headless 安卓模拟器"]
  SCR["scrcpy-server<br/>运行在安卓内"]
  AGENT["AI Agent"]

  UI -->|"命令调用"| RS
  RS -->|"事件与视频帧"| UI
  MCP --> RS
  RS -->|"adb"| EMU
  SCR -->|"视频帧与控制指令"| RS
  AGENT -->|"Streamable HTTP"| MCP
```

- **模拟器无窗口运行**。Rust 主进程托管一台 headless 的 Android 15 模拟器，所有应用装在同一个虚拟设备里。
- **投屏走 scrcpy 协议**。安卓内的 scrcpy-server 编出 H.264 帧，Rust 剥掉协议头后经本机 WebSocket 推给投屏窗口，WebView 用 WebCodecs 硬解上屏。鼠标和键盘事件沿同一条连接反向注入。
- **APK 解析在 WebView 内完成**。包名、版本、入口 Activity、图标由移植自上游的纯 JS 解析器离线读出。Rust 层只负责文件读取与 `adb` 安装。
- **MCP 与图形界面共用同一套状态**。Agent 的操作与用户在界面上的操作效果相同。

详细设计见 [docs/02-architecture.md](docs/02-architecture.md)。

## 数据与日志位置

| 路径 | 内容 |
|---|---|
| `~/Library/Application Support/apkstart-mac/runtime/` | 模拟器、platform-tools、系统镜像、scrcpy-server |
| `~/Library/Application Support/apkstart-mac/avd/` | 安卓虚拟设备，已装应用及其数据 |
| `~/Library/Application Support/apkstart-mac/apps.json` | 应用清单 |
| `~/Library/Application Support/apkstart-mac/settings.json` | 设置 |
| `~/Library/Application Support/apkstart-mac/mcp-token` | MCP token |
| `~/Library/Application Support/apkstart-mac/logs/` | `emulator.log`、`mcp-audit.jsonl`、`wrapper.log` |
| `~/Applications/ApkStart/` | 桌面快捷方式 |
| `~/ApkStartShared/` | 与安卓共享的目录 |

彻底清除数据：删除 `~/Library/Application Support/apkstart-mac/` 与 `~/Applications/ApkStart/` 两个目录。前者含约 3.3 GB 的运行时，其余占用来自安卓用户数据。

## 已知限制

- **仅支持单文件 APK**。`.xapk`、`.apks` 拆分包会被识别，但安装时报错。
- **所有应用共用一个投屏窗口**。同一时间显示一个前台应用。
- **只有经界面安装的应用带图标**。拖入、选文件、在 Finder 双击安装的应用在网格里显示图标。经 MCP 或 `adb` 安装的应用没有图标，只显示首字母。
- **仅含 x86 原生库的应用不支持**。安装前直接拦截并提示。
- **本地快照不落盘**。emulator 37.2 在 headless 模式下不保存本地 quickboot 快照，启动依赖镜像自带的快照。
- **模拟器高负载下偶发崩溃（SIGABRT）**。emulator 内置 gRPC 库在停机竞态中 `bad_function_call` 自杀，崩溃报告在 `~/Library/Logs/DiagnosticReports/qemu-system-*.ips`。这是模拟器内部竞态，宿主层无法根治。停机一律走「停止引擎」或托盘「退出」。崩溃频发时，在设置窗口把 GPU 渲染模式切到「强制软件渲染」排查。

## 开发

### 环境准备

- Rust stable（rustup）
- Xcode Command Line Tools
- Tauri CLI 2：`cargo install tauri-cli --version "^2.0.0"`
- Node.js 22 或更高版本，跑 parity 回归用

需要跑 parity 回归时，把上游仓库 clone 到 `upstream/` 作只读参考。`upstream/` 已写进 `.gitignore`，不修改、不提交：

```bash
git clone https://github.com/RoutineMiku/apkstart upstream
```

### 常用命令

在仓库根目录执行：

```bash
cargo tauri dev     # 开发模式启动
cargo tauri build   # 打包 .app 与 .dmg 到 src-tauri/target/release/bundle/
```

`ui/` 是纯静态文件，没有前端构建步骤。打包配置在 `src-tauri/tauri.conf.json`。

### 验证

改动交付前跑完下面几条，全部通过才算完成：

```bash
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo build --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
bash tools/geb-lint.sh
for f in ui/js/*.js ui/core/*.js; do node --check "$f"; done
```

按改动范围追加：

| 改了什么 | 追加命令 |
|---|---|
| `ui/core/` | `node tools/m1-parity/parity.mjs <某个.apk>` |
| `src-tauri/src/scrcpy.rs` | `cargo run --manifest-path src-tauri/Cargo.toml --bin m2ctl -- selftest-stream` |
| MCP 工具 | 主程序运行中执行 `cargo run --manifest-path src-tauri/Cargo.toml --bin m2ctl -- mcp-test` |

`m2ctl` 是随主程序一起构建的命令行验收入口，全部子命令见 [src-tauri/AGENTS.md](src-tauri/AGENTS.md)。

### 项目结构

```text
ui/                  WebView 前端：三个窗口模板、交互脚本、移植自上游的 APK 解析器
src-tauri/src/       Rust 主进程；bin/m2ctl.rs 是命令行验收入口
tools/               geb-lint 文档检查、M1 parity 回归
docs/                调研、架构、MCP 设计、路线图
```

每个目录的 `AGENTS.md` 记录成员清单、对外接口与约定。参与开发前先读根目录的 [AGENTS.md](AGENTS.md)。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/01-research-apkstart.md](docs/01-research-apkstart.md) | 上游调研：体积构成、模块复用判定、平台差异，附落地对照 |
| [docs/02-architecture.md](docs/02-architecture.md) | 架构：技术栈、进程分层、窗口层、运行时与数据目录、分发与签名 |
| [docs/03-mcp-design.md](docs/03-mcp-design.md) | MCP 服务端：选型、16 个工具、并发与安全、接入示例 |
| [docs/04-roadmap.md](docs/04-roadmap.md) | 路线图 M0-M8、验收标准、遗留待办清单 |

## 已拍板的决策

下面的决策不再重开讨论。括号里标注与落地现状的差异。

1. 技术栈 **Tauri 2**（Rust + WKWebView）。不用 Electron，不做 SwiftUI 全重写。
2. APK 解析器留在 WebView 上下文，复用上游的纯 JS 实现，不重写成 Rust。（已复用 zip / axml / arsc / pkgname / apk；png.js、store.js 未移植，图标转换与清单持久化由 Rust 模块承担。）
3. 窗口层弃用 SetParent 嵌窗，改为 **headless 模拟器 + scrcpy 投屏 + WebCodecs 解码**。
4. 分发走 **轻量壳 + 首启按需下载运行时**。（复用本机 Android Studio SDK 一项未实现，运行时固定下载到自有目录。）
5. MCP 用 **rmcp** + Streamable HTTP + 仅监听 127.0.0.1 + token 鉴权。权限**默认 B 级全开**，含输入控制；设置可降级 A 级，仅管理操作。
6. Apple Silicon 用 **arm64-v8a** 的 Google Play 镜像。x86-only 应用明确不支持，给中文说明。
7. 分发走 **GitHub Release + ad-hoc 签名 DMG**。无 Apple Developer 账号，不做公证，Gatekeeper 首次打开需手动放行。（v0.1.0 漏配签名，v0.1.1 起生效，见 [#1](https://github.com/PNGTRID/apkstart-mac/issues/1)。）Tauri updater 推迟到有账号后再启。
8. 主窗口定位为**应用启动器**，对齐上游。
9. 每个窗口一份 HTML 模板：启动器、设置、投屏三份模板各自独立，不用 CSS 隐藏清单裁剪共用模板。

## 明确不做

- Windows 版。上游已有。
- SwiftUI / AppKit 全重写。这会放弃上游积累的解析器资产。
- 自造 Agent 协议。统一用 MCP。
- iOS 侧功能。
- APK 备份副本、按键映射、软件更新提示。

## 致谢与协议

本项目以 [MIT](LICENSE) 协议开源。上游 apkstart 同为 MIT 协议，由 [RoutineMiku](https://github.com/RoutineMiku/apkstart) 开发。本项目是独立的 macOS 改编仓库，不向上游回推代码。上游的 Gitee 镜像：<https://gitee.com/daily-miku/apkstart>。

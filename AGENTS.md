# apkstart-mac — AI Agent 协作规范

> Agent 开始任何开发工作前必须先阅读本文档。

## 1. Agent 行为准则

### 核心原则
- 先读后写：修改任何文件前，先阅读理解现有代码
- 最小变更：只做用户要求的改动，不擅自重构
- 保持一致：遵循项目已有的模式和约定
- 安全优先：MCP 鉴权、进程托管、密钥相关代码额外审慎

### 工作流程
1. 阅读本文档与 docs/ → 2. 阅读相关现有代码 → 3. 制定计划（复杂任务）或直接执行（简单任务）→ 4. 实施变更 → 5. 跑 lint + build 验证 → 6. 报告完成

M0-M8 里程碑已全部完成。新需求先登记到 docs/04-roadmap.md 的「遗留待办清单」，再排期实现。

### 禁止行为
- 不执行 git push / commit / reset --hard（除非用户明确要求）
- 不修改 upstream/ 目录任何文件（上游只读参考，已在 .gitignore）
- 不引入未经用户同意的新依赖（Rust crate / npm 包都算）
- 不把 MCP token、密钥写入代码、文档或日志

## 2. 项目知识图谱

| 模块 | 路径 | 职责 | 关键文件 |
|------|------|------|----------|
| WebView 前端 | ui/ | 三个窗口模板（启动器 / 设置 / 投屏）+ APK 解析器移植（zip/axml/arsc/pkgname/apk + 基建） | ui/js/main.js、launcher.js、ui/AGENTS.md |
| Rust 主进程 | src-tauri/ | 组装层 run()：引擎/投屏桥/安装器/MCP 服务端/设置/共享目录/启动器数据层；bin/m2ctl.rs 是命令行验收入口 | src-tauri/src/lib.rs、apps.rs、src-tauri/AGENTS.md |
| 验收工具 | tools/ | M1 parity 回归 + GEB 三层协议机器验收 | tools/m1-parity/parity.mjs、tools/geb-lint.sh |
| 项目文档 | docs/ | 调研（含落地对照）/ 架构 / MCP 设计 / 路线图与遗留待办 | docs/02-architecture.md、docs/04-roadmap.md |

<!-- 每接入新模块加一行（模块内文件增删改名更新对应 L2），上游参考仓库 upstream/ 不入图谱。 -->

## 3. 项目特有规范

技术栈：Tauri 2 / Rust / 原生 HTML-CSS-JS。条目按技术栈挑选，不相关的没写。

### 架构边界
- UI 与 JS 解析器跑在 WKWebView 上下文；文件读写、进程托管、下载、MCP 服务一律在 Rust 层
- 禁止在 Rust 层重写已移植的上游纯 JS 解析器（zip / axml / arsc / pkgname / apk）——复用优先。png.js、store.js 未移植，图标转换与清单持久化已由 Rust 模块承担
- 上游代码只作参考实现；带 Windows API 的模块（shortcut / assoc / engine）禁止直接照搬

### 已拍板决策（不许重开，定版全文见 README「已拍板的决策」）
- 窗口层：模拟器一律 headless（`-no-window`），投屏走 scrcpy 协议 + WebCodecs 解码；上游 SetParent 跨进程嵌窗方案在 macOS 不可行，禁止复活
- MCP 服务端：rmcp + Streamable HTTP + 仅监听 127.0.0.1 + token 鉴权；权限默认 B 级全开（含输入控制），设置页可降级 A 级（仅管理操作）
- 分发：轻量壳安装包 + 首启按需下载运行时（约 2.2GB）；复用本机 Android Studio SDK 一项未实现
- 镜像：Apple Silicon 用 google_apis_playstore 的 arm64-v8a 镜像；x86-only 应用明确不支持并给中文说明。（2026-11-17 修订：拍板时的 android-34 arm64-v8a 在 dl.google.com 无发布记录，实测取 android-35 r08；M2 实测见 layout.rs 坐标）
- 启动器（M7 拍板）：主窗口定位为应用启动器，对齐上游；不做 APK 备份副本、按键映射、软件更新提示
- 窗口模板（M8）：启动器 / 设置 / 投屏各一份 HTML 模板，不用 CSS 隐藏清单裁剪共用模板
- 明确不做：Windows 版（上游已有）、SwiftUI/AppKit 全重写、自造 agent 协议（统一 MCP）、iOS 侧任何功能

### Rust
- 生产代码路径禁止 unwrap() / expect()；错误用本项目统一错误类型 `AppError`（src-tauri/src/error.rs，命令层经 Display 转 String 回传）
- 日志一律走 tracing，禁止散落 println! / dbg!
- 异步统一 tokio；外部进程（QEMU）必须处理优雅退出与僵尸回收

### 前端（原生 JS）
- 沿用上游零依赖风格：不引入框架、组件库、构建工具链，除非用户同意
- 样式 token 统一命名 `--类型-名称-状态`（如 `--color-primary-hover`），禁止硬编码魔法值
- 单文件 ≤ 800 行

### 文档与注释
- 注释中文，只写「为什么」；业务源码带 L3 头部注释（见全局 GEB 三层协议）
- 结构与现状写文档，决策与踩坑写 memory，文档不记编年史

## 4. 部署与发布

- 无 Apple Developer 账号（2026-11-18 拍板）：ad-hoc 签名 DMG，无公证，Gatekeeper 首启手动放行（README「下载与安装」有引导文案）
- 签名：`tauri.conf.json` 的 `bundle.macOS.signingIdentity` 设为 `"-"`（ad-hoc），该字段不能删——不配时 tauri-bundler 静默跳过签名，包被 Gatekeeper 判为「已损坏」（v0.1.0 的 [issue #1](https://github.com/PNGTRID/apkstart-mac/issues/1)，v0.1.1 起修复）。验收看 `codesign -dvv` 的 flags 不含 `linker-signed`；根因见 docs/02 §6
- 分发渠道：GitHub Release（tag `v*` 触发 `.github/workflows/release.yml`，tauri-action 自动打 DMG 上传）
- 打包命令：`cargo tauri build`；产物在 `src-tauri/target/release/bundle/`；Cargo.toml 有双 bin，`default-run` 字段钉死主二进制
- Tauri updater 推迟（ad-hoc 签名下不可用），待有账号再启

## 5. 测试与验证

- cargo 命令在 `src-tauri/` 下执行，或带 `--manifest-path src-tauri/Cargo.toml`。`m2ctl` 的调用写法：`cargo run --bin m2ctl -- <子命令>`
- 交付前必跑：`cargo clippy --all-targets -- -D warnings` + `cargo build` + `cargo test` 三绿 + `bash tools/geb-lint.sh` 全绿；改 `ui/core/` 必跑 parity；改 `scrcpy.rs` 必跑 `m2ctl selftest-stream`
- MCP 回归：启动主程序后 `m2ctl mcp-test`（断言 16 个工具名 + 装启看点确闭环，共 11 个断言点；`via` 字段只打印不断言）
- 前端语法：`for f in ui/js/*.js ui/core/*.js; do node --check "$f"; done`（无 lint 链）
- 单元测试：util.rs 有测试向量；集成测试未建

## 请你补充（只有人知道的部分）

- ~~是否有 Apple Developer 账号~~ 已答（2026-11-18）：无，走 ad-hoc + GitHub Release
- ~~分发渠道~~ 已答：GitHub Release
- ~~上游功能取舍~~ 已拍板：x86-only 不支持；prewarm/空闲回收以设置页「空闲自动关机」形式实现（默认关闭）

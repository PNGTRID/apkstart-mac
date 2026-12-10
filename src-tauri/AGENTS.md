# src-tauri/ — Rust 主进程

> 父级：[项目根 AGENTS.md](../AGENTS.md)。文件增删改名必须同步本清单。

## 成员清单

| 文件/目录 | 职责 |
|---|---|
| src/main.rs | 进程入口，调用 `run()` 并传递退出码 |
| src/lib.rs | 唯一组装点：命令注册、常驻任务（MCP 服务、共享目录巡检、空闲看门狗）、深链接、托盘、退出兜底 |
| src/error.rs | 统一错误类型 AppError（9 个变体，Display 全中文） |
| src/layout.rs | 数据目录布局与运行时组件坐标（版本、URL、SHA-1） |
| src/fsbridge.rs | 只读文件桥：fd 注册表、二进制 IPC、argv 读取 |
| src/doctor.rs | 环境探测：磁盘、HVF、网络、三个运行时组件。输出中文结论行 |
| src/dl.rs | 运行时下载器：4 分块并行、断点续传、SHA-1 校验、ditto 解压 |
| src/engine.rs | 引擎：手写 AVD、emulator 进程托管（跟踪 qemu 真身）、adb 原语、停机 |
| src/scrcpy.rs | 投屏桥：scrcpy-server 托管、WS 帧推送、control 注入编码、剪贴板双向同步、失效会话回收 |
| src/ws.rs | 最小 WebSocket 服务端：单客户端、本机、无压缩、无心跳 |
| src/settings.rs | 统一设置：GPU、内存、空闲关机、共享目录、MCP 权限、欢迎弹窗。settings.json 持久化 |
| src/apps.rs | 启动器数据层：apps.json 读写、排序、前台运行标记、设备清单补录、安装核心、图标落盘 |
| src/launcher.rs | 桌面快捷方式：.app 包装器生成（launch 脚本 + 图标转 ICNS）、按包名启动应用 |
| src/sharer.rs | 共享目录双向同步：本机目录与安卓 sdcard 目录按 mtime 增量巡检 |
| src/mcp/ | MCP 服务端。mod.rs 是 HTTP 承载、鉴权、审计、权限级别；tools.rs 是 16 个工具的实现 |
| src/util.rs | SHA-1 与 base64，带测试向量 |
| src/bin/m2ctl.rs | 命令行验收入口，不经 GUI 调用 lib 模块 |
| tauri.conf.json | 窗口、CSP、asset 协议、文件关联、深链接 scheme、打包配置 |
| capabilities/default.json | 权限清单，作用于窗口 `main`、`screen-*`、`settings-main` |
| Cargo.toml | 依赖清单。双 bin，`default-run` 钉死主二进制 |
| build.rs | tauri-build 构建钩子 |
| icons/ | 应用图标 |

## 对外接口

- `run()`：被 main.rs 消费。
- 数据目录与运行时组件坐标只在 `layout.rs` 定义，其它模块不手拼路径。
- fs 桥命令，被 `ui/core/apksys.js` 与 `ui/js/main.js` 消费：apksys_stat / apksys_open / apksys_read_at / apksys_close / apksys_argv_path / apksys_argv_flag / apksys_argv_value。
- 前端日志命令 frontend_log：被 main.js、screen.js 消费，一律以 error 级别写日志。
- 引擎命令，被 main.js 消费：doctor_probe / engine_prepare / engine_start / engine_status / engine_stop / engine_log_tail。settings.js 另消费 doctor_probe、engine_status、engine_stop、engine_log_tail。事件 `dl-progress` 载荷为 `pkg`、`downloaded`、`total`、`phase`。
- 投屏命令，被 screen.js 消费：scrcpy_start / scrcpy_stop / scrcpy_paste。
- 包装器命令：launcher_launch 被 main.js 消费。launcher_generate_wrapper 没有界面消费方，界面经 app_shortcut 间接调用。
- MCP 命令：mcp_info、mcp_copy_token 被 settings.js 消费。mcp_set_level 没有界面消费方，界面经 settings_set 改权限级别。
- 设置命令 settings_get / settings_set：被 launcher.js、settings.js 消费。
- 启动器命令，被 launcher.js、main.js 消费：app_install / app_list / app_uninstall / app_clear_data / app_stop / app_set_pinned / app_record_launch / app_shortcut / app_reveal_apk。事件 `install-progress` 载荷为 `path`、`phase`、`percent`。事件 `launch-request` 载荷为包名，只发给 `main` 窗口。
- MCP 服务端：`127.0.0.1:7715` 单端点 `/mcp`，Bearer token 取自 `data_dir/mcp-token`，审计日志写 `logs_dir/mcp-audit.jsonl`。工具清单见 [docs/03 §2](../docs/03-mcp-design.md#2-工具清单16-个)。
- CLI：`cargo run --bin m2ctl -- <子命令>`。

  | 子命令 | 用途 |
  |---|---|
  | `probe` | 环境检查，逐行打印结论 |
  | `prepare` | 下载运行时三组件 |
  | `boot [--cold] [--timeout 秒]` | 启动模拟器并等待引导，默认超时 480 秒 |
  | `stop` | 停止模拟器 |
  | `stream` | 拉起一路投屏，打印 WebSocket 地址 |
  | `selftest-stream` | 拉起两路投屏会话，验证多会话并发 |
  | `mcp-test [--apk 路径] [--package 包名]` | 以 MCP 客户端身份跑闭环，主程序须已启动 |
  | `genwrap --label 名 --package 包名` | 生成桌面快捷方式 |
  | `log` | 打印 emulator.log 末尾 |

## 约定

- 生产代码禁 unwrap() / expect()。错误一律 AppError（error.rs），命令层转 String 回传。
- 日志走 tracing。macOS 没有独立的 kill 二进制，信号经 pkill 发送。
- 引擎进程跟踪 qemu 真身。emulator 启动器外壳会退出，跟踪外壳没用。
- 停机走 `adb emu kill`，保证 userdata 完整落盘。禁止对 qemu 发 SIGTERM 或 SIGINT。
- fs 桥只读。写入不经 fs 桥，apps.rs 与 settings.rs 直接落盘。
- 应用图标经 asset 协议加载，路径写死两处：`apps.rs` 的 `icon_file`（相对 data_dir）由 `app_list` 填成 `icon_abs_path`，`tauri.conf.json` 的 `assetProtocol.scope` 按 `$HOME/Library/Application Support/apkstart-mac/icons/*` 放行。scope 与 `layout::data_dir()` 是同一目录的字面镜像，改一处必须同步另一处。`$APPDATA` 解析到 identifier 目录 `com.apkstart.mac`，不是数据目录，别用它。
- MCP 工具调用走带超时的 `engine::adb_raw` 或 `engine::adb_bytes`。`engine::adb` 没有超时，只限内部轮询使用。
- 投屏会话失效（视频流结束，即模拟器停机、崩溃或 server 退出）由视频泵自动回收并断开 webview 连接，会话表不留死会话。因此 `scrcpy::start` 只收 `&Arc<ScrcpyState>`，新调用点必须持共享句柄。
- 前端调 `win.close()` 需要 `core:window:allow-close`，`core:default` 不含它，漏配时窗口静默关不掉。`onCloseRequested` 内部走的 `destroy` 另有 `core:window:allow-destroy` 放行。
- settings.rs 与 mcp 模块互相依赖：settings.rs 引用 `mcp::PermLevel`，mcp 引用 `SettingsState`。新增设置项时注意这一点。
- 依赖变更先征得用户同意。已登记：tauri 2（tray-icon、protocol-asset）、tauri-plugin-deep-link、tauri-plugin-autostart、tauri-plugin-dialog、serde、serde_json、tokio、reqwest、tracing、tracing-subscriber、rmcp 3.11、axum 0.8。构建依赖 tauri-build 2。

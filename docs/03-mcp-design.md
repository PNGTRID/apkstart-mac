# MCP 服务端设计

> 目标：任何支持 MCP 的 Agent 连上本程序后，直接操作安卓运行器：安装 APK、启动应用、查看屏幕、点按操作，全链路无需人工参与。
> 已拍板：权限默认 **B 级全开**，设置可降级 A 级。

## 1. 选型

| 项 | 定版 |
|---|---|
| SDK | rmcp（MCP 官方 Rust SDK），与 Tauri 的 Rust 层同栈 |
| 传输 | Streamable HTTP，单端点 `/mcp`。服务端开启 `json_response`，简单请求直接回 JSON |
| 承载 | axum。rmcp 的 `StreamableHttpService` 是裸 tower Service，需要 axum 挂载 |
| 绑定 | 仅 `127.0.0.1`，永不暴露外网 |
| 端口 | 常量 `7715`（`mcp/mod.rs` 的 `MCP_PORT`），不可配置 |
| 鉴权 | `Authorization: Bearer <token>`，不匹配返回 401 |

token 的生命周期：主程序首次启动时生成，取 32 字节随机数转成 64 位十六进制，写入数据目录的 `mcp-token`，权限 0600。设置窗口的 MCP 卡片提供「复制 Token」按钮，经系统剪贴板复制。没有重置命令。要换 token，删除该文件并重启主程序。

不自造协议：MCP 是 Agent 生态的事实标准，主流 Agent 原生支持。

核心价值点：`screenshot` 返回 MCP 图像内容。Agent 能直接「看见」安卓屏幕，配合 `tap`、`type_text` 形成「看一眼、想一下、点一下」的闭环。

## 2. 工具清单（16 个）

权限分两级：

- **A 级（管理操作，12 个）**：安装、卸载、启停应用、截图、文件传输、引擎管理。不改动安卓内的用户数据。
- **B 级（输入控制，4 个）**：`tap`、`swipe`、`type_text`、`press_key`。

默认 B 级。在设置窗口降为 A 级后，下一次 `tools/list` 少返回 4 个 B 级工具。已拿到旧列表的 Agent 调用 B 级工具，在调用点被拒绝。服务端声明了 `listChanged` 能力，但没有实现主动通知，见 [docs/04 遗留待办清单](04-roadmap.md#遗留待办清单)。

| 工具 | 级别 | 入参 | 返回 | 底层实现 |
|---|---|---|---|---|
| `runtime_status` | A | 无 | 引擎状态、投屏是否在跑、MCP 权限级别 | `engine::status` + `scrcpy::running` |
| `boot_runtime` | A | 无 | `ok`、`phase` | 已开机直接返回。否则启动模拟器并等待引导，超时 480 秒 |
| `shutdown_runtime` | A | 无 | `ok`、`phase` | `engine::stop`，走 `adb emu kill` |
| `list_apps` | A | 无 | `packages`：第三方应用包名数组 | `adb shell pm list packages -3` |
| `install_apk` | A | `source`：本地绝对路径或 http(s) 直链 | `ok`、`installed`：新装包名数组 | URL 先下载到 `downloads/`。再走 `apps::install_core`（`adb push` + `pm install`）。比对安装前后的包集合 |
| `uninstall` | A | `package` | `ok`、`adb` 原始输出 | `adb uninstall` |
| `launch_app` | A | `package` | `ok`、`package` | `adb shell monkey -p <包名> -c android.intent.category.LAUNCHER 1` |
| `stop_app` | A | `package` | `ok`、`package` | `am force-stop` |
| `screenshot` | A | 无 | MCP 图像内容（PNG） | `adb exec-out screencap -p` |
| `get_clipboard` | A | 无 | `ok`、`text`、`len` | `pbpaste` 读 Mac 剪贴板 |
| `push_file` | A | `local_path`、`device_path` | `ok`、`device_path` | `adb push`。本地路径必须是存在的文件 |
| `pull_file` | A | `device_path`、`local_path` | `ok`、`local_path` | `adb pull`。本地路径必须是绝对路径 |
| `tap` | B | `x`、`y` | `ok`、`via` | scrcpy control。失败时降级 `adb input tap` |
| `swipe` | B | `x1`、`y1`、`x2`、`y2`、`duration_ms`（默认 300） | `ok`、`via` | scrcpy control。失败时降级 `adb input swipe` |
| `type_text` | B | `text` | `ok`、`via` | scrcpy 文本注入。失败且文本是纯 ASCII 时降级 `adb input text` |
| `press_key` | B | `keycode`（0~1000） | `ok`、`keycode`、`via` | scrcpy control。失败时降级 `adb input keyevent` |

`via` 的取值是 `scrcpy` 或 `adb`，标明这次输入走了哪条路径。

**scrcpy 快路径**：4 个 B 级工具优先经 scrcpy control socket 注入，延迟低于 20 毫秒。没有可用会话时自动拉起一路 label 为 `mcp` 的会话。会话拉不起或写入失败时降级为 `adb input`。

**`type_text` 的中文路径**：纯 ASCII 走 INJECT_TEXT。含非 ASCII 字符时经剪贴板粘贴，会覆盖安卓剪贴板。非 ASCII 文本没有 `adb` 降级。

**MCP 安装不解析 APK 元数据**：`install_apk` 只比对包集合。新装的应用以包名末段作名称写入 `apps.json`，不带图标与版本。覆盖安装不改网格里的元数据。

**运行时未准备时**：`boot_runtime` 直接返回错误。运行时需先在图形界面里准备。

## 3. 生命周期与并发

- MCP server 随主程序常驻，在托盘进程内。绑定失败只记日志，不阻断主程序。
- server 与图形界面共享同一组托管状态：`EngineState`、`ScrcpyState`、`SettingsState`。Agent 的操作与界面操作效果相同。
- rmcp 每个会话新建一个 server 实例。每个实例持一把 `device_lock`，工具执行前先加锁。串行只在单个会话内成立，两个会话之间不互斥。
- 安装另有进程级互斥（`apps.rs` 的 `INSTALLING`），图形界面与 MCP 共用。
- 长任务同步等待，不做任务 ID 轮询。超时：启动 480 秒，安装的 `adb push` 与 `pm install` 各 600 秒，文件传输 300 秒，截图 30 秒。

## 4. 安全

- 仅绑定 `127.0.0.1`，加 token 鉴权。
- token 不写日志。审计日志在数据目录的 `logs/mcp-audit.jsonl`，每次工具调用追加一行，字段是 `ts`、`tool`、`ok`、`summary`。`summary` 截断到 200 字符。
- 审计摘要的取舍：`type_text` 只记文本长度。`install_apk` 的来源与 `push_file`、`pull_file` 的路径记原文。`runtime_status` 不进审计。
- 降级 A 级的开关在设置窗口，保存即生效。
- B 级输入只作用于安卓虚拟设备，碰不到 macOS 本体。这是默认全开的依据。

## 5. Agent 接入示例

Claude Code 的 `.mcp.json` 与 ZCode 的 `~/.agents/mcp.json` 都读取这种形态：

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

## 6. 验收

`m2ctl mcp-test [--apk 路径] [--package 包名]` 以 MCP 客户端身份跑闭环。主程序须已启动。

步骤与断言：

1. `tools/list`：断言返回 16 个工具，逐个核对工具名。
2. 依次调用 `runtime_status`、`boot_runtime`、`install_apk`、`launch_app`、`screenshot`、`tap`、`swipe`、`type_text`、`press_key`、再次 `screenshot`。每步断言不返回错误。

共 11 个断言点，全部通过时退出码为 0。默认安装 `upstream/assets/PinyinIME.apk`，默认包名是 `com.android.inputmethod.pinyin`。

`mcp-test` 不覆盖 7 个工具：`shutdown_runtime`、`list_apps`、`uninstall`、`stop_app`、`get_clipboard`、`push_file`、`pull_file`。

# 上游与第三方来源

## pi-web

- 上游：[agegr/pi-web](https://github.com/agegr/pi-web)。
- 许可证：MIT，Copyright (c) 2026 agegr；原声明保留在根目录 [LICENSE](LICENSE)。
- 本仓库首次导入：[1fb6411a7c4138fb447c1f29da6140e74afb108e](https://github.com/ani13-teach/pi-desktop/commit/1fb6411a7c4138fb447c1f29da6140e74afb108e)。
- 导入范围：React 界面、hooks、服务路由与通用代码，主要位于 `components/`、`hooks/`、`app/api/`、`lib/`。

首次导入没有记录统一的上游提交。导入版的 `components/SessionSidebar.tsx` 与上游提交 `448e146cba2835b85b39ee7827ef7af01878c90d` 内容一致；`lib/path-security.ts` 亦保留了相同实现。完整导入范围由本仓库首次提交记录。

本地改动包括 Electron 窗口、托盘与退出处理，IPC 请求和事件流，桌面数据目录与备份，模型管理、子代理、MCP 及界面调整。当前代码在本仓库独立维护，原有 MIT 声明继续适用。

## Pi 运行内核

[earendil-works/pi](https://github.com/earendil-works/pi) 通过 npm 依赖使用。具体版本见根目录依赖和锁文件。内置 MCP 的来源、版本及本地改动见 [builtin/pi-mcp/src/SOURCE.md](builtin/pi-mcp/src/SOURCE.md) 与 [builtin/mcp/SOURCE.md](builtin/mcp/SOURCE.md)。

## Rune 原生界面

[anomalyco/rune](https://github.com/anomalyco/rune) 以固定源码依赖使用，提交为 `9d01cca8194c3d052bb04d4c7ef629382870223d`。来源校验与缓存准备见 `scripts/prepare-native.mjs`；源码位于被 Git 忽略的 `native/vendor/rune/`，依赖版本由 `native/Cargo.lock` 固定。应用接入代码位于 `native/src/`，保留本项目原有 Pi Desktop 布局与主题。

本地通过 `scripts/patch-native-rune.mjs` 修改 `crates/rune/src/runtime/selection/toolbar.rs` 的链接选区分支：双击链接继续发送链接事件，拖动链接仍可选择文字，普通文字双击和 Shift 扩选保留原规则。`prepare-native.mjs`在已校验缓存或新解包后幂等应用，源片段不匹配时停止。

Rune 使用 MIT 许可证。原生分发目录随包保留其 `RUNE-LICENSE` 和 `RUNE-THIRD-PARTY-NOTICES.md`，Node.js 和 npm 依赖保留各自许可证。

## Alacritty 终端解释器

[alacritty/alacritty](https://github.com/alacritty/alacritty) 的 `alacritty_terminal 0.26.0` 通过 Cargo 原样依赖使用，版本由 `native/Cargo.lock` 固定，许可证为 Apache-2.0。用于原生终端的 ANSI 字符网格、颜色、选择和备用屏幕；窗口绘制、键盘和现有 PTY 接口接入位于 `native/src/terminal.rs` 与 `terminal_view.rs`。目录打包脚本保留其许可证与随包声明，索引见 `THIRD-PARTY-RUST.txt`。

## Wry 与 WebView2 预览

[tauri-apps/wry](https://github.com/tauri-apps/wry) 的 `wry 0.55.0` 通过 Cargo 原样使用，许可证为 MIT 或 Apache-2.0；Windows 接入依赖 [wravery/webview2-rs](https://github.com/wravery/webview2-rs) 的 `webview2-com 0.38.2`，许可证为 MIT，具体版本由 `native/Cargo.lock` 固定。应用仅为活动文档媒体创建 WebView2 子视图，代码位于 `native/src/preview.rs` 和 `renderer/native-preview.tsx`。GNU Windows 包含对应架构的 Microsoft `WebView2Loader.dll`，从 `webview2-com-sys` 原样复制。加载器与官方 NuGet `Microsoft.Web.WebView2 1.0.3650.58` 的 x64 文件字节一致，SHA256 为 `8427b1fc58ec707813e5c0a51eb5d69397bb333250a7b891be4d3b123f1e0f1c`。绑定的 MIT 许可证从其固定提交 `b74dc5e2b394044bea5191052868ce7a106c202c` 保留，Microsoft 分发条款和声明从该 NuGet 包原样提取到 `native/licenses/`；随包保留在 `third-party/rust/`，索引见 `THIRD-PARTY-RUST.txt`。

## 随仓库保存的组件

| 组件 | 来源与版本记录 | 许可证 |
| --- | --- | --- |
| pi-automode | [来源与改动](builtin/automode/src/VENDOR.md)，基于 1.14.0 | [MIT](builtin/automode/src/LICENSE.md) |
| pi-subagents | [来源](builtin/pi-subagents/SOURCE.md)，基于 0.19.0 | [MIT](builtin/pi-subagents/LICENSE) |
| rpiv-todo | [来源与改动](builtin/pi-rpiv-todo/src/VENDOR.md)，基于 2.9.0 | [MIT](builtin/pi-rpiv-todo/src/LICENSE) |
| pi-grill-me | Copyright (c) 2026 程序员阿江（Relakkes），桌面适配位于 `builtin/pi-grill-me/` | [MIT](builtin/pi-grill-me/LICENSE) |
| Catppuccin 文件图标 | [来源与改动](public/icons/catppuccin/README.md)，v1.26.0 | [MIT](public/icons/catppuccin/LICENSE) |
| Context Mode 研究副本 | [mksglu/context-mode](https://github.com/mksglu/context-mode)，位于 `research_evidence/code-mode-vs-context-mode/context-mode/` | [Elastic License 2.0](research_evidence/code-mode-vs-context-mode/context-mode/LICENSE) |

Context Mode 目录是研究材料，未列入应用的 `build.files` 分发清单。其许可证独立保留，不适用根目录 MIT 的再授权。

更新第三方代码时保留原声明，并同步各组件的来源记录。修改版的问题在本仓库反馈，不作为上游官方版本的问题提交。

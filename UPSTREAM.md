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

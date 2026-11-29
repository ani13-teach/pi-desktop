# 功能与测试索引

本页按用户操作把界面、服务入口、业务实现和测试放在一起。表内路径均从仓库根目录出发；通配名称用于快速搜索同一组文件。先从对应入口读当前源码，再选择定向测试；完整执行顺序见[项目命令索引](../README.md)。

## 聊天、会话和项目

| 要改的功能 | 界面 / 状态入口 | 路由 / 宿主与业务代码 | 最近的检查入口 |
| --- | --- | --- | --- |
| 发送、停止、继续、切模型 | [聊天窗口](../../components/ChatWindow.tsx)、[会话状态](../../hooks/useAgentSession.ts)、`ChatInput.tsx` | `app/api/agent/`、`lib/rpc-manager.ts`、`lib/agent-client.ts` | `hooks/useAgentSession.*.test.mjs`、`lib/rpc-manager*.test.mjs`、`tests/backend-ipc.mjs` |
| 历史、分页、搜索、分支与标题 | [会话侧栏](../../components/SessionSidebar.tsx)、`SessionSearch.tsx`、`BranchNavigator.tsx` | `app/api/sessions/`、`lib/session-reader.ts`、`session-list-scanner.ts`、`session-page-index.ts`、`session-search.ts`、`session-history.ts` | `lib/session-reader*.test.mjs`、`session-list-scanner.test.mjs`、`session-history.test.mjs`、`components/SessionSidebar*.test.mjs` |
| 流式文本、工具结果与扩展交互 | [消息显示](../../components/MessageView.tsx)、`MarkdownBody.tsx`、`ExtensionWidgets.tsx`、`GrillDialog.tsx` | `lib/agent-event-stream.ts`、`agent-event-connection.ts`、`streaming-message.ts`、`message-display.ts` | `lib/agent-event-stream.test.mjs`、`lib/streaming-message.test.mjs`、`components/MessageView.test.mjs`、`tests/extension-dialog-window.mjs` |
| 工作区、目录、信任与记忆 | [外壳](../../components/AppShell.tsx)、`DirectoryPicker.tsx`、`ProjectTrustDialog.tsx` | `app/api/cwd/`、`default-cwd/`、`project-trust/`、`lib/project-trust.ts`、`workspace-memory.ts` | `lib/project-trust.test.mjs`、`lib/workspace-memory.test.mjs`、`components/AppShell.workspace-memory.test.mjs` |
| 文件查看、链接与写入文件列表 | [文件查看](../../components/FileViewer.tsx)、`FileExplorer.tsx`、`LinkedFileExplorer.tsx`、`TurnWrittenFiles.tsx` | `app/api/files/[...path]/route.ts`、`app/api/file-index/route.ts`、`lib/file-access.ts`、`file-fuzzy.ts`、`path-security.ts`、`desktop/local-file-open.ts` | `components/FileViewer*.test.mjs`、`lib/file-access.test.mjs`、`tests/local-file-interactions.test.mjs` |
| Git 和工作树 | `SessionSidebar.tsx`、`FileExplorer.tsx` | `app/api/git/`、`app/api/worktrees/route.ts`、[Git 操作](../../lib/git-changes.ts)、[工作树](../../lib/worktree.ts) | `lib/git-changes.test.mjs`、`lib/worktree.test.mjs`、`components/SessionSidebar.worktree.test.mjs` |
| 终端、输入与退出清理 | [终端面板](../../components/TerminalPanel.tsx)、`components/terminal-tab-state.ts` | `app/api/terminal/`、`lib/terminal-manager.ts`、`terminal-client.ts`、`desktop/process-tree.ts` | `lib/terminal-manager.test.mjs`、`components/TerminalPanel.test.mjs`、`tests/terminal-shutdown.test.mjs` |

## 设置、模型和资源

| 要改的功能 | 界面入口 | 路由 / 核心实现 | 最近的检查入口 |
| --- | --- | --- | --- |
| 自定义渠道、模型身份和默认选择 | [模型设置](../../components/ModelsConfig.tsx)、`ModelSelector.tsx` | `app/api/models-config/`、`app/api/models/route.ts`、`lib/models-config-store.ts`、`desktop-model-runtime.ts`、`desktop-provider-config.ts`、`model-scope.ts` | `lib/models-config-store.test.mjs`、`lib/model-scope.test.mjs`、`tests/models-config-sync.mjs` |
| 登录授权、账号模型名单和上下文 | [授权模型](../../components/AuthModelsManager.tsx)、`ProviderUsageSummary.tsx`、`auth-model-drafts.ts` | `app/api/auth/`、`app/api/models-config/auth-models/route.ts`、`app/api/provider-usage/query/route.ts`、`lib/auth-model-settings.ts`、`provider-credential-store.ts` | `tests/auth-model-settings-ipc.mjs`、`tests/auth-model-settings-browser.mjs`、`lib/auth-model-settings.test.mjs` |
| MCP 服务配置与应用到会话 | [MCP 设置](../../components/McpConfig.tsx) | `app/api/mcp/route.ts`、`lib/mcp-config-store.ts`、`mcp-runtime.ts`、`mcp-config-watch.ts`、`builtin/pi-mcp/` | `app/api/mcp/route.test.mjs`、`lib/mcp-*.test.mjs`、`tests/mcp-backend-ipc.mjs` |
| 插件和技能管理 | [插件设置](../../components/PluginsConfig.tsx)、[技能设置](../../components/SkillsConfig.tsx) | `app/api/plugins/`、`app/api/skills/`、`lib/official-plugins.ts`、`extension-loader-options.ts`、`skills-service.ts` | `tests/plugin-ecosystem-ipc.mjs`、`lib/official-plugins.test.mjs`、`components/SkillsConfig.dormancy.test.mjs` |
| 子代理配置、调用和运行状态 | [代理配置](../../components/AgentsConfig.tsx)、[运行设置](../../components/SubagentRuntimeSettings.tsx)、`AgentSessionPanel.tsx` | `app/api/subagents/`、`lib/subagent-extension.ts`、`subagents.ts`、`subagent-core/`、`builtin/pi-subagents/plugin/` | `tests/subagent-runtime-ipc.mjs`、`lib/subagent-*.test.mjs`、`scripts/test-subagent-plugin.mjs` |
| 自动模式设置与检查 | [自动模式设置](../../components/AutomodeConfig.tsx)、`automode-draft.ts` | `app/api/automode/`、`lib/automode-settings/config.ts`、`lib/automode-settings/`、`builtin/automode/` | `tests/automode-*.test.mjs`、`tests/automode-ui-window.mjs` |
| 代码执行模式和工具预设 | [代码模式设置](../../components/CodemodeSettings.tsx)、`ChatInput.tsx` | `app/api/tools/`、`lib/codemode.ts`、`codemode-settings.ts`、`tool-presets.ts`、`builtin/codemode/` | `lib/codemode*.test.mjs`、`lib/tool-presets.test.mjs`、`scripts/verify-packaged-codemode.mjs` |
| 主题、语言和设置导航 | [通用设置](../../components/GeneralSettings.tsx)、[语言状态](../../hooks/useI18n.tsx)、`SettingsPanel.tsx` | `lib/i18n/registry.ts`、`lib/i18n/messages/`、`lib/i18n/user-message.ts`、`lib/theme.ts`、`settings-navigation.ts`、`desktop/locale.ts`、`renderer/backend-recovery.tsx`、`desktop/tray-preload.ts` | `desktop/locale.test.mjs`、`tests/tray-theme.test.mjs`、`lib/i18n/*.test.mjs`、`lib/theme.test.mjs`、`lib/settings-navigation.test.mjs`、`tests/settings-redesign-window.mjs` |

## 桌面启动与退出

| 入口 | 改动位置 | 最近的检查入口 |
| --- | --- | --- |
| 应用启动、后台状态与托盘休眠 | `desktop/main.ts`、`renderer/main.tsx`、`shared/contract.ts` 的 `runtime.status` | `tests/resource-lifecycle-window.mjs`、`tests/backend-ipc.mjs`、`lib/desktop-data-paths.test.mjs` |
| 后台任务追踪、取消与退出等待 | [后台任务追踪](../../desktop/backend-lifecycle.ts)、`desktop/backend.ts` | `desktop/backend-lifecycle.test.mjs`、`tests/bridge-lifecycle.test.mjs`、`tests/backend-host-shutdown.test.mjs` |
| 设置导航、草稿与窗口布局 | `components/SettingsPanel.tsx`、`lib/settings-navigation.ts`、`hooks/useTheme.ts`、`hooks/useChatAppearance.ts` | `components/SettingsPanel.test.mjs`、`lib/settings-navigation.test.mjs`、`tests/settings-redesign-window.mjs` |
| 测试目录隔离 | `scripts/test-isolated.mjs`、`tests/helpers/private-directory.mjs` | `node scripts/check-desktop.mjs` |

主进程在应用就绪后启动后台；窗口读取托盘草稿后直接加载界面。后台退出时仍等待完整任务和资源清理，取消传输不会让尚未完成的任务被漏掉。设置包含常规、模型、技能、代理、插件、MCP 和自动模式；偏好变化通过现有窗口事件及浏览器 `storage` 事件处理。

## 内置扩展索引

下列路径均位于 `builtin/`。活动包的扩展入口以各自 `package.json` 的 `pi.extensions` 为准。

| 包目录 | 职责与入口 | 配套位置 / 检查 |
| --- | --- | --- |
| `automode/` | `extension.ts` 接入自动模式，`src/` 保存实现 | `lib/automode-settings/`、`tests/automode-*.test.mjs` |
| `codemode/` | `extension.ts` 接入代码模式 | `lib/codemode.ts`、`builtin/codemode/extension.test.mjs` |
| `model-thinking-memory/` | `extension.ts`、`src/` 保存按模型记忆思考强度的实现 | `lib/thinking-level-map.test.mjs`、模型切换相关测试 |
| `pi-grill-me/` | `extension.ts` 接入需求澄清，`src/` 管问答状态与界面消息 | `GrillDialog.tsx`、`hooks/grill-task-actions.test.mjs`、`builtin/pi-grill-me/test/` |
| `pi-mcp/` | `extension.ts`、[桌面接入](../../builtin/pi-mcp/src/desktop.ts)连接 MCP；[生成脚本](../../builtin/pi-mcp/src/vendor.mjs)生成固定 SDK `1.7.0` 的[运行入口](../../builtin/pi-mcp/src/core.mjs)，来源见[来源记录](../../builtin/pi-mcp/src/SOURCE.md) | `lib/mcp-runtime.ts`、`lib/mcp-runtime.test.mjs`、`lib/mcp-desktop-sdk.test.mjs`、`tests/mcp-backend-ipc.mjs`；`npm run test:mcp` |
| `pi-rpiv-todo/` | `extension.ts`、`builtin/pi-rpiv-todo/src/index.ts` 提供任务清单 | `lib/rpiv-todo-builtin.ts`、`tests/rpiv-todo-builtin.test.mjs` |
| `pi-subagents/plugin/` | `extension.ts`、`builtin/pi-subagents/plugin/src/index.ts` 接入 Desktop 子代理执行器 | `lib/subagent-extension.ts`、`scripts/test-subagent-decoupling.mjs` |
| `pi-tool-search/` | `extension.ts` 提供工具搜索接入 | 插件构建检查、`lib/tool-names.ts` |
| `project-command-bash/` | `extension.ts`、`src/` 接入项目命令执行 | `lib/project-command-env.ts`、`lib/project-command-env.test.mjs` |
| `responses-instructions/` | `extension.ts`、`builtin/responses-instructions/src/transform.ts` 转换 Responses 指令相关输入 | `session-context.ts`、插件构建检查 |

内置包的构建入口、共享核心快照与来源副本区别见[代码地图](../code-map.md)；请求经过哪些进程见[桌面运行边界](../modules/desktop-runtime.md)。

证据状态：除特别标注外，本页基于当前源码已确认。

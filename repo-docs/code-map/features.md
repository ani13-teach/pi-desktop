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

## 备份与恢复

| 入口 | 改动位置 | 最近的检查入口 |
| --- | --- | --- |
| [归档备份界面](../../components/BackupSettings.tsx) | `desktop/backup-controller.ts`、`lib/backup/index.ts`、`archive.ts`、`discovery.ts`、`snapshot.ts`、`restore-plan.ts`、`transaction.ts`、`inspect-plan.ts` | `npm run test:backup`、`scripts/test-backup-ui.mjs`、`scripts/test-backup-window.mjs` |
| [状态备份界面](../../components/StateBackupSettings.tsx) | `shared/state-backup.ts`、`desktop/state-backup-storage.ts`、`lib/backup/portable-state.ts`、`state-directory.ts`、`state-repository.ts`、[Git 命令取消](../../lib/backup/git-command.ts)、`sdk-migration.ts` | `lib/backup/portable-state.test.mjs`、`state-repository.test.mjs`、[Git 进程清理测试](../../lib/backup/git-command.test.mjs)、`desktop/backup-state-controller.test.mjs`、`scripts/test-state-backup-ui.mjs` |
| SDK 升级与旧归档兼容 | [包配置](../../package.json)、`package-lock.json`、`lib/backup/runtime.ts`、[设置迁移](../../lib/backup/sdk-migration.ts) | `lib/backup/sdk-migration.test.mjs`、`npm run test:backup` |
| 启动恢复与运行资源 | `renderer/main.tsx`、`desktop/main.ts`、`desktop/backup-activation.ts`、`desktop/backup-runtime.ts`、`shared/backup-preferences.ts` | `desktop/backup-runtime.test.mjs`、`desktop/backup-request-priority.test.mjs`、`tests/backup-runtime-ipc.mjs` |

状态备份的校验与执行错误显示在页内反馈区，错误出现时滚动到提示处，不打开原生警告弹窗，也不主动抢走键盘焦点。任务结束后解除表单禁用；上传与导出失败后的键盘输入、重试和三种语言提示由 `npm run test:backup:state-ui` 检查。清单中的敏感界面设置值进入 `secrets.enc`，恢复时还原；敏感扫描仅跳过外部路径显示名 `bindings[].label`，显示名限制在 256 个 UTF-16 字符内，超长时省略结尾并避免截断代理对，保存后的显示名参与完整性校验；文件路径等其余结构字段继续拦截，错误提供清单字段位置，隐藏命中的敏感值。相关显示名例外、加密、恢复和拦截用例见 `lib/backup/portable-state.test.mjs`，异常解冻和再次导出见 `desktop/backup-state-controller.test.mjs`，字段位置的语言转换见 `lib/i18n/user-message.test.mjs`。

状态导出排除夸克技能 `quarkclouddrive/codex/search/` 下的搜索运行记录，保留技能源码、配置、上传状态及其他技能的同名目录；恢复状态备份时保留目标电脑已有的搜索记录。排除规则由 `snapshot-rules.ts` 的 `generatedSkillDataPath` 共享，导出过滤与恢复清理使用同一判断。外部路径标识仍基于完整路径计算，显示名缩短不改变恢复映射。

普通源文件与状态文件上限为 32 MiB；加密汇总 `secrets.enc` 上限为 96 MiB，备份总量保持 256 MiB。`portable-state.ts` 的 `stateFileLimit` 统一用于清单校验、打包解包、目录读取与仓库树检查；汇总上限保持在 GitHub 单文件限制内。无效清单、路径数量、显示名长度和加密汇总大小错误均有三种语言的具体提示，未知错误仍隐藏原始载荷。相关边界与恢复保留测试见 `portable-state.test.mjs`、`state-repository.test.mjs`、`lib/i18n/user-message.test.mjs`；窗口测试增加错误检查后最长等待 300 秒，并关闭测试窗口的后台限速。

当前 SDK 为 `1.7.0`。旧归档仅接受已审核的 `1.5.2`、`1.6.1`，以及当前版本和 `historical` 标记；其他版本继续拦截。`1.5.2` 的 `showCacheMissNotices` 在认证后的暂存副本中转换为 `notices`；`1.6.1` 只更新暂存清单的 SDK 版本，设置文件保持原始字节。原始加密归档和回滚检查点保持不变，测试覆盖完整、合并及逐项恢复。

备份的 Git 网络命令和 GitHub CLI 检查保留显式代理环境变量；未设置代理环境变量时，由主进程通过 Chromium 查询目标地址的系统代理。Git 仓库通信查询 `https://github.com`，GitHub CLI 查询 `https://api.github.com`；支持 HTTP、HTTPS 和明确直连，采用系统返回的第一项。查询失败、超时或不支持的代理类型会停止操作，不绕开系统代理直连。命令执行仍屏蔽 Git 全局与系统配置；代理只传给当前子进程，不修改系统设置或全局环境。入口为 `desktop/main.ts` 的 `createGitCommandRunner` 注入和 `lib/backup/git-command.ts` 的 `backupCommandProxy`，覆盖测试见 `lib/backup/git-command.test.mjs`。

备份替换遵循最新请求优先，清理、等待与恢复保护的顺序见[桌面运行边界](../modules/desktop-runtime.md#新备份请求如何替换旧请求)。状态备份入口和相关测试含扫描时的未提交新文件。此表记录代码归属；恢复、安装扩展和远程同步需按具体操作检查影响范围。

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

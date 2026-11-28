# 代码地图

本页覆盖当前工作树的 Desktop 宿主、界面、业务路由、内置扩展及构建检查入口。先通过[消息发送主流程](walkthroughs/one-real-run.md)了解职责交接，再按本页定位目录；按具体功能查文件和测试，使用[功能索引](code-map/features.md)。

| 路径 | 职责 | 关键代码 | 与主流程的关系 |
| --- | --- | --- | --- |
| `desktop/` | 管窗口、托盘、后台、原生操作和备份协调 | `main.ts`、`backend.ts`、`preload.ts` | 把窗口请求交给后台 |
| `renderer/` | 挂载 React，替换内部请求和事件接口 | `main.tsx`、`renderer/shims/desktop-http.ts` | 窗口启动与请求入口 |
| `components/` | 聊天、会话导航、文件查看与各设置页 | `AppShell.tsx`、`ChatWindow.tsx`、`SettingsPanel.tsx` | 用户操作及结果显示 |
| `hooks/` | 会话、主题、语言、布局和输入状态 | `useAgentSession.ts`、`useI18n.tsx` | 准备、提交与接收会话事件 |
| `app/` | 业务接口及共享界面样式 | `api/**/route.ts`、`globals.css` | 请求最终对应的业务处理 |
| `services/` | 匹配 URL 与请求方法，适配请求和响应 | `http-router.ts`、`routes.gen.ts` | 后台到业务接口的分发 |
| `lib/` | 会话、模型、文件、安全、扩展及业务状态 | `rpc-manager.ts`、`session-reader.ts` | 调用 SDK 与读取历史 |
| `shared/` | 约束窗口、主进程和后台的消息形状 | `contract.ts`、`backup.ts`、`state-backup.ts` | 通信双方共同使用 |
| `builtin/` | 随应用构建的扩展源码、入口和来源材料 | 各包 `extension.ts`，子代理 `plugin/` | 为会话提供扩展能力 |
| `scripts/` | 构建、插件编译、检查和安装包验证 | `build-desktop.mjs`、`check.mjs` | 生成可运行程序与测试入口 |
| `tests/` | 跨模块、IPC、窗口场景与夹具 | `backend-ipc.mjs`、`resource-lifecycle-window.mjs` | 核对主链与边界 |
| `public/` | 图标、主题、托盘页和浏览器静态文件 | `tray.html`、`theme.css`、`icons/` | 窗口与托盘的静态资源 |
| `build/` | 安装包图标等打包资源 | `icon.ico` | 安装包外观输入 |

## `desktop/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [主进程](../desktop/main.ts)、[桥](../desktop/preload.ts) | 创建窗口、看护后台、登记 IPC 和协议 | `createWindow`、`contextBridge` | Electron 入口、窗口 |
| [后台](../desktop/backend.ts)、[兼容实现](../desktop/shims/next-server.ts) | 执行业务请求、流读取与取消 | `request`、`pullStream` | 主进程、业务路由 |
| [备份控制器](../desktop/backup-controller.ts)、[恢复运行检查](../desktop/backup-runtime.ts) | 协调归档和状态备份、停启后台与恢复验证 | `BackupController`、`BackupMaintenanceBarrier`（后台使用） | 主进程与备份界面 |
| [退出协调](../desktop/quit-lifecycle.ts)、[代理](../desktop/system-proxy.ts)、[本地文件](../desktop/local-file-open.ts) | 退出清理、出网与系统打开动作 | 文件内导出接口 | 主进程、后台；检查见 `tests/quit-lifecycle.test.mjs` 等 |

## `renderer/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [启动入口](../renderer/main.tsx)、`backend-recovery.tsx` | 等待启动恢复，安装兼容接口并挂载应用与恢复条 | `startRenderer` | Electron 窗口 |
| [请求桥](../renderer/shims/desktop-http.ts)、`shims/` | 内部请求、事件、上传与导航兼容；`next-*` 提供构建别名 | `bridgeRequest`、`installDesktopFetch` | 界面；检查见 `tests/eventsource.test.mjs`、`tests/bridge-lifecycle.test.mjs` |
| 各 `*-settings.css` 与 `desktop.css` | 窗口和设置页样式 | CSS 类 | 设置组件与窗口入口 |

## `components/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [应用外壳](../components/AppShell.tsx) | 组织会话、文件、终端和工作区 | `AppShell` | 窗口根组件 |
| [聊天窗口](../components/ChatWindow.tsx)、输入与显示组件 | 组合消息、工具结果和扩展交互 | `ChatWindow`、`ChatInput`、`MessageView` | 应用外壳 |
| [设置面板](../components/SettingsPanel.tsx)、各配置页 | 管理设置导航和表单 | `SettingsPanel` | 应用外壳；同目录 `*.test.mjs` 就近检查 |

按功能查组件、路由与测试的组合位置，使用[功能对应表](code-map/features.md)。

## `hooks/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [会话状态](../hooks/useAgentSession.ts) | 历史、启动、提交、运行阶段及扩展交互 | `useAgentSession`、`handleSend` | 聊天窗口 |
| [语言状态](../hooks/useI18n.tsx)、主题和外观状态 | 翻译、主题与聊天显示偏好 | `useI18n`、`useTheme`、`useChatAppearance` | 界面组件 |
| `useChatViewportAnchor.ts`、`useResizablePanel.ts`、`useLocalFileClicks.ts` | 滚动、面板和本地链接 | 同名导出接口 | 聊天、外壳和文件显示；同目录 `*.test.mjs` 就近检查 |

## `app/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| `api/agent/`、`api/sessions/` | 会话准备、命令、事件与历史数据 | 各 `route.ts` 导出的方法 | 后台路由分发器 |
| 模型、授权、文件、Git、终端与资源相关 `api/` 子目录 | 对应业务处理，具体入口见[功能索引](code-map/features.md) | `GET`、`POST` 等方法 | 窗口内部请求 |
| `globals.css`、`settings.css`、`translucent-glass.css` | 共享基础样式、设置和半透明效果 | CSS 类 | 窗口界面 |

路由族还包括目录选择、用量、推送、网页兼容及工具设置。检查分布在 `app/api/` 的就近测试与 `tests/` 的跨模块脚本。

## `services/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [分发器](../services/http-router.ts) | 动态路径匹配、请求兼容和响应转换 | `handleRequest` | 后台请求宿主 |
| [生成路由表](../services/routes.gen.ts) | 保存业务路由到处理模块的对应关系 | `ROUTES` | 分发器；由[生成脚本](../scripts/gen-routes.mjs)扫描生成 |

新增、删除或移动路由后重新构建生成表，日常修改以 `app/api/**/route.ts` 源码为入口。

## `lib/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [会话宿主](../lib/rpc-manager.ts)、[历史读取](../lib/session-reader.ts) | SDK 会话与命令、历史读取和项目归属 | `startRpcSession`、`getRpcSession` | Agent 与历史路由 |
| [前端命令](../lib/agent-client.ts)、[事件连接](../lib/agent-event-connection.ts)、[事件流](../lib/agent-event-stream.ts) | 提交结果、连接和事件传输 | `sendAgentCommand`、`AgentEventConnection`、`createAgentEventStream` | 会话状态、事件路由 |
| [模型运行适配](../lib/desktop-model-runtime.ts)、`models-*`、`provider-*` | 模型身份、配置、授权和用量 | `createDesktopModelRuntime` | 模型路由、会话创建 |
| [子代理接入](../lib/subagent-extension.ts)、[配置](../lib/subagents.ts)、`subagent-core/` | 宿主接口、代理定义、资源策略与默认配置 | `registerSubagentPluginHost`、`AgentResourcePolicy` | 会话宿主和子代理插件 |
| [备份目录](../lib/backup/) | 归档、快照、恢复事务、加密状态与仓库适配；状态清单敏感界面设置分离加密，敏感扫描仅跳过外部路径显示名 `bindings[].label`，其余结构字段拦截提供安全定位 | `createBackup`、`restoreBackup`、`exportState`、`sensitiveField`、`stateFileLimit`、`generatedSkillDataPath`（`snapshot-rules.ts`）、`StateRepository`、`createGitCommandRunner`、`backupCommandProxy`（系统代理查询与子进程环境） | 桌面备份控制器 |
| `automode-settings/`、[配置入口](../lib/automode-settings/config.ts) | 自动模式的配置、模型选择与数据形状 | 按配置职责拆分 | 自动模式 API 和设置页 |
| `i18n/`、`i18n/messages/` | 语言登记、文本插值、翻译表与用户错误转换；应用消息跟随界面语言，第三方原文单独处理 | `localizeUserMessage`、`backupCancellation`、`userMessages` | 界面、语言状态与桌面消息 |
| `mcp-*`、`codemode*`、`official-plugins*`、`skills-service.ts` | MCP、代码执行模式、插件与技能服务 | 各模块导出接口 | 设置路由、会话资源加载 |
| `file-*`、`git-changes.ts`、`worktree.ts`、`terminal-manager.ts`、`path-security.ts`、`project-trust.ts` | 文件、Git、终端、路径及项目信任 | 各模块导出接口 | 文件及运行路由、安全检查 |

状态备份的路径显示名长度、搜索记录排除、恢复保留与加密汇总大小约束，以及导出、打包和 Git 读取的共同检查入口，见[备份功能与测试](code-map/features.md#备份与恢复)。

备份版本检查位于 [SDK 版本入口](../lib/backup/runtime.ts)的 `assertBackupSdkVersion`，恢复在校验暂存文件后调用[设置迁移](../lib/backup/sdk-migration.ts)的 `migrateStagedBackup`。当前 `1.7.0` 接受已审核的 `1.5.2`、`1.6.1` 备份；迁移与回滚检查见 `lib/backup/sdk-migration.test.mjs`。

其他同级模块负责消息呈现、流状态、会话索引、工作区记忆、模型选择和用户偏好。单元测试就近放在 `lib/*.test.mjs` 和 `lib/backup/*.test.mjs`；精确的功能入口与测试见[功能索引](code-map/features.md)。

## `shared/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [通信契约](../shared/contract.ts) | 窗口、主进程和后台的消息形状 | `BackendMethods`、`DesktopBridge`、`DESKTOP_CHANNEL` | `preload.ts`、主进程与后台 |
| [备份](../shared/backup.ts)、[状态备份](../shared/state-backup.ts) | 备份和恢复的操作参数、状态与桥接口 | `BackupBridge`、`StateBackupBridge` | 备份设置页、桌面控制器 |
| [偏好](../shared/backup-preferences.ts)、[扩展恢复规则](../shared/backup-extension-rules.ts) | 可迁移偏好与扩展恢复校验 | 文件内导出接口 | 备份业务及控制器 |

新增桥功能时一并核对 `desktop/preload.ts` 和主进程注册点。

## `builtin/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| 各活动包的 `extension.ts` 与 `src/` | 提供随应用构建的扩展能力 | 包清单中的 `pi.extensions` | 会话资源加载器；具体目录见[扩展索引](code-map/features.md) |

活动扩展由包清单中的 `pi.desktop.official` 和 `pi.extensions` 声明，经[内置插件构建器](../scripts/build-builtin-plugins.mjs)编译。各扩展的职责、配置适配和测试见[内置扩展索引](code-map/features.md)。子代理有三个需要区分的位置：

- `builtin/pi-subagents/plugin/`：Desktop 活动插件，入口 `extension.ts`，运行代码在 `src/`，包含执行器、UI、预设和核心快照。
- `lib/subagent-core/`：共享核心源码；[同步脚本](../scripts/sync-subagent-core.mjs)将其复制到插件的 `src/core/`，构建使用 `--check` 核对。
- `builtin/pi-subagents/src/`：保留的来源实现；当前官方 Desktop 包选择子目录 `plugin/`。修改前确认针对的是哪份实现。[插件编译器](../scripts/build-local-plugins.mjs)会对 Desktop 子代理采用专门的工厂构建流程。

`builtin/pi-mcp/` 是声明活动入口的 MCP 包；其[适配器生成脚本](../builtin/pi-mcp/src/vendor.mjs)从固定版本 `1.7.0` 的 SDK MCP 实现生成[运行入口](../builtin/pi-mcp/src/core.mjs)，保留桌面状态观察、取消和日志隐私处理，来源见[来源记录](../builtin/pi-mcp/src/SOURCE.md)。升级 SDK 时同步审核生成器与运行入口的版本检查，检查入口为 `npm run test:mcp`。`builtin/mcp/` 保留另一套核心与来源材料，业务改动先沿活动包导入链查找。

## `scripts/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [桌面构建](../scripts/build-desktop.mjs)、[插件构建](../scripts/build-builtin-plugins.mjs) | 生成路由并编译宿主、后台和插件 | `buildBuiltinPlugins` | `npm run build:desktop` |
| [检查总入口](../scripts/check.mjs)、[核心列表](../scripts/check-core.mjs)、[桌面列表](../scripts/check-desktop.mjs) | 编排快速与发布检查 | `quick`、`release` | npm 测试命令 |
| [随包 npm](../scripts/vendor-npm.mjs)、安装包和窗口检查脚本 | 准备打包资源与检查交付产物 | 各脚本入口 | 构建、发布检查 |

窗口构建由根目录 [Vite 配置](../vite.config.ts)控制。

## `tests/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [后台 IPC 检查](../tests/backend-ipc.mjs)、各 `*.test.mjs` | 跨模块和进程间接口回归 | 各测试脚本 | 检查总入口与定向测试 |
| [窗口资源检查](../tests/resource-lifecycle-window.mjs)、其他窗口脚本 | 界面与进程生命周期检查 | 各场景入口 | 发布检查与定向测试 |
| `fixtures/`、`helpers/` | 测试界面、假服务与公共准备逻辑 | 测试夹具 | IPC、窗口及业务测试 |

## `public/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [托盘页](../public/tray.html)、[主题](../public/theme.css)、`icons/` | 托盘、主题和图标资源 | HTML、CSS 和图标文件 | 主进程与界面 |
| `sw.js`、`offline.html` | 浏览器兼容静态资源 | Service Worker | 静态资源复制与兼容界面 |

## `build/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| `build/icon.ico` 等资源 | 安装包图标和外观输入 | 包配置的 `buildResources`、`win.icon` | electron-builder |

[静态资源复制](../scripts/copy-public.mjs)负责公共资源进入构建目录。

## 覆盖范围

上述目录覆盖第一方应用源码的导航入口，详细机制集中在聊天主链。`local-plugins/` 当前只有占位文件；`vendor/npm-bundle/` 是 npm 复制产物；`dist/`、`release/`、`output/` 是生成或交付目录。`node_modules/`、`research_evidence/`、`mockups/`、`artifacts/`、`.artifacts/`、`.tmp-*` 及本地工具状态不作为活动业务代码深入展开。`docs/` 与 `REVIEW-FIXES.md` 保留专题与历史材料，采用前核对当前源码。

证据状态：除特别标注外，本页基于当前源码已确认。

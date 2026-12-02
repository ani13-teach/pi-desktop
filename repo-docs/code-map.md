# 代码地图

本页覆盖当前工作树的 Desktop 宿主、界面、业务路由、内置扩展及构建检查入口。先通过[消息发送主流程](walkthroughs/one-real-run.md)了解职责交接，再按本页定位目录；按具体功能查文件和测试，使用[功能索引](code-map/features.md)。

| 路径 | 职责 | 关键代码 | 与主流程的关系 |
| --- | --- | --- | --- |
| `desktop/` | 管窗口、托盘、后台、原生操作和后台退出 | `main.ts`、`backend.ts`、`preload.ts` | 把窗口请求交给后台 |
| `native/` | Windows Rune 原生窗口、后台连接、平台服务与主题 | `native/src/main.rs`、`native/src/state.rs`、`native/src/view.rs` | 直接连接共享 Node 后台，替换 Electron 界面 |
| `renderer/` | 挂载 React，替换内部请求和事件接口 | `main.tsx`、`renderer/shims/desktop-http.ts` | 窗口启动与请求入口 |
| `components/` | 聊天、会话导航、文件查看与各设置页 | `AppShell.tsx`、`ChatWindow.tsx`、`SettingsPanel.tsx` | 用户操作及结果显示 |
| `hooks/` | 会话、主题、语言、布局和输入状态 | `useAgentSession.ts`、`useI18n.tsx` | 准备、提交与接收会话事件 |
| `app/` | 业务接口及共享界面样式 | `api/**/route.ts`、`globals.css` | 请求最终对应的业务处理 |
| `services/` | 匹配 URL 与请求方法，适配请求和响应 | `http-router.ts`、`routes.gen.ts` | 后台到业务接口的分发 |
| `lib/` | 会话、模型、文件、安全、扩展及业务状态 | `rpc-manager.ts`、`session-reader.ts` | 调用 SDK 与读取历史 |
| `shared/` | 约束窗口、主进程和后台的消息形状 | `contract.ts` | 通信双方共同使用 |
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
| [原生传输](../desktop/native-transport.ts) | 按环境开关异步安装长度分帧通道，await固定SDK输出保护，使npm/git子进程及日志写stderr、raw写入器只写帧；保留原Electron IPC，按系统界面语言批量格式化消息时间 | `installNativeTransport`、`NativeFrameDecoder`、`formatNativeMessageTimes` | `backend.ts`；就近分帧测试及 `tests/native-backend-ipc.mjs` |
| [原生客户端命名](../native/src/branding.rs) | 新客户端统一`pi-desktop`；只改已注册客户端翻译模板，保用户内容/来源与原Electron名 | `NAME`、`localized`、原生`branding::tests` | 主窗口/首页/托盘/扩展/Windows提示框；`scripts/package-native.mjs`输出`Rust Pi.exe` |
| [Rune链接选择修正](../scripts/patch-native-rune.mjs)、[准备入口](../scripts/prepare-native.mjs) | 已校验固定Rune缓存/新解包后幂等修正链接第二击选词吞事件；保普通文字双击/链接拖选/Shift扩选 | `patchNativeRune`；`scripts/patch-native-rune.test.mjs`、`native/src/chat_links_tests.rs` | `native/vendor/rune/crates/rune/src/runtime/selection/toolbar.rs` |
| [原生Markdown共享计算](../desktop/native-markdown-ui.ts)、[正文状态](../native/src/markdown_display.rs)、[图片状态](../native/src/markdown_images.rs)、[图片读取](../desktop/native-markdown-image.ts) | 原规范化/remark规则隐藏YAML、引用式图片与literal math fence保代码；按修订/会话/cwd有界缓存、40毫秒合并；代码语言/行号/复制与UTF16超长展开，图片按实际绘制请求4项并发 | `prepareNativeMarkdown`、`nativeMarkdownUi`、`nativeMarkdownImage`、`markdown_tick`、`raw_guard`、`decorate`；共享Node检查、Rust模块检查、`tests/native-markdown-window.py` | 原本地file route、外部图片沿桌面CSP零请求、15秒/10MiB限制，旧回包隔离；math后台唤醒/隐藏释放；c494baa9独立包双尺寸浅深12场景及链接/慢滚/终端/托盘回归通过；最终21dec227同包原生回归通过 |
| [正文链接解析](../desktop/native-chat-links-ui.ts)、[原生状态](../native/src/chat_links.rs) | 原URL清理/本地路径；延迟预览/双击系统定位/键盘立即与旧回包隔离，后续开发中 | `nativeChatLinkUi`、`chat_link`、`chat_link_done`、`chat_links_tick`；`native/src/chat_links_tests.rs`、`tests/native-chat-links-window.py` | 原`MarkdownBody/useLocalFileClicks`；新源码未入回合文件冻结包 |
| [回合文件/目录](../native/src/linked_files.rs)、[原生视图](../native/src/linked_files_view.rs)、[共享目录](../lib/linked-file-display.ts)、[授权/显示](../desktop/native-linked-ui.ts) | 最终回答成功write/edit路径去重；独立目录标签/来源会话授权/双击系统选中 | `written_files`、`open_linked_path`、`load_linked`、`linked_done`、`authorizeNativeLocalFile`；`desktop/native-written-files-ui.test.mjs`、`desktop/native-linked-ui.test.mjs`与`native-written-file-window.py` | 原`TurnWrittenFiles/LinkedFileExplorer/openLocalFile`；独立包双尺寸对照及最终21dec227原生回归通过 |
| [原文件图标名](../lib/file-icon-name.ts)、[原生图标](../native/src/file_icons.rs)、[生成脚本](../scripts/generate-native-file-icons.mjs) | 原双色SVG与名称映射、text-dim遮罩，构建同步 | `getFileIconName`、`file_icons::view`、`native/resources/file-icons.rs` | 原`components/FileIcons.tsx`，`file_icons::tests` |
| [全局快捷键](../native/src/keyboard.rs) | 当前项目`Ctrl+Alt+N`新建保稿、非文本`Escape`停止、模态边界 | `global_key_preview`、`global_key` | 根界面、原`hooks/useKeyboardShortcuts.ts`、`keyboard_tests.rs` |
| [手动shell](../native/src/chat_shell.rs)、[输出界面](../native/src/chat_shell_view.rs)、[共享工具卡](../lib/bash-execution-display.ts) | 聊天`!`/`!!`、原SDK执行/停止、完整输出显示下载、旧回执与草稿；双尺寸/独立包通过 | `run_shell`、`shell_done`、`shell_runtime`、`bashExecutionTools` | `state/chat_stream/tool_calls/tool_call_view/view`、`chat_shell_tests.rs`、`native-shell-window.py` |
| [聊天项目信任](../native/src/chat_trust.rs)、[确认界面](../native/src/chat_trust_view.rs) | 当前聊天目录受限模式、显式确认/取消、忙/错误和成功刷新；双尺寸与独立包通过 | `Trust`、`chat_trust_tick`、`confirm_chat_trust`、`chat_trust_done` | `main/state/view/preview`、`chat_trust_tests.rs` |
| [原生Agent会话面板](../native/src/agent_family.rs)、[界面](../native/src/agent_family_view.rs) | 家族状态与顶栏、筛选、状态/运行计数和主从会话切换；e48c6366包双尺寸通过 | `Family`、`family_tick`、`select_family_session`、`family_done` | `main/state/view`、`agent_family_tests.rs` |
| [Agent会话显示](../lib/agent-session-display.ts)、[原生家族投影](../desktop/native-agent-family-ui.ts) | 共用标题/相对时间/排序/筛选，按原家族关系输出主会话和嵌套子代理；原生界面接线中 | `sessionTitle`、`compareAgentSessions`、`agentMatchesQuery`、`nativeAgentFamilyUi` | `AgentSessionPanel`、`native.composer-ui`、`desktop/native-agent-family-ui.test.mjs` |
| [原生分支导航](../native/src/branches.rs)、[分支树面板](../native/src/branches_view.rs) | 接原context读取/树行导航、旧回包隔离、系统与统计互斥；e48c6366包双尺寸通过 | `Branches`、`branches_loaded`、`select_branch`、`branches_done` | `main/state/view`、原`/context`和`navigate_tree` |
| [分支显示计算](../lib/branch-display.ts)、[原生分支投影](../desktop/native-branch-ui.ts) | 共用原树路径/链压缩/分支预览并展平原生树行；接线中 | `buildActivePath`、`compressChain`、`selectTopLevelBranches`、`nativeBranchUi` | `BranchNavigator`、`native.composer-ui`、`desktop/native-branch-ui.test.mjs` |
| [会话行与操作](../native/src/session_sidebar.rs) | 54点行、消息数/时间/分支、重命名/删除内联确认和原API；4f90475d包双尺寸对照 | `Sidebar`、`sidebar_done`、`sidebar_tick`、`view` | `state/main/view`、`app/api/sessions/[id]/route.ts` |
| [会话搜索](../native/src/session_search.rs)、[搜索显示](../desktop/native-session-ui.ts) | 原搜索API的跨项目内容命中、300毫秒合并/旧请求隔离、明确选择后定位/高亮；4f90475d包双尺寸对照 | `Search`、`session_search_tick`、`select_search_result`、`nativeSessionUi` | `main/state/view/chat_history`，就近Node/Rust检查 |
| [项目显示计算](../desktop/native-project-ui.ts)、[侧栏标题与路径](../lib/sidebar-display.ts) | 复用原项目聚合、会话家族过滤与相对时间，整理项目活动和会话行；共享标题/家目录显示已供原侧栏使用，原生菜单接入中 | `nativeProjectUi`、`getSidebarSessionTitle`、`displaySidebarCwd` | `native.composer-ui`的`projects`操作；就近`desktop/native-project-ui.test.mjs` |
| [后台任务追踪](../desktop/backend-lifecycle.ts) | 追踪请求与清理任务，区分会话/终端订阅及文件watch的被动读取；OAuth/未知流仍阻止休眠，退出时等待全部任务结束 | `BackendTaskBarrier`、`isPassiveEventRead`、`runtimeResourcesBusy` | 后台宿主；检查见 `desktop/backend-lifecycle.test.mjs`、`tests/bridge-lifecycle.test.mjs` |
| [退出协调](../desktop/quit-lifecycle.ts)、[代理](../desktop/system-proxy.ts)、[本地文件](../desktop/local-file-open.ts) | 退出清理、出网与系统打开动作 | 文件内导出接口 | 主进程、后台；检查见 `tests/quit-lifecycle.test.mjs` 等 |

## `native/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [扩展状态条](../native/src/extension_status.rs) | SDK状态增删、合并后台整理、视图/请求隔离与原生输入底栏 | `StatusLine`、`receive_extension_status`、`extension_status_tick`、`view`；共享文字/ANSI在`lib/extension-status-display.ts`，由`native.composer-ui`调用 | `state.rs`接收、`main.rs`调度、`view.rs`布局；共享与原状态条13 Node通过，双尺寸状态条正文横纵实际滚轮、增删/ANSI/草稿/单请求及d21b2f8独立包对照通过 |
| [自定义终端状态与传输](../native/src/custom_ui.rs) | SDK同ID内容刷新、关闭隔离、40毫秒显示整理、输入顺序与跨会话隔离、标题/输入框事件 | `CustomUi`、`custom_tick`、`custom_done`、`receive_custom_ui`、`key_data`、`extension_editor_text`；[范围/键盘/双尺寸检查](../native/src/custom_ui_tests.rs) | `state.rs`收事件、`main.rs`调度；[专用面板](../native/src/custom_ui_view.rs)最大920点/760点、同ID保折叠、ANSI正文双向滚动、隐藏输入转键盘/IME/粘贴；[普通窗口夹具](../tests/native-custom-window.py)验证真实SDK/原版、双向实际滚轮/折叠更新/按键/中文/粘贴/顺序关闭与编辑文字；双尺寸独立包`eb06e3c`/原版与900 Grill/授权同包回归通过 |
| [自定义终端共享计算](../desktop/native-custom-ui.ts) | 原边框/光标归一、ANSI与原键盘/粘贴、扩展输入框插入 | `nativeCustomUi`；[定向检查](../desktop/native-custom-ui.test.mjs) | 原`normalizeCustomPanelLines`、`toTerminalKeyData`与`asBracketedPaste`，私有`native.composer-ui`已接入；未进入0137a2a已验收Grill包 |
| [Grill专用卡片](../native/src/grill_view.rs) | 原专用问答/阶段审阅、单选与补充、固定底栏、折叠/IME/Tab与暂停任务条 | `view`、`task`、`actions`、`focus_keys`、`grill_keyboard`；[双尺寸与键盘检查](../native/src/grill_view_tests.rs)、[普通窗口对照](../tests/native-grill-window.py) | `extension_dialog::view`优先识别，非法元数据退回普通选择；900/1100真实SDK/Electron及0137a2a独立包完整流程通过，同包900普通授权和通知回归通过 |
| [Grill请求与传输](../native/src/grill.rs) | 绑定当前会话/请求/元数据，读取草稿、顺序保存、显式回应与暂停任务操作 | `Grill`、`prepare_grill_request`、`grill_tick`、`grill_done`、`grill_submit`、`grill_task_action` | `state.rs`收事件、`main.rs`调度；私有共享校验和原SDK草稿/回应命令，原HTTP data包装提取、唯一任务回执隔离及4000 UTF16输入上限 |
| [Grill草稿状态](../native/src/grill_draft.rs) | 200毫秒固定窗口、逐条保存/重试/远端冲突、提交前刷新与按旧stamp清除的状态机 | `Draft`、`edit`、`flush`、`poll`、`finish`、`retry`、`load_remote`、`clear_command` | 原`grill_draft`协议；模块定向检查及真实窗口跨会话/冲突显式加载/失败重试通过，不把本窗编辑当作已存盘 |
| [Grill共享界面协议](../desktop/native-grill-ui.ts) | 专用问答元数据整理、原始选项与行内补充回应、暂停/结束与任务状态校验 | `nativeGrillUi`，由`native.composer-ui`调用原`normalizeGrillUi`/`encodeGrillResponse`/`parseGrillTaskStatus` | 定向`desktop/native-grill-ui.test.mjs`；原生专用卡片和草稿已接入，普通选择卡片继续处理未识别请求 |
| [扩展小组件](../native/src/extension_widgets.rs) | SDK小组件快照/增删、一个面板展开、手动选择、todo当前视图规则与更新提示 | `Widgets`、`sync_extension_widgets`、`receive_extension_widget`、`extension_widgets_tick`、`panel`、`triggers`；共享计算在[小组件整理](../lib/extension-widget-display.ts) | 原`ExtensionWidgets`重用共享计算；私有`native.composer-ui`整理ANSI正文，`extension_status::ansi_text`复用绘制；229 Rust/3 ignored、50 Node与900/1100的7865748独立包对照通过 |
| [扩展授权浮卡](../native/src/extension_dialog.rs) | 聊天范围确认/选择/输入/编辑浮卡、折叠、键盘与剩余时间；同请求保留答案，不遮挡侧栏/输入 | `DialogState`、`receive_extension_dialog`、`extension_dialog_tick`、`view` | `state.rs`收事件，`view.rs`记录消息区边界，`main.rs`调度；`tests/native-extension-window.py`对照双尺寸四类请求、拖动、拒绝和已有会话未知交付；独立包通过 |
| [原生窗口](../native/src/main.rs)、[状态](../native/src/state.rs) | 窗口生命周期、项目验证、历史、模型、聊天与基础扩展弹窗 | `AppSpec`、`AppState`、`Event` | 原生应用入口 |
| [文件树](../native/src/browser.rs) | 按展开读取目录、虚拟文件树、Git 变化标记/列表、文件搜索、刷新保留展开；项目切换清除文件标签 | `Browser`、`BrowserEvent`、`read_directory`、`read_git_status`、`queue_file_search`、`browser_tick` | 原生侧栏；同文件单元检查与 `tests/native-resource-window.py` |
| [文件标签与数据](../native/src/files.rs)、[文件绘制](../native/src/files_view.rs) | 多文件独立显示模式、换行与浏览位置；源码/Markdown/Git Diff、分页、引用、分段下载和活动文件监视 | `Files`、`FileTab`、`FileEvent`、`open_file_path`、`select_workspace_tab`、`suspend_file`、`parse_diff` | 原有文件/Git 路由；单元与真实后台检查在 `files.rs`，选区/滚动布局检查在 `native/src/tests.rs`，双窗口操作在 `tests/native-file-window.py` |
| [按需文档预览](../native/src/preview.rs)、[Windows 加载器](../native/build.rs) | 活动文件的 WebView2 子视图、布局、释放和私有只读资源协议；GNU 构建复制对应加载器 | `Preview`、`preview_tick`、`allowed_api`、`response` | 复用原 `FileViewer`，当前文件监视经原生事件交给预览；单元测试与 `tests/native-preview-window.py` |
| [预览只读检查](../native/src/preview_probe.js)、[依赖许可证](../native/licenses/Microsoft-WebView2-LICENSE.txt) | 窗口脚本按显式环境路径读取选定页面字段；保留 WebView2 加载器及绑定的许可条款 | `PI_NATIVE_PREVIEW_PROBE`、`preview_tick` | 普通运行不调度检查；来源、版本及加载器一致性见根目录 `UPSTREAM.md` |
| [原生文件上传](../native/src/uploads.rs)、[本地上传适配](../desktop/native-upload.ts) | 本地文件选择、冲突检查/替换/跳过、上传反馈与路径引用；磁盘文件按 multipart 流送入原路由 | `Uploads`、`UploadEvent`、`prepare_uploads`、`perform_upload`、`uploadNativeFiles` | 原文件上传路由保持大小/名称/项目授权检查；原生 stdio 传输专用方法 `native.upload`，生命周期由后台任务追踪统一管理 |
| [原生终端状态](../native/src/terminal.rs)、[终端绘制](../native/src/terminal_view.rs) | 右侧标签、ANSI 字符网格、中文输入接收、按 offset 重连、重启/关闭及子进程回收 | `Workspace`、`Tab`、`Screen`、`TerminalEvent`、`open_terminal` | 共享 `app/api/terminal/` 与 `lib/terminal-manager.ts`；模块单元测试与 `tests/native-terminal-window.py` |
| [原生设置](../native/src/settings.rs) | 常规/模型/技能/代理/插件/MCP 页签、按需读取、资源启停、MCP 应用与检查连接 | `Settings`、`Section`、`settings_mutation`、`load_resources` | 原生窗口；复用原业务授权和配置校验 |
| [插件管理](../native/src/plugins.rs) | 官方/本地/npm 插件与独立扩展列表详情、启停、来源安装、移除确认、更新检查/按范围更新、会话重载 | `Plugins`、`Changed`、`plugin_action`、`plugin_changed`、`runtime_state` | `settings.rs` 按需读取，复用原 `/api/plugins`、`/api/plugins/check` 与 Agent 命令；就近状态和布局检查、`tests/native-plugin-window.py` |
| [常规设置](../native/src/general.rs)、[本地偏好](../native/src/preferences.rs) | Rune 草稿、主题/宽度/字号、工具切换、未保存确认与原子写入，保留未知字段及损坏文档 | `General`、`Saved`、`save_general`、`general_saved`、`Preferences`、`load`、`save` | `settings.rs` 按需读取，`state.rs` 启动恢复，`view.rs` 应用聊天与输入尺寸；`general_tests.rs`、`tests/native-general-window.py` |
| [选区询问](../native/src/quotes.rs) | 原生文字选区弹条、当前输入插入、从来源助手消息分支后询问，保存前后跟随选区偏好 | `Quote`、`capture_quote`、`quote_here`、`fork_quote`、`quote_forked` | `view.rs` 接选区、定位浮窗；`state.rs` 按会话保留窗口内文本草稿并在新分支历史就绪后发送；`tests/native-quote-window.py` |
| [原生内置聊天命令](../native/src/chat_commands.rs) | 沿原RPC处理压缩、重载、命名、统计、复制与克隆；忙碌/项目会话与请求版本隔离、错误保留输入、真实剪贴板完成后清空 | `run_builtin`、`chat_command_done`、`chat_commands_tick` | `state.rs`发送入口、`main.rs`调度、`view.rs`禁用反馈；统计展示与斜杠菜单已接入，最终21dec227原生回归通过 |
| [原生文件提及/输入历史](../native/src/composer.rs) | 输入框上方文件/历史菜单、方向键/Tab/Enter/Escape、输入法保护、UTF-8光标、异步旧响应隔离 | `Composer`、`composer_tick/key/done`、`view` | `state.rs`、`main.rs`、`view.rs`、私有`native.composer-ui`及原`/api/file-index` |
| [压缩摘要卡片](../native/src/compaction_message.rs) | 原压缩头部/说明/Markdown摘要与折叠文件列表 | `view`、[共享计算](../desktop/native-compaction-ui.ts)、`nativeMessageUi`、`Metadata` | 沿原`parseCompactionSummary`分离尾部元数据，不改上下文；180点文件列表独立滚动，`main/view`接线；5项消息元数据范围/双尺寸卡片检查通过，Enter展开及独立包窗口已通过 |
| [压缩结果共享显示](../lib/compaction-display.ts) | 原结果读取、数字k/M边界、自动原因与非负节省文案 | `CompactResultInfo`、`readCompactResult`、`formatTokenCount`、`formatCompactResult` | `hooks/useAgentSession.ts`与`components/ChatInput.tsx`复用原计算；`lib/compaction-display.test.mjs`核对格式边界，[原生运行反馈](../native/src/run_feedback.rs)接入手动按钮/abort_compaction、原事件成功/错误/重试及6000毫秒结果；`state/main/view/chat_commands`接线，5项原生范围/取消/过期/显示失效检查、全274 Rust通过；[真实窗口](../tests/native-feedback-window.py)与Electron核对手动取消/403保稿/6秒成功/503恢复，以及自动阈值/跨会话保稿和仅2次请求；`72f1aa3`包双尺寸及同包900连续历史/目录回归通过 |
| [消息统计共享计算](../lib/message-metadata-display.ts) | 原MessageView非零用量/缓存/4位费用、SDK平均t/s、估算计数、供应商范围模型名与原错误 | `formatUsage`、`buildMessageMetadata` | `components/MessageView.tsx`复用用量格式；`desktop/native-message-ui.ts`校验私有`message-metadata`输入，[原生消息统计](../native/src/message_metadata.rs)40毫秒合并/小型投影/会话与请求隔离，`main/state`调度及SDK progress、`view/message_actions`显示；4项原生/全269 Rust与23 Node通过；[普通窗口夹具](../tests/native-metadata-window.py)核对SDK计数/缓存费用/速度/错误/历史恢复；最终21dec227原生窗口已通过，早期`030708c`包不含此模块 |
| [会话导出模板兼容](../lib/session-export-html.ts) | 识别SDK当前三段循环原样保留，旧三段递归唯一匹配替换，未知/混合模板报错 | `patchExportHtml` | `app/api/sessions/[id]/export/route.ts`先SDK导出后修补；`lib/session-export-html.test.mjs`核对真实模板、CRLF、18000节点深链、分支排序与未知拒绝 |
| 工具调用显示 | 原参数字符串/标题预览、diff与子会话、耗时共享 | `lib/tool-call-display.ts`、`desktop/native-tool-ui.ts`、`native/src/tool_calls.rs`、`native/src/tool_call_view.rs`、`native/src/tool_media.rs`、`native/src/subagent_display.rs`、`components/MessageView.tsx` | 原组件复用；`main/state/view`接入，原生投影按展开请求才带正文/图片/差异，独立工具结果与主会话子代理内部控制隐藏；双尺寸SDK/Electron基本工具/子会话/草稿通过，工具图片路径及最终21dec227原生回归通过，早期82f67416包不含此功能 |
| 顶栏精简 | 按用户要求仅在新客户端移除“完整历史”和“生成标题” | `view.rs::toolbar`、`main.rs`、`state.rs` | 无专用窗口注册、命名回执/调度、原生导出策略入口；原Electron和共享接口保留。两项原生专属组件源码与窗口夹具已删除；保留原Electron和共享服务 |
| [Rune 会话信息](../native/src/session_info.rs) | 顶栏下方非模态三列面板、会话/项目路径与ID复制、1400毫秒确认反馈；沿共享格式计算显示消息/Token数据 | `SessionInfo`、`session_info_loaded/done/tick`、`toolbar/view` | `state.rs`历史/命令结果、`main.rs`调度、`view.rs`顶栏与浮层；实时统计及最终独立包窗口通过 |
| [会话信息共享计算](../lib/session-info-display.ts) | 原会话面板与原生共用信息/项目/消息/Token行、系统语言数字、耗时/费用/上下文及缓存命中率 | `buildSessionInfoDisplay`、`SESSION_COPY_LABEL_KEYS` | `components/AppShell.tsx`、私有`native.composer-ui`的`session-info`；原生非模态面板和实时状态已通过最终包窗口检查 |
| [扩展通知](../native/src/notices.rs) | SDK通知独立排队，浮在聊天右上角，不替换等待状态或输入 | `Notices`、`advance`、`receive_notice`、`notices_tick`、`view` | 原notify事件接入，单调时钟驱动FIFO、暂停和180ms退场；220 Rust/3 ignored，900/1100独立包与原版对照通过 |
| [历史分页](../native/src/chat_history.rs)、[用户消息节点](../native/src/chat_minimap.rs) | 上滚时逐页补入更早历史，保持按消息ID识别的可见位置；右侧用户消息目录点击后才明确跳转，读取未加载节点前的页面 | `History`、`fetch_older_history`、`history_page`、`keep_older_history`；`Minimap`、`minimap_tick`、`jump_question` | 复用`/api/sessions/[id]/context`及`questions`，状态回包按会话/分支/请求隔离；320点悬浮、释放定位/移出取消、边界滚轮隔离、运行中用户ID配对；`tests/native-chat-scroll-window.py --directory --live --reference`双尺寸开发/独立包对照与最终21dec227双尺寸原生回归通过 |
| [聊天事件连接](../native/src/chat_stream.rs) | 区分订阅及活动代号，结束后读取SDK真实忙闲；已提交后断线读取当前消息/部分回答快照重连，不重发提示，空闲同步历史；初始提交先显示用户消息/清空输入，提交通道等扩展前置授权，独立事件线程保持读取；回执不重复插入消息或清除新草稿；选择活跃会话只订阅快照，不提交提示 | `Stream`、`scope`、`watch_initial`、`watch_session`、`stream_tick`、`stream_checked` | `state.rs`的有代号发射器；`lib/agent-event-stream.ts`的原生可选快照、`rpc-manager.ts`的只读`eventContext`复用原历史转换；`tests/native-queue-send-window.py --disconnect`与同文件定向检查 |
| [SDK队列读取与召回](../native/src/queue.rs) | 初始发送立即清空/显示用户消息，与两类后续提交及整队召回共用本视图通道；创建后会话ID更新保留通道，跨视图隔离；活动会话读取原SDK队列、整队召回后按原顺序放在现有草稿前，失败保留与旧响应隔离；迟到的明确拒绝与召回内容归还所属会话草稿 | `Queue`、`Submitted`、`begin_initial_submission`、`reserve_initial`、`queue_submit`、`queue_submitted`、`queue_tick`、`queue_event`、`queue_done`、`recall_queue`、`actions`、`view` | `state.rs`事件、`main.rs`调度、`view.rs`输入区及`icons.rs`召回图标；定向合并/旧响应/明确拒绝与未知交付检查，`tests/native-queue-send-window.py`验证运行中发送/图片和同会话再运行 |
| [原生提示音](../native/src/audio.rs) | 原双音波形、底栏开关、完成/授权通知及偏好延迟写入 | `pcm`、`notify_sound`、`notify_dialog_sound`、`sound_tick`、`flush_sound`、`view` | `chat_stream.rs`前台结束、`session_activity.rs`后台完成、`state.rs`授权请求；`platform/windows.rs::play_pcm`输出并释放设备，`preferences.rs`合并保存；就近波形/偏好/静默检查 |
| [原生系统与工具面板](../native/src/system_info.rs) | 共享SDK只读检查、非模态提示词/启用工具主从面板、字段及使用要求显示 | `Inspection`、`toggle_system_info`、`system_info_done`、`toolbar`、`view` | `state.rs`接收事件并按会话清理，`session_info.rs`互斥统计页，`view.rs`顶栏/浮层；`session_startup.rs`共用检查初始化，`native.composer-ui`复用参数转换；`native/src/composer.rs`、`native/src/quotes.rs`移除旧模态阻塞；就近旧响应/选项/Agent文字范围检查与`tests/native-system-info-window.py`真窗口对照 |
| [工具字段共享显示](../lib/tool-definition-display.ts) | 原工具面板与原生请求共享参数名称、类型、必选、枚举及默认值计算 | `getToolParameterFields`、`ParameterField` | `components/ToolDefinitionsPanel.tsx`导入并保留重导出，`desktop/native-composer-ui.ts`的`tool-definitions`操作复用；组件与原生请求定向检查 |
| [原生工具预设](../native/src/tool_presets.rs) | 沿原四项工具分类与菜单、最近偏好、SDK实际工具恢复和只读/纯聊天切换 | `Tools`、`choose_tool_preset`、`tool_preset_changed`、`tool_preset_tick`、`flush_tool_preset` | `state.rs`按会话恢复、`session_startup.rs`处理创建中变化及重建ID、`main.rs`保存调度；`scripts/generate-native-tool-presets.mjs`从共享定义生成资源，就近分类/时序检查与`tests/native-tool-presets-window.py`真实SDK四项/重建/重启原版对照 |
| [会话后台状态](../native/src/session_activity.rs) | 沿原运行快照每2.5秒读取任务状态，目录版本/15秒刷新；后台完成未读、静默/子代理排除、已读清理与偏好保存 | `Activity`、`activity_tick`、`activity_changed`、`flush_unread_sessions`、`indicator` | `main.rs`调度/退出补写，`state.rs`接收快照和选择已读，`preferences.rs`原子合并；就近状态及写入顺序检查、`tests/native-session-activity-window.py`真实SDK后台/窗口隐藏与重启流程 |
| [空白新会话页](../native/src/home.rs) | 未提交且无消息的空闲会话居中组合标志/版本和输入区；有消息时继续底部输入 | `is_empty`、`header` | `view.rs`按状态组合，`icons.rs`保留原应用图标RGBA颜色，版本来自项目包配置；模块状态检查与新会话窗口对照 |
| [原生思考菜单](../native/src/thinking.rs) | 沿当前模型支持级别筛选，auto沿SDK默认；显示映射名/原级别与说明，灯泡按钮、向上菜单及选中标记沿原界面 | `options`、`view` | `state.rs`读取原模型元数据，`session_startup.rs`应用明确选择；`tests/native-thinking-level-window.py`检查实际模型请求与创建中选择 |
| [原生斜杠菜单](../native/src/slash.rs)、[会话创建共用等待](../native/src/session_startup.rs) | 读取原命令和技能休眠状态，来源分组、自适应网格、方向键/Tab/精确内置命令执行；菜单/发送/内置命令共用创建缓存；检查会话回收后共用重建，探测失败保留ID，60秒总期限与失败重试；默认/auto沿SDK继承，仅明确选择传覆盖，创建在途选择按版本应用 | `Slash`、`slash_tick`、`slash_done`、`slash_apply`、`startup_request`、`startup_ready`、`choose_thinking`、`ensure`、`resolve`、`apply_choices` | `composer.rs`输入与浮层、`state.rs`事件；`tests/native-slash-window.py`检查菜单、并发打开统计与真实回收重建 |
| [斜杠菜单共享计算](../components/slash-command-palette.ts) | 原React与原生共用内置命令识别、执行中可用项、排名/来源分组/休眠技能后置 | `filterSlashCommands`、`buildSlashCommandLayout`、`canRunBuiltinSlashCommandWhileStreaming` | `components/ChatInput.tsx`、`desktop/native-composer-ui.ts`、原`ChatInput`/休眠测试 |
| [原生输入共享计算](../desktop/native-composer-ui.ts) | 复用原文件提及排名/插入和最近50条唯一用户输入；按UTF-8光标位置供原生编辑器使用 | `nativeComposerUi`、私有`native.composer-ui` | `lib/file-fuzzy.ts`、`desktop/native-composer-ui.test.mjs`、`tests/native-backend-ipc.mjs`；纯计算；文件/历史与斜杠菜单已接入，斜杠菜单真实流程与最终包窗口已通过 |
| [原生自动模式](../native/src/automode.rs) / [运行请求](../native/src/automode_runtime.rs) / [页面](../native/src/automode_view.rs) / [共享计算](../desktop/native-automode-ui.ts) | global/project继承草稿、模型顺序/检查、数字/行为/日志/路径、高级设置、差量保存/放弃、插件与当前会话运行状态 | `AutoMode`、`automode_tick/automode_save/automode_reload`、`nativeAutomodeUi`、私有`native.automode-ui` | 共享原`automode-draft.ts/model-options/plugin-status`计算；保存和测试沿原自动模式API，`desktop/native-automode-ui.test.mjs`、`native/src/automode.rs::tests` |
| [原生供应商用量](../native/src/provider_usage.rs)、[后台用量显示](../desktop/native-provider-usage.ts)、[共用格式](../lib/provider-usage-display.ts) | 读取成功用量缓存、手动查询、供应商与数字/时间显示、刷新失败保留已有结果 | `usage_tick`、`query_usage`、`usage_done`、`formatNativeProviderUsage` | 复用原用量路由；React与Rune共用显示规则，`native-ui.json.providerUsage`沿原本地缓存语义原子合并，不自动访问账号端点 |
| [供应商图标](../native/src/provider_icons.rs)、[图标生成脚本](../scripts/generate-native-provider-icons.mjs) | 从原 `ProviderIcon.tsx` 和SVG符号表生成同源原生图标，未知供应商按原首字母回退 | `view`、`--check`，生成至 `native/resources/provider-icons.rs` | `native:build`先生成，模型配置/授权/供应商选择共用；保留原彩色路径与别名 |
| [模型高级参数](../native/src/model_options.rs)、[模型发现与检查](../native/src/model_diagnostics.rs) | 保护请求头、兼容/缓存/思考级别映射、目录补全及撤销、测试连接、拉取供应商模型与批量加入草稿 | `load`、`flush`、`model_option`、`model_thinking_mode`、`model_diagnostic`、`model_diagnostic_done` | 复用原 `/api/models-config/discover/test/catalog`；请求版本与设置请求隔离，补全保留已填字段与未知价格项，真实流程仍在验证 |
| [授权模型目录](../native/src/auth_models.rs)、[账号登录](../native/src/auth_login.rs) | OAuth/API Key供应商、密钥更新/移除、目录读取/搜索/白名单/上下文/恢复默认、拉取新模型；登录事件流及授权码/选项/设备码 | `auth_models_action`、`auth_models_done`、`start_login`、`submit_login`、`cancel_login`、`login_event` | 私有stdio复用原授权/模型接口，切页/换供应商/关闭时取消登录、旧事件隔离；真实账号完整授权仍待验收 |
| [原生MCP草稿](../native/src/mcp_config.rs)、[MCP请求与运行状态](../native/src/mcp_runtime.rs)、[MCP管理界面](../native/src/mcp_view.rs) | 全局/项目服务选择、基础/高级/运行页、保护环境变量、配置版本、确认保存/删除/应用/重连、2秒状态读取及草稿保留 | `Draft`、`Mcp`、`Intent`、`mcp_save`、`mcp_done`、`mcp_tick`、`view`、`footer` | 复用原 `/api/mcp`；设置读取初始化、对象导航、请求状态码区分冲突；`tests/native-mcp-window.py`、`tests/native-mcp-runtime-window.py`，真实进程重试/保存/应用/退出及最终包原生窗口通过 |
| [原生模型配置](../native/src/models_config.rs) | 自定义供应商/模型草稿、添加/删除/重命名、身份元数据迁移、参数与价格、配置保存及部分失败保留 | `Models`、`load`、`model_config_select`、`model_config_edit_action`、`model_config_save`、`model_config_done` | 原 `/api/models-config`、授权目录读取，`settings.rs`；授权目录/API Key与高级编辑已接入并通过最终包原生窗口；真实OAuth按用户要求跳过 |
| [共享原生模型菜单](../native/src/model_picker.rs) | 聊天与代理字段菜单、名称/ID过滤、数字顺序排序、供应商分组、收藏优先与持久记录 | `Picker`、`Target`、`view`、`toggle_model_favorite`、`flush_model_favorites` | `view.rs`、`agents.rs`；`preferences.rs` 的 `modelFavorites`，退出补写 |
| [原生代理运行设置](../native/src/agent_runtime.rs)、[共享字段生成](../scripts/generate-native-agent-runtime.mjs) | 复用原17项字段/默认值、全局/项目覆盖及继承、差量校验与保存、来源和生效值 | `Runtime`、`agent_runtime_request`、`agent_runtime_done`、`view`、`footer` | 原 `/api/subagents/runtime-settings`；`native/resources/agent-runtime.json` 与原 schema 一致性检查、`tests/native-agent-runtime-window.py` |
| [原生代理编辑](../native/src/agents.rs) | 按范围分组、编辑/创建/复制/确认删除、启停、模型与高级选项、待会话重载状态 | `Agents`、`agent_select`、`agent_create`、`agent_action`、`agent_changed`、`view`、`overlays`、`footer` | 原 `/api/subagents/profiles`、会话 reload；`tests/native-agent-window.py` |
| [设置导航记录](../native/src/navigation.rs) | 恢复上次设置页签、全局模型对象及按项目的技能/插件/代理/MCP对象选择，延迟合并写入与退出补写 | `Navigation`、`restore_settings_selection`、`navigation_tick`、`flush_navigation` | `preferences.rs` 的 `settingsNavigation`、设置打开入口、`state.rs` 读取回传；`tests/native-navigation-window.py` |
| [原生技能管理](../native/src/skills.rs) | 技能分组/搜索、来源与路径详情、启停、搜索安装、范围选择、版本检查与更新、错误和输入保留 | `Skills`、`Changed`、`skill_action`、`skill_changed`、`view`、`footer` | `settings.rs` 读取后同步选择；复用原 `/api/skills`、搜索/安装/检查/更新路由与原信任保护；`tests/native-skill-window.py` |
| [消息操作](../native/src/message_actions.rs) | 消息悬停/键盘聚焦操作、真实剪贴板复制、闲时用户回合分支与原会话内编辑、文字/图片恢复 | `Actions`、`Done`、`skill_body`、`message_action`、`message_action_done`、`restore_message_edit`、`message_times_done` | 复用 `fork` 与 `navigate_tree`；`state.rs` 历史读取完成后恢复输入，`main.rs` 处理焦点和复制反馈期限；`tests/native-message-window.py` |
| [消息过程分组](../native/src/message_groups.rs) | 已完成回合拆出处理详情与最终回答，保留原内容块序号和单份用量；实时尾部保持逐条显示 | `Row`、`MessagePart`、`project` | `view.rs` 虚拟行按投影显示，`state.rs` 保留分组展开状态；就近投影检查和思考窗口检查 |
| [原生思考块](../native/src/thoughts.rs) | 首行预览、展开/收起、保存默认展开，历史内容按需读取与有界缓存 | `Thoughts`、`BlockKey`、`ensure_thought`、`thought_loaded` | `state.rs` 保存历史 entryIds 与接收结果，`view.rs` 按原内容块顺序绘制；`tests/native-thinking-window.py` 和就近真实后台检查 |
| [本地维护](../native/src/maintenance.rs) | 手动/按项目每日清理与日志导出，后台复用原删除规则和诊断记录，运行文件与用户配置列为保护路径 | `Maintenance`、`maintenance_tick`、`begin_cleanup`、`export_cache_log` | `main.rs` 调度，`state.rs` 接收结果；偏好文件串行合并清理时间，原生保存对话框选择 JSONL 目标；`tests/native-maintenance-window.py` |
| [原生语言](../native/src/i18n.rs)、[注册消息资源](../native/resources/locales.json)、[原生提示补充](../native/resources/native-labels.json) | 从原注册语言包读取界面词句，按保存语言绘制现有控件；数量/路径参数保留，模型与文件正文不转换 | `scoped`、`translate`、`activate_native`、`resolve` | `view.rs` 建立语言范围，平台读取用户语言，文件对话框按偏好生成标题，预览携带语言；就近单元检查与 `tests/native-language-window.py` |
| [原生布局](../native/src/view.rs)、[主题](../native/src/theme.rs)、[图标](../native/src/icons.rs) | 继承原 Pi Desktop 的布局、主题与控件；虚拟列表只构建可见消息 | `view`、`build` | Rune 视图；原主题来自 `public/theme.css` |
| [聊天图片附件](../native/src/attachments.rs)、[图片输入适配](../desktop/native-agent-input.ts) | 文件选择、剪贴板和聊天区拖放；磁盘快照、缩略图、移除、查看和历史图片转换；按原 multipart 路由发送 | `Attachments`、`stage`、`prepare_message_images`、`sendNativeAgentInput` | `state.rs` 捕获发送快照，成功仅移除本次附件；`attachments_tests.rs`、`desktop/native-agent-input.test.mjs`、`tests/native-image-window.py` |
| [原生响应分块](../desktop/native-stream.ts) | 把上游大事件和大 JSON 历史按字节拆成有界拉取块，二进制等待不插入 SSE 注释 | `limitNativeStream`、`nativeBufferedStream` | `backend.ts` 原生专用；`bridge.rs` 合并 JSON、`EventDecoder::agent` 接收图片事件；就近图片/分块测试 |
| [后台连接](../native/src/bridge.rs)、[事件解码](../native/src/events.rs) | 私有标准输入输出分帧、请求配对、保留HTTP状态的专用读取；交互提示提交等待用户回复，后台断开解除等待，其余读取保留期限；SSE 中文跨块和退出等待 | `Client`、`call_interactive`、`http_prompt_response`、`EventDecoder` | 原生状态；复用共享业务路由 |
| [项目状态](../native/src/projects.rs)、[项目菜单/目录弹窗](../native/src/projects_view.rs) | 原项目列表显示、目录浏览/校验/默认目录、同项目切换/跨项目最后会话恢复、草稿及文件标签边界、偏好合并写入；ae1f171独立包双尺寸原版及同包工作树/历史/草稿/托盘回归通过 | `Projects`、`Picker`、`projects_tick`、`apply_project`、`selector`、`picker`；定向`projects_tests.rs` | `main/state/view/tray/preferences/preview/browser/worktrees`，共享`nativeProjectUi`与原cwd API |
| [工作树状态](../native/src/worktrees.rs)、[分支菜单](../native/src/worktree_view.rs) | 复用worktrees API、项目身份/会话分组、分支切换/新建/删除/脏目录确认与新会话草稿停放；9f6b2b1独立包双尺寸/原版及同包历史、会话恢复与托盘回归通过 | `Worktrees`、`worktrees_tick`、`switch_worktree`、`selector` | 原生侧栏、`app/api/worktrees/route.ts` |
| [托盘状态与界面](../native/src/tray.rs)、[Windows通知区域](../native/src/tray_windows.rs) | 原生后台菜单、关闭隐藏、60秒空闲检查及GPU释放、恢复/退出、通知图标与Explorer重启恢复；接入验证中 | `Lifecycle`、`attach`、`tray_tick`、`instance_id`、`Tray` | 主窗口生命周期、共享`runtime.status` |
| [平台分发](../native/src/platform.rs)、[Windows 服务](../native/src/platform/windows.rs) | Job Object 子进程清理、隐藏后台窗口、系统代理、Windows剪贴板CRLF | `Job`、`proxy`、`clipboard_text` | 后台客户端 |
| [窗口检查](../native/src/tests.rs)、[连接检查](../native/src/bin/host-probe.rs) | 最小尺寸、虚拟历史、弹窗与独立后台连接 | Rust 单元测试、`host-probe` | 定向检查 |
| `Cargo.toml`、`Cargo.lock`、`vendor/rune/` | 固定 Rust 依赖及 Rune 上游源码；上游目录由校验脚本生成并忽略 | `RUNE_REV`、`RUNE_SHA256` 在准备脚本中 | `native:prepare`、`native:build` |

`native/resources/` 保存编译入原生程序的语言消息与新增原生提示；注册消息由 `scripts/generate-native-locales.mjs` 从 `lib/i18n/registry.ts` 生成，新增语言仍以原注册表为入口。

原生端当前接入范围、未接入的管理界面与预览、运行配置和同场景内存口径见[桌面运行边界](modules/desktop-runtime.md)。

## `renderer/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [启动入口](../renderer/main.tsx)、`backend-recovery.tsx` | 恢复托盘草稿，安装兼容接口并挂载应用与后台恢复条 | `startRenderer` | Electron 窗口 |
| [原生预览入口](../renderer/native-preview.tsx)、[页面](../renderer/native-preview.html) | 按需挂载原文件查看器，沿用主题/语言；接收原生监视，不暴露通用桌面桥 | `Preview`、`NativeFileWatch` | WebView2 私有资源协议；由 `vite.config.ts` 作为独立页面构建 |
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
| `automode-settings/`、[配置入口](../lib/automode-settings/config.ts) | 自动模式的配置、模型选择与数据形状 | 按配置职责拆分 | 自动模式 API 和设置页 |
| `i18n/`、`i18n/messages/` | 语言登记、文本插值、翻译表与用户错误转换；应用消息跟随界面语言，第三方原文单独处理 | `localizeUserMessage`、`userMessages` | 界面、语言状态与桌面消息 |
| `mcp-*`、`codemode*`、`official-plugins*`、`skills-service.ts` | MCP、代码执行模式、插件与技能服务 | 各模块导出接口 | 设置路由、会话资源加载 |
| `file-*`、`git-changes.ts`、`worktree.ts`、`terminal-manager.ts`、`path-security.ts`、`project-trust.ts` | 文件、Git、终端、路径及项目信任 | 各模块导出接口 | 文件及运行路由、安全检查 |



其他同级模块负责消息呈现、流状态、会话索引、工作区记忆、模型选择和用户偏好。单元测试就近放在 `lib/*.test.mjs`；精确的功能入口与测试见[功能索引](code-map/features.md)。

## `shared/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [通信契约](../shared/contract.ts) | 窗口、主进程和后台的消息形状 | `BackendMethods`、`DesktopBridge`、`DESKTOP_CHANNEL` | `preload.ts`、主进程与后台 |

新增桥功能时一并核对 `desktop/preload.ts` 和主进程注册点。

## `builtin/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| 各活动包的 `extension.ts` 与 `src/` | 提供随应用构建的扩展能力 | 包清单中的 `pi.extensions` | 会话资源加载器；具体目录见[扩展索引](code-map/features.md) |
| [自动审批执行](../builtin/automode/src/extension.ts)、[授权上下文](../builtin/automode/src/transcript.ts)、[审批规则](../builtin/automode/src/constants.ts) | 合并当前分支的用户指令与完整澄清记录；模型软拒绝后等待一次性人工确认，硬拒绝和失败保持拦截 | `createPiAutomode`、`buildClassifierTranscript`、`CLASSIFIER_SYSTEM_PROMPT` | `tool_call` → 模型审批 → `ctx.ui.confirm`；`tests/automode-user-clarification.test.mjs`、`tests/automode-extension-review.test.mjs`、`lib/codemode-sdk.test.mjs` 核对上下文、桌面回应与实际写盘，机制见[用户授权](modules/desktop-runtime.md#自动审批与用户授权) |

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
| [Rune 准备](../scripts/prepare-native.mjs)、[原生启动](../scripts/run-native.mjs)、[原生打包](../scripts/package-native.mjs) | 校验固定源码，启动原生程序，组装含Node/后台依赖及runtime根npm.cmd/npx.cmd启动器的目录包 | `prepareRune`、各脚本入口 | `native:prepare`、`native:build`、`native:run`、`native:package` |
| [进程树采样](../scripts/measure-native-memory.ps1) | 核对进程创建时间，记录完整子树的内存与明细 | `RootIds`、`Samples` | 原生/Electron 对照脚本 |
| [实时内存监控](../scripts/monitor-pi-memory.py)、[定向检查](../scripts/monitor-pi-memory.test.py) | 每 30 秒读取运行中的 Pi 进程树，按用途及地址区域拆分内存，同时输出命令行和下载目录日志 | `collect`、`role`、`NativeMemory.inspect`、`downloads_directory`、`--interval`、`--log` | Windows 64 位 Python；[使用与口径](modules/desktop-runtime.md#实时内存监控) |
| [随包 npm](../scripts/vendor-npm.mjs)、安装包和窗口检查脚本 | 准备打包资源与检查交付产物 | 各脚本入口 | 构建、发布检查 |

窗口构建由根目录 [Vite 配置](../vite.config.ts)控制。

## `tests/`

| 重要代码 | 功能 | 关键符号 | 调用方 / 使用方 |
| --- | --- | --- | --- |
| [后台 IPC 检查](../tests/backend-ipc.mjs)、各 `*.test.mjs` | 跨模块和进程间接口回归 | 各测试脚本 | 检查总入口与定向测试 |
| [窗口资源检查](../tests/resource-lifecycle-window.mjs)、其他窗口脚本 | 界面与进程生命周期检查 | 各场景入口 | 发布检查与定向测试 |
| [原生终端窗口](../tests/native-terminal-window.py) | 真实 PTY 命令、中文输入、隐藏恢复、重启/关闭、Ctrl+C 及子进程清理；可附带 Electron 参考窗口 | `--size`、`--native-exe`、`--reference` | Rune/原客户端实际操作及截图 |
| [原生文件窗口](../tests/native-file-window.py) | 隔离项目中检查多标签、源码/Markdown/Diff、实时同步、隐藏恢复、终端混合切换及中键关闭；可运行真实后台断言和 Electron 对照 | `--size`、`--native-exe`、`--state-test`、`--reference` | 真实 Rune 文件工作区检查，复用资源窗口与内存对照辅助函数 |
| [原生文档媒体窗口](../tests/native-preview-window.py)、[页面检查驱动](../tests/native-preview-driver.mjs) | 隔离环境下操作图片/音频/PDF/DOCX/静态 HTML、实时更新和浏览器子树释放，支持原版截图对照 | `--size`、`--native-exe`、`--reference` | 使用本机 officecli 生成 DOCX 夹具，窗口脚本使用本地只读快照核对页面，不开放调试端口 |
| [原生上传窗口](../tests/native-upload-window.py) | 本地文件选择、同名跳过与明确替换、上传内容和聊天引用 | `--size`、`--native-exe` | 真实原生文件选择器和 17 MiB 文件 |
| [原生资源窗口](../tests/native-resource-window.py) | 隔离用户目录中操作文件树、文本预览、技能及 MCP 启停，核对持久化与凭据保留并截图 | `--size`、`--native-exe` | 真实 Rune 窗口检查 |
| [原生后台检查](../tests/native-backend-ipc.mjs)、[内存对照](../tests/native-memory-compare.py)、[Electron 对照驱动](../tests/native-electron-driver.cjs) | 无 Electron 后台请求与退出、确定性模型聊天及 160 条历史的双窗口进程树对照 | `test:native`、`--scenario all` | 定向检查；输出到 `artifacts/native-validation/` |
| `fixtures/`、`helpers/` | 测试界面、假服务与公共准备逻辑；`tests/fixtures/native-prompt-preload.mjs`仅在隔离场景把已接受提示的回复改为503，供`native-extension-window.py --unknown`核对不重发；`tests/helpers/private-directory.mjs` 限制隔离测试目录权限 | `ensurePrivateDirectory` 等测试夹具 | IPC、窗口及业务测试、`scripts/test-isolated.mjs` |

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

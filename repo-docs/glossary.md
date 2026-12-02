# 项目术语

| 术语 | 项目里的意思 | 延伸阅读 |
| --- | --- | --- |
| 原生客户端（Rust Pi / `rust-pi`） | 新客户端对外统一名称为`pi-desktop`，代码包/目录标识保留`rust-pi`；共用原Pi SDK后台与图标，原Electron名保留用于对照 | [新客户端名称](modules/desktop-runtime.md#新客户端名称) |
| 进程间通信（IPC） | 窗口、Electron 主进程和后台之间的消息通道，承载内部业务请求 | [桌面运行边界](modules/desktop-runtime.md) |
| 主界面容器（AppShell） | 原版组合侧栏、聊天区、文件终端、顶栏系统工具/统计面板与会话命名按钮的组件；原生入口为`view.rs`及对应功能模块 | [功能与测试索引](code-map/features.md) |
| 会话侧栏（SessionSidebar） | 原版负责项目/工作树选择、同项目会话、搜索、命名删除与文件树的区域；原生在`view.rs`及项目/工作树模块组合这些入口 | [项目与工作树](modules/desktop-runtime.md#原生项目与工作树) |
| 链接目录（`LinkedFileExplorer`） | 原版点击聊天本地文件或回合写入文件后打开的独立目录标签，显示文件所在目录并选中目标；原生对应`linked_files.rs`和`linked_files_view.rs`，与只读源码标签分开 | [回合文件与链接目录](modules/desktop-runtime.md#回合文件与链接目录设计契约) |
| 聊天输入区（ChatInput） | React输入组件，管理草稿、文件/斜杠菜单、两类排队消息及移回输入框；原生对应`composer.rs`、`slash.rs`与`queue.rs` | [功能与测试索引](code-map/features.md) |
| 前端提交入口（handleSend） | 会话状态中接收输入、准备会话、连接事件并提交正文的函数 | [消息主流程](walkthroughs/one-real-run.md) |
| 会话启动入口（startRpcSession） | 后台复用活动会话或创建 SDK 会话服务的函数 | [消息主流程](walkthroughs/one-real-run.md) |
| RPC 风格命令 | `prompt`、`get_state` 等命令形状；`rpc-manager.ts` 直接管理 SDK 会话 | [消息主流程](walkthroughs/one-real-run.md) |
| 运行会话 | 后台已准备的 SDK 会话及其工具、资源和事件订阅 | [运行与休眠](modules/desktop-runtime.md) |
| 后台忙状态（`runtime.status`） | 关闭窗口后决定是否释放界面的共享检查：实际请求、运行会话、后台任务、MCP、终端和启动任务均会阻止休眠；GET事件流单纯等待新消息时允许休眠，退出时仍等待连接清理 | [托盘与生命周期](modules/desktop-runtime.md#原生托盘与窗口生命周期) |
| 休眠（dormant） | 历史文件仍在，当前没有活动运行会话；订阅事件不会自行创建它 | [运行边界](modules/desktop-runtime.md) |
| 事件流（SSE） | 用 `text/event-stream` 格式传递助手输出、工具执行及扩展事件 | [事件回传顺序](walkthroughs/one-real-run.md) |
| 资源加载器 | 为会话寻找并筛选扩展、技能、提示词等资源，受信任与工具策略约束 | [扩展与子代理入口](code-map/features.md) |
| Agent会话面板（`AgentSessionPanel`） | 原版顶栏下的主会话/子代理列表；原生对应`agent_family.rs`和`agent_family_view.rs`，沿原家族关系切换会话并保各自草稿 | [分支与子代理导航](modules/desktop-runtime.md#分支与子代理导航) |
| 子代理（subagent） | 由父会话委派任务的子会话，Desktop 宿主与插件执行器通过约定接口协作 | [子代理改动位置](code-map/features.md) |
| 工作树（worktree） | Git 为同一仓库提供的独立工作目录，也是子代理可选的任务隔离方式 | [文件与 Git 入口](code-map/features.md) |
| 核心快照 | Desktop 子代理插件中保存的核心源码副本，构建前由同步脚本检查一致 | [源码维护边界](code-map.md) |

| 输入共享计算（`native.composer-ui`） | 原生私有通道上的纯计算：文件提及排名/引用/UTF-8光标、最近输入历史和斜杠菜单分组；配置与业务请求仍走原API | [原生输入菜单](modules/desktop-runtime.md#原生输入文件提及与输入历史) |
| 自动模式设置（`AutomodeConfig`） | 原版自动模式配置页；Rune由`native/src/automode.rs`、`native/src/automode_runtime.rs`、`native/src/automode_view.rs`复用原继承草稿和API，保存配置与会话运行状态分开处理 | [原生自动模式](modules/desktop-runtime.md#rune-自动模式设置) |
| 目录包复制（`package-native.mjs`） | 将已构建原生程序、共享后台、当前renderer资源、Node/npm和依赖许可证放入正式目录包；替换生成renderer目录避免旧hash文件累积 | [桌面运行](modules/desktop-runtime.md) |
| 原生打包准备（`native:build`） | 先从原版注册表和共享字段生成原生资源，再复用本机后台/前端依赖编译独立Rune可执行文件 | [原生检查入口](README.md) |
| `--check` 一致性检查 | 生成脚本比较已保存的原生资源与当前原版注册表/共享字段，差异时报错，不写文件 | [桌面运行说明](modules/desktop-runtime.md) |
| 技能管理（`SkillsConfig`） | 原版技能列表/详情与搜索安装页面；Rune 对应 `native/src/skills.rs`，继续复用原技能路由、信任与前言保留规则 | [技能管理](modules/desktop-runtime.md#技能管理) |
| 插件边界检查（`--edges`） | 插件窗口检查额外在隔离配置中验证官方 Code Mode 启停、独立扩展移除与安装失败后的输入/设置保留 | [插件运行边界](modules/desktop-runtime.md#原生插件管理) |
| 原版窗口对照（`--reference`） | 原生窗口检查脚本同时启动隔离的 Electron 窗口，执行对应动作并保存截图 | [原生检查入口](README.md) |
| 真实后台检查（`--state-test`） | 窗口检查额外运行隔离后台的状态断言，直接核对延迟正文与会话结果 | [思考块与历史正文](modules/desktop-runtime.md#思考块与历史完整内容) |
| 主题检查覆盖（`PI_NATIVE_THEME`） | 原生检查启动时覆盖主题，不替代偏好文件中的保存值 | [常规设置与偏好](modules/desktop-runtime.md#常规设置与本地偏好) |

需要直接找源码时查看[代码地图](code-map.md)。

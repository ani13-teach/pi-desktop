# 项目术语

| 术语 | 项目里的意思 | 延伸阅读 |
| --- | --- | --- |
| 进程间通信（IPC） | 窗口、Electron 主进程和后台之间的消息通道，承载内部业务请求 | [桌面运行边界](modules/desktop-runtime.md) |
| 前端提交入口（handleSend） | 会话状态中接收输入、准备会话、连接事件并提交正文的函数 | [消息主流程](walkthroughs/one-real-run.md) |
| 会话启动入口（startRpcSession） | 后台复用活动会话或创建 SDK 会话服务的函数 | [消息主流程](walkthroughs/one-real-run.md) |
| RPC 风格命令 | `prompt`、`get_state` 等命令形状；`rpc-manager.ts` 直接管理 SDK 会话 | [消息主流程](walkthroughs/one-real-run.md) |
| 运行会话 | 后台已准备的 SDK 会话及其工具、资源和事件订阅 | [运行与休眠](modules/desktop-runtime.md) |
| 休眠（dormant） | 历史文件仍在，当前没有活动运行会话；订阅事件不会自行创建它 | [运行边界](modules/desktop-runtime.md) |
| 事件流（SSE） | 用 `text/event-stream` 格式传递助手输出、工具执行及扩展事件 | [事件回传顺序](walkthroughs/one-real-run.md) |
| 资源加载器 | 为会话寻找并筛选扩展、技能、提示词等资源，受信任与工具策略约束 | [扩展与子代理入口](code-map/features.md) |
| 子代理（subagent） | 由父会话委派任务的子会话，Desktop 宿主与插件执行器通过约定接口协作 | [子代理改动位置](code-map/features.md) |
| 工作树（worktree） | Git 为同一仓库提供的独立工作目录，也是子代理可选的任务隔离方式 | [文件与 Git 入口](code-map/features.md) |
| 状态备份 | 当前工作树新增的加密状态导入导出与 Git 仓库同步实现，与历史归档恢复逻辑共存 | [备份入口](code-map/features.md) |
| 核心快照 | Desktop 子代理插件中保存的核心源码副本，构建前由同步脚本检查一致 | [源码维护边界](code-map.md) |

需要直接找源码时查看[代码地图](code-map.md)。

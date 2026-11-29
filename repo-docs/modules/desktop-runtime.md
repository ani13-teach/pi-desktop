# 桌面运行边界

同一个窗口同时需要读历史、启动会话、接收事件和调用模型。区分这些动作，可以避免浏览历史时启动工具，也能判断超时发生在界面、传输还是模型服务。

## 窗口、主进程与后台各自做什么

| 执行位置 | 持有的职责 | 代表性代码 |
| --- | --- | --- |
| 窗口 | 展示界面、保存草稿、接收事件；加载时读取托盘草稿 | [界面入口](../../renderer/main.tsx)、[会话状态](../../hooks/useAgentSession.ts) |
| 白名单桥 | 把明确允许的功能暴露为 `window.piDesktop` | [桥实现](../../desktop/preload.ts)、[契约](../../shared/contract.ts) |
| 主进程 | 管窗口、托盘、应用资源协议、后台进程与原生操作 | [桌面主进程](../../desktop/main.ts) |
| 后台 | 调用业务路由、持有活动会话与终端、处理请求取消和流读取 | [后台宿主](../../desktop/backend.ts)、[会话宿主](../../lib/rpc-manager.ts) |

## 一个内部请求如何变成结果

`GET /api/sessions` 由请求兼容接口转成桥请求，再由后台调用路由。分发器用 `http://127.0.0.1:30141` 构造虚拟来源，为旧路由提供 URL 与 Host 检查需要的信息；这条内部调用路径没有建立本地 HTTP 监听。

窗口资源由 `pi-app://app/` 加载。普通业务请求走 IPC，图片和文件等资源请求还可通过协议处理器进入业务路由。外部模型、登录、插件与技能服务仍需要出网。

请求细节见[桌面请求桥](../../renderer/shims/desktop-http.ts)、[虚拟来源与路由处理](../../services/http-router.ts)和[协议及后台看护](../../desktop/main.ts)。

## 浏览历史、准备运行与提交消息

| 输入动作 | 状态变化 | 返回与边界 |
| --- | --- | --- |
| 读取历史会话 | 从会话文件与派生索引读取信息 | 历史数据由会话读取模块提供 |
| 为休眠历史订阅事件 | 不创建新的运行会话 | 有历史文件时返回 `dormant`；找不到文件返回 404 |
| 显式 `ensure_session` | 创建或恢复 SDK 会话，绑定资源 | 准备运行环境，不提交正文 |
| 发送 `prompt` | 同步检查接受后，启动、排队或由扩展处理输入 | 命令确认与最终回复分开；事件传达后续结果 |
| 取消或关闭传输 | 取消对应读取、释放资源 | 后台登记请求并设置闲置租期；完整退出还会清理运行服务 |

查看系统提示词或工具面板也会显式准备会话，相关逻辑在[会话状态模块](../../hooks/useAgentSession.ts)的 `loadSystemInfo`。资源边界可以从[休眠测试](../../app/api/agent/dormant-route.test.mjs)和[事件订阅测试](../../app/api/agent/events-route.test.mjs)核对。

## 事件流与下载的差别

后台把 `text/event-stream` 响应保留为读取器，窗口逐块拉取，取消动作会传回后台。普通响应会先在后台完整收集，再作为一个结果返回，因此较大的非事件文件响应需要关注内存开销。上游事件生产者的队列由各业务模块管理。

代码位置：[响应分类与缓冲](../../services/http-router.ts)、[请求登记、续期与取消](../../desktop/backend.ts)。完整退出的资源收尾另见[退出协调](../../desktop/quit-lifecycle.ts)和[进程树清理](../../desktop/process-tree.ts)。

## 启动、运行状态与退出等待

主进程在应用就绪时启动后台，再创建窗口。窗口恢复托盘草稿后安装兼容接口并挂载界面。`runtime.status` 汇总请求、启动中的会话、前后台任务、MCP 和终端状态，供托盘休眠与本地清理判断是否空闲。

[后台任务追踪](../../desktop/backend-lifecycle.ts)的 `BackendTaskBarrier` 记录实际尚未结束的任务。退出时先关闭新请求入口，再取消传输、等待完整任务、清理会话和终端；不会把“传输已取消”当成“业务处理已结束”。检查见 `desktop/backend-lifecycle.test.mjs`、`tests/bridge-lifecycle.test.mjs` 和 `tests/backend-host-shutdown.test.mjs`。

## 应用提示如何跟随语言

窗口语言状态提供 `userMessage` 转换应用提示，识别内部错误、去掉 IPC 包装，并使用当前简体中文、繁体中文或英语消息。模型及工具原始输出保留原文；`sourceMessage` 用于第三方诊断，已识别的应用消息仍会转换。

窗口把语言变更发送给主进程，主进程保存到用户数据目录的 `locale.json`。托盘、原生文件筛选名称和启动错误使用该语言；设置缺失时读取系统语言。后台停止提示与主界面共用语言状态，原始后台输出保留在复制的诊断内容中。入口见[语言状态](../../hooks/useI18n.tsx)、[消息转换](../../lib/i18n/user-message.ts)、[桌面语言保存](../../desktop/locale.ts)及[后台恢复提示](../../renderer/backend-recovery.tsx)。

回到[一次消息的完整顺序](../walkthroughs/one-real-run.md)，或按[功能与测试索引](../code-map/features.md)查模型、终端等具体实现。

证据状态：除特别标注外，本页基于当前源码已确认。

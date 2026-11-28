# 从输入消息到收到回复

以用户选好项目目录，在新聊天中发送一条普通文本消息为例。难点是连接建立、命令确认和回复事件异步到达：界面先准备运行会话和事件连接，再提交消息；后台接受提交与模型完成回复是两个不同时间点。

## Step 1: 输入框交出待发送内容

聊天窗口组织输入框和消息列表，会话状态负责处理发送。普通文本进入 `handleSend`；空内容被忽略，忙碌时恢复到草稿。以 `!` 开头的输入走命令执行分支，本例只跟踪普通文本。

定位：[聊天窗口](../../components/ChatWindow.tsx)、[输入框](../../components/ChatInput.tsx)、[会话状态](../../hooks/useAgentSession.ts)中的 `handleSend`。

## Step 2: 准备真实会话和接收事件的通道

新聊天向 `/api/agent/new` 提交 `type: "ensure_session"`、工作目录及用户显式选择的模型、工具、思考强度，取得真实会话 ID。已有历史会话通过命令路由准备运行环境。界面等待事件连接就绪后才发送正文，减少回复事件先到、界面还没订阅的窗口。

代表性请求和状态变化：

| 阶段 | 输入 | 结果 |
| --- | --- | --- |
| 新建准备 | `{ cwd: "C:/work/demo", type: "ensure_session" }` | 返回真实 `sessionId` 和启动时模型状态；此动作不发送正文 |
| 接入事件 | `GET /api/agent/<id>/events` | 订阅已运行或启动中的会话；休眠历史返回 `dormant` |
| 提交正文 | `{ type: "prompt", message: "说明这个项目的入口" }` | 后台接受后返回确认，回复内容后续通过事件流传来 |

定位：[新建路由](../../app/api/agent/new/route.ts)、[已有会话命令路由](../../app/api/agent/[id]/route.ts)、[事件路由](../../app/api/agent/[id]/events/route.ts)。浏览历史和显式启动的区别见[桌面运行边界](../modules/desktop-runtime.md)。

## Step 3: 桌面桥把请求送进后台

窗口里的请求兼容接口接管内部 `/api/` 地址，通过白名单桥、Electron 主进程和后台子进程通道传递。后台的路由分发器匹配业务处理函数，兼容函数需要的 Request/Response 形状。

这条路径保留 HTTP 风格的 URL、状态码和事件格式，内部传输使用进程间通信。虚拟环回来源供路由校验使用。普通响应完整返回；事件流由窗口逐块读取。

定位：[请求兼容实现](../../renderer/shims/desktop-http.ts)、[白名单桥](../../desktop/preload.ts)、[主进程](../../desktop/main.ts)、[后台请求宿主](../../desktop/backend.ts)、[路由分发器](../../services/http-router.ts)。

## Step 4: 会话宿主把命令交给 Pi SDK

业务路由调用 `startRpcSession`，复用活动会话或创建会话服务。宿主加载设置、模型、凭据与资源策略，再通过 SDK 创建会话。新会话没有可用模型、历史模型已失效或凭据缺失时，会在准备阶段报错。

正文命令进入宿主的 `prompt` 分支，经同步检查与扩展预处理接受后才确认提交。模型、工具和扩展的运行结果继续通过会话事件传出。

定位：[会话宿主](../../lib/rpc-manager.ts)中的 `startRpcSession`、`createAgentSessionServices`、`createAgentSessionFromServices`、`case "prompt"`。

## Step 5: 事件更新界面，失败按提交状态处理

后台事件流把会话事件交给窗口，前端连接管理器处理接入、重连和关闭；会话状态据事件更新文本、工具执行、扩展弹窗和运行阶段，消息组件负责显示。

准备失败或后台明确返回 `prompt_rejected` 时，界面移除本次预显示的用户消息并恢复草稿。请求已经发出后遇到传输错误，界面继续观察后台状态，等待确认本轮结果，避免直接重复发送。

定位：[事件流生成](../../lib/agent-event-stream.ts)、[连接管理](../../lib/agent-event-connection.ts)、[提交结果处理](../../lib/agent-client.ts)、[消息显示](../../components/MessageView.tsx)。

## 验证这条链路

从仓库根目录执行以下定向测试，检查休眠订阅边界与前端提交状态处理：

```bash
node --experimental-strip-types --test app/api/agent/events-route.test.mjs app/api/agent/dormant-route.test.mjs hooks/useAgentSession.messages.test.mjs lib/agent-client.test.mjs
```

这是代码中的测试入口；本次索引任务没有运行应用回归或真实模型请求。根据这条链路定位修改位置，可继续查[代码地图](../code-map.md)和[功能对应测试](../code-map/features.md)；逐项依据见[源码扫描记录](../references/source-evidence.md)。

证据状态：除特别标注外，本页基于当前源码已确认。

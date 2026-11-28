# 源码依据

## Evidence Traversal Log

| Pass | 目的 | 已检查材料 | 对项目模型的影响 |
| --- | --- | --- | --- |
| Pass 1 | 跟踪发消息的主链 | `renderer/main.tsx`、`hooks/useAgentSession.ts`、`renderer/shims/desktop-fetch.ts`、`desktop/main.ts`、`desktop/backend.ts`、`services/http-router.ts`、`app/api/agent/new/route.ts`、`app/api/agent/[id]/route.ts`、`app/api/agent/[id]/events/route.ts`、`lib/agent-client.ts`、`lib/rpc-manager.ts` | 界面先准备会话和事件连接，再提交消息；内部请求通过 IPC 进入后台，事件订阅仅连接已启动或启动中的会话。 |

| Pass 2 | 核对边界与改动入口 | `lib/rpc-manager.ts` 的 SDK 创建与模型检查、`hooks/useAgentSession.ts` 的 `handleSend` 和拒绝恢复、`lib/session-reader.ts`、`lib/subagent-extension.ts`、`lib/subagent-core/`、`shared/state-backup.ts`、`lib/backup/`、内置插件清单、构建与检查脚本、现有指南 | 确认创建会话、订阅事件和发送消息分开；子代理的 Desktop 包位于 `builtin/pi-subagents/plugin/`；核心快照由脚本检查；当前工作树新增了状态备份与 Git 仓库适配，旧指南版本及检查命令描述有滞后。 |

## 取证范围

以当前工作树源码为依据，覆盖桌面宿主、界面、业务路由、内置扩展入口、构建和测试导航。目录扫描包含未提交的新源码；编译输出、研究副本、缓存和第三方依赖不作为业务实现依据。应用启动、真实模型回复与完整回归结果不在此次文档检查范围内。

## Claim / Evidence

| Claim | Evidence | Confidence | Caveat | Used by |
| --- | --- | --- | --- | --- |
| 桌面界面启动前先执行备份恢复准备，再安装浏览器兼容接口并挂载界面 | [界面入口](../../renderer/main.tsx)：`startRenderer` | 已确认 | 描述启动顺序，未启动窗口复验 | README、主流程 |
| 内部业务请求由 IPC 转到后台的路由分发器 | [请求替换](../../renderer/shims/desktop-fetch.ts)：`installDesktopFetch`；[路由分发](../../services/http-router.ts)：`handleRequest`；[后台](../../desktop/backend.ts)：`runRequest` | 已确认 | 外部模型请求另行出网 | 主流程、运行边界 |
| 新会话接受工作目录和模型等参数，返回真实会话 ID | [新会话路由](../../app/api/agent/new/route.ts)：`POST` | 已确认 | 目录缺失返回 400；部分配置错误走 500 分支 | 主流程 |
| 事件订阅不会凭空启动休眠会话 | [事件路由](../../app/api/agent/[id]/events/route.ts)：`subscribeExisting`；[命令路由](../../app/api/agent/[id]/route.ts)：`ensure_session` 分支 | 已确认 | 启动中的会话可等待完成后接入 | 主流程、运行边界 |
| 普通响应完整缓冲，事件流按块拉取 | [路由分发](../../services/http-router.ts)：`isEventStream`、`handleRequest`；[后台](../../desktop/backend.ts)：`pullStream` | 已确认 | 大文件响应受完整缓冲影响 | 运行边界 |
| 当前测试总入口区分快速检查和发布检查 | [检查脚本](../../scripts/check.mjs)；[包配置](../../package.json)：`scripts` | 已确认 | 发布检查包含打包和窗口启动，本次未运行 | 命令索引 |

| 会话宿主使用 SDK 服务构建与会话创建接口，保留现有 RPC 风格命令 | [会话宿主](../../lib/rpc-manager.ts)：`startRpcSession`、`createAgentSessionServices`、`createAgentSessionFromServices` | 已确认 | 文件名中的 RPC 不意味着每个会话各起一个 RPC 子进程 | 主流程、术语 |
| 子代理 Desktop 插件与上游参考副本分开，构建前检查核心快照 | [本地插件构建](../../scripts/build-local-plugins.mjs)：`specialized`；[同步脚本](../../scripts/sync-subagent-core.mjs) | 已确认 | 本次未运行同步命令，也未改写快照 | 代码地图 |
| 状态备份代码覆盖加密状态导入导出与 Git 仓库适配 | [状态格式](../../lib/backup/portable-state.ts)：`exportState`、`importState`；[仓库适配](../../lib/backup/state-repository.ts)；[备份控制器](../../desktop/backup-controller.ts) | 已确认 | 当前工作树包含未提交代码；本次未执行远程同步 | 代码地图 |
| 多语言资源与用户错误消息转换分开维护 | [语言目录](../../lib/i18n/registry.ts)；[消息转换](../../lib/i18n/user-message.ts)：`localizeUserMessage` | 已确认 | 仅记录代码位置，未逐条审阅翻译 | 代码地图 |

## 反证检查与读者追问

- 反证检查：检查事件路由是否调用 `startRpcSession`，以及休眠会话分支是否返回 `dormant`；若订阅开始启动运行环境，需同步修改主流程与运行边界。
- 读者追问：只浏览历史消息会启动模型吗？主流程区分历史读取、显式准备会话和提交消息，具体休眠边界放在运行边界页。

# Pi Desktop 项目索引

Pi Desktop 把 Pi 编程助手放进 Windows 桌面窗口，提供聊天、历史会话、模型配置、项目文件、终端和扩展管理。桌面窗口把内部业务请求交给后台进程；Pi SDK 执行会话和工具，界面接收事件并更新消息。

本索引面向当前工作树，主要回答“改这个功能去哪找”“一次消息经过哪些地方”“相关检查从哪里运行”。

## 阅读路径

| 读者目标 | 从这里开始 | 读完后获得什么 |
| --- | --- | --- |
| 了解一次消息如何完成 | [发送消息的完整路径](walkthroughs/one-real-run.md) | 从输入、准备会话到事件回传的顺序与失败分支 |
| 按目录找代码 | [代码地图](code-map.md) | 各源码目录的职责、入口和维护边界 |
| 按功能找改动位置 | [功能与测试索引](code-map/features.md) | 界面、路由、业务实现和对应测试的横向定位 |
| 理解进程通信与休眠 | [桌面运行边界](modules/desktop-runtime.md) | 内部请求、事件流、历史读取和模型调用的区别 |
| 查运行和构建命令 | 本页“常用命令” | 当前包配置中的命令与产物位置 |
| 理解代码里的专用名称 | [项目术语](glossary.md) | RPC、运行会话等名称的项目含义 |
| 核对结论依据 | [源码依据](references/source-evidence.md) | 两轮扫描覆盖范围、源码定位和反证检查 |
| 查看索引更新记录 | [索引维护记录](change-log.md) | 文档覆盖基线与后续同步位置 |

## 常用命令

以下命令在仓库根目录执行，复用本机现有依赖。命令定义见[包配置](../package.json)，检查顺序见[统一检查脚本](../scripts/check.mjs)。

| 命令 | 用途与结果 |
| --- | --- |
| `npm run typecheck` | TypeScript 检查，不生成安装包 |
| `npm run build:desktop` | 生成路由表、编译宿主与后台、构建内置插件，输出到 `dist/main/` |
| `npm run build:ui` | 构建窗口界面并复制静态资源，输出到 `dist/renderer/` |
| `npm run build` | 顺序执行桌面和界面构建 |
| `npm start` | 构建、准备随包 npm 并启动 Electron；修改源码后重新构建启动 |
| `npm test` / `npm run check:quick` | 类型检查、后台构建、隔离的后台 IPC 检查、核心与桌面测试 |
| `npm run check:release` | 在快速检查之后增加完整选定套件、窗口检查、安装包构建及包内容验证 |
| `node --experimental-strip-types --test desktop/backend-lifecycle.test.mjs` | 后台任务追踪、退出等待和运行状态检查 |
| `npm run test:isolated` | 在隔离环境运行所选检查，参数处理见对应脚本 |

Windows 安装包命令沿用[项目规则](../AGENTS.md)，显式使用本机 Electron：

```bash
npm run build && node scripts/vendor-npm.mjs && npx --no-install electron-builder --win --x64 --config.directories.output=release/out --config.electronDist=node_modules/electron/dist
```

## Pi SDK 升级入口

当前项目的四个直接 Pi 依赖固定为 `1.7.0`，由[包配置](../package.json)与[依赖锁文件](../package-lock.json)共同约束。升级时核对 [MCP 适配器](../builtin/pi-mcp/src/vendor.mjs)的版本检查；适配器重新生成和相关测试位置见[功能索引](code-map/features.md)。

## 覆盖范围

- 覆盖桌面聊天主链路，以及界面、路由、模型、文件、终端、子代理、内置扩展、构建和测试的代码导航。
- 索引依据当前工作树，包含后台任务追踪、语言消息转换等源码。工作树代码、构建输出和已安装程序分别维护。
- 深入解释集中在消息发送和桌面通信；其余功能提供源码与测试入口，未逐个验证全部运行分支。
- 排除依赖、编译输出、安装包、研究副本、截图和临时缓存；内置扩展来源副本与活动入口在代码地图中区分。
- 现有[入门与维护指南](../docs/project-guide.md)及[功能说明](../README.md)继续保留；其中版本、内核和测试总入口的旧描述应回到当前包配置与源码核对。

每次源码变更必须同步维护此索引，具体要求见根目录[索引维护规则](../AGENTS.md)。

证据状态：除特别标注外，本页基于当前源码已确认。

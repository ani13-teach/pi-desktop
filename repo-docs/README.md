# Pi Desktop 项目索引

Pi Desktop 把 Pi 编程助手放进 Windows 桌面窗口，提供聊天、历史会话、模型配置、项目文件、终端和扩展管理。桌面窗口把内部业务请求交给后台进程；Pi SDK 执行会话和工具，界面接收事件并更新消息。

本索引面向当前工作树，主要回答“改这个功能去哪找”“一次消息经过哪些地方”“相关检查从哪里运行”。

原生目录包入口为`release/rust-pi/Rust Pi.exe`，界面名称统一`pi-desktop`并保原图标。按用户最终范围，冻结包已完成61组原生窗口流程、1100宽窗口主题/语言/终端/慢滚检查及仓库外三核心场景内存；OAuth验收跳过。结果与范围见[最终包验收](modules/desktop-runtime.md#最终包验收)。

## 阅读路径

| 读者目标 | 从这里开始 | 读完后获得什么 |
| --- | --- | --- |
| 用交互图查看当前架构 | [HTML 架构演示](architecture.html) | 两套桌面入口与共享后台、模块职责、逐步消息流程和可筛选代码地图；可离线打开 |
| 了解一次消息如何完成 | [发送消息的完整路径](walkthroughs/one-real-run.md) | 从输入、准备会话到事件回传的顺序与失败分支 |
| 按目录找代码 | [代码地图](code-map.md) | 各源码目录的职责、入口和维护边界 |
| 按功能找改动位置 | [功能与测试索引](code-map/features.md) | 界面、路由、业务实现和对应测试的横向定位 |
| 理解进程通信与休眠 | [桌面运行边界](modules/desktop-runtime.md) | 内部请求、事件流、历史读取和模型调用的区别 |
| 理解自动审批与用户授权 | [授权与一次性确认](modules/desktop-runtime.md#自动审批与用户授权) | 授权记录如何进入审批，以及哪些拒绝可以由用户确认 |
| 查运行和构建命令 | 本页“常用命令” | 当前包配置中的命令与产物位置 |
| 理解代码里的专用名称 | [项目术语](glossary.md) | RPC、运行会话等名称的项目含义 |
| 核对结论依据 | [源码依据](references/source-evidence.md) | 两轮扫描覆盖范围、源码定位和反证检查 |
| 查看索引更新记录 | [索引维护记录](change-log.md) | 文档覆盖基线与后续同步位置 |

## 常用命令

以下命令在仓库根目录执行，复用本机现有依赖。命令定义见[包配置](../package.json)，检查顺序见[统一检查脚本](../scripts/check.mjs)。

| 命令 | 用途与结果 |
| --- | --- |
| `python scripts/monitor-pi-memory.py` | 对已运行的 Pi Desktop 每 30 秒采样，命令行显示进程与内存用途，日志自动存入 Windows 下载目录；按 Ctrl+C 停止，详见[实时内存监控](modules/desktop-runtime.md#实时内存监控) |
| `python scripts/monitor-pi-memory.test.py` | 检查监控脚本的进程归属、自身排除、汇总、默认间隔和日志停止行为 |
| `npm run typecheck` | TypeScript 检查，不生成安装包 |
| `npm run test:automode-safety` | 检查授权上下文、一次性确认、取消、禁止规则及真实 SDK 工具拦截；使用隔离夹具 |
| `npm run build:desktop` | 生成路由表、编译宿主与后台、构建内置插件，输出到 `dist/main/` |
| `npm run native:prepare` | 校验并准备固定 Rune 源码，复用本地已验证目录，幂等应用可选择链接双击修正 |
| `npm run native:build` | 同步语言/配置与双色文件图标，构建共享后台、按需预览资源及 Rune release 程序，Rust 依赖使用离线缓存 |
| `npm run native:run` | 启动原生窗口并连接共享 Node 后台 |
| `npm run native:package` | 组装包含 Node、共享后台与许可证的原生目录包，入口为 `release/rust-pi/Rust Pi.exe`；新客户端名称统一 `pi-desktop` |
| `python tests/native-branding-window.py --size 900x650` | 三语言空会话/侧栏/版本栏与Windows窗口名统一`pi-desktop`，保原图标；可指定独立包入口 |
| `python tests/native-chat-trust-window.py --size 900x650 --reference` | 聊天受限模式/440点确认、取消与遮罩不写、真实信任/项目扩展显式加载、文字图片草稿；`--busy`核忙409与结束后重试，双尺寸与独立包已通过 |
| `python tests/native-keyboard-window.py --size 900x650 --reference` | 当前项目Ctrl+Alt+N、新旧草稿恢复、非文本Escape停止真实shell/零模型；双尺寸原版和独立包通过 |
| `python tests/native-chat-links-window.py --size 900x650 --reference` | 正文文件链接500毫秒预览、真实双击系统选中、键盘立即、中文/字面百分号/目录、草稿与零模型；双尺寸与独立包对照及最终包原生回归已通过 |
| `python tests/native-written-file-window.py --size 900x650 --reference` | 最终回答成功写入文件去重、目录地址/导航/错误恢复/键盘查看内容、真实资源管理器选中与失败提示/草稿/零模型；双尺寸/深色及独立包通过 |
| `python tests/native-shell-window.py --size 900x650 --reference` | 聊天`!`/`!!`真实SDK执行、空输出/非零退出、取消保新稿、完整输出显示下载/零模型；隔离桌面目录，双尺寸与独立包通过 |
| `python tests/native-branch-window.py --size 900x650 --reference` | 分支压缩树、上级/嵌套路径切换、正文替换/草稿、顶栏互斥及零模型；双尺寸开发与e48c6366独立包对照通过 |
| `python tests/native-agent-family-window.py --size 900x650 --reference` | 主会话与嵌套子代理、长描述/状态、搜索空结果、文字图片双稿/顶栏互斥；双尺寸开发与e48c6366独立包对照通过 |
| `python tests/native-session-search-window.py --size 900x650 --reference --limits` | 全部会话正文搜索、用户/过程正文定位和可见高亮过期、跨项目/草稿、清除/Escape、其他分支不跳及30结果上限；可换1100尺寸/指定独立包 |
| `python tests/native-session-sidebar-window.py --size 900x650 --reference` | 会话行、重命名Enter/失焦/取消、删除确认/取消/Shift及当前删除清稿，检查隔离JSONL和零模型请求 |
| `python tests/native-slash-window.py --size 900x650 --reference` | 隔离命令/提示词/技能，检查分组网格导航、Tab填入、精确内置命令、休眠技能后置；`--fresh`检查菜单加载与立即打开统计共用新会话 |
| `python tests/native-thinking-level-window.py --size 900x650 --reference` | 原生与原窗口向本地模型发送历史`high`级别，核对实际请求、历史不写回`off` |
| `python tests/native-queue-send-window.py --size 900x650 --reference` | 真实模型闸门检查Enter引导/Alt+Enter后续、同文两次交付与复制、图片和同会话再运行，并对照原版 |
| `python tests/native-thinking-level-window.py --size 900x650 --fresh --reference` | 新会话默认思考沿SDK继承并核对真实模型参数；`--pinned`检查范围pin，`--during/--pick-model`检查创建中的明确选择 |
| `python tests/native-slash-window.py --size 900x650 --reclaimed --reference` | 隔离SDK真实回收检查会话后共用重建，再验证已提交会话按原ID恢复 |
| `python tests/native-queue-send-window.py --size 900x650 --disconnect --reference` | 隔离后台主动切断部分回答后的事件连接，检查SDK快照恢复完整正文、不重发提示与原版行为 |
| `python tests/native-tool-presets-window.py --size 900x650 --reference` | 隔离SDK逐项选择四种工具预设，对照实际模型工具参数、纯聊天重建、单会话历史及偏好重启；`--during`覆盖创建中选择 |
| `python tests/native-extension-window.py --size 900x650 --reference` | 隔离SDK确认/选择/输入/多行编辑/拖动高度及超时，发送后输入清空、用户消息及时显示、折叠后草稿可编辑；`--reject`取消后制造SDK缺少模型，检查明确拒绝归还且零模型请求；`--unknown`在已接受后模拟回复503，检查继续读取而不重发 |
| `python tests/native-audio-window.py --size 900x650 --reference` | 真实SDK三回合检查关闭音效、Windows播放、待授权与完成提示、重启保持及原版真实振荡器对照；只在窗口脚本中记录播放结果 |
| `python tests/native-system-info-window.py --size 900x650 --reference` | 隔离SDK检查系统提示词空/正文、启用工具主从与共享参数、Agent模型渠道、非模态输入、纯聊天重建保留文字图片；零模型请求 |
| `node scripts/generate-native-tool-presets.mjs --check` | 核对原生工具列表与共享定义一致 |
| `python tests/native-queue-window.py --size 900x650 --reference` | 实际SDK扩展排队、本地模型闸门、原状态接口、整队移回输入框/保留新草稿、无隐式发送与原版对照 |
| `python tests/native-command-window.py --size 900x650 --reference` | 隔离会话中检查内置命令错误保留、真实剪贴板、命名/重载/统计/克隆和本地模型实际压缩；截图对照原窗口 |
| `python tests/native-automode-runtime-window.py --size 900x650` | 隔离扩展记录真实会话启动/重载，检查读取休眠/保存不激活、已有会话保存不重载、重载应用配置且零模型请求 |
| `python tests/native-automode-window.py --size 900x650 --reference` | 在隔离配置中检查原自动模式API、实际本地模型检查、顺序/数字校验/日志/路径、草稿跨页/取消关闭/放弃/重启及原版截图 |
| `python tests/native-mcp-runtime-window.py --size 900x650` | 在真实本地MCP进程中检查连接/重连、保存不重启、应用停止/重启、退出回收，核对没有业务工具调用或模型请求 |
| `python tests/native-mcp-window.py --size 900x650 --reference` | 隔离MCP配置中检查编辑草稿/放弃取消、环境变量、未知字段和凭据保留、新增删除、冲突刷新、对象导航与原版截图 |
| `python tests/native-resource-window.py --size 900x650` | 隔离配置中检查原生文件浏览、技能与 MCP 启停及保存，并截取最小窗口画面 |
| `python tests/native-project-window.py --size 900x650 --reference` | 隔离10个中文项目，对照项目筛选、最后会话/双稿、目录打开/上级/盘符/错误/默认目录、重启记忆、删除会话后忘记记录；核对跨项目文件标签清理与零模型请求 |
| `python tests/native-markdown-window.py --size 900x650 --scenario math --reference` | 隔离SDK对照公式/前置字段/代码块复制；`--scenario images`检查中文/字面百分号本地图、外部CSP零请求；`--scenario large`检查超过256KiB全文展开/420点独立滚动，可选`--theme dark`；双尺寸浅深12场景独立包检查及最终包原生回归已通过 |
| `python tests/native-file-window.py --size 900x650` | 隔离 Git 项目中操作多文件标签、源码/Markdown/Diff、外部改动同步、隐藏恢复和终端混合切换；可加 `--reference` 对照原窗口，加 `--state-test` 运行已编译的隔离后台断言 |
| `python tests/native-tray-window.py --size 1100x650 --busy --reference --duplicate` | 隔离本地SDK检查真实托盘左右键、忙时保留/空闲60秒释放、主窗口原图标、草稿与单实例恢复、零WebView和完整进程树退出；与原版菜单/休眠对照，`--theme dark`检查深色 |
| `python tests/native-terminal-window.py --size 900x650` | 隔离项目中检查真实 PTY 命令、中文输入、隐藏恢复、历史键和重启子进程清理 |
| `python tests/native-preview-window.py --size 900x650` | 隔离环境操作图片、音频、PDF、DOCX 和静态 HTML，检查实际页面与预览释放；需要本机 officecli 生成夹具 |
| `python tests/native-upload-window.py --size 900x650` | 操作原生文件选择器，检查同名跳过/明确替换及 17 MiB 文件上传 |
| `python tests/native-image-window.py --size 900x650 --reference` | 检查图片选择/移除/粘贴/拖放、纯图片发送、模型实际收到的图片和历史恢复，并对照原版截图 |
| `python tests/native-general-window.py --size 900x650 --reference` | 检查常规设置草稿、保存、放弃修改、工具切换和重启恢复，并对照原版窗口 |
| `python tests/native-oauth-window.py --size 900x650` | 在隔离进程预加载本地假供应商，通过原OAuth事件流/代码路由和真实SDK凭据存储检查选择/提示/提交/取消/错误/退出，不访问真实账号 |
| `python tests/native-provider-usage-window.py --size 900x650 --reference` | 检查用量缓存显示/重启与原版对照，隔离代理记录确保读取缓存不发账号请求；`--query`使用隔离本地响应检查手动刷新成功与失败保留 |
| `node --test desktop/native-provider-usage.test.mjs` | 检查原生与原版共用的用量数字/时间、MiniMax缓存名和非法输入边界 |
| `python tests/native-model-diagnostics-window.py --size 900x650` | 用本地服务检查供应商模型发现/筛选/批量加入、连接测试和保护请求头确实随请求发送 |
| `node scripts/generate-native-provider-icons.mjs --check` | 检查原生供应商图标与原React供应商映射/SVG符号是否一致 |
| `python tests/native-auth-models-window.py --size 900x650 --reference` | 用隔离假密钥检查真实API密钥更新/移除、模型白名单/上下文校验与恢复默认、其他凭据保留和导航；不执行真实账号授权或模型计费请求 |
| `python tests/native-models-config-window.py --size 900x650 --reference` | 检查自定义供应商重命名、模型编辑/增删、未知字段保留、保护密钥输入和全局对象重启恢复，并截图对照原版 |
| `python tests/native-model-picker-window.py --size 900x650 --session` | 检查模型菜单搜索、收藏/取消、关闭重开、重启保留和已存会话模型切换记录 |
| `python tests/native-agent-runtime-window.py --size 900x650 --reference` | 检查运行设置全局/项目覆盖、继承预览/删除覆盖、非法输入、切换丢弃草稿与原版对照 |
| `python tests/native-agent-window.py --size 900x650` | 检查代理编辑、启停保留草稿、复制、确认/取消删除、新建与非法名称及导航 |
| `python tests/native-navigation-window.py --size 900x650` | 检查设置页签与技能/插件对象的关闭重开、进程重启恢复和未知偏好保留 |
| `python tests/native-skill-window.py --size 900x650 --reference` | 检查技能详情、路径复制、启停与未知前言保留、本地来源检查、隔离搜索服务及离线安装失败后的输入保留 |
| `python tests/native-message-window.py --size 900x650 --reference` | 检查用户/助手消息复制、回合分支、原会话编辑恢复文字/图片，核对实际模型收到的上下文与图片；`--skill` 检查技能折叠/展开和命令恢复 |
| `python tests/native-plugin-window.py --size 900x650 --reference` | 隔离插件配置中检查列表详情、启停、本地安装、移除确认/取消、重载会话与原版对照；本地源文件保留 |
| `python tests/native-quote-window.py --size 900x650 --reference` | 检查原生文本选区、当前输入插入、新分支上下文与真实回复，回到来源会话恢复当前窗口草稿 |
| `python tests/native-thinking-window.py --size 900x650 --reference --state-test` | 检查思考块展开/收起、历史完整内容按需读取、默认展开保存/重启与原版对照 |
| `python tests/native-maintenance-window.py --size 900x650 --reference` | 检查手动清理、自动清理保存/每日间隔、原生另存为与取消、JSONL 导出，并对照原版窗口 |
| `python tests/native-language-window.py --size 900x650 --reference` | 检查英语/繁体切换、保存前保持原语言、重新启动恢复及原版对照 |
| `npm run test:native` | 检查原生分帧、图片 multipart、大响应分块及脱离 Electron 的后台请求与退出 |
| `python tests/native-memory-compare.py --scenario all` | 隔离配置下比较空闲、历史、聊天三个场景的完整进程树；详见[桌面运行边界](modules/desktop-runtime.md) |
| `python tests/native-final-memory-window.py --native-exe "release/rust-pi/Rust Pi.exe" --portable --scenario core` | 仓库外目录包与原版同配置测空闲、长历史、生成中三个核心场景，九次完整进程树采样并检查两端全树退出；`all`另含终端和预览 |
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

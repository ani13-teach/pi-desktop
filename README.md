# Pi Desktop

Windows 桌面版 Pi 编程助手，提供聊天、会话管理、模型配置、子代理、项目文件和终端。

界面与服务代码由 [agegr/pi-web](https://github.com/agegr/pi-web) 改编，模型与工具运行使用 [Pi](https://github.com/earendil-works/pi)。本项目独立维护，桌面窗口与后台通过 Electron 进程间通信，不启动内部 HTTP 服务。来源和本地改动见 [UPSTREAM.md](UPSTREAM.md)。

## 下载与启动

已发布的安装包见[本仓库 Releases](https://github.com/ani13-teach/pi-desktop/releases)。源码分支与安装包分别更新，安装包版本以 Releases 和程序显示为准。

1. 安装 Windows x64 版本，首次启动后选择项目目录。
2. 在模型设置中配置供应商和授权，选择可用模型。
3. 新建会话，输入需求；文件修改和命令执行遵守当前工具权限。
4. 关闭主窗口后程序留在托盘，托盘菜单中的“完全退出”结束应用。

## 功能

- 流式聊天、会话搜索、工作区切换和历史预览。
- 多供应商模型配置、授权模型选择与用量查看。
- 内置子代理、需求澄清、任务列表和自动模式。
- MCP 工具服务、技能与插件管理。
- 文件浏览与预览、Git 操作、终端。
- 本地数据备份、恢复和桌面主题。

## 开发

需要 Windows x64 和 Node.js。依赖中的 Pi 1.5.2 使用 Node.js 22.19.0 及以上版本；项目固定版本见 [package.json](package.json) 和 [package-lock.json](package-lock.json)。

~~~sh
git clone https://github.com/ani13-teach/pi-desktop.git
cd pi-desktop
npm ci --include=dev
npm start
~~~

~~~sh
npm run typecheck
npm test
npm run build
~~~

Windows 安装包由 `npm run package` 生成到 `release/out/`。复用本机 Electron 和依赖缓存的打包方法见 [AGENTS.md](AGENTS.md)。

## 数据与权限

Desktop 数据目录和迁移规则见[维护指南](docs/project-guide.md)。备份与恢复范围见[备份说明](docs/backup-plan.md)，授权模型的保存和生效范围见[模型管理](docs/auth-model-management.md)。

- 提示词、文件内容和工具结果会按请求发送到所选模型或 MCP 服务。
- 备份包含用户配置和会话，应按敏感文件保存。
- 工具可修改项目文件和执行本机命令；worktree 与路径限制各有作用范围，运行不可信项目或插件前需检查权限。
- 第三方插件、OAuth 登录和用户启动的开发服务可自行监听端口。
- 程序没有自动更新，源码改动需重新构建并安装。

## 文档

- [项目入门与维护](docs/project-guide.md)
- [子代理协作说明](docs/subagent-coordination.md)
- [上游与第三方来源](UPSTREAM.md)
- [第三方许可索引](NOTICE)

本项目的问题请提交到本仓库，附版本、系统、复现步骤和脱敏日志；上游项目负责各自官方版本。

## 许可证

本项目及由 pi-web 改编的代码采用 [MIT](LICENSE)，保留 agegr 和其他原作者的版权。

内置组件、图标及研究材料遵循各目录所附许可证；`research_evidence/code-mode-vs-context-mode/context-mode/` 使用 Elastic License 2.0，授权范围单独列在 [NOTICE](NOTICE) 中。

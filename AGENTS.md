# 项目规则

## 项目索引维护（强制）

- 索引入口：[项目索引](repo-docs/README.md)。目录职责见[代码地图](repo-docs/code-map.md)，按功能查源码和测试见[功能与测试索引](repo-docs/code-map/features.md)，主链路见[消息发送流程](repo-docs/walkthroughs/one-real-run.md)。
- **每次新增、修改、删除或移动源码，都必须在同一轮任务中同步更新项目索引，完成索引更新后才能交付。** 不得以改动小、目录未变、入口未变或仅调整内部逻辑为由跳过。
- 同步更新受影响的目录职责、文件与符号入口、调用关系、行为说明、配置、命令和测试位置。新增文件补充归属，删除或移动文件修正旧路径及链接。
- 每次源码变更都必须更新 `repo-docs/change-log.md`，记录本次源码变化及对应索引同步。代码地图与功能索引仍准确时，可保留原描述，但必须在维护记录中写明本次核对的模块与结果。
- 索引以当前源码为依据，不把计划、历史测试结果或旧构建产物写成当前行为。交付前检查索引链接和改动范围；用户明确要求不验证时遵从该要求，并说明未执行检查。

## Repo docs

`repo-docs/` is the living guide to this repository; start at [the project index](repo-docs/README.md).
This repo's `repo-docs/` guide is reader-facing Chinese documentation. When updating reader-facing guide pages, use `repo-docs-zh` when available; keep Chinese reader handles in the prose and preserve exact source identifiers for lookup.

- For repository questions, read the relevant guide pages together with current source. Follow [one real message flow](repo-docs/walkthroughs/one-real-run.md) for behavior and [the code map](repo-docs/code-map.md) for change locations.
- Every source change MUST update the index in the same task according to the mandatory project rules above. Keep `repo-docs/change-log.md` synchronized and validate local links before delivery unless the user explicitly requests no validation.

## 版本号

- 项目版本号固定使用 `x.x.x` 格式，每段只允许一位数字（0～9），禁止使用 `x.x.xx` 等多位数字格式，例如 `0.3.10`。
- 末位到 9 后，下次升级将中间一位加 1、末位归零，例如 `0.3.9` → `0.4.0`。中间一位也到 9 时向首位进位，例如 `0.9.9` → `1.0.0`。
- 升级版本时同步更新 `package.json`、`package-lock.json` 顶层及根包的版本号。

## 依赖复用

- 构建和打包优先复用本机已安装的依赖及本地缓存，不允许重复下载已有依赖。
- Electron 打包使用 `node_modules/electron/dist`，通过 `--config.electronDist=node_modules/electron/dist` 指定，不让打包工具重新下载 Electron。
- 不为重试构建或打包而删除 `node_modules`、清空依赖缓存、重新安装已有依赖。
- 本机缺少所需版本且缓存不可用时，先向用户确认，再下载缺失依赖。

## Windows 安装包

```bash
npm run build && node scripts/vendor-npm.mjs && npx --no-install electron-builder --win --x64 --config.directories.output=release/out --config.electronDist=node_modules/electron/dist
```

用户明确要求不测试、不验证时，不运行测试或打包后验证。

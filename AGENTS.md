# 项目规则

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

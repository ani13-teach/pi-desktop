# 项目规则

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

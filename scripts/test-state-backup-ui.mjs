import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { build } from "esbuild";
const root = fileURLToPath(new URL("..", import.meta.url)), output = path.join(root, ".tmp-shot"), temporary = await fs.mkdtemp(path.join(os.tmpdir(), "pi-state-ui-"));
function fixture() {
  const state = { settings: { repository: "", primary: false, automatic: false, passwordSaved: false }, calls: [], alerts: [], finishSync: null, finishRestore: null, operation: null, cancelled: false, activeSync: null, syncFailure: null, exportFailure: null };
  window.alert = message => state.alerts.push(message);
  let listener;
  const result = { restored: 12, skipped: 0, deferred: 1, warnings: ["MCP 连接需要重新登录。"], runtimeVerified: true, committed: true, stateVerification: { credentials: true, memoryExpected: 2, memoryVerified: 2, mcp: false }, rollbackId: "fixture-checkpoint", extensionTaskId: "fixture-task", extensions: [{ id: "plugin", name: "fixture-plugin", status: "unresolved", message: "尚未允许下载，可单项重试安装。", retryable: true }] };
  window.piDesktop = {
    backupStateStatus: async () => ({ ...state.settings }),
    backupListCheckpoints: async () => ({ checkpoints: [{ id: "fixture-checkpoint", createdAt: "2026-11-19T08:30:00.000Z" }] }),
    backupStateConfigure: async o => { state.calls.push({ method: "configure", remembered: o.rememberPassword }); Object.assign(state.settings, { repository: o.repository, primary: o.primary, automatic: o.automatic, passwordSaved: o.rememberPassword }); return { ...state.settings }; },
    backupStateSync: async o => {
      state.calls.push({ method: "sync" });
      state.activeSync?.reject(Error("Error invoking remote method 'pi-desktop:backup-state-sync': Error: BACKUP_SUPERSEDED"));
      state.operation = o.operationId;
      if (state.syncFailure) throw Error(state.syncFailure);
      await new Promise((resolve, reject) => { state.finishSync = resolve; state.activeSync = { reject }; });
      state.finishSync = null; state.activeSync = null;
      Object.assign(state.settings, { lastSyncedAt: "2026-11-19T09:00:00.000Z", lastCommit: "a".repeat(40) });
      return { changed: true, commit: "a".repeat(40) };
    },
    backupStateInspect: async o => { state.calls.push({ method: "inspect", source: o.source }); return { token: "fixture-selection", entries: 42, bindings: [{ id: "path", label: "python.exe" }], packages: [{ name: "fixture-plugin", version: "1.2.3" }], requirements: [] }; },
    backupStateRestore: async o => { state.calls.push({ method: "restore", allowInstall: o.allowInstall, paths: o.paths }); state.operation = o.operationId; await new Promise(resolve => { state.finishRestore = resolve; }); state.finishRestore = null; return structuredClone(result); },
    backupStateExport: async () => { state.calls.push({ method: "export" }); if (state.exportFailure) throw Error(state.exportFailure); return { entries: 42 }; },
    backupRollback: async () => ({ restored: 12, skipped: 0, deferred: 0, warnings: [], runtimeVerified: true, committed: true }),
    backupRetryExtensions: async () => ({ ...structuredClone(result), deferred: 0, extensions: [{ id: "plugin", name: "fixture-plugin", status: "installed" }] }),
    backupCancel: async o => { state.calls.push({ method: "cancel", token: o.token }); if (o.operationId) { state.activeSync?.reject(Error("BACKUP_CANCELLED")); state.activeSync = null; state.finishSync = null; } },
    onBackupProgress: callback => { listener = callback; return () => { listener = undefined; }; },
    onPush: callback => { state.backendListener = callback; return () => { state.backendListener = null; }; },
    restartBackend: async () => { throw Error("fixture restart blocked"); },
  };
  state.emit = phase => listener?.({ operationId: state.operation, phase, completed: 0, total: 0 }); window.fixture = state;
  localStorage.clear(); localStorage.setItem("pi-locale", "zh-CN"); localStorage.setItem("pi-theme", "light"); document.documentElement.dataset.theme = "light";
  window.fetch = async () => { throw Error("Network forbidden"); }; window.WebSocket = class { constructor() { throw Error("Network forbidden"); } };
}
async function electronMain(config) {
  const { app, BrowserWindow, session } = require("electron"), fs = require("node:fs/promises"), path = require("node:path");
  app.setPath("userData", path.join(config.temporary, "userData")); app.setPath("sessionData", path.join(config.temporary, "sessionData")); app.disableHardwareAcceleration(); app.commandLine.appendSwitch("force-device-scale-factor", "1");
  await app.whenReady(); const isolated = session.fromPartition("state-ui-fixture"); isolated.setPermissionRequestHandler((_w, _p, cb) => cb(false)); isolated.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith("file:") }));
  const win = new BrowserWindow({ width: 1080, height: 820, show: false, webPreferences: { session: isolated, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  const assertions = [], screenshots = [], errors = []; win.webContents.on("console-message", event => { if (event.level === "error") errors.push(event.message); });
  const evaluate = expression => win.webContents.executeJavaScript(expression, true);
  const pause = () => evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  const wait = async expression => { for (let i = 0; i < 100; i++) { if (await evaluate(`Boolean(${expression})`)) return; await new Promise(r => setTimeout(r, 50)); } throw Error("Timeout: " + expression); };
  const act = async expression => { await evaluate(expression); await pause(); };
  const check = async (name, expression) => { const value = await evaluate(expression); assertions.push({ name, passed: value === true }); if (value !== true) throw Error(name + ": " + JSON.stringify(value)); console.log("PASS " + name); };
  const click = label => act(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b||b.disabled)throw Error('Button unavailable');b.click()})()`);
  const input = (name, value) => act(`(()=>{const n=document.querySelector(${JSON.stringify(name)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,${JSON.stringify(value)});n.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const disabled = label => `([...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}).disabled)`;
  const shot = async name => { await pause(); const file = path.join(config.output, "state-backup-" + name + ".png"); await fs.writeFile(file, (await win.webContents.capturePage()).toPNG()); screenshots.push(file); };
  const geometry = async name => check(name, `(()=>{const nodes=[...document.querySelectorAll('.state-backup-settings *')];return nodes.filter(n=>n.getClientRects().length&&!n.closest('details:not([open]) > :not(summary)')&&n.scrollWidth>n.clientWidth+2&&getComputedStyle(n).display!=='inline'&&getComputedStyle(n).textOverflow!=='ellipsis').map(n=>({tag:n.tagName,class:n.className})).length===0})()`);
  try {
    await win.loadFile(config.html); await wait("document.querySelector('input[name=repository]')?.disabled===false"); await pause();
    await check("未填写也允许点击备份、保存、导出和读取", ["备份并上传", "保存设置", "导出到文件", "从 GitHub 读取", "从文件读取"].map(label => "!" + disabled(label)).join("&&"));
    await click("备份并上传"); await check("空密码点击后显示中文错误且不执行备份", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('请输入备份密码')&&window.fixture.calls.length===0");
    await check("首次配置提示先保存设置", "document.querySelector('.state-actions + .backup-help').textContent.includes('请先保存设置')");
    await geometry("宽窗口无水平溢出"); await shot("initial-wide");
    await input('input[name=repository]', 'fixture/state');
    await input('input[name=password]', 'short'); await input('input[name=confirm-password]', 'short');
    await click("保存设置"); await click("导出到文件");
    await check("短密码允许点击但显示长度错误且不执行", "document.querySelector('input[name=password]').getAttribute('aria-invalid')==='true'&&document.querySelector('.backup-feedback [role=alert]').textContent.includes('12～1024')&&window.fixture.calls.length===0&&!" + disabled("保存设置") + "&&!" + disabled("导出到文件"));
    await act("document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))");
    await check("表单提交不能绕过密码校验", "window.fixture.calls.length===0");
    await act("localStorage.setItem('pi-locale','en');window.dispatchEvent(new Event('pi-backup-restored'))"); await click("Export to file");
    await check("英文界面显示英文校验错误", "document.querySelector('.backup-feedback [role=alert]').textContent==='Use 12–1024 characters for the backup password.'");
    await act("localStorage.setItem('pi-locale','zh-TW');window.dispatchEvent(new Event('pi-backup-restored'))"); await click("匯出到檔案");
    await check("繁体界面显示繁体校验错误", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('備份密碼需要')");
    await act("localStorage.setItem('pi-locale','zh-CN');window.dispatchEvent(new Event('pi-backup-restored'))");
    await input('input[name=password]', 'fixture-password-123'); await input('input[name=confirm-password]', '');
    await click("保存设置");
    await check("缺少确认密码时点击显示下一步", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('请再次输入')&&window.fixture.calls.length===0");
    await input('input[name=confirm-password]', 'different'); await click("保存设置");
    await check("两次密码不一致时点击显示错误且保留输入", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('两次密码不一致')&&document.querySelector('input[name=confirm-password]').value==='different'&&window.fixture.calls.length===0");
    await geometry("密码错误提示无水平溢出"); await shot("password-errors");
    await input('input[name=confirm-password]', 'fixture-password-123');
    await click("备份并上传"); await check("设置未保存时点击提示先保存", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('请先保存设置')&&window.fixture.calls.length===0");
    await input('input[name=repository]', 'invalid'); await click("保存设置"); await check("仓库格式错误时页内提示且不执行", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('owner/name')&&window.fixture.calls.length===0");
    await input('input[name=repository]', 'fixture/state'); await click("保存设置"); await wait("!document.querySelector('.backup-progress')&&window.fixture.settings.passwordSaved");
    await check("保存后清空输入且本机保存状态生效", "[...document.querySelectorAll('input[type=password]')].every(n=>!n.value)&&!" + disabled("备份并上传"));
    await input('input[name=password]', 'fixture-password-123'); await input('input[name=confirm-password]', 'different');
    await click("备份并上传"); await check("已保存配置时点击仍校验确认密码", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('两次密码不一致')&&!window.fixture.calls.some(c=>c.method==='sync')");
    await input('input[name=password]', ''); await input('input[name=confirm-password]', '');
    await check("留空使用已保存密码且清除校验错误", "!document.querySelector('#state-confirm-password-help')&&document.querySelector('input[name=password]').getAttribute('aria-invalid')==='false'&&!" + disabled("备份并上传"));
    await click("导出到文件"); await wait("!document.querySelector('.backup-progress')"); await check("留空密码可用已保存密码导出", "window.fixture.calls.some(c=>c.method==='export')");
    await click("备份并上传"); await wait("window.fixture.finishSync"); await check("备份期间允许新备份替换旧任务，保存和恢复保持禁用", "!" + disabled("备份并上传") + "&&!" + disabled("导出到文件") + "&&" + disabled("保存设置") + "&&" + disabled("从 GitHub 读取"));
    await act("window.fixture.alertCount=window.fixture.alerts.length"); await click("备份并上传"); await wait("window.fixture.calls.filter(c=>c.method==='sync').length===2");
    await check("旧请求结束后不清除新请求的进度，也不弹出旧错误", "!!document.querySelector('.backup-progress')&&window.fixture.alerts.length===window.fixture.alertCount&&!document.querySelector('.backup-feedback [role=alert]')"); await act("window.fixture.emit('verify')"); await check("未知总量不伪造进度", "!document.querySelector('progress').hasAttribute('value')&&!document.querySelector('.backup-feedback [role=status]')");
    await act("window.fixture.finishSync()"); await wait("!document.querySelector('.backup-progress')"); await check("远端核对后才显示上传结果", "document.querySelector('.backup-feedback').textContent.includes('远端版本已核对')");
    await click("从 GitHub 读取"); await wait("document.querySelector('.state-preview')"); await click("恢复备份"); await check("缺少工具路径时点击页内提示且不执行恢复", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('工具路径')&&!window.fixture.calls.some(c=>c.method==='restore')");
    await input('.state-bindings input', 'C:/fixture-only/python.exe'); await check("下载需要独立授权且默认关闭", "!document.querySelector('.state-checkbox input').checked&&!" + disabled("恢复备份"));
    await act("document.querySelector('.backup-content').scrollTop=document.querySelector('.state-preview').offsetTop-200"); await geometry("预览无水平溢出"); await shot("preview-wide");
    await click("恢复备份"); await wait("window.fixture.finishRestore"); await act("window.fixture.emit('done')"); await check("进度完成事件不伪造恢复结果", "!document.querySelector('.state-result')");
    await act("window.fixture.finishRestore()"); await wait("document.querySelector('.state-result')&&!document.querySelector('.backup-progress')");
    await check("显示核心检查与未完成项，不自动下载", "document.querySelector('.state-result').textContent.includes('核心配置已加载')&&document.querySelector('.state-result').textContent.includes('尚未安装')&&window.fixture.calls.find(c=>c.method==='restore').allowInstall===false");
    await check("凭证、记忆、依赖和连接分项列出，模型不自动调用", "document.querySelector('.state-verification').textContent.includes('备份解锁与引用校验已通过')&&document.querySelector('.state-verification').textContent.includes('2/2')&&document.querySelector('.state-verification').textContent.includes('还有待安装')&&document.querySelector('.state-verification').textContent.includes('还有连接需要验证')&&document.querySelector('.state-verification').textContent.includes('未发送请求')");
    await act("document.querySelector('.backup-content').scrollTop=document.querySelector('.state-result').offsetTop-180"); await shot("result-wide");
    await click("重试安装"); await wait("document.querySelector('.state-result').textContent.includes('已安装')&&!document.querySelector('.backup-progress')");
    await click("回退此次恢复"); await wait("!document.querySelector('.backup-progress')&&!document.querySelector('.state-extension-results')");
    win.setContentSize(760, 780); await wait("innerWidth===760"); await act("document.querySelector('.backup-content').scrollTop=0"); await geometry("窄窗口无水平溢出"); await shot("initial-narrow");
    await act("document.documentElement.dataset.theme='dark'"); await shot("dark-narrow");
    await act("window.fixture.syncFailure='GitHub 检查失败，请确认 GitHub CLI 已登录且有仓库权限。'");
    for (const [locale, label, expected] of [["en", "Back up and upload", "GitHub checks failed."], ["zh-TW", "備份並上傳", "GitHub 檢查失敗"], ["zh-CN", "备份并上传", "GitHub 检查失败"]]) {
      await act("localStorage.setItem('pi-locale'," + JSON.stringify(locale) + ");window.dispatchEvent(new Event('pi-backup-restored'))");
      await click(label); await wait("!document.querySelector('.backup-progress')");
      await check("后端错误跟随界面语言：" + locale, "document.querySelector('.backup-feedback [role=alert]').textContent.startsWith(" + JSON.stringify(expected) + ")&&!document.querySelector('.backup-feedback [role=alert]').textContent.includes('Error invoking remote method')");
    }
    for (const [raw, expected] of [
      ["无效的备份清单。", { "zh-CN": "无效的备份清单。", "zh-TW": "無效的備份清單。", en: "The backup manifest is invalid." }],
      ["备份路径显示名超过 256 个字符，请重新生成备份。", { "zh-CN": "256 个字符", "zh-TW": "256 個字元", en: "256 characters" }],
      ["备份引用的外部路径超过 1000 个，请清理工具目录中的运行记录后重试。", { "zh-CN": "外部路径超过 1000 个", "zh-TW": "外部路徑超過 1000 個", en: "1000 external paths" }],
      ["备份加密汇总文件超过 96 MB，请清理工具目录中的运行记录后重试。", { "zh-CN": "加密汇总文件超过 96 MB", "zh-TW": "加密彙總檔案超過 96 MB", en: "encrypted backup bundle exceeds 96 MB" }],
    ]) for (const [locale, label] of [["en", "Back up and upload"], ["zh-TW", "備份並上傳"], ["zh-CN", "备份并上传"]]) {
      await act("window.fixture.syncFailure=" + JSON.stringify(raw) + ";localStorage.setItem('pi-locale'," + JSON.stringify(locale) + ");window.dispatchEvent(new Event('pi-backup-restored'))");
      await click(label); await wait("!document.querySelector('.backup-progress')");
      await check("清单与大小错误保留具体原因：" + locale + " " + expected[locale], "document.querySelector('.backup-feedback [role=alert]').textContent.includes(" + JSON.stringify(expected[locale]) + ")");
    }
    await act("window.fixture.syncFailure='敏感内容检查未通过：manifest/state.json（$.manifest.resources[3].relativePath）'");
    await click("备份并上传"); await wait("!document.querySelector('.backup-progress')");
    await check("敏感清单错误在页内显示并立即解除禁用", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('$.manifest.resources[3].relativePath')&&window.fixture.alerts.length===0&&[...document.querySelectorAll('.state-form-grid input')].every(n=>!n.disabled)");
    await input('input[name=repository]', ''); await act("document.querySelector('input[name=repository]').focus()");
    await win.webContents.insertText('fixture/state'); await pause();
    await check("备份失败后键盘输入继续生效", "document.activeElement.name==='repository'&&document.querySelector('input[name=repository]').value==='fixture/state'");
    await geometry("敏感检查错误无水平溢出"); await shot("sensitive-error");
    await act("window.fixture.exportFailure='敏感内容检查未通过：manifest/state.json（$.manifest.uiState[field:0]）'");
    await click("导出到文件"); await wait("!document.querySelector('.backup-progress')");
    await check("导出失败后输入框和操作恢复且没有弹窗", "document.querySelector('.backup-feedback [role=alert]').textContent.includes('manifest.uiState')&&window.fixture.alerts.length===0&&[...document.querySelectorAll('.state-form-grid input')].every(n=>!n.disabled)&&!" + disabled("保存设置"));
    await act("document.querySelector('input[name=password]').focus()"); await win.webContents.insertText('fixture-password-123'); await pause();
    await check("导出失败后密码框仍接受键盘输入", "document.activeElement.name==='password'&&document.querySelector('input[name=password]').value==='fixture-password-123'");
    await input('input[name=confirm-password]', 'fixture-password-123'); await act("window.fixture.exportFailure=null");
    await click("导出到文件"); await wait("!document.querySelector('.backup-progress')");
    await check("失败后可重新导出且旧错误清除", "!document.querySelector('.backup-feedback [role=alert]')&&document.querySelector('.backup-feedback [role=status]').textContent.includes('42')");
    await act("window.fixture.syncFailure=null;window.fixture.alertCount=window.fixture.alerts.length");
    await click("备份并上传"); await wait("window.fixture.finishSync"); await click("取消操作"); await wait("!document.querySelector('.backup-progress')");
    await check("主动取消显示状态且不弹错误", "window.fixture.alerts.length===window.fixture.alertCount&&document.querySelector('.backup-feedback [role=status]').textContent.includes('取消')");
    await act("sessionStorage.setItem('pi-desktop:backend-retry-at',String(Date.now()));window.fixture.backendListener({type:'backend.down',reason:'backend exited (code 1)'})");
    await wait("document.querySelector('[data-backend-recovery]')");
    for (const [locale, expected] of [["en", "Restart background process"], ["zh-TW", "重新啟動背景程序"], ["zh-CN", "重启后台"]]) {
      await act("localStorage.setItem('pi-locale'," + JSON.stringify(locale) + ");window.dispatchEvent(new Event('pi-backup-restored'))");
      await check("后台停止提示跟随语言：" + locale, "document.querySelector('[data-backend-retry]').textContent.trim()===" + JSON.stringify(expected));
    }
    await check("全部校验和备份错误均未打开原生弹窗", "window.fixture.alerts.length===0");
    await check("没有渲染异常", JSON.stringify(errors.length === 0));
  } catch (error) { await shot("failure"); console.error(error); process.exitCode = 1; }
  finally { await fs.writeFile(path.join(config.output, "state-backup-ui.json"), JSON.stringify({ assertions, screenshots, errors }, null, 2)); win.destroy(); app.exit(process.exitCode || 0); }
}
try {
  await fs.mkdir(output, { recursive: true }); const assets = path.join(root, "dist/renderer/assets"), css = (await fs.readdir(assets)).filter(p => p.endsWith(".css")).map(p => path.join(assets, p)); css.push(path.join(root, "app/settings.css"), path.join(root, "renderer/backup-settings.css"));
  const entry = path.join(temporary, "ui.tsx"); await fs.writeFile(entry, `import React from 'react';import{createRoot}from'react-dom/client';import{BackupSettings}from ${JSON.stringify(path.join(root,"components/BackupSettings.tsx"))};import{I18nProvider}from ${JSON.stringify(path.join(root,"hooks/useI18n.tsx"))};import{BackendRecoveryBar}from ${JSON.stringify(path.join(root,"renderer/backend-recovery.tsx"))};(${fixture.toString()})();createRoot(document.getElementById('root')).render(<I18nProvider><BackupSettings/><BackendRecoveryBar/></I18nProvider>);`);
  await build({ absWorkingDir: root, entryPoints: [entry], outfile: path.join(temporary, "ui.js"), bundle: true, platform: "browser", format: "iife", jsx: "automatic", alias: { "@": root }, nodePaths: [path.join(root, "node_modules")], define: { "process.env.NODE_ENV": '"production"' } });
  const html = path.join(temporary, "index.html"); await fs.writeFile(html, `<!doctype html><html><head><meta charset="utf-8">${css.map(p => `<link rel="stylesheet" href="${pathToFileURL(p).href}">`).join("")}<style>html,body,#root{width:100%;height:100%;margin:0}#root{display:flex;box-sizing:border-box;padding:24px;background:var(--bg-panel)}</style></head><body><div id="root"></div><script src="ui.js"></script></body></html>`);
  const main = path.join(temporary, "main.cjs"); await fs.writeFile(main, `(${electronMain.toString()})(${JSON.stringify({ temporary, output, html })}).catch(e=>{console.error(e);require('electron').app.exit(1)});`);
  const env = { ...process.env }; for (const name of Object.keys(env)) if (/ELECTRON_RUN_AS_NODE|API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|^(?:PI_|OPENAI|ANTHROPIC|GOOGLE|AWS_|AZURE_)/i.test(name)) delete env[name];
  Object.assign(env, { HOME: temporary, USERPROFILE: temporary, APPDATA: path.join(temporary, "appdata"), LOCALAPPDATA: path.join(temporary, "localappdata"), TEMP: path.join(temporary, "tmp"), TMP: path.join(temporary, "tmp") }); for (const p of [env.APPDATA, env.LOCALAPPDATA, env.TEMP]) await fs.mkdir(p, { recursive: true });
  const child = spawn(path.join(root, "node_modules/electron/dist/electron.exe"), [main], { cwd: temporary, env, stdio: "inherit" }); const timeout = setTimeout(() => child.kill(), 300000);
  try { process.exitCode = await new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", code => resolve(code ?? 1)); }); } finally { clearTimeout(timeout); }
} finally { await fs.rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }

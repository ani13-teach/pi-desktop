/** Standalone Electron rendering with an inert, synthetic-only backup bridge. */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(root, ".tmp-shot");
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "pi-backup-ui-"));
const electron = path.join(root, "node_modules/electron/dist/electron.exe");

// Only synthetic strings and promises cross this bridge. No backup implementation is imported.
function installSyntheticBridge() {
  const state = {
    calls: [], createRequests: [], restoreRequests: [], rollbackRequests: [], extensionRetryRequests: [],
    checkpoints: [{ id: "synthetic-earlier-checkpoint", createdAt: "2026-01-02T03:04:05.000Z" }],
    complete: true, createError: "", createWarnings: [], holdCreate: false, cancelCreate: false,
    finishCreate: null, finishUnlock: null, finishRestore: null, finishRollback: null, finishExtensionRetry: null, extensionRetryError: "",
    restoreResult: { restored: 8, skipped: 1, deferred: 2, warnings: [], committed: true, rollbackId: "synthetic-restore-checkpoint" },
    rollbackResult: { restored: 8, skipped: 0, deferred: 0, warnings: [], committed: true, runtimeVerified: true },
    archiveName: "synthetic-only-" + "very-long-backup-filename-".repeat(12) + ".pibackup",
    tokenIndex: 0, lastOperation: null,
  };
  let progressListener;
  const record = (method, detail = {}) => state.calls.push({ method, ...detail });
  const hold = key => new Promise(resolve => { state[key] = () => { state[key] = null; resolve(); }; });
  state.emit = (phase, completed = 0, total = 0, detail = {}) => progressListener?.({ operationId: state.lastOperation, phase, completed, total, ...detail });
  const bridge = Object.freeze({
    async backupCreate(options) {
      record("backupCreate");
      // Never retain test passwords in reportable bridge state.
      state.createRequests.push({ keys: Object.keys(options).sort(), validPasswords: options.password === "12345678" && options.confirmPassword === "12345678" });
      state.lastOperation = options.operationId;
      if (state.holdCreate) await hold("finishCreate");
      if (state.createError) throw new Error(state.createError);
      if (state.cancelCreate) return { cancelled: true };
      return { entries: 307, bytes: 2048, warnings: state.createWarnings };
    },
    async backupListCheckpoints() { record("backupListCheckpoints"); return { checkpoints: structuredClone(state.checkpoints) }; },
    async backupInspect(options) {
      record("backupInspect", { kind: options.kind, ...(options.token ? { token: options.token } : {}) });
      if (options.kind === "select") return { token: `synthetic-archive-token-${++state.tokenIndex}`, name: state.archiveName };
      if (!options.token?.startsWith("synthetic-archive-token-") || options.password !== "fixture-restore-password") throw new Error("Incorrect fixture password");
      state.lastOperation = options.operationId;
      await hold("finishUnlock");
      return { preview: { fingerprint: "synthetic-plan-v1", roots: [], resources: [], warnings: [],
        summary: { createdAt: "2026-01-02T03:04:05.000Z", kinds: { settings: 2, models: 3, auth: 1, agents: 4, mcp: 5, extensions: 6, skills: 7, prompts: 8 }, total: 36, complete: state.complete } } };
    },
    async backupRestore(options) {
      record("backupRestore"); state.restoreRequests.push(structuredClone(options)); state.lastOperation = options.operationId;
      await hold("finishRestore");
      if (state.restoreResult.rollbackId) state.checkpoints.unshift({ id: state.restoreResult.rollbackId, createdAt: "2026-01-03T03:04:05.000Z" });
      return structuredClone(state.restoreResult);
    },
    async backupRollback(options) {
      record("backupRollback", { id: options.id }); state.rollbackRequests.push(structuredClone(options)); state.lastOperation = options.operationId;
      await hold("finishRollback");
      return structuredClone(state.rollbackResult);
    },
    async backupRetryExtensions(options) {
      record("backupRetryExtensions"); state.extensionRetryRequests.push(structuredClone(options)); state.lastOperation = options.operationId;
      await hold("finishExtensionRetry");
      if (state.extensionRetryError) throw new Error(state.extensionRetryError);
      return { restored: 0, skipped: 0, deferred: 0, warnings: [], committed: true, extensionTaskId: "synthetic-extension-task",
        extensions: [{ id: "failed-extension", name: "synthetic-missing-extension", status: "installed", retryable: false }] };
    },
    async backupCancel(options) { record("backupCancel", options); },
    onBackupProgress(listener) { record("onBackupProgress"); progressListener = listener; return () => { record("unsubscribeProgress"); progressListener = undefined; }; },
  });
  Object.defineProperty(window, "piDesktop", { value: bridge, writable: false, configurable: false });
  window.__backupFixture = state;
  window.fetch = async () => { throw new Error("Network forbidden by backup UI fixture"); };
  window.XMLHttpRequest = class { constructor() { throw new Error("XHR forbidden by backup UI fixture"); } };
  window.WebSocket = class { constructor() { throw new Error("WebSocket forbidden by backup UI fixture"); } };
  window.EventSource = class { constructor() { throw new Error("EventSource forbidden by backup UI fixture"); } };
  localStorage.clear(); localStorage.setItem("pi-locale", "zh-CN"); localStorage.setItem("pi-theme", "light");
  document.documentElement.dataset.theme = "light";
}

async function runElectron(config) {
  const { app, BrowserWindow, session, nativeTheme } = require("electron");
  const fs = require("node:fs/promises");
  const path = require("node:path");
  const assertions = [], screenshots = [], runtimeErrors = [];
  let win;
  const report = { command: "node scripts/test-backup-ui.mjs", inputs: config.inputs, css: config.css, assertions, screenshots, runtimeErrors,
    limitations: ["独立组件容器，不是完整设置导航窗口。", "仅使用合成桥，不验证真实加密、文件选择、磁盘读写或恢复事务。"] };
  app.setPath("userData", path.join(config.temporary, "userData"));
  app.setPath("sessionData", path.join(config.temporary, "sessionData"));
  app.disableHardwareAcceleration(); app.commandLine.appendSwitch("force-device-scale-factor", "1");
  const evaluate = expression => win.webContents.executeJavaScript(expression, true);
  const pause = () => evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  const check = async (name, expression) => {
    const actual = await evaluate(expression), passed = actual === true;
    assertions.push({ name, passed, ...(passed ? {} : { actual }) });
    console.log(`${passed ? "PASS" : "FAIL"} ${name}`);
    if (!passed) throw new Error(`Assertion failed: ${name}; actual=${JSON.stringify(actual)}`);
  };
  const act = async expression => { await evaluate(expression); await pause(); };
  const wait = async expression => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error(`Timed out: ${expression}`);
  };
  const click = async label => act(`(() => {const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}); if(!b) throw new Error('Missing button: '+${JSON.stringify(label)}); b.click();})()`);
  const disabled = label => `(() => {const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}); return !!b && b.disabled;})()`;
  const password = async (index, value) => act(`(() => {const input=document.querySelectorAll('input[type=password]')[${index}]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const geometry = async name => check(`${name}：没有水平溢出`, `(() => {
    const nodes=[document.documentElement,document.body,document.querySelector('.backup-settings'),...document.querySelectorAll('.backup-settings *')];
    const failures=nodes.filter(n=>n.getClientRects().length && !n.closest('details:not([open]) > :not(summary)') && n.scrollWidth>n.clientWidth+2 && getComputedStyle(n).display!=='inline' && !(n.matches('.backup-filename,.backup-progress-resource') && getComputedStyle(n).textOverflow==='ellipsis'));
    return failures.length===0 || failures.map(n=>({class:n.className,width:n.clientWidth,scroll:n.scrollWidth}));
  })()`);
  const shot = async name => {
    await pause(); const file=path.join(config.output,`backup-${name}.png`), image=await win.webContents.capturePage();
    if(image.isEmpty()) throw new Error("Empty screenshot");
    await fs.writeFile(file,image.toPNG()); screenshots.push({file,...image.getSize()});
  };
  const scrollTo = async selector => act(`(() => {const c=document.querySelector('.backup-content'),t=document.querySelector(${JSON.stringify(selector)});c.scrollTop+=t.getBoundingClientRect().top-c.getBoundingClientRect().top;})()`);
  const resize = async (width,height) => {win.setContentSize(width,height);await wait(`innerWidth===${width} && innerHeight===${height}`);await pause();};
  const selectAndUnlock = async () => {
    await click("从文件恢复"); await wait("document.querySelector('.backup-unlock')");
    await password(2,"fixture-restore-password"); await click("解锁并验证");
    await wait("typeof window.__backupFixture.finishUnlock==='function'");
    await act("window.__backupFixture.finishUnlock()"); await wait("document.querySelector('.backup-preview') && !document.querySelector('.backup-progress')");
  };
  try {
    await app.whenReady(); nativeTheme.themeSource="light";
    const isolated=session.fromPartition("backup-ui-fixture");
    isolated.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
    isolated.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!details.url.startsWith("file:") && !details.url.startsWith("devtools:")}));
    win=new BrowserWindow({show:true,width:1080,height:780,useContentSize:true,autoHideMenuBar:true,
      webPreferences:{session:isolated,nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
    win.webContents.on("console-message",details=>{if(details.level==="error")runtimeErrors.push(details.message);});
    win.webContents.on("render-process-gone",(_event,details)=>runtimeErrors.push(JSON.stringify(details)));
    await win.loadFile(config.html); await wait("document.querySelector('h2')?.textContent==='备份'");
    await wait("document.querySelector('.backup-checkpoints select option')");
    await check("进入页面读取真实留档入口", "window.__backupFixture.calls.some(c=>c.method==='backupListCheckpoints') && document.querySelector('.backup-checkpoints select').value==='synthetic-earlier-checkpoint'");
    await check("初始只两项密码，没有扫描、资源或风险选项", "document.querySelectorAll('input[type=password]').length===2 && !document.querySelector('input[type=checkbox],input[type=radio],.backup-scan,.backup-resource,.backup-mappings,details') && document.querySelectorAll('.backup-section').length===2");
    await check("空密码创建按钮禁用",disabled("创建备份"));
    await geometry("初始宽屏"); await shot("initial-wide");
    await password(0,"1234567"); await password(1,"1234567"); await check("短密码不能创建",disabled("创建备份"));
    await password(0,"12345678"); await password(1,"87654321"); await check("不匹配密码不能创建",disabled("创建备份"));
    await password(1,"12345678"); await click("创建备份"); await wait("document.querySelector('.backup-result') && !document.querySelector('.backup-progress')");
    await check("一键创建请求不含扫描和范围，数量来自接口", "window.__backupFixture.createRequests.length===1 && window.__backupFixture.createRequests[0].keys.join(',')==='confirmPassword,operationId,password' && window.__backupFixture.createRequests[0].validPasswords && document.querySelector('.backup-result > p').textContent==='已导出 307 个文件（2048 字节）。'");
    await check("创建成功清空密码且没有主动提示区", "[...document.querySelectorAll('input[type=password]')].every(i=>i.value==='') && !document.querySelector('.backup-result-details,[role=alert]')");
    await act("window.__backupFixture.createError='synthetic creation failure 12345678'");
    await password(0,"12345678"); await password(1,"12345678"); await click("创建备份"); await wait("document.querySelector('[role=alert]') && !document.querySelector('.backup-progress')");
    await check("仅发生异常才显示错误", "document.querySelector('[role=alert]').textContent.includes('synthetic creation failure') && !document.querySelector('[role=alert]').textContent.includes('12345678') && !document.querySelector('.backup-result')");
    await act("window.__backupFixture.createError='';window.__backupFixture.holdCreate=true;window.__backupFixture.cancelCreate=true");
    await password(0,"12345678"); await password(1,"12345678"); await click("创建备份"); await wait("typeof window.__backupFixture.finishCreate==='function'");
    await click("取消操作"); await check("创建取消请求不立即伪造取消结果", "!document.querySelector('.backup-result') && !document.querySelector('.backup-feedback') && document.querySelector('.backup-progress').textContent.includes('等待操作结果')");
    await act("window.__backupFixture.finishCreate()"); await wait("!document.querySelector('.backup-progress')");
    await check("创建接口明确取消后才显示取消", "document.querySelector('.backup-feedback').textContent==='操作已取消。' && !document.querySelector('.backup-result')");
    await act("window.__backupFixture.holdCreate=false;window.__backupFixture.cancelCreate=false");
    await click("从文件恢复"); await wait("document.querySelector('.backup-unlock')");
    await check("所选长文件名省略且title保留全文，可重新选择", "(() => {const n=document.querySelector('.backup-filename');return n.title===window.__backupFixture.archiveName && n.scrollWidth>n.clientWidth && getComputedStyle(n).textOverflow==='ellipsis' && [...document.querySelectorAll('button')].some(b=>b.textContent==='重新选择');})()");
    await check("验证前不能恢复且空密码不能解锁", `${disabled("解锁并验证")} && !document.querySelector('.backup-preview')`);
    await password(2,"wrong-password"); await click("解锁并验证"); await wait("document.querySelector('[role=alert]') && !document.querySelector('.backup-progress')");
    await check("密码错误不解锁，输入清空", "!document.querySelector('.backup-preview') && document.querySelectorAll('input[type=password]')[2].value===''");
    await password(2,"fixture-restore-password"); await click("解锁并验证"); await wait("typeof window.__backupFixture.finishUnlock==='function'");
    await act("window.__backupFixture.emit('verify',307,307)");
    await check("忙时控件禁用，验证显示确定进度", "document.querySelector('.backup-progress progress').value===307 && [...document.querySelectorAll('.backup-content button,input')].every(n=>n.disabled)");
    await act("window.__backupFixture.emit('plan',0,0)");
    await check("未知总量使用不确定进度，不伪造百分比", "!document.querySelector('.backup-progress progress').hasAttribute('value') && !document.querySelector('.backup-progress > span')");
    await act("window.__backupFixture.emit('plan',14,47,{resource:'synthetic-resource-'.repeat(20),checked:125})");
    await check("真实资源进度省略长名", "document.querySelector('.backup-progress-detail').title.length>200 && document.querySelector('.backup-progress-detail').textContent.includes('已检查 125 项') && document.querySelector('.backup-progress > span').textContent==='14 / 47'");
    await act("window.__backupFixture.emit('plan',14,47,{resource:'synthetic-resource-'.repeat(20)})");
    await check("未提供检查数量时不补造零值", "!document.querySelector('.backup-progress-detail').textContent.includes('已检查')");
    await geometry("验证进度宽屏"); await shot("restore-plan-wide");
    await resize(760,780); await geometry("验证进度窄屏"); await shot("restore-plan-narrow");
    await resize(1080,780); await act("window.__backupFixture.finishUnlock()"); await wait("document.querySelector('.backup-preview') && !document.querySelector('.backup-progress')");
    await check("验证后仅短摘要和两个动作，不显示资源明细或风险门槛", "document.querySelector('.backup-summary-count').textContent==='共 36 项' && document.querySelector('.backup-summary-date').textContent.includes('2026') && document.querySelector('.backup-kind-summary').textContent.includes('MCP 5') && !document.querySelector('.backup-unlock,.backup-legacy,input[type=checkbox],input[type=radio],.backup-resource,details')");
    await check("完整快照允许主恢复和次合并", `!${disabled("恢复备份")} && !${disabled("合并导入")} && document.querySelector('.backup-restore-actions .config-button-primary').textContent==='恢复备份'`);
    await check("主次恢复操作保持相邻，不分散在卡片两端", "(() => {const b=document.querySelectorAll('.backup-restore-actions button');return b[1].getBoundingClientRect().left-b[0].getBoundingClientRect().right<=16;})()");
    await scrollTo(".backup-section[aria-labelledby=backup-restore-heading]"); await geometry("恢复摘要宽屏"); await shot("restore-preview-wide");
    await resize(760,780); await geometry("恢复摘要窄屏"); await shot("restore-preview-narrow"); await resize(1080,780);
    await click("恢复备份"); await wait("typeof window.__backupFixture.finishRestore==='function'");
    await check("完整恢复请求只有token、模式、operationId、指纹", "(() => {const r=window.__backupFixture.restoreRequests[0];return r.mode==='full' && r.planFingerprint==='synthetic-plan-v1' && Object.keys(r).sort().join(',')==='mode,operationId,planFingerprint,token';})()");
    await act("window.__backupFixture.emit('checkpoint',1,2)"); await check("留档阶段正确显示", "document.querySelector('.backup-progress p').textContent==='保存恢复前留档'");
    await act("window.__backupFixture.emit('commit',1,1)"); await check("提交阶段不能误取消",disabled("取消操作"));
    await act("window.__backupFixture.emit('reload',0,0)"); await check("重载阶段不能误取消",disabled("取消操作"));
    await act("window.__backupFixture.emit('done',1,1)");
    await check("done事件不产生成功或运行已生效结论", "!document.querySelector('.backup-result') && document.querySelector('.backup-progress p').textContent==='正在确认结果…'");
    await act("window.__backupFixture.finishRestore()"); await wait("document.querySelector('.backup-result') && !document.querySelector('.backup-progress')");
    await check("结果只读真实计数，committed不等于运行验证", "document.querySelector('.backup-result > p').textContent==='已恢复 8 项，保留 1 项，暂缓 2 项。' && !document.querySelector('.backup-result').textContent.includes('已验证当前运行配置') && !document.querySelector('.backup-preview')");
    await check("恢复完成后有真实回退入口", "[...document.querySelectorAll('button')].some(b=>b.textContent==='回退此次恢复')");
    await click("回退此次恢复"); await wait("typeof window.__backupFixture.finishRollback==='function'");
    await check("回退使用恢复接口返回的留档ID", "window.__backupFixture.rollbackRequests[0].id==='synthetic-restore-checkpoint'");
    await act("window.__backupFixture.finishRollback()"); await wait("document.querySelector('.backup-result') && !document.querySelector('.backup-progress')");
    await check("回退结果及运行验证仅来自API", "document.querySelector('.backup-result > p').textContent==='已回退 8 项，保留 0 项，暂缓 0 项。' && document.querySelector('.backup-result').textContent.includes('已验证当前运行配置。')");
    await click("回退到此留档"); await wait("typeof window.__backupFixture.finishRollback==='function'");
    await check("历史留档入口使用选中真实ID", "window.__backupFixture.rollbackRequests[1].id===document.querySelector('.backup-checkpoints select').value");
    await act("window.__backupFixture.finishRollback()"); await wait("!document.querySelector('.backup-progress')");
    await act("window.__backupFixture.complete=false"); await selectAndUnlock();
    await check("仅实际遇到不完整快照才提示并禁用完整恢复", `${disabled("恢复备份")} && !${disabled("合并导入")} && document.querySelector('.backup-legacy').textContent.includes('仅支持合并导入')`);
    await scrollTo(".backup-preview"); await shot("restore-legacy");
    await act("window.__backupFixture.restoreResult={restored:3,skipped:2,deferred:1,warnings:['synthetic dependency warning'],committed:true,runtimeVerified:false,unavailable:1,loginRequired:true,restartRequired:true,rollbackId:'synthetic-merge-checkpoint'}");
    await click("合并导入"); await wait("typeof window.__backupFixture.finishRestore==='function'");
    await check("旧版备份仅发merge请求", "window.__backupFixture.restoreRequests[1].mode==='merge'");
    await click("取消操作");
    await check("提交前请求取消仍等待API，不显示假取消或提前释放token", "!document.querySelector('.backup-result') && !!document.querySelector('.backup-preview') && !document.querySelector('.backup-feedback') && !window.__backupFixture.calls.some(c=>c.method==='backupCancel' && c.token===window.__backupFixture.restoreRequests[1].token)");
    await act("window.__backupFixture.finishRestore()"); await wait("document.querySelector('.backup-result') && !document.querySelector('.backup-progress')");
    await check("取消请求后若实际已完成，显示真实结果和后续操作", "document.querySelector('.backup-result > p').textContent==='已恢复 3 项，保留 2 项，暂缓 1 项。' && !document.querySelector('.backup-result').textContent.includes('操作已取消') && ['尚未验证当前运行配置','1 项当前不可用','需要重新登录','需要重启应用'].every(s=>document.querySelector('.backup-result').textContent.includes(s))");
    await check("异常信息按需显示，不产生资源清单", "!!document.querySelector('.backup-result-details') && !document.querySelector('.backup-resource,.backup-mappings,input[type=checkbox]')");
    await act("document.querySelector('.backup-result-details summary').click()"); await scrollTo(".backup-result"); await geometry("恢复结果"); await shot("restore-result");
    await act("window.__backupFixture.restoreResult={restored:3,skipped:2,deferred:1,warnings:[],committed:true,extensionTaskId:'synthetic-extension-task',extensions:[{id:'kept-extension',name:'synthetic-kept-extension',status:'skipped'},{id:'installed-extension',name:'synthetic-installed-extension',status:'installed'},{id:'failed-extension',name:'synthetic-missing-extension',status:'failed',retryable:true,message:'连接未完成'}]}");
    await selectAndUnlock(); await click("合并导入"); await wait("typeof window.__backupFixture.finishRestore==='function'");
    await act("window.__backupFixture.finishRestore()"); await wait("document.querySelector('.backup-extension-results[open]') && !document.querySelector('.backup-progress')");
    await check("扩展逐项显示真实状态，仅失败项有重试", "document.querySelectorAll('.backup-extension-results li').length===3 && document.querySelectorAll('.backup-extension-results button').length===1 && document.querySelector('.backup-extension-results').textContent.includes('保留现有') && document.querySelector('.backup-extension-results').textContent.includes('已安装') && document.querySelector('.backup-extension-results button').getAttribute('aria-label')==='重试安装 synthetic-missing-extension'");
    await scrollTo(".backup-extension-results"); await geometry("扩展结果宽屏"); await shot("extension-results-wide");
    await resize(760,780); await geometry("扩展结果窄屏"); await shot("extension-results-narrow"); await resize(1080,780);
    await act("window.__backupFixture.extensionRetryError='synthetic retry failure'"); await click("重试安装"); await wait("typeof window.__backupFixture.finishExtensionRetry==='function'");
    await act("window.__backupFixture.emit('install',0,1)");
    await check("重试过程保留原恢复结果并显示安装阶段", "document.querySelector('.backup-result > p').textContent==='已恢复 3 项，保留 2 项，暂缓 1 项。' && document.querySelectorAll('.backup-extension-results li').length===3 && document.querySelector('.backup-extension-results button').disabled && document.querySelector('.backup-progress p').textContent==='补齐缺少的扩展'");
    await act("window.__backupFixture.finishExtensionRetry()"); await wait("document.querySelector('[role=alert]') && !document.querySelector('.backup-progress')");
    await check("单项重试异常不清空已恢复结果或伪造成功", "document.querySelector('.backup-extension-results .is-failed').textContent==='安装失败' && !document.querySelector('.backup-extension-results button').disabled && document.querySelector('[role=alert]').textContent.includes('其他内容保持不变')");
    await act("window.__backupFixture.extensionRetryError=''"); await click("重试安装"); await wait("typeof window.__backupFixture.finishExtensionRetry==='function'");
    await act("window.__backupFixture.finishExtensionRetry()"); await wait("!document.querySelector('.backup-progress') && document.querySelectorAll('.backup-extension-results .is-installed').length===2");
    await check("单项重试只提交任务和目标ID，不再发送密码路径来源", "window.__backupFixture.extensionRetryRequests.length===2 && window.__backupFixture.extensionRetryRequests.every(r=>Object.keys(r).sort().join(',')==='extensionIds,operationId,taskId' && r.taskId==='synthetic-extension-task' && r.extensionIds.length===1 && r.extensionIds[0]==='failed-extension')");
    await check("重试成功保留原计数和其他扩展状态，只移除成功项重试按钮", "document.querySelector('.backup-result > p').textContent==='已恢复 3 项，保留 2 项，暂缓 1 项。' && document.querySelectorAll('.backup-extension-results .is-skipped').length===1 && !document.querySelector('.backup-extension-results button') && !document.querySelector('[role=alert]')");
    await scrollTo(".backup-extension-results"); await shot("extension-retry-success");
    await act("window.__backupFixture.restoreResult={committed:true,warnings:[]}");
    await selectAndUnlock(); await click("合并导入"); await wait("typeof window.__backupFixture.finishRestore==='function'");
    await act("window.__backupFixture.finishRestore()"); await wait("document.querySelector('[role=alert]') && !document.querySelector('.backup-progress')");
    await check("只有committed缺少结果时不宣告恢复成功", "!document.querySelector('.backup-result') && document.querySelector('[role=alert]').textContent.includes('无效结果')");
    await click("重新选择"); await wait("document.querySelector('.backup-unlock')");
    await password(2,"fixture-restore-password"); await click("解锁并验证"); await wait("typeof window.__backupFixture.finishUnlock==='function'");
    await click("取消操作"); await act("window.__backupFixture.finishUnlock()"); await wait("!document.querySelector('.backup-progress')");
    await check("取消验证不接受迟到预览且清理token和密码", "!document.querySelector('.backup-preview,.backup-unlock') && [...document.querySelectorAll('input[type=password]')].every(n=>n.value==='') && window.__backupFixture.calls.some(c=>c.method==='backupCancel' && c.token)");
    await click("从文件恢复"); await wait("document.querySelector('.backup-unlock')");
    await password(2,"fixture-restore-password"); await click("解锁并验证"); await wait("typeof window.__backupFixture.finishUnlock==='function'");
    await act("window.__unmountBackup();window.__backupFixture.finishUnlock()");
    await check("卸载只取消自有operation和token，并退订进度", "!document.querySelector('.backup-settings') && window.__backupFixture.calls.some(c=>c.method==='unsubscribeProgress') && window.__backupFixture.calls.filter(c=>c.method==='backupCancel' && c.operationId).length>=3 && window.__backupFixture.calls.filter(c=>c.method==='backupCancel' && c.token).length>=4");
    await check("全程仅调用新备份UI的合成API", "window.__backupFixture.calls.every(c=>['backupCreate','backupListCheckpoints','backupInspect','backupRestore','backupRollback','backupRetryExtensions','backupCancel','onBackupProgress','unsubscribeProgress'].includes(c.method))");
    report.bridgeCalls=await evaluate("window.__backupFixture.calls");
    if(runtimeErrors.length) throw new Error(`Renderer errors: ${runtimeErrors.join('; ')}`);
    report.passed=true; console.log(`Backup UI: ${assertions.length}/${assertions.length} passed; ${screenshots.length} screenshots`);
  } catch(error) {
    report.passed=false;report.failure=error.stack||String(error);console.error(report.failure);
    if(win && !win.isDestroyed()) {try {await shot("failure");} catch {}}
  } finally {
    await fs.writeFile(path.join(config.output,"backup-ui-report.json"),JSON.stringify(report,null,2));
    if(win && !win.isDestroyed())win.destroy();app.exit(report.passed?0:1);
  }
}

try {
  await fs.access(electron);
  const assets=path.join(root,"dist/renderer/assets");
  const css=(await fs.readdir(assets)).filter(name=>name.endsWith(".css")).sort().map(name=>path.join(assets,name));
  if(!css.length)throw new Error("Missing built renderer CSS. Run the existing UI build first; this script never rebuilds production files.");
  css.push(path.join(root,"app/settings.css"),path.join(root,"renderer/backup-settings.css"));
  const inputs=await Promise.all(["scripts/test-backup-ui.mjs","components/BackupSettings.tsx","shared/backup.ts","hooks/useI18n.tsx","lib/i18n/messages/backup.ts",...css.map(file=>path.relative(root,file))].map(async file=>({file,sha256:createHash("sha256").update(await fs.readFile(path.join(root,file))).digest("hex")})));
  await fs.mkdir(output,{recursive:true});
  await Promise.all(["backup-ui-report.json","backup-failure.png"].map(name=>fs.rm(path.join(output,name),{force:true})));
  const entry=path.join(temporary,"renderer.tsx");
  await fs.writeFile(entry,`import React from 'react';\nimport {createRoot} from 'react-dom/client';\nimport {BackupSettings} from ${JSON.stringify(path.join(root,"components/BackupSettings.tsx"))};\nimport {I18nProvider} from ${JSON.stringify(path.join(root,"hooks/useI18n.tsx"))};\n(${installSyntheticBridge.toString()})();\nconst root=createRoot(document.getElementById('root'));root.render(<I18nProvider><BackupSettings/></I18nProvider>);window.__unmountBackup=()=>root.unmount();\n`);
  await build({absWorkingDir:root,entryPoints:[entry],outfile:path.join(temporary,"renderer.js"),bundle:true,platform:"browser",format:"iife",jsx:"automatic",nodePaths:[path.join(root,"node_modules")],alias:{"@":root},define:{"process.env.NODE_ENV":'"production"'},logLevel:"warning"});
  const html=path.join(temporary,"index.html"), escapeAttribute=value=>value.replaceAll("&","&amp;").replaceAll('"',"&quot;");
  await fs.writeFile(html,`<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">${css.map(file=>`<link rel="stylesheet" href="${escapeAttribute(pathToFileURL(file).href)}">`).join("")}<style>html,body,#root{width:100%;height:100%;margin:0}body{background:var(--bg);color:var(--text)}#root{box-sizing:border-box;padding:24px;display:flex;justify-content:center;align-items:flex-start}</style></head><body><div id="root"></div><script src="renderer.js"></script></body></html>`);
  const main=path.join(temporary,"main.cjs");
  await build({stdin:{contents:`(${runElectron.toString()})(${JSON.stringify({temporary,output,html,inputs,css})}).catch(error=>{console.error(error);require('electron').app.exit(1)});`,resolveDir:root},outfile:main,bundle:true,platform:"node",format:"cjs",external:["electron"],logLevel:"warning"});
  const env={...process.env};
  for(const key of Object.keys(env))if(/ELECTRON_RUN_AS_NODE|(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|CLIENT_KEY|NPM_CONFIG_USERCONFIG|^(?:PI_|XDG_|OPENAI|ANTHROPIC|GOOGLE|GEMINI|AWS_|AZURE_|GCP_|CLOUDSDK_|VERTEX_))/i.test(key))delete env[key];
  Object.assign(env,{HOME:temporary,USERPROFILE:temporary,APPDATA:path.join(temporary,"appdata"),LOCALAPPDATA:path.join(temporary,"localappdata"),TEMP:path.join(temporary,"tmp"),TMP:path.join(temporary,"tmp")});
  for(const directory of [env.APPDATA,env.LOCALAPPDATA,env.TEMP])await fs.mkdir(directory,{recursive:true});
  const child=spawn(electron,[main],{cwd:temporary,env,stdio:"inherit",windowsHide:false});
  const timeout=setTimeout(()=>{console.error("Backup UI Electron timeout (120 seconds)");child.kill();},120_000);
  try{process.exitCode=Number(await new Promise((resolve,reject)=>{child.once("error",reject);child.once("exit",code=>resolve(code??1));}));}finally{clearTimeout(timeout);}
} finally {
  await fs.rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}

/** Real Electron SettingsPanel acceptance. Synthetic-only APIs; no production preload/backend. */
import { build as bundle } from "esbuild";
import { build as viteBuild } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { mkdtemp, readFile, writeFile, mkdir, rm, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const temporary = await mkdtemp(join(tmpdir(), "pi-settings-redesign-"));
const output = join(root, ".tmp-shot/settings-redesign");
await mkdir(output, { recursive: true });
await rm(join(output, 'failure.png'), { force: true });
await writeFile(join(temporary, 'provider-icons.svg'), await readFile(join(root, 'public/provider-icons.svg')));
const inputs = {};
for (const file of ["tests/settings-redesign-window.mjs", "tests/fixtures/settings-redesign.tsx", "renderer/main.tsx", "components/SettingsPanel.tsx", "components/GeneralSettings.tsx", "components/ModelsConfig.tsx", "components/SkillsConfig.tsx", "components/AgentsConfig.tsx", "components/PluginsConfig.tsx", "components/McpConfig.tsx", "components/AutomodeConfig.tsx", "components/BackupSettings.tsx", "renderer/desktop.css", ...["settings-refresh", "automode-settings", "models-settings", "catalog-settings", "agents-settings", "backup-settings", "mcp-settings"].map(name => `renderer/${name}.css`)]) inputs[file] = createHash("sha256").update(await readFile(join(root, file))).digest("hex");
// Build current styles into the temporary directory; do not rely on stale dist assets.
await viteBuild({ configFile: false, root: join(root, "renderer"), base: "./", plugins: [tailwindcss()], logLevel: "warn", build: { outDir: join(temporary, "css"), emptyOutDir: true, rollupOptions: { input: { desktop: join(root, "renderer/desktop.css"), mcp: join(root, "renderer/mcp-settings.css") } } } });
const css = (await readdir(join(temporary, "css/assets"))).filter(name => name.endsWith(".css")).sort();
if (css.length !== 2) throw new Error("Expected desktop and MCP styles matching renderer/main.tsx");
await bundle({ entryPoints: [join(root, "tests/fixtures/settings-redesign.tsx")], outfile: join(temporary, "fixture.js"), bundle: true, platform: "browser", format: "iife", jsx: "automatic", alias: { "@": root }, define: { "process.env.NODE_ENV": '"production"' } });
await writeFile(join(temporary, "index.html"), `<!doctype html><html><head><meta charset="UTF-8">${css.map(file=>`<link rel="stylesheet" href="${pathToFileURL(join(temporary, "css/assets", file)).href}">`).join('')}<style>body{margin:0;background:var(--bg);font-family:Arial,"Microsoft YaHei",sans-serif}#root{height:100vh}#outside-focus{position:fixed;top:0;left:0}</style></head><body><div id="root"></div><script src="./fixture.js"></script></body></html>`);

async function runElectron(config) {
  const { app, BrowserWindow, session, nativeTheme } = require("electron");
  const fs = require("node:fs/promises");
  const path = require("node:path");
  const report = { passed: false, assertions: [], screenshots: [], runtimeErrors: [], blockedRequests: [], inputs: config.inputs };
  app.setPath("userData", path.join(config.temporary, "userData"));
  app.setPath("sessionData", path.join(config.temporary, "sessionData"));
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("force-device-scale-factor", "1");
  let win;
  const evaluate = expression => win.webContents.executeJavaScript(expression, true);
  const pause = () => evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  const act = async expression => { await evaluate(expression); await pause(); };
  const wait = async expression => { for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 30)); } throw new Error("Timed out: " + expression); };
  const check = async (name, expression) => { let actual; try { actual = await evaluate(expression); } catch (error) { actual = String(error); } const passed = actual === true; report.assertions.push({ name, passed, ...(passed ? {} : { actual }) }); console.log(`${passed ? "PASS" : "FAIL"} ${name}${passed ? "" : ": " + JSON.stringify(actual)}`); };
  const click = selector => act(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const clickText = (scope, text) => act(`(() => { const el=[...document.querySelectorAll(${JSON.stringify(scope + " button")})].find(b=>b.textContent.trim()===${JSON.stringify(text)}); if(!el)throw Error('Missing button: '+${JSON.stringify(text)}); el.click(); })()`);
  const input = (selector, value) => act(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const section = id => act(`(()=>{const el=document.querySelector('.settings-mobile-section-picker');if(getComputedStyle(el).display==='none'){document.querySelector('.settings-section-tab[aria-controls$="-${id}-panel"]').click();}else{el.value=${JSON.stringify(id)};el.dispatchEvent(new Event('change',{bubbles:true}));}})()`);
  const storage = "JSON.stringify(Object.fromEntries(['pi-theme','pi-locale','pi-chat-content-width','pi-chat-content-font-size','pi-thinking-expanded','synthetic-quote'].map(k=>[k,localStorage.getItem(k)])))";
  const writes = "fixture.requests.filter(r=>r.method==='PUT')";
  const save = ".general-settings-page .config-footer-actions button:last-child";
  const shot = async name => { await pause(); await new Promise(resolve=>setTimeout(resolve,220)); const image = await win.webContents.capturePage(); if(image.isEmpty())throw Error("Empty screenshot"); const file=path.join(config.output,name+".png");await fs.writeFile(file,image.toPNG());report.screenshots.push({file,...image.getSize()}); };
  const resize = async (w,h) => { win.setContentSize(w,h); await wait(`innerWidth===${w}&&innerHeight===${h}`); await pause(); };
  const geometry = async name => {
    await check(`${name}: 主弹窗在视口内`, `(()=>{const r=document.querySelector('.settings-dialog-surface').getBoundingClientRect();return r.width>300&&r.height>300&&r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;})()`);
    await check(`${name}: 文档和当前页面无水平溢出`, `(()=>{const nodes=[document.documentElement,document.body,document.querySelector('.settings-dialog-surface'),document.querySelector('.settings-dialog-main'),document.querySelector('.settings-section-host:not([hidden])'),...document.querySelectorAll('.settings-section-host:not([hidden]) .general-settings-scroll,.settings-section-host:not([hidden]) .config-detail,.settings-section-host:not([hidden]) .automode-content,.settings-section-host:not([hidden]) .backup-content')];const failures=nodes.filter(n=>n&&n.getClientRects().length&&n.scrollWidth>n.clientWidth+2);return failures.length===0||failures.map(n=>({class:n.className,width:n.clientWidth,scroll:n.scrollWidth}));})()`);
    await check(`${name}: 隐藏页不占位置`, `[...document.querySelectorAll('.settings-section-host[hidden]')].every(n=>n.getClientRects().length===0)&&document.querySelectorAll('.settings-section-host:not([hidden])').length===1`);
    await check(`${name}: 底栏不超出弹窗`, `(()=>{const panel=document.querySelector('.settings-section-host:not([hidden])');const footer=panel.querySelector('.config-footer,.automode-footer');if(!footer)return true;const f=footer.getBoundingClientRect(),p=document.querySelector('.settings-dialog-surface').getBoundingClientRect();return f.height>0&&f.bottom<=p.bottom+1&&f.top>=p.top&&f.left>=p.left-1&&f.right<=p.right+1||{footer:{top:f.top,bottom:f.bottom,left:f.left,right:f.right},surface:{top:p.top,bottom:p.bottom,left:p.left,right:p.right}};})()`);
  };
  try {
    await app.whenReady(); nativeTheme.themeSource="light";
    const isolated=session.fromPartition("settings-redesign-fixture");
    isolated.setPermissionRequestHandler((_w,_p,done)=>done(false));
    isolated.webRequest.onBeforeRequest((details,done)=>{if(/^file:\/\/\/[^/]+\/provider-icons\.svg(?:#.*)?$/.test(details.url)){done({redirectURL:require('node:url').pathToFileURL(path.join(config.temporary,'provider-icons.svg')).href});return;}const allowed=details.url.startsWith(pathToFilePrefix(config.temporary));if(!allowed)report.blockedRequests.push(details.url);done({cancel:!allowed});});
    function pathToFilePrefix(p){return require('node:url').pathToFileURL(p+path.sep).href;}
    win=new BrowserWindow({width:1440,height:1000,useContentSize:true,show:true,autoHideMenuBar:true,webPreferences:{session:isolated,contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
    win.webContents.setWindowOpenHandler(()=>({action:"deny"}));
    win.webContents.on("will-navigate",event=>event.preventDefault());
    win.webContents.on("console-message",event=>{if(event.level==='error')report.runtimeErrors.push(event.message);});
    win.webContents.on("render-process-gone",(_event,details)=>report.runtimeErrors.push(JSON.stringify(details)));
    await win.loadFile(config.html);
    await wait("document.querySelectorAll('.general-settings-fields [role=switch]:not(:disabled)').length===4 && document.documentElement.lang==='zh-CN'");
    await evaluate(`window.initialStorage=${storage}`);
    await check("八个设置标签", "document.querySelectorAll('.settings-section-tabs [role=tab]').length===8");
    await check("常规初始草稿干净", `document.querySelector('${save}').disabled`);
    await act("document.querySelector('[data-cache-log-export]').scrollIntoView({block:'center'});fixture.cacheExportMode='defer'");
    await click("[data-cache-log-export]"); await wait("typeof fixture.finishLogExport==='function'");
    await check("日志导出中禁用按钮且不更改设置草稿", `document.querySelector('[data-cache-log-export]').disabled&&document.querySelector('[data-cache-log-export]').textContent==='正在导出…'&&document.querySelector('${save}').disabled`);
    await click("[data-cache-log-export]");
    await check("连续点击不会重复导出", "fixture.cacheExportCalls===1");
    await act("fixture.finishLogExport()"); await wait("document.querySelector('.cache-log-feedback')?.textContent.includes('已导出至')");
    await check("日志导出成功显示实际保存位置", "document.querySelector('.cache-log-feedback').getAttribute('role')==='status'&&document.querySelector('.cache-log-feedback').textContent.includes('cache.jsonl')");
    await geometry("缓存日志长路径"); await shot("1440x1000-cache-log-success-light");
    await act("fixture.cacheExportMode='cancel'"); await click("[data-cache-log-export]"); await wait("!document.querySelector('[data-cache-log-export]').disabled");
    await check("取消保存不显示成功或错误", "!document.querySelector('.cache-log-feedback')");
    await act("fixture.cacheExportMode='error'"); await click("[data-cache-log-export]"); await wait("document.querySelector('.cache-log-feedback[role=alert]')");
    await check("日志导出失败有错误并可重试", "document.querySelector('.cache-log-feedback').textContent.includes('模拟导出失败')&&!document.querySelector('[data-cache-log-export]').disabled");
    await act("fixture.cacheExportMode='cancel'"); await click("[data-cache-log-export]");
    await click(".local-cleanup-settings [role=switch]");
    await check("清理开关先保留为草稿", `!fixture.cleanupEnabled&&!document.querySelector('${save}').disabled`);
    await click(save); await wait("fixture.cleanupEnabled");
    await check("保存后清理开关生效", `document.querySelector('${save}').disabled`);
    await act("fixture.cleanupMode='defer';document.querySelector('[data-local-cleanup]').scrollIntoView({block:'center'})");
    await click("[data-local-cleanup]"); await wait("typeof fixture.finishCleanup==='function'");
    await check("清理中锁定操作并防重复", "document.querySelector('[data-local-cleanup]').disabled&&document.querySelector('.settings-dialog-close').disabled&&fixture.cleanupCalls===1");
    await act("fixture.finishCleanup()"); await wait("document.querySelector('.local-cleanup-settings [role=status]')");
    await check("清理显示实际数量空间和跳过项", "document.querySelector('.local-cleanup-settings [role=status]').textContent.includes('3 项')&&document.querySelector('.local-cleanup-settings [role=status]').textContent.includes('1.0 MB')&&document.querySelector('.local-cleanup-settings [role=status]').textContent.includes('跳过 2')");
    await geometry("清理结果"); await shot("1440x1000-local-cleanup-light");
    await resize(720,600); await geometry("清理最窄桌面"); await shot("720x600-local-cleanup-light"); await resize(1440,1000);
    await act("fixture.cleanupMode='error'"); await click("[data-local-cleanup]");
    await wait("document.querySelector('.local-cleanup-settings [role=alert]')");
    await check("清理失败显示原因可重试", "document.querySelector('.local-cleanup-settings [role=alert]').textContent.includes('Project is busy')&&!document.querySelector('[data-local-cleanup]').disabled");
    await click(".local-cleanup-settings [role=switch]"); await click(save); await wait("!fixture.cleanupEnabled");
    await act("document.querySelector('.general-settings-scroll').scrollTop=0");
    await click('.settings-theme-option input[value=dark]');
    await input('#settings-chat-content-width','1260'); await input('#settings-chat-content-font-size','19');
    await click('.general-settings-page [role=switch]');
    await click('.settings-language-option:last-child');
    await check("主题语言滑杆开关仅改草稿不写存储或远端", `${storage}===initialStorage&&${writes}.length===0&&document.documentElement.dataset.theme==='light'&&document.documentElement.lang==='zh-CN'`);
    await section('models'); await wait("document.querySelector('.models-settings-page') || document.querySelector('.models-config') || document.querySelector('.config-sidebar-item')");
    await section('general');
    await check("切换标签保留常规草稿", "document.querySelector('input[value=dark]').checked&&document.querySelector('#settings-chat-content-width').value==='1260'&&document.querySelector('.settings-language-option:last-child').getAttribute('aria-checked')==='true'");
    await click('.settings-dialog-close');
    await check("未保存关闭确认取消后仍打开", "fixture.confirms.length===1&&fixture.closes===0&&!!document.querySelector('[role=dialog]')");
    await click('.general-settings-page .general-settings-fields > section:nth-child(3) [role=switch]');
    await act("[...document.querySelectorAll('.settings-language-option')].find(b=>b.textContent.includes('zh-CN')).click()");
    await click(save); await wait(`document.querySelector('${save}').disabled && !document.querySelector('.general-settings-page fieldset').disabled`);
    await check("纯本地保存不PUT远端", `${writes}.length===0`);
    await check("保存同步主题字号宽度和语言存储", "localStorage.getItem('pi-theme')==='dark'&&localStorage.getItem('pi-chat-content-width')==='1260'&&localStorage.getItem('pi-chat-content-font-size')==='19'&&localStorage.getItem('pi-locale')==='zh-CN'&&document.documentElement.dataset.theme==='dark'");
    await check("保存同步思考开关与快捷引用", "localStorage.getItem('pi-thinking-expanded')==='true'&&localStorage.getItem('synthetic-quote')==='false'");
    await act("[...document.querySelectorAll('.settings-language-option')].find(b=>b.textContent.includes('English')).click()");
    await check("语言草稿不立即生效", "document.documentElement.lang==='zh-CN'&&localStorage.getItem('pi-locale')==='zh-CN'");
    await click(save); await wait("document.documentElement.lang==='en'&&!document.querySelector('.general-settings-page fieldset').disabled");
    await check("保存后切换界面语言", "localStorage.getItem('pi-locale')==='en'&&document.querySelector('.settings-dialog-title').textContent==='Settings'");
    await act("[...document.querySelectorAll('.settings-language-option')].find(b=>b.textContent.includes('zh-CN')).click()");
    await click(save); await wait("document.documentElement.lang==='zh-CN'&&!document.querySelector('.general-settings-page fieldset').disabled");
    await clickText('.general-settings-page','恢复默认');
    await check("恢复默认只改草稿", "localStorage.getItem('pi-theme')==='dark'&&localStorage.getItem('pi-chat-content-width')==='1260'&&document.querySelector('input[value=auto]').checked&&document.querySelector('#settings-chat-content-width').value==='820'&&fixture.code===true&&fixture.shell===true");
    // Discard the defaults draft by closing with confirmation, then remount from saved preferences.
    await act("fixture.confirmResult=true"); await click('.settings-dialog-close');
    await check("确认丢弃关闭", "fixture.closes===1&&!document.querySelector('[role=dialog]')");
    await act("fixture.mount()"); await wait("document.querySelectorAll('.general-settings-fields [role=switch]:not(:disabled)').length===4");
    await act("fixture.confirmResult=false");
    await click('.general-settings-page .general-settings-fields > section:nth-child(4) [role=switch]');
    await click(save); await wait(`document.querySelector('${save}').disabled&&!document.querySelector('.general-settings-page fieldset').disabled`);
    await check("仅更改CodeMode时只PUT该字段", `${writes}.length===1&&${writes}[0].url==='/api/tools/codemode'&&JSON.stringify(${writes}[0].body)==='{"enabled":false}'&&fixture.shell===true`);
    await check("远端更改后仅合成会话重载", "fixture.reloads===1&&fixture.requests.some(r=>r.url==='/api/agent/synthetic-session'&&r.body.type==='reload')");
    // Both remote edits: first succeeds, second fails. Retry must not repeat the first write.
    await click('.general-settings-page .general-settings-fields > section:nth-child(4) [role=switch]');
    await click('.general-settings-page .general-settings-fields > section:nth-child(5) [role=switch]');
    await input('#settings-chat-content-font-size','20');
    await act("fixture.failNext='/api/tools/settings'"); await click(save);
    await wait("document.querySelector('.general-settings-page [role=alert]')?.textContent.includes('模拟保存失败') && !document.querySelector('.general-settings-page fieldset').disabled");
    await check("保存失败保留草稿且不提交本地值", `!document.querySelector('${save}').disabled&&document.querySelector('#settings-chat-content-font-size').value==='20'&&localStorage.getItem('pi-chat-content-font-size')==='19'&&fixture.code===true&&fixture.shell===true`);
    await click(save); await wait(`document.querySelector('${save}').disabled&&!document.querySelector('.general-settings-page fieldset').disabled`);
    await check("重试仅写失败字段并同步本地", `${writes}.filter(r=>r.url==='/api/tools/codemode').length===2&&${writes}.filter(r=>r.url==='/api/tools/settings').length===2&&fixture.shell===false&&localStorage.getItem('pi-chat-content-font-size')==='20'`);
    // In-flight saving disables closing and edits.
    await click('.general-settings-page .general-settings-fields > section:nth-child(5) [role=switch]');
    await act("fixture.deferNext='/api/tools/settings';fixture.finishSave=null"); await click(save); await wait("typeof fixture.finishSave==='function'");
    await check("保存中锁定字段与关闭", "document.querySelector('.settings-dialog-close').disabled&&document.querySelector('.general-settings-page fieldset').disabled");
    await act("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await check("保存中Escape不关闭", "fixture.closes===1&&!!document.querySelector('[role=dialog]')");
    await act("fixture.finishSave()"); await wait(`document.querySelector('${save}').disabled&&!document.querySelector('.general-settings-page fieldset').disabled`);
    // Real Chromium keyboard input exercises the focus boundary.
    await act(`window.focusControls=()=>[...document.querySelector('.settings-dialog-surface').querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')].filter(e=>e.getClientRects().length&&!e.closest('[hidden],[inert]'));focusControls().at(-1).focus()`);
    win.focus(); win.webContents.focus();
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'}); win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'}); await pause();
    await check("Tab末尾回到弹窗首控件", "document.activeElement===focusControls()[0]");
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab',modifiers:['shift']}); win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab',modifiers:['shift']}); await pause();
    await check("ShiftTab首部回到弹窗尾控件", "document.activeElement===focusControls().at(-1)");
    await section('automode'); await wait("document.querySelectorAll('.automode-model-row').length===2");
    await check("自动模式无主备模型文案", "! /primary|fallback|首选|备用|主要模型/i.test(document.querySelector('.automode-settings,.automode-config,.automode-header').parentElement.innerText)");
    await click('.automode-model-row:nth-child(1) [aria-label="下移"]');
    await clickText('.automode-footer','保存'); await wait("[...document.querySelectorAll('.automode-footer button')].some(b=>b.textContent.trim()==='保存'&&b.disabled)");
    await check("自动模式真实保存成功反馈", "!document.querySelector('.automode-footer [role=alert]')&&fixture.current.classifierModel==='Synthetic/beta'");
    await check("集成自动模式第一项保存映射正确", "(()=>{const p=fixture.requests.filter(r=>r.method==='PUT'&&r.url.startsWith('/api/automode')).at(-1).body.patch;return p.classifierModel==='Synthetic/beta'&&JSON.stringify(p.classifierFallbackModels)==='[\"Synthetic/alpha\"]';})()");
    await section('backup'); await wait("document.querySelector('.backup-section')");
    await check("备份保留设置弹窗且只有一键创建与文件恢复入口", "document.querySelector('.backup-settings').textContent.includes('创建备份')&&document.querySelector('.backup-settings').textContent.includes('从文件恢复')&&!document.querySelector('.backup-scan')&&!document.querySelector('.backup-settings input[type=checkbox]')");
    await check("创建备份无需手动扫描或选择资源", "!document.querySelector('.backup-settings').textContent.includes('扫描内容')&&fixture.bridgeCalls.every(call=>call!=='scan'&&call!=='select-projects')");
    const pages={general:'.general-settings-page',models:'.config-sidebar',skills:'.config-sidebar',agents:'.config-sidebar',plugins:'.config-sidebar',mcp:'.mcp-settings',automode:'.automode-header',backup:'.backup-settings'};
    const content={general:'Code Mode',models:'Synthetic',skills:'工程验收',agents:'项目巡检员',plugins:'synthetic-tools',mcp:'工程目录',automode:'工程 Beta',backup:'创建备份'};
    for(const [w,h] of [[1440,1000],[1024,768],[420,860]]) {
      await resize(w,h);
      await act("document.documentElement.dataset.theme='light';document.documentElement.classList.remove('dark')");
      for(const [id,selector] of Object.entries(pages)) {
        await section(id); await wait(`document.querySelector('.settings-section-host:not([hidden])').textContent.includes(${JSON.stringify(content[id])})`);
        await check(`${w}x${h} ${id}: 非空真实组件内容`, `document.querySelector('.settings-section-host:not([hidden])').innerText.includes(${JSON.stringify(content[id])})`);
        await geometry(`${w}x${h} ${id}`); await shot(`${w}x${h}-${id}-light`);
        if(id==='backup') {
          await check(`${w}x${h}: 备份无需资源明细与风险勾选`, "!document.querySelector('.backup-scan,.backup-settings input[type=checkbox]')");
          await act("document.querySelector('.backup-section:last-of-type').scrollIntoView({block:'nearest'})");
          await geometry(`${w}x${h} backup restore`); await shot(`${w}x${h}-backup-restore-light`);
        }
        if(id==='general') {
          const before=await evaluate("document.querySelector('.general-settings-page .config-footer').getBoundingClientRect().top");
          await act("document.querySelector('.general-settings-scroll').scrollTop=100000");
          await check(`${w}x${h}: 常规内容独立滚动且底栏固定`, `document.querySelector('.general-settings-scroll').scrollTop>0&&Math.abs(document.querySelector('.general-settings-page .config-footer').getBoundingClientRect().top-${before})<1`);
          await shot(`${w}x${h}-general-bottom-light`);
          await act("document.querySelector('[data-cache-log-export]').scrollIntoView({block:'center'})");
          await geometry(`${w}x${h} cache logs`); await shot(`${w}x${h}-cache-log-light`);
          await act("document.querySelector('.general-settings-scroll').scrollTop=0");
        }
      }
    }
    await resize(1440,1000); await section('general');
    await act("document.documentElement.dataset.theme='dark';document.documentElement.classList.add('dark')");
    await geometry('1440x1000 dark'); await shot('1440x1000-general-dark');
    await act("document.querySelector('[data-cache-log-export]').scrollIntoView({block:'center'})");
    await shot('1440x1000-cache-log-dark');
    await section('mcp'); await shot('1440x1000-mcp-dark');
    // A late initial Shell read must not be converted into a spurious edit by saving Code Mode.
    await act("fixture.code=true;fixture.shell=true;fixture.deferGet='/api/tools/settings';fixture.finishGet=null;fixture.mount()");
    await wait("typeof fixture.finishGet==='function'&&document.querySelector('.general-settings-fields > section:nth-child(4) [role=switch]')?.getAttribute('aria-checked')==='true'");
    const remoteBefore=await evaluate("fixture.requests.filter(r=>r.method==='PUT').length");
    await click('.general-settings-fields > section:nth-child(4) [role=switch]');
    await act("fixture.deferNext='/api/tools/codemode';fixture.finishSave=null"); await click(save);
    await wait("typeof fixture.finishSave==='function'");
    await act("fixture.finishGet()");
    await wait("document.querySelector('.general-settings-fields > section:nth-child(5) [role=switch]')?.getAttribute('aria-checked')==='true'");
    await act("fixture.finishSave()");
    await wait(`document.querySelector('${save}').disabled&&!document.querySelector('.general-settings-page fieldset').disabled`);
    await check("初次加载与保存交错后草稿保持干净，不误写Shell", `fixture.requests.filter(r=>r.method==='PUT').length===${remoteBefore+1}&&document.querySelector('${save}').disabled`);
    await input('#settings-chat-content-font-size','21'); await click(save);
    await wait(`document.querySelector('${save}').disabled&&!document.querySelector('.general-settings-page fieldset').disabled`);
    await check("晚到的Shell读取不导致下次保存误写", `fixture.requests.filter(r=>r.method==='PUT').length===${remoteBefore+1}`);
    // Global editing must not inherit a project-specific model chain.
    await act("fixture.current.classifierModel='Synthetic/alpha';fixture.current.classifierFallbackModels=['Synthetic/beta'];fixture.projectOverrides={classifierFallbackModels:['Synthetic/project-only']};fixture.mount()");
    await section('automode'); await wait("document.querySelectorAll('.automode-model-row').length===2");
    await check("全局模型列表不混入项目模型", "!document.querySelector('.automode-models').innerText.includes('project-only')&&document.querySelector('.automode-models').innerText.includes('工程 Beta')");
    await click('.automode-model-row [aria-label="下移"]');
    await click('.settings-dialog-close');
    await check("自动模式未保存关闭需确认", "!!document.querySelector('[role=dialog]')&&fixture.confirms.at(-1).includes('未保存')");
    await act("document.querySelector('.automode-scope select').value='project';document.querySelector('.automode-scope select').dispatchEvent(new Event('change',{bubbles:true}))");
    await check("取消切换范围保留自动模式草稿", "document.querySelector('.automode-scope select').value==='global'&&document.querySelector('.automode-model-row').innerText.includes('工程 Beta')");
    await act("fixture.deferNext='/api/automode';fixture.finishSave=null"); await clickText('.automode-footer','保存');
    await wait("typeof fixture.finishSave==='function'");
    await check("自动模式保存期间锁定模型、排序和范围", "document.querySelector('.automode-editor').disabled&&document.querySelector('.automode-scope select').matches(':disabled')&&document.querySelector('.automode-model-row [aria-label=下移]').matches(':disabled')&&document.querySelector('.settings-dialog-close').disabled");
    await act("document.querySelector('.automode-model-row [aria-label=下移]').click()");
    await act("fixture.finishSave()"); await wait("!document.querySelector('.automode-editor').disabled&&[...document.querySelectorAll('.automode-footer button')].some(b=>b.textContent.trim()==='保存'&&b.disabled)");
    await check("全局排序保存不串写项目模型", "fixture.current.classifierModel==='Synthetic/beta'&&JSON.stringify(fixture.current.classifierFallbackModels)==='[\"Synthetic/alpha\"]'");
    // A slow request for project A cannot overwrite the already-loaded project B editor.
    await act("fixture.projectOverrides={};fixture.current.classifierModel='Synthetic/alpha';fixture.deferGet='/api/automode?cwd='+encodeURIComponent('C:/synthetic-only/project');fixture.finishGet=null;fixture.mount()");
    await section('automode'); await wait("typeof fixture.finishGet==='function'");
    await act("fixture.setCwd('C:/synthetic-only/project-B')");
    await wait("document.querySelector('.automode-model-row')?.innerText.includes('工程 Beta')");
    await act("fixture.finishGet()");
    await check("旧项目逆序响应不会覆盖当前项目编辑器", "document.querySelector('.automode-model-row').innerText.includes('工程 Beta')&&!document.querySelector('.automode-footer [role=alert]')");
    // Restore through the actual BackupSettings handlers and shared event while old drafts are mounted.
    await act("fixture.mount();fixture.exerciseBackup=true;fixture.restoredPreferences={'pi-theme':'light','pi-locale':'en','pi-chat-content-width':'1380','pi-chat-content-font-size':'18','pi-thinking-expanded':'false'};fixture.rollbackPreferences={'pi-theme':'dark','pi-locale':'zh-CN','pi-chat-content-width':'1260','pi-chat-content-font-size':'20','pi-thinking-expanded':'true'}");
    await wait("document.querySelectorAll('.general-settings-fields [role=switch]:not(:disabled)').length===4");
    await input('#settings-chat-content-width','1800');
    await section('automode'); await wait("document.querySelectorAll('.automode-model-row').length===2");
    await click('.automode-model-row [aria-label="下移"]');
    await section('backup');
    await act("window.backupHost=document.querySelector('.backup-settings');window.settingsRect=document.querySelector('.settings-dialog-surface').getBoundingClientRect().toJSON()");
    await click('.backup-file-picker button');
    await input('.backup-unlock input','synthetic-password'); await click('.backup-unlock button');
    await click('.backup-restore-actions button:first-child');
    await wait("document.documentElement.lang==='en'&&document.querySelector('.backup-result button')&&!document.querySelector('.backup-action-bar')");
    await check("真实恢复处理器立即重读主题语言与聊天字号宽度", "fixture.observed.theme==='light'&&fixture.observed.locale==='en'&&fixture.observed.width===1380&&fixture.observed.fontSize===18&&document.documentElement.dataset.theme==='light'&&document.documentElement.style.getPropertyValue('--chat-content-max-width')==='1380px'");
    await check("恢复后保留备份组件和结果回退按钮", "document.querySelector('.backup-settings')===backupHost&&document.querySelector('.backup-result').textContent.includes('Restored 5 items')&&document.querySelector('.backup-result button')!==null");
    await check("恢复不改变设置弹窗尺寸", "(()=>{const r=document.querySelector('.settings-dialog-surface').getBoundingClientRect();return r.width===settingsRect.width&&r.height===settingsRect.height})()");
    await check("恢复清除隐藏的旧常规与自动模式草稿", "!document.querySelector('.general-settings-page')&&!document.querySelector('.automode-header')");
    await section('general'); await wait("document.querySelector('#settings-chat-content-width')?.value==='1380'&&document.querySelectorAll('.general-settings-fields [role=switch]:not(:disabled)').length===4");
    await check("恢复后的常规页从新配置加载且草稿干净", "document.querySelector('input[value=light]').checked&&document.querySelector('#settings-chat-content-font-size').value==='18'&&document.querySelector('.general-settings-page .config-footer-actions button:last-child').disabled&&document.querySelector('.general-settings-fields > section:nth-child(4) [role=switch]').getAttribute('aria-checked')==='false'&&document.querySelector('.general-settings-fields > section:nth-child(5) [role=switch]').getAttribute('aria-checked')==='false'");
    await section('automode'); await wait("document.querySelector('.automode-model-row')?.innerText.includes('工程 Alpha')");
    await check("自动模式旧草稿不覆盖恢复的模型顺序", "document.querySelector('.automode-model-row').innerText.includes('工程 Alpha')&&document.querySelector('.automode-footer-actions button:first-child').disabled");
    await section('backup');
    await check("查看其他设置再返回仍保留恢复结果", "document.querySelector('.backup-settings')===backupHost&&!!document.querySelector('.backup-result button')");
    await shot('1440x1000-backup-restored-en');
    await click('.backup-result button');
    await wait("document.documentElement.lang==='zh-CN'&&fixture.observed.width===1260&&!document.querySelector('.backup-action-bar')");
    await check("回退再次刷新所有已挂载偏好且保留结果", "fixture.observed.theme==='dark'&&fixture.observed.locale==='zh-CN'&&fixture.observed.fontSize===20&&document.querySelector('.backup-result').textContent.includes('已回退 5 项')&&document.querySelector('.backup-settings')===backupHost&&!!document.querySelector('.backup-result button')&&!document.querySelector('.general-settings-page')");
    await shot('1440x1000-backup-rollback-zh');
    await check("无真实外部动作或意外请求", "fixture.forbidden.length===0&&fixture.bridgeCalls.every(c=>['scan','cancel','select','unlock','restore','rollback'].includes(c))");
    await check("没有运行时错误", `${JSON.stringify(report.runtimeErrors)}.length===0`);
    await check("没有被拦截的网络或越界文件请求", `${JSON.stringify(report.blockedRequests)}.length===0`);
    report.fixture=await evaluate("({requests:fixture.requests,bridgeCalls:fixture.bridgeCalls,forbidden:fixture.forbidden})");
    report.passed=report.assertions.every(a=>a.passed);
  } catch(error) { report.error=String(error.stack??error); console.error(report.error); if(win)await shot('failure').catch(()=>{}); }
  finally { report.count={total:report.assertions.length,passed:report.assertions.filter(a=>a.passed).length,failed:report.assertions.filter(a=>!a.passed).length}; await fs.writeFile(path.join(config.output,'report.json'),JSON.stringify(report,null,2)); console.log(JSON.stringify({ok:report.passed,...report.count,error:report.error,screenshots:report.screenshots.length,output:config.output})); app.exit(report.passed?0:1); }
}
const config={temporary,output,html:join(temporary,'index.html'),inputs};
await writeFile(join(temporary,'runner.cjs'),`(${runElectron.toString()})(${JSON.stringify(config)});`);
const require=createRequire(import.meta.url);
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
try {
  const code=await new Promise((done,reject)=>{const child=spawn(require('electron'),[join(temporary,'runner.cjs')],{env,stdio:'inherit'});const timer=setTimeout(()=>{child.kill();reject(Error('Settings acceptance timed out'));},120000);child.once('error',e=>{clearTimeout(timer);reject(e)});child.once('exit',c=>{clearTimeout(timer);done(c)});});
  if(code!==0)process.exitCode=1;
} finally { await rm(temporary,{recursive:true,force:true}); }

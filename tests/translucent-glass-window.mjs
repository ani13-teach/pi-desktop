import assert from "node:assert/strict";
import { build } from "vite";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "pi-glass-ui-"));
const output = join(root, ".tmp-shot/translucent-glass");
await mkdir(output, { recursive: true });
await rm(join(output, "failure.png"), { force: true });
try {
  await writeFile(join(temporary, "index.html"), `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{--font-noto-mono:Consolas,"Microsoft YaHei",monospace}html,body,#root{height:100%;margin:0}</style></head><body><div id="root"></div><script type="module" src="${join(root, "tests/fixtures/translucent-glass.tsx").replaceAll("\\", "/")}"></script></body></html>`);
  await build({ configFile: join(root, "vite.config.ts"), root: temporary, logLevel: "warn", build: {
    outDir: join(temporary, "dist"), emptyOutDir: true,
    rollupOptions: { input: join(temporary, "index.html") },
  } });
  async function run(config) {
    const { app, BrowserWindow, protocol, nativeTheme } = require("electron");
    const { readFile, writeFile } = require("node:fs/promises");
    const { join, extname, resolve, sep } = require("node:path");
    const report = { checks: [], errors: [], screenshots: [], blocked: [] };
    app.setPath("userData", join(config.temporary, "userData"));
    app.disableHardwareAcceleration();
    app.commandLine.appendSwitch("force-device-scale-factor", "1");
    protocol.registerSchemesAsPrivileged([{ scheme: "pi-glass", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
    let win;
    try {
      await app.whenReady();
      nativeTheme.themeSource = "light";
      protocol.handle("pi-glass", async request => {
        const name = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, "");
        const base = name.startsWith("icons/") || name === "provider-icons.svg" ? join(config.root, "public") : join(config.temporary, "dist");
        const file = resolve(base, name);
        if (!file.startsWith(resolve(base) + sep)) return new Response("Forbidden", { status: 403 });
        try {
          const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" }[extname(file)] ?? "application/octet-stream";
          return new Response(await readFile(file), { headers: { "Content-Type": mime } });
        } catch { return new Response("Not found", { status: 404 }); }
      });
      win = new BrowserWindow({ width: 1240, height: 820, useContentSize: true, show: true, autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
      win.webContents.session.webRequest.onBeforeRequest((details, done) => {
        const allowed = details.url.startsWith("pi-glass://app/") || details.url.startsWith("data:") || details.url.startsWith("blob:");
        if (!allowed) report.blocked.push(details.url);
        done({ cancel: !allowed });
      });
      win.webContents.on("console-message", event => { if (event.level === "error") report.errors.push(event.message); });
      const evaluate = expression => win.webContents.executeJavaScript(expression, true);
      const wait = async expression => {
        for (let i = 0; i < 200; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 30)); }
        throw Error("Timed out: " + expression);
      };
      const pause = () => new Promise(r => setTimeout(r, 250));
      const check = (name, result) => { if (result !== true) throw Error(name + ": " + JSON.stringify(result)); report.checks.push(name); console.log("PASS " + name); };
      const shot = async name => { await pause(); const file = join(config.output, name + ".png"); await writeFile(file, (await win.webContents.capturePage()).toPNG()); report.screenshots.push(file); };
      const geometry = async label => {
        check(label + ": no horizontal document overflow", await evaluate("document.documentElement.scrollWidth<=innerWidth+1"));
        check(label + ": composer and send stay inside viewport", await evaluate("(()=>{const c=document.querySelector('.chat-composer'),b=document.querySelector('.chat-send-button');return [c,b].every(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1})})()"));
      };
      await win.loadURL("pi-glass://app/index.html");
      await wait("document.querySelector('.chat-composer')&&document.querySelectorAll('.sidebar-session-row').length===3");
      check("Original toolbar actions and footer remain", await evaluate("['完整历史','生成标题','系统','工具','模型','技能','设置'].every(t=>document.body.innerText.includes(t))"));
      await wait("[...document.querySelectorAll('.brand-icon')].every(e=>e.complete&&e.naturalWidth>0)");
      check("New brand icons decode in sidebar and welcome", await evaluate("document.querySelectorAll('.brand-icon').length===2"));
      await evaluate("document.querySelector('[data-resize-handle=sidebar]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
      await pause();
      check("Keyboard sidebar resizing remains available", await evaluate("document.querySelector('.sidebar-container').getBoundingClientRect().width>260"));
      await evaluate("document.querySelector('[data-resize-handle=sidebar]').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))");
      await pause();
      check("Minimum sidebar keeps header controls inside", await evaluate("(()=>{const h=document.querySelector('.session-sidebar-header').getBoundingClientRect();return [...document.querySelectorAll('.session-sidebar-header > div:first-child button')].every(e=>{const r=e.getBoundingClientRect();return r.left>=h.left&&r.right<=h.right})||[...document.querySelectorAll('.session-sidebar-header > div:first-child button')].map(e=>({text:e.textContent,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,header:h.right}))})()"));
      await shot("1240x820-sidebar-minimum-light");
      await evaluate("document.querySelector('[data-resize-handle=sidebar]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
      await evaluate("document.querySelector('.app-toolbar button[aria-controls=file-panel]').click()");
      await pause();
      check("Right file panel still opens", await evaluate("document.querySelector('.right-panel-container').classList.contains('right-panel-open')"));
      await shot("1240x820-file-panel-light");
      await evaluate("document.querySelector('.app-toolbar button[aria-controls=file-panel]').click()");
      await pause();
      await evaluate("document.querySelector('.app-toolbar button[aria-label=隐藏侧边栏]').click()");
      await pause();
      check("Sidebar collapse remains available", await evaluate("document.querySelector('.sidebar-container').classList.contains('sidebar-closed')"));
      await evaluate("document.querySelector('.app-toolbar button[aria-label=显示侧边栏]').click()");
      await pause();
      await geometry("1240x820 welcome");
      await shot("1240x820-welcome-light");
      await evaluate("(()=>{const e=document.querySelector('.chat-input-textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'检查界面升级');e.dispatchEvent(new Event('input',{bubbles:true}));e.focus()})()");
      await wait("!document.querySelector('.chat-send-button').disabled");
      await pause();
      check("Typing enables send and focus ring", await evaluate("(()=>{const c=document.querySelector('.chat-composer');return getComputedStyle(c).borderColor==='rgb(37, 99, 235)'||{border:getComputedStyle(c).borderColor,focused:document.activeElement?.className}})()"));
      await shot("1240x820-composer-focus-light");
      await evaluate("document.querySelector('.sidebar-session-row').click()");
      await wait("[...document.querySelectorAll('.markdown-body')].some(e=>e.innerText.includes('界面升级'))");
      await geometry("1240x820 conversation");
      await shot("1240x820-conversation-light");
      check("Current session is visibly selected", await evaluate("Boolean(document.querySelector('.sidebar-session-row[data-selected]'))"));
      await evaluate("document.querySelector('.sidebar-footer button:last-child').click()");
      await wait("document.querySelectorAll('.general-settings-fields [role=switch]:not(:disabled)').length>=3");
      await shot("1240x820-settings-light");
      check("Settings keep all eight top categories", await evaluate("document.querySelectorAll('.settings-section-tabs [role=tab]').length===8"));
      check("Settings remain inside viewport", await evaluate("(()=>{const r=document.querySelector('.settings-dialog-surface').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()"));
      await evaluate("document.querySelector('.settings-dialog-close').click()");
      await wait("!document.querySelector('.settings-dialog-surface')");
      await evaluate("localStorage.setItem('pi-theme','dark');window.dispatchEvent(new Event('pi-backup-restored'))");
      await wait("document.documentElement.dataset.theme==='dark'");
      await shot("1240x820-conversation-dark");
      check("Dark palette is preserved", await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()==='#1a1a1a'"));
      for (const theme of ["mist", "rose", "pine", "light"]) {
        await evaluate(`localStorage.setItem('pi-theme','${theme}');window.dispatchEvent(new Event('pi-backup-restored'))`);
        await wait(`document.documentElement.dataset.theme==='${theme}'`);
        check(theme + ": readable canvas and opaque theme-specific toolbar", await evaluate("(()=>{const s=getComputedStyle(document.documentElement);return s.getPropertyValue('--text').trim()!==s.getPropertyValue('--bg').trim()&&getComputedStyle(document.querySelector('.app-toolbar')).backgroundImage" + (theme === "light" ? "!=='none'" : "==='none'") + "})()"));
      }
      win.setContentSize(720, 480);
      await wait("innerWidth===720&&innerHeight===480");
      await pause();
      await geometry("720x480 conversation");
      await shot("720x480-conversation-light");
      await evaluate("document.querySelector('.sidebar-footer button:last-child').click()");
      await wait("Boolean(document.querySelector('.settings-dialog-surface'))");
      await shot("720x480-settings-light");
      check("Minimum desktop settings footer stays visible", await evaluate("(()=>{const r=document.querySelector('.general-settings-page .config-footer').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"));
      check("No unexpected API calls", await evaluate("glassFixture.forbidden.length===0||glassFixture.forbidden"));
      check("No external network", report.blocked.length === 0 || report.blocked);
      check("No renderer errors", report.errors.length === 0 || report.errors);
      report.passed = true;
    } catch (error) { report.error = String(error.stack ?? error); console.error(report.error); if (win && !win.isDestroyed()) { report.state = await win.webContents.executeJavaScript("({text:document.body.innerText,requests:window.glassFixture?.requests,forbidden:window.glassFixture?.forbidden})"); await writeFile(join(config.output, "failure.png"), (await win.webContents.capturePage()).toPNG()); } }
    finally { await writeFile(join(config.output, "report.json"), JSON.stringify(report, null, 2)); app.exit(report.passed ? 0 : 1); }
  }
  await writeFile(join(temporary, "runner.cjs"), `(${run.toString()})(${JSON.stringify({ root, temporary, output })});`);
  const require = createRequire(import.meta.url);
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const code = await new Promise((resolve, reject) => {
    const child = spawn(require("electron"), [join(temporary, "runner.cjs")], { env, stdio: "inherit" });
    const timer = setTimeout(() => { child.kill(); reject(Error("Glass UI acceptance timed out")); }, 90000);
    child.on("error", reject); child.on("exit", code => { clearTimeout(timer); resolve(code); });
  });
  assert.equal(code, 0, "Glass UI acceptance");
} finally { await rm(temporary, { recursive: true, force: true }); }

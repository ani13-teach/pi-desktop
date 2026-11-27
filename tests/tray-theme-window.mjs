import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "pi-tray-theme-"));
const output = join(root, ".tmp-shot/tray-theme");
await mkdir(output, { recursive: true });
const source = await readFile(join(root, "desktop/main.ts"), "utf8");
const { code } = await transform(source.slice(source.indexOf("const trayThemeChannel ="), source.indexOf("type TraySnapshot =")) + "\nglobalThis.resolvedTrayTheme = resolvedTrayTheme;", { loader: "ts" });

async function run(config) {
  const assert = require("node:assert/strict");
  const { app, BrowserWindow, ipcMain, nativeTheme, protocol } = require("electron");
  const { readFile, writeFile } = require("node:fs/promises");
  const { join, extname, resolve, sep } = require("node:path");
  const report = { checks: [], errors: [], screenshots: [] };
  const themes = ["light", "dark", "mist", "rose", "pine", "auto"];
  app.setPath("userData", join(config.temporary, "userData"));
  app.commandLine.appendSwitch("force-device-scale-factor", "1");
  app.disableHardwareAcceleration();
  protocol.registerSchemesAsPrivileged([{ scheme: "pi-tray-test", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
  let main, tray;
  const pause = () => new Promise(resolve => setTimeout(resolve, 180));
  const wait = async check => {
    for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 30)); }
    throw Error("Timed out: " + check);
  };
  const check = (name, result) => { assert.equal(result, true, name); report.checks.push(name); };
  try {
    await app.whenReady();
    nativeTheme.themeSource = "light";
    protocol.handle("pi-tray-test", async request => {
      const pathname = new URL(request.url).pathname;
      if (pathname === "/index.html") return new Response('<!doctype html><html data-theme="light"><head><link rel="stylesheet" href="theme.css"></head><body>Theme fixture</body></html>', { headers: { "Content-Type": "text/html" } });
      const base = join(config.root, "dist/renderer");
      const path = resolve(base, "." + pathname);
      if (!path.startsWith(base + sep)) return new Response("Forbidden", { status: 403 });
      const mime = { ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" }[extname(path)];
      return new Response(await readFile(path), { headers: { "Content-Type": mime ?? "text/plain" } });
    });
    const context = { ipcMain, nativeTheme, quitting: false, mainWindow: null, trayWindow: null,
      APP_ORIGIN: "pi-tray-test://app", isThemePreference: value => themes.includes(value),
      isSameOrigin: (url, origin) => { const a = new URL(url), b = new URL(origin); return a.protocol === b.protocol && a.host === b.host; },
    };
    const resolveTheme = new Function("host", "with (host) { " + config.code + "; return resolvedTrayTheme; }")(context);
    main = new BrowserWindow({ show: false, webPreferences: { preload: join(config.root, "dist/main/preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false } });
    context.mainWindow = main;
    await main.loadURL("pi-tray-test://app/index.html");
    tray = new BrowserWindow({ width: 300, height: 156, frame: false, show: true, resizable: false, webPreferences: {
      preload: join(config.root, "dist/main/tray-preload.cjs"), additionalArguments: ["--pi-tray-theme=light"],
      partition: "pi-desktop-tray-theme-test", sandbox: true, contextIsolation: true, nodeIntegration: false,
    } });
    context.trayWindow = tray;
    tray.webContents.on("console-message", event => { if (event.level === "error") report.errors.push(event.message); });
    tray.webContents.on("preload-error", (_event, _path, error) => { report.errors.push(String(error)); });
    await tray.loadFile(join(config.root, "dist/renderer/tray.html"));
    const evaluate = expression => tray.webContents.executeJavaScript(expression, true);
    const shot = async name => {
      await pause();
      const file = join(config.output, name + ".png");
      await writeFile(file, (await tray.webContents.capturePage()).toPNG());
      report.screenshots.push(file);
    };
    await wait(() => evaluate("document.querySelector('.brand img').complete && document.querySelector('.brand img').naturalWidth > 0"));
    check("Tray keeps backend bridge and Node unavailable", await evaluate("typeof window.piDesktop === 'undefined' && typeof require === 'undefined'"));
    for (const theme of themes.filter(value => value !== "auto")) {
      await main.webContents.executeJavaScript(`localStorage.setItem('pi-theme', '${theme}');document.documentElement.dataset.theme='${theme}'`);
      await wait(() => evaluate(`document.documentElement.dataset.theme==='${theme}'`));
      const expected = await main.webContents.executeJavaScript("({bg:getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),text:getComputedStyle(document.documentElement).getPropertyValue('--text').trim(),accent:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()})");
      const actual = await evaluate("({bg:getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),text:getComputedStyle(document.documentElement).getPropertyValue('--text').trim(),accent:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()})");
      assert.deepEqual(actual, expected);
      check(theme + ": palette matches main renderer", true);
      check(theme + ": text and buttons stay inside popup", await evaluate("document.documentElement.scrollWidth===innerWidth&&document.documentElement.scrollHeight===innerHeight&&[...document.querySelectorAll('h1,p,button')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&e.scrollWidth<=e.clientWidth})"));
      await shot("300x156-" + theme);
    }
    await main.webContents.executeJavaScript("localStorage.setItem('pi-theme','auto');document.documentElement.dataset.theme='light'");
    await wait(() => resolveTheme() === "light");
    main.destroy(); context.mainWindow = null;
    nativeTheme.themeSource = "dark";
    await wait(() => evaluate("document.documentElement.dataset.theme==='dark'"));
    check("System dark theme updates after main renderer sleeps", true);
    nativeTheme.themeSource = "light";
    await wait(() => evaluate("document.documentElement.dataset.theme==='light'"));
    check("System light theme updates after main renderer sleeps", true);
    await evaluate("document.getElementById('open-main').focus()");
    check("Keyboard focus uses the current accent", await evaluate("getComputedStyle(document.getElementById('open-main')).outlineWidth==='2px'"));
    await shot("300x156-light-focus");
    const actions = [];
    ipcMain.on("pi-desktop:tray-action", (event, action) => { if (event.sender === tray.webContents) actions.push(action); });
    for (const id of ["open-main", "quit-app"]) {
      await evaluate(`document.getElementById('${id}').click()`);
    }
    await wait(() => actions.length === 2);
    assert.deepEqual(actions, ["open", "quit"]);
    check("Both buttons deliver their original actions", true);
    check("No renderer or preload errors", report.errors.length === 0);
    report.passed = true;
  } catch (error) {
    report.error = String(error.stack ?? error);
    console.error(report.error);
    if (tray && !tray.isDestroyed()) await writeFile(join(config.output, "failure.png"), (await tray.webContents.capturePage()).toPNG());
  } finally {
    await writeFile(join(config.output, "report.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    app.exit(report.passed ? 0 : 1);
  }
}
try {
  await writeFile(join(temporary, "runner.cjs"), `(${run.toString()})(${JSON.stringify({ root, temporary, output, code })});`);
  const require = createRequire(import.meta.url);
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const result = await new Promise((resolve, reject) => {
    const child = spawn(require("electron"), [join(temporary, "runner.cjs")], { env, stdio: "inherit" });
    const timer = setTimeout(() => { child.kill(); reject(Error("Tray UI test timed out")); }, 45000);
    child.on("error", reject);
    child.on("exit", code => { clearTimeout(timer); resolve(code); });
  });
  assert.equal(result, 0, "Tray theme window acceptance");
} finally { await rm(temporary, { recursive: true, force: true }); }

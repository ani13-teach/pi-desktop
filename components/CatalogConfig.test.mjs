import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createJiti } from "jiti";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { PackageDetail, StandaloneExtensionDetail, pluginSourceKind, filterPluginPackages } = await jiti.import("./PluginsConfig.tsx");
const { I18nProvider } = jiti("@/hooks/useI18n");
const render = (element) => renderToStaticMarkup(createElement(I18nProvider, null, element));
const pkg = (overrides = {}) => ({ source: "npm:@fixture/plugin", scope: "global", packageName: "@fixture/plugin", canCheckForUpdates: true, filtered: false, disabled: false, installedPath: "/fixture/plugin", version: "1.0.0", counts: { extensions: 1, skills: 0, prompts: 0, themes: 0 }, resources: [{ kind: "extension", name: "fixture-extension", path: "/fixture/plugin/extension.js", relativePath: "extension.js" }], status: "loaded", ...overrides });

test("plugin filtering and source badges use actual API fields", () => {
  const list = [pkg(), pkg({ source: "git:fixture/repo", packageName: "other", installedPath: "/other/location" })];
  assert.strictEqual(filterPluginPackages(list, " "), list);
  assert.deepEqual(filterPluginPackages(list, " REPO "), [list[1]]);
  assert.deepEqual(filterPluginPackages(list, "LOCATION"), [list[1]]);
  assert.equal(pluginSourceKind("npm:@fixture/plugin"), "npm");
  assert.equal(pluginSourceKind("git:fixture/repo"), "git");
  assert.equal(pluginSourceKind("https://example.test/fixture/repo.git"), "git");
  assert.equal(pluginSourceKind("ssh://example.test/fixture/repo.git"), "git");
  assert.equal(pluginSourceKind("git@example.test:fixture/repo.git"), "git");
  assert.equal(pluginSourceKind("C:/fixture/local-plugin"), "path");
});

test("package detail has real controls, information sections, copyable resources and no fake save", () => {
  const props = { pkg: pkg(), cwd: "/fixture/project", busyKey: null, sessionId: null, checkingUpdate: false, onAction() {}, onCheckUpdate() {}, onReloadSession() {} };
  const html = render(createElement(PackageDetail, props));
  for (const label of ["@fixture/plugin", "Basic information", "Installed path", "Resolved Resources", "fixture-extension", "extension.js"]) assert.ok(html.includes(label), label);
  assert.match(html, /role="switch" aria-checked="true"/);
  assert.match(html, /title="Open a session to reload" disabled=""|disabled="" title="Open a session to reload"/);
  assert.match(html, /title="\/fixture\/plugin\/extension\.js"/);
  assert.doesNotMatch(html, />Save<|Use cases|Description/);
  const busy = render(createElement(PackageDetail, { ...props, busyKey: "reload", sessionId: "fixture", pkg: pkg({ disabled: true, status: "disabled" }) }));
  assert.match(busy, /role="switch" aria-checked="false" aria-busy="true"/);
  assert.equal((busy.match(/disabled=""/g) ?? []).length, 4);
});

test("standalone extensions do not invent package actions or an enable endpoint", () => {
  const html = render(createElement(StandaloneExtensionDetail, { extension: { kind: "extension", name: "standalone", path: "/fixture/extension.ts", relativePath: "extension.ts", scope: "project", enabled: false } }));
  assert.match(html, /standalone/);
  assert.match(html, /Disabled/);
  assert.match(html, /title="\/fixture\/extension\.ts"/);
  assert.doesNotMatch(html, /role="switch"|>Remove<|>Update<|>Save</);
});

function syntheticRenderer() {
  const longPath = `C:/fixture-only/${"long-directory/".repeat(12)}`;
  const skill = { name: "Fixture skill", description: "Actual fixture description.\nSecond line.", filePath: `${longPath}SKILL.md`, baseDir: longPath, disableModelInvocation: false, sourceInfo: { source: "user", scope: "user" } };
  const plugin = { source: "npm:@fixture/plugin", scope: "global", packageName: "@fixture/plugin", canCheckForUpdates: true, filtered: false, disabled: false, installedPath: longPath, version: "1.0.0", counts: { extensions: 18, skills: 0, prompts: 0, themes: 0 }, resources: Array.from({ length: 18 }, (_, index) => ({ kind: "extension", name: `extension-${index}`, path: `${longPath}extension-${index}.ts`, relativePath: `extension-${index}.ts` })), status: "loaded" };
  const state = { skill, plugin, calls: [], copied: [], trusted: true, confirmRemoval: false, failure: false };
  window.__fixture = state;
  localStorage.clear();
  localStorage.setItem("pi-locale", "en");
  Object.defineProperty(navigator, "clipboard", { value: { async writeText(value) { state.copied.push(value); } }, configurable: true });
  window.confirm = () => state.confirmRemoval;
  const plugins = () => ({ packages: [state.plugin], standaloneExtensions: [], totals: state.plugin.counts, diagnostics: [], projectResourcesLoaded: state.trusted });
  window.fetch = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    const method = options.method ?? "GET";
    state.calls.push({ url, method, body });
    const response = (data, ok = true) => ({ ok, status: ok ? 200 : 400, async json() { return data; } });
    if (state.failure && method !== "GET") return response({ error: "Fixture action failed" }, false);
    if (url.startsWith("/api/skills?") && method === "GET") return response({ skills: [state.skill], diagnostics: [], projectResourcesLoaded: state.trusted });
    if (url === "/api/skills" && method === "PATCH") { state.skill.disableModelInvocation = body.disableModelInvocation; return response({ success: true }); }
    if (url === "/api/skills/search") return response({ results: [{ package: "fixture/repository@skill", installs: "42", url: "" }] });
    if (url === "/api/skills/install") return response({ success: true });
    if (url === "/api/skills/check") return response({ updates: [] });
    if (url.startsWith("/api/plugins?") && method === "GET") return response(plugins());
    if (url === "/api/plugins/check") return response({ updates: [{ source: state.plugin.source, scope: state.plugin.scope, displayName: state.plugin.packageName, type: "npm", state: "update-available" }] });
    if (url === "/api/plugins" && method === "POST") {
      if (body.action === "install") state.plugin.source = body.source;
      if (body.action === "disable" || body.action === "enable") { state.plugin.disabled = body.action === "disable"; state.plugin.status = state.plugin.disabled ? "disabled" : "loaded"; }
      if (body.action === "remove") return response({ ...plugins(), packages: [] });
      return response(plugins());
    }
    if (url === "/api/agent/fixture-session") return response({ success: true });
    throw new Error(`Unexpected fixture request: ${method} ${url}`);
  };
  window.XMLHttpRequest = class { constructor() { throw new Error("XHR disabled in fixture"); } };
  window.WebSocket = class { constructor() { throw new Error("WebSocket disabled in fixture"); } };
  window.EventSource = class { constructor() { throw new Error("EventSource disabled in fixture"); } };
}

async function electronChecks(config) {
  const { app, BrowserWindow, session } = require("electron");
  const fs = require("node:fs/promises");
  const path = require("node:path");
  app.setPath("userData", path.join(config.temporary, "user-data"));
  app.commandLine.appendSwitch("disable-gpu");
  let win;
  const checks = [];
  const errors = [];
  const evaluate = (code) => win.webContents.executeJavaScript(code, true);
  const pause = () => new Promise((resolve) => setTimeout(resolve, 40));
  const wait = async (code) => { for (let count = 0; count < 100; count++) { if (await evaluate(code)) return; await pause(); } throw new Error(`Timeout: ${code}`); };
  const check = async (label, code) => { const value = await evaluate(code); if (value !== true) throw new Error(`${label}: ${JSON.stringify(value)}`); checks.push(label); };
  const act = async (code) => { await evaluate(code); await pause(); };
  const click = async (label) => act(`(() => { const button = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === ${JSON.stringify(label)}); if (!button) throw new Error('Button not found: '+${JSON.stringify(label)}); button.click(); })()`);
  const input = async (selector, value) => act(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, ${JSON.stringify(value)}); element.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  const shot = async (name) => { const image = await win.webContents.capturePage(); await fs.writeFile(path.join(config.output, `${name}.png`), image.toPNG()); };
  const geometry = async (label) => check(label, `(() => { const nodes = [document.documentElement, document.querySelector('.catalog-layout'), document.querySelector('.config-detail')]; return nodes.every(node => node.scrollWidth <= node.clientWidth + 2) && document.querySelector('.config-detail').clientHeight > 80; })()`);
  const report = { checks, errors, passed: false };
  try {
    await app.whenReady();
    const isolated = session.fromPartition("catalog-fixture");
    isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    isolated.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith("file:") && !details.url.startsWith("devtools:") }));
    win = new BrowserWindow({ show: true, width: 1000, height: 720, useContentSize: true, webPreferences: { session: isolated, nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    win.webContents.on("console-message", (details) => { if (details.level === "error") errors.push(details.message); });
    await win.loadFile(config.html);
    await wait("document.querySelector('.config-detail-title')?.textContent === 'Fixture skill'");
    await check("wide sidebar, readable body and 38px controls", "getComputedStyle(document.querySelector('.config-sidebar')).width === '240px' && getComputedStyle(document.querySelector('.catalog-description')).fontSize === '14px' && document.querySelector('.catalog-input').getBoundingClientRect().height === 38");
    await check("actual skill description and independent detail scroller", "document.querySelector('.catalog-description').textContent === window.__fixture.skill.description && getComputedStyle(document.querySelector('.config-detail')).overflowY === 'auto'");
    await geometry("skills wide layout has no horizontal overflow");
    await shot("skills-wide");
    await input('.catalog-sidebar-search input', 'missing');
    await wait("document.querySelector('.config-sidebar-message')?.textContent.trim() === 'No results'");
    await check("list search does not discard selected details", "document.querySelector('.config-detail-title').textContent === 'Fixture skill'");
    await input('.catalog-sidebar-search input', 'fixture');
    await wait("document.querySelectorAll('.config-sidebar-item').length === 1");
    await act("document.querySelector('.catalog-copy').click()");
    await check("copy uses full path, not shortened display", "window.__fixture.copied[0] === window.__fixture.skill.filePath && document.querySelector('.catalog-path code').title === window.__fixture.skill.filePath");
    await act("document.querySelector('[role=switch]').click()");
    await wait("document.querySelector('[role=switch]').getAttribute('aria-checked') === 'false'");
    await check("skill toggle remains immediate and sends actual path", "window.__fixture.calls.some(call => call.method === 'PATCH' && call.body.filePath === window.__fixture.skill.filePath && call.body.disableModelInvocation === true) && document.querySelector('.catalog-state').textContent.includes('still manually invocable')");
    await act("window.__fixture.failure = true; document.querySelector('[role=switch]').click()");
    await wait("document.querySelector('.config-footer [role=alert]')?.textContent === 'Fixture action failed'");
    await check("failed toggle preserves actual skill state", "document.querySelector('[role=switch]').getAttribute('aria-checked') === 'false'");
    await act("window.__fixture.failure = false");
    win.setContentSize(420, 720); await pause();
    await geometry("skills narrow layout has no horizontal overflow");
    await check("narrow catalog stacks independent list and detail", "getComputedStyle(document.querySelector('.config-split-view')).flexDirection === 'column' && document.querySelector('.config-sidebar').getBoundingClientRect().bottom <= document.querySelector('.config-detail').getBoundingClientRect().top + 1");
    await shot("skills-narrow");
    await act("window.__fixture.trusted = false; window.showCatalog('skills')");
    await wait("document.querySelector('.config-trust-notice') !== null");
    await click("Add skill");
    await check("untrusted project skill installs remain disabled", "[...document.querySelectorAll('.catalog-segmented button')].find(button => button.textContent === 'project').disabled");
    await input('.catalog-search-row input', 'testing'); await click('Search');
    await wait("document.querySelector('.catalog-result') !== null");
    await click('Install');
    await wait("[...document.querySelectorAll('.catalog-result button')].some(button => button.textContent === 'Installed')");
    await check("skill installation keeps package and global scope", "window.__fixture.calls.some(call => call.url === '/api/skills/install' && call.body.package === 'fixture/repository@skill' && call.body.scope === 'global' && call.body.cwd === 'C:/fixture/project')");

    win.setContentSize(1000, 720); await pause();
    await act("window.__fixture.trusted = true; window.showCatalog('plugins')");
    await wait("document.querySelector('.config-detail-title')?.textContent === '@fixture/plugin'");
    await geometry("plugins wide layout has no horizontal overflow");
    await check("plugin source grouping and real resource grid", "document.querySelector('.config-sidebar-group-label').textContent.includes('global / npm') && document.querySelectorAll('.catalog-resource').length === 18 && getComputedStyle(document.querySelector('.catalog-resource strong')).fontSize === '14px'");
    await check("details scroll independently and there is no save button", "document.querySelector('.config-detail').scrollHeight > document.querySelector('.config-detail').clientHeight && ![...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Save')");
    await shot("plugins-wide");
    await act("document.querySelector('.catalog-resource-groups').scrollIntoView()");
    await shot("plugins-resources");
    await act("document.querySelector('.config-detail').scrollTop = 0");
    await act("document.querySelector('[role=switch]').click()");
    await wait("document.querySelector('[role=switch]').getAttribute('aria-checked') === 'false'");
    await check("plugin toggle sends source, scope and cwd", "window.__fixture.calls.some(call => call.body?.action === 'disable' && call.body.source === 'npm:@fixture/plugin' && call.body.scope === 'global' && call.body.cwd === 'C:/fixture/project')");
    await click('Check'); await wait("document.querySelector('.catalog-primary-actions button').textContent.trim() === 'Update'");
    await click('Update');
    await wait("document.querySelector('.config-footer [role=status]')?.textContent === 'Package updated.'");
    await check("update routes to existing real action", "window.__fixture.calls.some(call => call.body?.action === 'update' && call.body.source === 'npm:@fixture/plugin' && call.body.scope === 'global')");
    await click('Reload session');
    await wait("document.querySelector('.config-footer [role=status]')?.textContent === 'Session reloaded.'");
    await check("reload uses the real session command endpoint", "window.__fixture.calls.some(call => call.url === '/api/agent/fixture-session' && call.body.type === 'reload')");
    await click('Remove');
    await check("cancelled removal sends no request", "!window.__fixture.calls.some(call => call.body?.action === 'remove')");
    await act("window.__fixture.confirmRemoval = true"); await click('Remove');
    await wait("document.querySelector('.config-detail-title')?.textContent === 'Add plugin'");
    await check("confirmed removal retains source and scope", "window.__fixture.calls.some(call => call.body?.action === 'remove' && call.body.source === 'npm:@fixture/plugin' && call.body.scope === 'global')");
    await input('#plugin-source', '$ pi install npm:@fixture/new-plugin'); await click('Install');
    await wait("document.querySelector('.config-detail-title')?.textContent === '@fixture/plugin'");
    await check("plugin install normalizes pi command and keeps scope", "window.__fixture.calls.some(call => call.body?.action === 'install' && call.body.source === 'npm:@fixture/new-plugin' && call.body.scope === 'global')");
    win.setContentSize(420, 720); await pause();
    await geometry("plugins narrow layout has no horizontal overflow");
    await shot("plugins-narrow");
    win.setContentSize(320, 720); await pause();
    await geometry("plugins minimum-width layout has no horizontal overflow");
    await check("minimum-width footer keeps readable status above real actions", "document.querySelector('.config-footer-status').getBoundingClientRect().width > 200 && document.querySelector('.config-footer-status').getBoundingClientRect().bottom <= document.querySelector('.config-footer-actions').getBoundingClientRect().top && document.querySelector('.config-footer .config-button').getBoundingClientRect().height === 38");
    await shot("plugins-minimum-width");
    await act("document.documentElement.dataset.theme = 'dark'; document.documentElement.classList.add('dark')");
    await geometry("plugins dark narrow layout has no horizontal overflow");
    await shot("plugins-dark-narrow");
    await act("localStorage.setItem('pi-locale', 'zh-CN'); window.showCatalog('skills')");
    await wait("document.querySelector('.config-detail-title')?.textContent === 'Fixture skill' && document.documentElement.lang === 'zh-CN'");
    await geometry("Chinese skills minimum-width layout has no horizontal overflow");
    await shot("skills-chinese-dark-minimum-width");
    await act("localStorage.setItem('pi-locale', 'en'); window.__fixture.trusted = false; window.showCatalog('plugins')");
    await wait("document.querySelector('.config-trust-notice') !== null");
    await click('Add plugin');
    await check("untrusted project plugin installs remain disabled", "[...document.querySelectorAll('.catalog-segmented button')].find(button => button.textContent === 'project').disabled");
    if (errors.length) throw new Error(`Renderer errors: ${errors.join('; ')}`);
    report.passed = true;
  } catch (error) {
    report.failure = error.stack ?? String(error);
    if (win && !win.isDestroyed()) await shot('failure');
  } finally {
    await fs.writeFile(path.join(config.output, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(report.passed ? 0 : 1);
  }
}

test("catalogs render and retain live actions in an isolated Electron fixture", { timeout: 60000 }, async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "pi-catalog-ui-"));
  const output = path.join(root, ".artifacts/catalog-settings");
  await fs.mkdir(output, { recursive: true });
  await Promise.all(['report.json', 'failure.png'].map((name) => fs.rm(path.join(output, name), { force: true })));
  try {
    const entry = path.join(temporary, "renderer.tsx");
    const imports = [`import React from 'react';`, `import {createRoot} from 'react-dom/client';`, `import {SkillsConfig} from ${JSON.stringify(path.join(root, "components/SkillsConfig.tsx"))};`, `import {PluginsConfig} from ${JSON.stringify(path.join(root, "components/PluginsConfig.tsx"))};`, `import {I18nProvider} from ${JSON.stringify(path.join(root, "hooks/useI18n.tsx"))};`];
    await fs.writeFile(entry, `${imports.join('\n')}\n(${syntheticRenderer.toString()})();\nconst root = createRoot(document.getElementById('root')); let revision=0; window.showCatalog = (kind) => root.render(<I18nProvider key={++revision}>{kind === 'skills' ? <SkillsConfig cwd="C:/fixture/project" embedded onClose={()=>{}} /> : <PluginsConfig cwd="C:/fixture/project" sessionId="fixture-session" embedded onClose={()=>{}} />}</I18nProvider>); window.showCatalog('skills');`);
    await build({ absWorkingDir: root, entryPoints: [entry], outfile: path.join(temporary, 'renderer.js'), bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', nodePaths: [path.join(root, 'node_modules')], alias: { '@': root }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent' });
    const assets = path.join(root, 'dist/renderer/assets');
    const css = (await fs.readdir(assets)).filter((name) => name.endsWith('.css')).map((name) => path.join(assets, name));
    css.push(path.join(root, 'app/settings.css'), path.join(root, 'renderer/catalog-settings.css'));
    const html = path.join(temporary, 'index.html');
    await fs.writeFile(html, `<!doctype html><html><head><meta charset="UTF-8">${css.map((file) => `<link rel="stylesheet" href="${pathToFileURL(file).href}">`).join('')}<style>html,body,#root{width:100%;height:100%;margin:0}body{background:var(--bg);color:var(--text);font-family:Arial,sans-serif}#root{box-sizing:border-box;padding:16px}</style></head><body><div id="root"></div><script src="renderer.js"></script></body></html>`);
    const main = path.join(temporary, 'main.cjs');
    await fs.writeFile(main, `(${electronChecks.toString()})(${JSON.stringify({ temporary, output, html })});`);
    const binary = createRequire(import.meta.url)('electron');
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(binary, [main], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => child.kill(), 50000);
    const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
    clearTimeout(timer);
    assert.equal(code, 0, stdout + '\n' + stderr);
    const report = JSON.parse(await fs.readFile(path.join(output, 'report.json'), 'utf8'));
    assert.equal(report.passed, true);
    assert.ok(report.checks.length >= 20);
    console.log(`Catalog Electron: ${report.checks.length} checks passed; screenshots: ${output}`);
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
});

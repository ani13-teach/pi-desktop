/**
 * Isolated UI checks + screenshots, no real config, model calls or session.
 * Run: node tests/automode-ui-window.mjs (uses existing renderer CSS only)
 */
import { build } from "esbuild";
import { mkdtemp, readFile, readdir, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = await mkdtemp(join(tmpdir(), "pi-automode-ui-"));
const artifacts = join(root, ".artifacts", "automode-ui");
await mkdir(artifacts, { recursive: true });
const cssFiles = (await readdir(join(root, "dist/renderer/assets"))).filter(name => /^index-.*\.css$/.test(name));
if (cssFiles.length !== 1) throw new Error("Run npm run build:ui first");
await build({
  entryPoints: [join(root, "tests/fixtures/automode-ui.tsx")], outfile: join(dir, "fixture.js"),
  bundle: true, platform: "browser", format: "iife", jsx: "automatic",
  alias: { "@": root }, define: { "process.env.NODE_ENV": '"production"' },
});
await writeFile(join(dir, "index.html"), `<!doctype html><html><head><meta charset="UTF-8">
<link rel="stylesheet" href="${pathToFileURL(join(root, "dist/renderer/assets", cssFiles[0])).href}">
<style>body{margin:0;background:var(--bg);font-family:Arial,"Microsoft YaHei",sans-serif}#root{height:100vh}</style>
</head><body><div id="root"></div><script src="./fixture.js"></script></body></html>`);

const checks = async function () {
  let assertions = 0;
  const assert = (value, message) => { assertions++; if (!value) throw new Error(message); };
  const wait = async (fn) => {
    for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 20)); }
    throw new Error("Timed out waiting for UI");
  };
  const settle = () => new Promise(r => setTimeout(r, 50));
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const button = text => {
    const found = all("button").find(el => el.textContent.trim() === text);
    assert(found, "Missing button: " + text + "; found: " + all("button").map(el => el.textContent.trim()).join(" | "));
    return found;
  }
  const rows = () => all(".automode-model-row");
  const testButton = row => [...row.querySelectorAll('button')].find(el => el.textContent.trim() === '试一下');
  const picker = row => row.querySelector('.model-selector button');
  const chooseSpecial = async row => {
    picker(row).click();
    await wait(() => $('[role="listbox"]'));
    const option = all('[role="option"]').find(el => el.textContent.includes('[特价]'));
    assert(option, 'Model picker options accessible');
    option.click();
    await settle();
  };
  const advance = () => $(".automode-advanced");
  const setInput = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const fixture = window.fixture;
  await wait(() => rows().length === 5 && document.documentElement.lang === "zh-CN");
  assert(!advance().open, "Advanced settings should start collapsed");
  assert(!$(".automode-help").open, "Model help should start collapsed");
  assert(!/首选|备用|主要模型/.test(document.body.textContent), 'No visible primary/fallback terminology');
  assert($('.automode-header [role="switch"]') && $('.automode-header svg'), 'Header has enabled switch and shield');
  assert(button("保存").disabled, "Clean draft must not be saved");
  button("＋添加模型").click();
  await wait(() => rows().length === 6);
  assert(picker(rows()[5]).textContent.includes("选择模型"), "Empty row picker");
  rows()[5].querySelector('[aria-label="删掉"]').click();
  await wait(() => rows().length === 5);
  assert(button("保存").disabled, "Add then remove restores clean draft");
  rows()[0].querySelector('[aria-label="下移"]').click();
  await settle();
  assert(rows()[0].textContent.includes("[0.2]"), "Reordering crosses first row");
  assert(rows()[1].textContent.includes("[0.12]"), "Former first row moves down");
  assert(rows()[0].querySelector('[aria-label="上移"]').disabled, 'First row cannot move above list');
  assert(rows().at(-1).querySelector('[aria-label="下移"]').disabled, 'Last row cannot move below list');
  button("放弃这次修改").click();
  await settle();
  assert(rows()[0].textContent.includes("[0.12]"), "Discard restores order");
  rows()[0].querySelector('[aria-label="删掉"]').click();
  await settle();
  assert(rows().length === 4 && rows()[0].textContent.includes('[0.2]'), 'Deleting first row promotes next model');
  button('放弃这次修改').click();
  await settle();
  await chooseSpecial(rows()[0]);
  assert(rows()[0].textContent.includes("[特价]"), "Picking model updates field");
  button("放弃这次修改").click();
  await settle();
  testButton(rows()[0]).click();
  await wait(() => $(".automode-result"));
  assert($(".automode-result").textContent.includes("125"), "Model test success feedback");
  fixture.testFail = true;
  testButton(rows()[0]).click();
  await wait(() => $(".automode-result.is-error"));
  assert($(".automode-result").textContent.includes("模拟连接失败"), "Model test error feedback");
  fixture.testFail = false;
  fixture.deferTest = true;
  testButton(rows()[0]).click();
  await wait(() => fixture.finishTest);
  rows()[0].querySelector('[aria-label="下移"]').click();
  await settle();
  fixture.finishTest();
  await wait(() => all('.automode-model')[1].querySelector('.automode-result')?.textContent.includes('321'));
  assert(!all('.automode-model')[0].querySelector('.automode-result'), 'Async result follows moved model, not index');
  testButton(rows()[1]).click();
  await settle();
  const finishEditedTest = fixture.finishTest;
  await chooseSpecial(rows()[1]);
  finishEditedTest();
  await settle();
  assert(!$('.automode-result'), 'Editing a model invalidates its in-flight result');
  testButton(rows()[0]).click();
  await settle();
  const finishDeletedTest = fixture.finishTest;
  rows()[0].querySelector('[aria-label="删掉"]').click();
  await settle();
  finishDeletedTest();
  await settle();
  assert(!$('.automode-result'), 'Deleting a model drops its in-flight result');
  button('放弃这次修改').click();
  await settle();
  fixture.deferTest = false;
  $('[role="switch"][aria-label="启用自动模式"]').click();
  await settle();
  button("保存").click();
  await wait(() => fixture.requests.some(r => r.method === "PUT"));
  await wait(() => all("button").find(el => el.textContent.trim() === "保存")?.disabled);
  const save = fixture.requests.find(r => r.method === "PUT").body;
  assert(save.scope === "global" && JSON.stringify(save.patch) === '{"enabled":false}', "Only edited value saved to selected scope");
  button("重新加载会话").click();
  await wait(() => fixture.reloads === 1);
  advance().querySelector("summary").click();
  await settle();
  assert(advance().open, "Advanced controls expand");
  const number = $('input[type="number"]');
  setInput(number, "-1");
  await settle();
  advance().querySelector("summary").click();
  await settle();
  assert(!advance().open, "Advanced controls collapse without losing draft");
  const writes = fixture.requests.filter(r => r.method === "PUT").length;
  button("保存").click();
  await settle();
  assert(advance().open && $('[role="alert"]'), "Invalid hidden setting expands and shows error");
  assert(fixture.requests.filter(r => r.method === "PUT").length === writes, "Invalid draft is not saved");
  button("放弃这次修改").click();
  await settle();
  assert(!$('[role="alert"]') && button("保存").disabled, "Discard clears invalid draft");
  $('[role="switch"][aria-label="记日志"]').click();
  await settle();
  assert($('[role="switch"][aria-label="连收发的原文一起记"]').disabled, "Log IO depends on log switch");
  button("放弃这次修改").click();
  await settle();
  $(".automode-content").scrollTop = 10000;
  await settle();
  assert($(".automode-footer").getBoundingClientRect().bottom <= innerHeight + 1, "Footer stays visible while scrolling");
  const scope = $(".automode-scope select");
  scope.value = "project";
  scope.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
  $('[role="switch"][aria-label="启用自动模式"]').click();
  await settle();
  button("保存").click();
  await wait(() => fixture.requests.filter(r => r.method === "PUT").length === writes + 1);
  assert(fixture.requests.filter(r => r.method === "PUT").at(-1).body.scope === "project", "Project scope preserved");

  fixture.mount();
  await wait(() => rows().length === 5 && rows()[0].textContent.includes('[0.12]') && all('button').find(el => el.textContent.trim() === '保存')?.disabled);
  rows()[1].querySelector('[aria-label="上移"]').click();
  await settle();
  button('保存').click();
  await wait(() => all('button').find(el => el.textContent.trim() === '保存')?.disabled);
  const ordered = fixture.requests.filter(r => r.method === 'PUT').at(-1).body.patch;
  assert(ordered.classifierModel === 'KBQ/glm-backup', 'Moved model saved in first API field');
  assert(JSON.stringify(ordered.classifierFallbackModels) === JSON.stringify(['KBQ/glm-primary', 'KBQ/glm-special', 'KBQ/deepseek', '蓝色鲸鱼/deepseek']), 'Remaining order saved in compatible API array');
  picker(rows()[0]).click();
  await wait(() => $('[role="listbox"]'));
  all('[role="option"]').find(el => el.textContent.trim() === '选择模型').click();
  await settle();
  button('保存').click();
  await wait(() => all('button').find(el => el.textContent.trim() === '保存')?.disabled);
  const promoted = fixture.requests.filter(r => r.method === 'PUT').at(-1).body.patch;
  assert(promoted.classifierModel === 'KBQ/glm-primary' && promoted.classifierFallbackModels.length === 3, 'Saving blank first row promotes first valid model');

  fixture.deferTest = true;
  testButton(rows()[0]).click();
  await wait(() => fixture.finishTest);
  const finishOldScope = fixture.finishTest;
  const currentScope = $('.automode-scope select');
  currentScope.value = 'project';
  currentScope.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  finishOldScope();
  await settle();
  assert(!$('.automode-result'), 'Previous scope test cannot attach to new rows');
  fixture.deferTest = false;

  fixture.mount({ trusted: false, modelsEmpty: true });
  await wait(() => rows()[0]?.querySelector('input'));
  assert($(".automode-scope option[value=project]").disabled, "Untrusted project cannot be selected");
  setInput(rows()[0].querySelector('input'), "mock/custom");
  await settle();
  assert(!button("保存").disabled, "Text fallback editable when model list unavailable");
  const status = () => $('.automode-header [role="status"]')?.textContent;
  const ready = () => rows().length === 5 && !$('.automode-form').disabled;
  fixture.mount({ plugin: { installed: false, enabled: false, active: null, paths: [], error: null } });
  await wait(() => ready() && status() === '当前缺失pi-automode插件，请安装后再使用');
  assert(testButton(rows()[0]).disabled && button('重新加载会话').disabled, 'Missing plugin disables only runtime actions');
  button('＋添加模型').click();
  await wait(() => rows().length === 6);
  assert(!button('保存').disabled, 'Missing plugin does not block editing settings');
  fixture.mount({ plugin: { installed: null, enabled: false, paths: [], error: '模拟插件发现失败' } });
  await wait(() => ready() && status()?.includes('模拟插件发现失败'));
  assert(testButton(rows()[0]).disabled, 'Discovery failure is not reported as missing');
  const failedRuntime = { extensionRuntime: { loaded: [], errors: [{ path: 'C:/mock-automode/extensions/auto-mode.ts', error: '模拟插件工厂失败' }] } };
  fixture.mount({ runtime: failedRuntime });
  await wait(() => ready() && status()?.includes('模拟插件工厂失败'));
  assert(testButton(rows()[0]).disabled, 'Actual extension error disables model probes');
  assert(!button('重新加载会话').disabled, 'Load failure can be retried with reload');
  fixture.mount({ runtimeError: '模拟会话读取失败' });
  await wait(() => ready() && status()?.includes('模拟会话读取失败'));
  fixture.mount({ runtimeError: 'Session is dormant' });
  await wait(() => ready() && status()?.includes('插件加载失败'));
  assert(testButton(rows()[0]).disabled, 'Only the structured dormancy code is treated as an inactive session');
  fixture.mount({ dormant: true });
  await wait(() => ready() && status() === '已安装，当前会话未启动');
  assert(!testButton(rows()[0]).disabled, 'Dormancy does not disable independent model tests');
  testButton(rows()[0]).click();
  await wait(() => $(".automode-result")?.textContent.includes("125"));
  assert(!fixture.requests.some(item => item.body?.type === 'ensure_session'), 'Reading dormant status never activates a session');
  $('[role="switch"][aria-label="启用自动模式"]').click();
  await settle();
  fixture.dormant = false;
  window.dispatchEvent(new Event('focus'));
  await wait(() => status() === '已加载');
  assert(!button('保存').disabled && $('[role="switch"][aria-label="启用自动模式"]').getAttribute('aria-checked') === 'false', 'Status refresh preserves unsaved settings');
  button('放弃这次修改').click();
  await settle();
  fixture.dormant = true;
  document.dispatchEvent(new Event('visibilitychange'));
  await wait(() => status() === '已安装，当前会话未启动');
  fixture.render({ active: false });
  await settle();
  const hiddenReads = fixture.requests.filter(item => item.body?.type === 'get_state').length;
  window.dispatchEvent(new Event('focus'));
  document.dispatchEvent(new Event('visibilitychange'));
  await new Promise(r => setTimeout(r, 5200));
  assert(fixture.requests.filter(item => item.body?.type === 'get_state').length === hiddenReads, 'Hidden settings tab stops focus, visibility and periodic status refreshes');
  fixture.render({ active: true, dormant: false });
  await wait(() => status() === '已加载');
  fixture.dormant = true;
  await wait(() => { window.dispatchEvent(new Event('focus')); return status() === '已安装，当前会话未启动'; });
  fixture.dormant = false;
  await new Promise(r => setTimeout(r, 5200));
  await wait(() => status() === '已加载');
  assert(!fixture.requests.some(item => item.body?.type === 'ensure_session'), 'Periodic refresh never activates a dormant session');
  fixture.mount({ plugin: { installed: true, enabled: false, paths: ['C:/mock-automode/extensions/auto-mode.ts'], error: null } });
  await wait(() => ready() && status() === '已安装，未启用');
  assert(testButton(rows()[0]).disabled, 'Disabled plugin has no runtime actions');
  fixture.mount({ sessionId: null });
  await wait(() => ready() && status() === '已安装，待加载');
  assert(button('重新加载会话').disabled, 'No active session cannot reload');
  fixture.mount();
  await wait(() => ready() && status() === '已加载');

  // A late reload completion must not read or refresh the newly selected session.
  fixture.deferReload = true;
  const callbacksBeforeReload = fixture.reloads;
  button('重新加载会话').click();
  await wait(() => fixture.pending.some(item => item.kind === 'Reload'));
  const oldReload = fixture.pending.find(item => item.kind === 'Reload');
  fixture.render({ sessionId: 'next-session', deferReload: false });
  await wait(() => !$('.automode-form').disabled && status() === '已加载');
  const runtimeReads = fixture.requests.filter(item => item.body?.type === 'get_state').length;
  oldReload.finish();
  await settle();
  assert(fixture.reloads === callbacksBeforeReload, 'Old session reload does not call onReloaded');
  assert(fixture.requests.filter(item => item.body?.type === 'get_state').length === runtimeReads, 'Old reload cannot start a stale state read');
  fixture.pending = [];

  // A transport that ignores abort must still not backfill stale runtime/errors.
  fixture.runtime = failedRuntime;
  fixture.deferRuntime = true;
  button('重新加载会话').click();
  await wait(() => fixture.pending.some(item => item.kind === 'Runtime'));
  const oldRuntime = fixture.pending.find(item => item.kind === 'Runtime');
  fixture.render({ cwd: 'C:/next-project', deferRuntime: false, runtime: { extensionRuntime: { loaded: [{ path: 'C:/mock-automode/extensions/auto-mode.ts' }], errors: [] } } });
  await wait(() => ready() && status() === '已加载');
  oldRuntime.finish();
  await settle();
  assert(status() === '已加载' && fixture.reloads === callbacksBeforeReload, 'Old cwd runtime result is discarded after reload');
  fixture.pending = [];
  fixture.runtimeError = '旧会话读取错误';
  fixture.deferRuntime = true;
  fixture.render({ sessionId: 'error-session' });
  await wait(() => fixture.pending.some(item => item.kind === 'Runtime'));
  const oldError = fixture.pending.find(item => item.kind === 'Runtime');
  fixture.render({ sessionId: 'fresh-session', deferRuntime: false, runtimeError: null });
  await wait(() => status() === '已加载');
  oldError.finish();
  await settle();
  assert(status() === '已加载', 'Stale runtime rejection cannot replace current loaded status');
  fixture.pending = [];

  // Hold the post-reload plugin refresh; switching session alone must invalidate it.
  fixture.plugin = { installed: null, enabled: false, paths: [], error: '旧插件发现错误' };
  fixture.deferPlugin = true;
  button('重新加载会话').click();
  await wait(() => fixture.pending.some(item => item.kind === 'Plugin'));
  const oldPlugin = fixture.pending.find(item => item.kind === 'Plugin');
  fixture.render({ sessionId: 'final-session', deferPlugin: false });
  await wait(() => !$('.automode-form').disabled && status() === '已加载');
  oldPlugin.finish();
  await settle();
  assert(status() === '已加载' && fixture.reloads === callbacksBeforeReload, 'Old session plugin refresh and callback are discarded');
  assert(!button('重新加载会话').disabled, 'Context switch clears only the old reload busy state');
  fixture.pending = [];

  fixture.mount({ loadFail: true });
  await wait(() => $('[role="alert"]')?.textContent.includes("模拟加载失败"));
  assert(!$(".automode-footer"), "Load failure shows no editable controls");
  fixture.mount();
  await wait(() => rows().length === 5 && picker(rows()[0]) && !$(".automode-scope option[value=project]").disabled);
  await settle();
  assert(!advance().open && button("保存").disabled, "Remounted fixture starts clean and collapsed");

  const legacyValues = structuredClone(fixture.current);
  legacyValues.classifierModel = "desktop-v1:KBQ/glm-primary";
  legacyValues.classifierFallbackModels = ["desktop-v1:KBQ/glm-backup"];
  fixture.mount({ current: structuredClone(legacyValues) });
  await wait(() => rows().length === 2 && picker(rows()[0])?.textContent.includes("[0.12]"));
  assert(picker(rows()[1]).textContent.includes("[0.2]"), "Legacy fallback remains selected");
  assert(button("保存").disabled, "Reading legacy specs does not write configuration");
  await chooseSpecial(rows()[0]);
  await chooseSpecial(rows()[1]);
  button("保存").click();
  await wait(() => all("button").find(el => el.textContent.trim() === "保存")?.disabled);
  const modelPatch = fixture.requests.filter(r => r.method === "PUT").at(-1).body.patch;
  assert(JSON.stringify(modelPatch) === JSON.stringify({ classifierModel: "KBQ/glm-special", classifierFallbackModels: ["KBQ/glm-special"] }), "Reselecting primary and fallback saves standalone-compatible specs only");
  assert(picker(rows()[0]).textContent.includes("[特价]") && picker(rows()[1]).textContent.includes("[特价]"), "Saved models remain selected");

  fixture.mount({ current: legacyValues, modelsEmpty: true });
  await wait(() => rows().length === 2 && rows()[0].querySelector('input'));
  assert(rows()[0].querySelector('input').value === 'KBQ/glm-primary', 'Text fallback hides the legacy primary marker');
  assert(rows()[1].querySelector('input').value === 'KBQ/glm-backup', 'Text fallback hides the legacy fallback marker');
  assert(button('保存').disabled, 'Normalizing displayed values does not dirty the form');
  setInput(rows()[0].querySelector('input'), 'desktop-v1:DeepSeek/deepseek-flash');
  await settle();
  button('保存').click();
  await wait(() => all('button').find(el => el.textContent.trim() === '保存')?.disabled);
  const textPatch = fixture.requests.filter(r => r.method === 'PUT').at(-1).body.patch;
  assert(JSON.stringify(textPatch) === JSON.stringify({ classifierModel: 'DeepSeek/deepseek-flash' }), 'Pasted legacy specs save without a desktop marker');
  assert(rows()[0].querySelector('input').value === 'DeepSeek/deepseek-flash', 'Saved text stays in standard provider/model format');
  fixture.mount();
  await wait(() => rows().length === 5 && picker(rows()[0])?.textContent.includes("[0.12]") && button("保存").disabled);
  $(".automode-content").scrollTop = 0;
  return { passed: true, assertions, requests: fixture.requests.length };
};

const geometry = function () {
  const nodes = [...document.querySelectorAll(".automode-content, .automode-footer, .automode-model-row, .automode-input")];
  for (const el of nodes) {
    if (!el.getClientRects().length) continue;
    const rect = el.getBoundingClientRect();
    if (rect.left < -1 || rect.right > innerWidth + 1) throw new Error("Horizontal overflow: " + el.className);
  }
  for (const button of document.querySelectorAll('.automode-model-row .model-selector > button')) {
    const css = getComputedStyle(button);
    if (button.getBoundingClientRect().height !== 40 || css.borderRadius !== '8px' || css.fontSize !== '14px') throw new Error('Model field dimensions do not match settings controls');
  }
  const scroll = document.querySelector(".automode-content");
  if (scroll.scrollWidth > scroll.clientWidth + 1) throw new Error("Content scrolls horizontally");
  return true;
};

await writeFile(join(dir, "runner.cjs"), `
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs/promises');
app.setPath('userData', ${JSON.stringify(join(dir, "user-data"))});
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:1440,height:900,useContentSize:true,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,offscreen:true}});
  const errors=[];
  win.webContents.on('console-message',event=>{if(event.level === 'error')errors.push(event.message)});
  try {
    await win.loadFile(${JSON.stringify(join(dir, "index.html"))});
    const result=await win.webContents.executeJavaScript('('+ ${JSON.stringify(checks.toString())} +')()');
    await win.webContents.executeJavaScript('('+ ${JSON.stringify(geometry.toString())} +')()');
    await new Promise(r=>setTimeout(r,200));
    await fs.writeFile(${JSON.stringify(join(artifacts, "desktop.png"))}, (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript("document.querySelector('.automode-advanced').querySelector('summary').click(); document.querySelector('.automode-content').scrollTop = document.querySelector('.automode-advanced').offsetTop");
    await new Promise(r=>setTimeout(r,150));
    await win.webContents.executeJavaScript('('+ ${JSON.stringify(geometry.toString())} +')()');
    await fs.writeFile(${JSON.stringify(join(artifacts, "advanced.png"))}, (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript("document.documentElement.setAttribute('data-theme','dark'); document.querySelector('.automode-content').scrollTop = 0");
    await new Promise(r=>setTimeout(r,200));
    await fs.writeFile(${JSON.stringify(join(artifacts, "dark.png"))}, (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(\`(async()=>{
      fixture.mount({plugin:{installed:false,enabled:false,active:null,paths:[],error:null}});
      for(let i=0;i<100;i++){
        if(document.querySelector('.automode-header [role="status"]')?.textContent==='当前缺失pi-automode插件，请安装后再使用')return;
        await new Promise(r=>setTimeout(r,20));
      }
      throw new Error('Missing plugin screenshot did not become ready');
    })()\`);
    await fs.writeFile(${JSON.stringify(join(artifacts, "missing.png"))}, (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(\`(async()=>{
      fixture.mount({dormant:true});
      for(let i=0;i<100;i++){
        if(document.querySelector('.automode-header [role="status"]')?.textContent==='已安装，当前会话未启动')return;
        await new Promise(r=>setTimeout(r,20));
      }
      throw new Error('Dormant session screenshot did not become ready');
    })()\`);
    await fs.writeFile(${JSON.stringify(join(artifacts, "dormant.png"))}, (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(\`(async()=>{
      fixture.mount({runtime:{extensionRuntime:{loaded:[],errors:[{path:'C:/mock-automode/extensions/auto-mode.ts',error:'模拟插件工厂失败'}]}}});
      for(let i=0;i<100;i++){
        if(document.querySelector('.automode-header [role="status"]')?.textContent.includes('模拟插件工厂失败'))return;
        await new Promise(r=>setTimeout(r,20));
      }
      throw new Error('Plugin error screenshot did not become ready');
    })()\`);
    await fs.writeFile(${JSON.stringify(join(artifacts, "load-error.png"))}, (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(\`(async()=>{
      fixture.mount();
      for(let i=0;i<100;i++){
        if(document.querySelectorAll('.automode-model-row').length===5&&document.querySelector('.automode-header [role="status"]')?.textContent==='已加载')return;
        await new Promise(r=>setTimeout(r,20));
      }
      throw new Error('Normal plugin screenshot did not become ready');
    })()\`);
    win.setContentSize(390,844);
    await win.webContents.executeJavaScript("document.documentElement.setAttribute('data-theme','light')");
    await new Promise(r=>setTimeout(r,150));
    await win.webContents.executeJavaScript('('+ ${JSON.stringify(geometry.toString())} +')()');
    await fs.writeFile(${JSON.stringify(join(artifacts, "narrow.png"))}, (await win.webContents.capturePage()).toPNG());
    await fs.writeFile(${JSON.stringify(join(dir, "result.json"))},JSON.stringify({...result,errors}));
    app.exit(errors.length?1:0);
  } catch(error) {
    await fs.writeFile(${JSON.stringify(join(dir, "result.json"))},JSON.stringify({passed:false,error:String(error.stack ?? error),errors}));
    app.exit(1);
  }
});
`);
const require = createRequire(import.meta.url);
const executable = require("electron");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try {
  const code = await new Promise((done, reject) => {
    const child = spawn(executable, [join(dir, "runner.cjs")], { env, stdio: "inherit" });
    const timer = setTimeout(() => { child.kill(); reject(new Error("Isolated UI test timed out")); }, 45000);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => { clearTimeout(timer); done(code); });
  });
  console.log(await readFile(join(dir, "result.json"), "utf8"));
  console.log("Screenshots: " + artifacts);
  if (code !== 0) process.exitCode = 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}

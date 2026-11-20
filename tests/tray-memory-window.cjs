// Run with Electron, an isolated --user-data-dir and an empty PI_CODING_AGENT_DIR.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const path = require('node:path');
assert.ok(process.env.PI_CODING_AGENT_DIR && app.commandLine.hasSwitch('user-data-dir'));
require('../dist/main/main.cjs');

const until = async (check, timeout = 15000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await wait(200);
  }
  throw new Error('Wait timed out: ' + check.toString().slice(0, 200));
};

app.whenReady().then(async () => {
  const window = await until(() => BrowserWindow.getAllWindows()[0]);
  const evaluate = script => window.webContents.executeJavaScript(script);
  await until(() => evaluate('typeof window.captureTrayState === "function"'));
  const cwd = path.dirname(process.env.PI_CODING_AGENT_DIR);
  await window.loadURL(window.webContents.getURL().split('?')[0] + '?cwd=' + encodeURIComponent(cwd));
  await until(() => evaluate('document.querySelector("textarea") !== null'));
  await evaluate(`(() => { const el = document.querySelector('textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'tray draft');
    el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await until(() => evaluate('window.captureTrayState?.()?.drafts?.some(([, draft]) => draft.value === "tray draft")'));
  const imageAck = await evaluate(`(async () => { const form = new FormData();
    form.append('command', JSON.stringify({type:'prompt',message:'test'}));
    form.append('image',new Blob([new Uint8Array([0,128,255])],{type:'image/png'}),'image');
    return (await fetch('/api/agent/missing-fixture-session',{method:'POST',body:form})).json(); })()`);
  assert.equal(imageAck.code, 'prompt_rejected');
  assert.equal(imageAck.error, 'Session not found');
  const pid = window.webContents.getOSProcessId();
  console.log('test renderer PID', pid);
  window.close();
  assert.ok(!window.isVisible());
  await until(() => window.isDestroyed(), 150000);
  await until(() => !app.getAppMetrics().some(p => p.pid === pid));
  app.emit('activate');
  const next = await until(() => BrowserWindow.getAllWindows()[0]);
  await until(() => next.webContents.executeJavaScript('document.querySelector("textarea")?.value === "tray draft"'));
  console.log('PASS tray released renderer, restored draft and image request reached backend');
  app.quit();
}).catch(error => { console.error(error); process.exitCode = 1; app.quit(); });

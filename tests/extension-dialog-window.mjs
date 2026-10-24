import { build } from "esbuild";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
const dir = await mkdtemp(join(tmpdir(), "pi-extension-dialog-"));
const artifacts = join(root, ".artifacts", "extension-dialog");
await mkdir(artifacts, { recursive: true });
const source = await readFile(join(root, "components/ChatWindow.tsx"), "utf8");
const component = source.slice(source.indexOf("function getExtensionDialogSummary"), source.indexOf("type ExtensionCustomRequest"));
await build({
  stdin: { contents: `import {useState,useEffect,useCallback} from 'react';
import {createRoot} from 'react-dom/client';
import {MarkdownBody} from './components/MarkdownBody';
import {I18nProvider,useI18n} from './hooks/useI18n';
${component}
let sequence=0; window.responses=[];
const root=createRoot(document.getElementById('root'));
window.mount=(method='select',long=true)=>root.render(<I18nProvider><ExtensionDialog key={++sequence} request={{id:String(sequence),method,title:long?('当前需求：修复弹窗长文本布局，保留全部问答与选项。\\n累计问答：'+ '这是一段很长的需求说明与推荐理由。'.repeat(120)):'请选择',options:Array.from({length:8},(_,i)=>'选项 '+(i+1)+'：保留完整内容并修复布局'),message:'完整确认内容。'.repeat(100),placeholder:'填写决定'}} onRespond={(_,response)=>window.responses.push(response)}/></I18nProvider>);
window.mount();`, resolveDir: root, sourcefile: "extension-dialog-fixture.tsx", loader: "tsx" },
  outfile: join(dir, "fixture.js"), bundle: true, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
});
await writeFile(join(dir, "index.html"), `<!doctype html><meta charset="utf-8"><style>:root{--bg:#fff;--bg-panel:#f5f5f5;--text:#222;--text-muted:#555;--text-dim:#777;--border:#ddd;--accent:#2563eb}*{box-sizing:border-box}body{margin:0;font-family:Arial,'Microsoft YaHei',sans-serif}#root{position:relative;height:100vh}button{font:inherit}</style><div id="root"></div><script src="fixture.js"></script>`);
const checks = async function () {
  const wait = () => new Promise(r => setTimeout(r, 80));
  const assert = (v, message) => { if (!v) throw new Error(message); };
  window.mount();
  await wait();
  let scroll = document.querySelector('[data-extension-dialog-scroll]');
  const footer = document.querySelector('[role=dialog]').lastElementChild;
  assert(scroll.scrollHeight > scroll.clientHeight, 'Long title must overflow shared scroller');
  assert(scroll.scrollTop === 0, 'Initial option focus must not skip title');
  assert(footer.getBoundingClientRect().bottom <= innerHeight, 'Footer stays in viewport');
  const title = scroll.firstElementChild;
  const top = title.getBoundingClientRect().top;
  const footerTop = footer.getBoundingClientRect().top;
  scroll.scrollTop = scroll.scrollHeight;
  await wait();
  assert(title.getBoundingClientRect().top < top, 'Title scrolls away with options');
  assert(footer.getBoundingClientRect().top === footerTop, 'Footer does not scroll');
  const last = scroll.querySelectorAll('[data-extension-option]')[7];
  assert(last.getBoundingClientRect().bottom <= footerTop, 'Last option fully reachable');
  const first = scroll.querySelector('[data-extension-option]');
  first.focus({preventScroll:true});
  first.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));
  assert(document.activeElement === last, 'End focuses last option');
  last.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  assert(window.responses.at(-1).value.includes('选项 8'), 'Keyboard submits exact option');
  for (const method of ['confirm','input','editor','select']) {
    window.mount(method, false); await wait();
    const dialog = document.querySelector('[role=dialog]');
    assert(dialog.getBoundingClientRect().bottom <= innerHeight, method+' fits viewport');
    assert(dialog.scrollWidth <= dialog.clientWidth, method+' has no horizontal overflow');
    dialog.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert(window.responses.at(-1).cancelled, method+' escape cancels');
  }
  window.mount(); await wait();
  return {passed:true,width:innerWidth,height:innerHeight};
};
await writeFile(join(dir, "runner.cjs"), `const {app,BrowserWindow}=require('electron');const fs=require('node:fs/promises');
app.setPath('userData',${JSON.stringify(join(dir,"user-data"))});
app.whenReady().then(async()=>{try{const win=new BrowserWindow({show:false,width:1135,height:862,useContentSize:true,webPreferences:{offscreen:true,backgroundThrottling:false}});await win.loadFile(${JSON.stringify(join(dir,"index.html"))});const results=[];
for(const [w,h] of [[1135,862],[480,400]]){win.setContentSize(w,h);results.push(await win.webContents.executeJavaScript('('+${JSON.stringify(checks.toString())}+')()'));await fs.writeFile(${JSON.stringify(artifacts)}+'/'+w+'-top.png',(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript('document.querySelector("[data-extension-dialog-scroll]").scrollTop=100000');await new Promise(r=>setTimeout(r,100));await fs.writeFile(${JSON.stringify(artifacts)}+'/'+w+'-options.png',(await win.webContents.capturePage()).toPNG());}
await fs.writeFile(${JSON.stringify(join(dir,"result.json"))},JSON.stringify(results));app.exit(0);
}catch(e){await fs.writeFile(${JSON.stringify(join(dir,"result.json"))},String(e.stack));app.exit(1);}});`);
const require = createRequire(import.meta.url);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
try {
  const code = await new Promise((done, reject) => {
    const child = spawn(require("electron"), [join(dir, "runner.cjs")], { env, stdio: "inherit" });
    const timer = setTimeout(() => { child.kill(); reject(new Error("UI test timed out")); }, 30000);
    child.once("error", e => { clearTimeout(timer); reject(e); });
    child.once("exit", code => { clearTimeout(timer); done(code); });
  });
  console.log(await readFile(join(dir, "result.json"), "utf8"));
  if (code !== 0) process.exitCode = 1;
} finally { await rm(dir, {recursive:true,force:true}); }

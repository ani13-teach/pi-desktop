import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import test from "node:test";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const fixture = `
import React,{useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {ChatWindow} from './components/ChatWindow';
import {I18nProvider} from './hooks/useI18n';
localStorage.setItem('pi-locale','en');
const f=window.fixture={requests:[],forked:[],errors:[],sources:[],failure:true,edited:false,running:false};
window.EventSource=class {readyState=1;constructor(){f.sources.push(this);queueMicrotask(()=>this.emit({type:'connected',isStreaming:f.running}));}emit(data){if(this.readyState===1)this.onmessage?.({data:JSON.stringify(data)});}close(){this.readyState=2;}};
f.start=()=>{f.running=true;f.sources.at(-1).emit({type:'agent_start'});};
window.addEventListener('error',e=>f.errors.push(e.message));
window.addEventListener('unhandledrejection',e=>f.errors.push(String(e.reason)));
f.wait=async check=>{for(let i=0;i<500;i++){if(check())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+document.body.textContent+' '+JSON.stringify({running:f.running,forked:f.forked,requests:f.requests}));};
const user={role:'user',content:'当前源码版本号多少',timestamp:1};
const assistant={role:'assistant',content:[{type:'text',text:'当前本机源码的默认打包版本是 0.0.11。'}],timestamp:2,api:'openai-completions',provider:'removed-provider',model:'removed-model',stopReason:'stop',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
window.fetch=async(input,options={})=>{
 const u=new URL(String(input),'https://fixture.invalid'),body=options.body?JSON.parse(options.body):null;
 f.requests.push({url:u.pathname,body});
 if(u.pathname==='/api/models')return Response.json({models:{},modelList:[]});
 if(u.pathname==='/api/sessions/fixture/state'||(u.pathname==='/api/agent/fixture'&&options.method!=='POST'))return Response.json({running:f.running,runtimeActive:true,state:{isStreaming:f.running}});
 if(u.pathname==='/api/agent/fixture'&&body?.type==='get_tools')return Response.json({success:true,data:[]});
 if(u.pathname==='/api/sessions/fixture/questions')return Response.json({questions:[]});
 if(u.pathname==='/api/sessions/fixture')return Response.json({sessionId:'fixture',filePath:'fixture.jsonl',tree:[],leafId:f.edited?'marker':'a1',context:{messages:f.edited?[]:[user,assistant],entryIds:f.edited?[]:['u1','a1'],oldestEntryId:f.edited?null:'u1',hasMore:false,thinkingLevel:'off',model:{provider:'removed-provider',modelId:'removed-model'}}});
 if(u.pathname==='/api/agent/fixture'&&['fork','navigate_tree'].includes(body?.type)){
   if(f.failure)return Response.json({error:'无法写入会话记录，请检查文件权限。'},{status:500});
   if(body.type==='navigate_tree')f.edited=true;
   return Response.json({success:true,data:{cancelled:false,...(body.type==='fork'?{newSessionId:'child'}:{})}});
 }
 throw Error('Unexpected request '+u.pathname+' '+JSON.stringify(body));
};
function Harness(){const ref=useRef(null);return <I18nProvider><ChatWindow session={{id:'fixture',name:'历史会话',cwd:'fixture'}} sessionRunning={false} newSessionCwd={null} newSessionDraftKey={null} onSessionForked={id=>f.forked.push(id)} chatInputRef={ref}/></I18nProvider>;}
createRoot(document.getElementById('root')).render(<Harness/>);
`;
const stubs = {
  ChatInput: `import React,{forwardRef,useImperativeHandle,useState} from 'react';export const ChatInput=forwardRef(function Input(p,ref){const [text,set]=useState('');useImperativeHandle(ref,()=>({replaceMessage:m=>set(m.content),focus(){},addImages(){}}));return <textarea aria-label="Message" value={text} onChange={e=>set(e.target.value)} style={{width:'100%',padding:16,border:'1px solid var(--border)',borderRadius:14,resize:'none'}}/>;});`,
  ChatMinimap: `export function ChatMinimap(){return null;}`,
  ExtensionStatusBar: `export function ExtensionStatusBar(){return null;}`,
  MarkdownBody: `import React from 'react';export function MarkdownBody({children}){return <div>{children}</div>;}`,
  AnsiText: `import React from 'react';export function AnsiText({text,children}){return <span>{text||children}</span>;}`,
  useKeyboardShortcuts: `export function registerAbortHandler(){return ()=>{};}`,
};

const fallbackCss = `*{box-sizing:border-box}html,body,#root{height:100%;margin:0}body{font:14px Arial;--bg:#fff;--border:#ddd;--text:#222;--text-muted:#555;--text-dim:#777;--accent:#2459df;--bg-hover:#f3f3f3;--bg-user:#f0f5ff;--font-mono:monospace;color:var(--text)}button{font:inherit}.flex{display:flex}.flex-col{flex-direction:column}.h-full{height:100%}.min-h-0{min-height:0}.min-w-0{min-width:0}.flex-1{flex:1 1 0%}.shrink-0{flex-shrink:0}.relative{position:relative}.overflow-hidden{overflow:hidden}.overflow-x-hidden{overflow-x:hidden}.overflow-y-auto{overflow-y:auto}.pt-4{padding-top:16px}.py-3{padding-top:12px}`;

test("isolated Electron: actual history buttons show errors, fork, and restore text for editing", { timeout: 90000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "pi-history-buttons-"));
  let child;
  try {
    const bundle = await build({ stdin: { contents: fixture, resolveDir: root, loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", alias: { "@": root }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "history-support-stubs", setup(b) {
      b.onResolve({ filter: /(?:^|\/)(ChatInput|ChatMinimap|ExtensionStatusBar|MarkdownBody|AnsiText|useKeyboardShortcuts)$/ }, args => ({ path: args.path.split("/").at(-1), namespace: "history-support" }));
      b.onLoad({ filter: /.*/, namespace: "history-support" }, args => ({ contents: stubs[args.path], loader: "tsx", resolveDir: root }));
    } }] });
    await writeFile(join(dir, "fixture.js"), bundle.outputFiles[0].text);
    let links = "";
    try {
      const assets = join(root, "dist/renderer/assets");
      links = (await readdir(assets)).filter(file => file.endsWith(".css")).map(file => '<link rel="stylesheet" href="' + pathToFileURL(join(assets, file)).href + '">').join("");
    } catch { /* Headless assertions can also run before a UI build. */ }
    await writeFile(join(dir, "index.html"), '<!doctype html><meta charset="utf-8"><style>' + fallbackCss + '</style>' + links + '<div id="root"></div><script src="./fixture.js"></script>');
    const shots = process.env.PI_HISTORY_ACTION_SCREENSHOTS;
    if (shots) await mkdir(shots, { recursive: true });
    const runner = `const {app,BrowserWindow}=require('electron');const fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(dir, "user-data"))});app.setPath('sessionData',${JSON.stringify(join(dir, "session-data"))});app.disableHardwareAcceleration();
app.whenReady().then(async()=>{let win;try{
 win=new BrowserWindow({width:1000,height:760,show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false,offscreen:true}});
 const network=[];win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(d,cb)=>{network.push(d.url);cb({cancel:true});});
 await win.loadFile(${JSON.stringify(join(dir, "index.html"))});
 const js=code=>win.webContents.executeJavaScript(code);
 await js("fixture.wait(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='New session'))");
 const click=async label=>{
   const expression="[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="+JSON.stringify(label)+")";
   await js(expression+".closest('[data-entry-id]').scrollIntoView({block:'center'})");
   const row=await js('(()=>{const r='+expression+".closest('[data-entry-id]').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+10)};})()");
   win.webContents.sendInputEvent({type:'mouseMove',...row});await new Promise(r=>setTimeout(r,80));
   const point=await js('(()=>{const b='+expression+";if(getComputedStyle(b.parentElement).pointerEvents!=='auto')throw Error('Actions are not hover-accessible');const r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()");
   const target=await js('(()=>{const b='+expression+";return {disabled:b.disabled,point:"+JSON.stringify(point)+",hit:document.elementFromPoint("+point.x+","+point.y+")?.closest('button')?.textContent,element:document.elementFromPoint("+point.x+","+point.y+")?.outerHTML.slice(0,500)};})()");
   if(target.disabled||target.hit?.trim()!==label)throw Error('History action is not clickable: '+JSON.stringify(target));
   win.webContents.sendInputEvent({type:'mouseMove',...point});win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});
 };
 await click('New session');await js("fixture.wait(()=>document.querySelector('.notice-shelf-item')?.textContent.includes('Could not write the session record'))");
 if(${JSON.stringify(Boolean(shots))})for(const width of [1000,640]){win.setSize(width,760);await new Promise(r=>setTimeout(r,200));const image=await win.webContents.capturePage();fs.writeFileSync(${JSON.stringify(shots || "")}+'/history-error-'+width+'.png',image.toPNG());}
 win.setSize(1000,760);win.webContents.sendInputEvent({type:'mouseMove',x:20,y:400});
 await js("fixture.wait(()=>!document.querySelector('.notice-shelf-item'))");
 await click('Edit from here');await js("fixture.wait(()=>fixture.requests.filter(r=>r.body?.type==='navigate_tree').length===1&&document.querySelector('.notice-shelf-item')?.textContent.includes('Could not write the session record'))");
 win.webContents.sendInputEvent({type:'mouseMove',x:20,y:400});await js("fixture.wait(()=>!document.querySelector('.notice-shelf-item'))");
 await js('fixture.failure=false');await click('New session');await js("fixture.wait(()=>fixture.forked[0]==='child')");
 await js("fixture.start();fixture.wait(()=>![...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Edit from here')&&[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='New session'))");
 await click('New session');await js("fixture.wait(()=>fixture.forked.length===2)");
 if(!await js('fixture.running'))throw Error('Source run was stopped by fork');
 if(${JSON.stringify(Boolean(shots))}){const image=await win.webContents.capturePage();fs.writeFileSync(${JSON.stringify(shots || "")}+'/history-running.png',image.toPNG());}
 await js("fixture.running=false;fixture.sources.at(-1).emit({type:'agent_end'});fixture.sources.at(-1).emit({type:'agent_settled'});fixture.wait(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Edit from here'))");
 await click('Edit from here');await js("fixture.wait(()=>document.querySelector('textarea').value==='当前源码版本号多少')");
 const report=await js("({errors:fixture.errors,forked:fixture.forked,commands:fixture.requests.filter(r=>r.body).map(r=>r.body),edited:fixture.edited,text:document.querySelector('textarea').value})");
 report.network=network;console.log('HISTORY_BUTTON_RESULTS '+JSON.stringify(report));
 if(report.errors.length||network.length||report.commands.some(c=>!['fork','navigate_tree','get_tools'].includes(c.type))||report.commands.filter(c=>c.type!=='get_tools').length!==5)throw Error('Unexpected history button result');
}catch(e){console.error(e.stack);process.exitCode=1;}finally{win?.destroy();app.exit(process.exitCode||0);}});`;
    await writeFile(join(dir, "runner.cjs"), runner);
    const require = createRequire(import.meta.url), env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await new Promise((resolve, reject) => {
      child = spawn(require("electron"), [join(dir, "runner.cjs")], { env, windowsHide: true });
      let output = "";
      const timer = setTimeout(() => { child.kill(); reject(new Error("History button window timed out\n" + output)); }, 80000);
      child.stdout.on("data", data => output += data);
      child.stderr.on("data", data => output += data);
      child.on("error", error => { clearTimeout(timer); reject(error); });
      child.on("close", code => { clearTimeout(timer); resolve({ code, output }); });
    });
    console.log(result.output);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /HISTORY_BUTTON_RESULTS/);
  } finally {
    if (child && child.exitCode === null) child.kill();
    await rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  }
});

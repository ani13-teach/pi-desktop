import { build } from "esbuild";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = await mkdtemp(path.join(tmpdir(), "pi-plugin-navigation-browser-"));
const fixture = `
import React from "react";
import { createRoot } from "react-dom/client";
import { SettingsPanel } from "${path.join(root, "components/SettingsPanel.tsx").replace(/\\/g, "/")}";
import { I18nProvider } from "${path.join(root, "hooks/useI18n.tsx").replace(/\\/g, "/")}";
localStorage.setItem("pi-locale", "zh-CN");
const state = window.fixture = { requests: [], reloads: 0, failReload: false, failSave: false, errors: [],
  navigation: [], failCatalog: false, runtime: {loaded:[{path:"C:/linked/widget.ts",resolvedPath:"c:/USER/plugins/unseen-widget/entry.ts"}],errors:[]},
  plugins: [
    {id:"shared",name:"Shared entries",path:"C:/local/shared",version:"1.0.0",origin:"user",enabled:true,configured:true,errors:[],extensions:[
      {name:"responses-instructions",path:"C:/local/shared/responses.ts",enabled:true,settingsPage:"responses-instructions"},
      {name:"codemode-preference",path:"C:/local/shared/preference.ts",enabled:true},
      {name:"model-thinking-memory",path:"C:/local/shared/memory.ts",enabled:false},
      {name:"mcp",path:"C:/local/shared/mcp.ts",enabled:false,settingsPage:"mcp"}]},
    {id:"tools",name:"Host tools",path:"C:/local/tools",origin:"user",enabled:true,configured:true,errors:[],extensions:[{name:"tools",path:"C:/local/tools/tools.ts",enabled:true,settingsPage:"tools"},{name:"todo",path:"C:/local/tools/todo.ts",enabled:true,settingsPage:"todo"}]},
    {id:"unknown",name:"Unseen widget",path:"C:/user/plugins/unseen-widget",version:"2.4.1",origin:"user",enabled:true,configured:false,errors:[],extensions:[{name:"widget",path:"C:/user/plugins/unseen-widget/entry.ts",enabled:true}]},
    {id:"subagents",name:"Subagents",path:"C:/project/plugins/agents",origin:"project",enabled:true,configured:true,settingsPage:"subagents",errors:[],extensions:[{name:"executor",path:"C:/project/plugins/agents/entry.ts",enabled:true}]},
    {id:"broken",name:"Broken manifest",path:"C:/project/plugins/broken",origin:"project",enabled:false,configured:false,errors:["Invalid fixture manifest"],extensions:[]}
  ], options:{excludedProviders:["anthropic"]} };
window.addEventListener("error", e => state.errors.push(e.message));
window.addEventListener("unhandledrejection", e => state.errors.push(String(e.reason)));
window.fetch = async (url, init = {}) => {
 const route = String(url).split("?")[0], body = init.body ? JSON.parse(init.body) : null;
 state.requests.push({ route, method: init.method || "GET", body });
 if (route === "/api/plugins/options") return Response.json({options:state.options});
 if (route === "/api/plugins/local") {
  if (state.failCatalog && !init.method) return Response.json({error:"fixture catalog failure"},{status:500});
  if (init.method === "POST") {
   if(state.failSave) return Response.json({error:"fixture save failure"},{status:500});
   const plugin=state.plugins.find(p=>p.path===body.path);
   if(body.entryPath) plugin.extensions.find(e=>e.path===body.entryPath).enabled=body.enabled;
   else plugin.extensions.forEach(e=>e.enabled=body.enabled);
   plugin.enabled=plugin.extensions.some(e=>e.enabled);
  }
  return Response.json({plugins:structuredClone(state.plugins),diagnostics:[{path:"C:/project/plugins/skip",message:"fixture discovery diagnostic"}]});
 }
 if (route === "/api/plugins") return Response.json({cwd:"C:/fixture",projectResourcesLoaded:true,packages:[{source:"C:/user/plugins/unseen-widget",scope:"global",installedPath:"C:/user/plugins/unseen-widget"},{source:"npm:old-package",packageName:"Old npm package",scope:"global",status:"loaded",disabled:false,counts:{extensions:1,skills:0,prompts:0,themes:0},resources:[],canCheckForUpdates:false}],standaloneExtensions:[{name:"duplicate widget",path:"C:/user/plugins/unseen-widget/entry.ts",scope:"global",enabled:true}],diagnostics:[],totals:{extensions:3,skills:0,prompts:0,themes:0}});
 if (route.startsWith("/api/agent/")) {
  if (body.type === "get_state") {
   state.stateReads = (state.stateReads || 0) + 1;
   if(state.holdState) await new Promise(resolve => { state.releaseState = resolve; });
   if(state.failState) return Response.json({error:"fixture sleeping"},{status:409});
   return Response.json({success:true,data:{extensionRuntime:structuredClone(state.runtime || {loaded:[],errors:[]})}});
  }
  if(body.type !== "reload") throw new Error("Unexpected agent command: " + body.type);
  state.reloads++;
  return state.failReload ? Response.json({error:"fixture reload failure"},{status:500}) : Response.json({success:true,data:{}});
 }
 if(route==="/api/subagents/profiles") return Response.json({profiles:[]});
 if(route==="/api/subagents/settings") return Response.json({enabled:true});
 if(route==="/api/models") return Response.json({modelList:[]});
 if(route==="/api/tools/codemode") return Response.json({enabled:true});
 if(route==="/api/tools/settings") return Response.json({isWindows:true,powerShellEnabled:false});
 if(route==="/api/web-auth") return Response.json({enabled:false});
 if(route==="/api/mcp") return Response.json({config:{global:{servers:[],editable:true,revision:"test"}},affectedSessions:[],session:null});
 throw new Error("Unexpected fetch: " + route);
};
const fixtureRoot = createRoot(document.getElementById("root"));
window.renderFixture = (sessionId = "fixture-session") => fixtureRoot.render(<I18nProvider><SettingsPanel cwd="C:/fixture" sessionId={sessionId} initialSection="plugins" onClose={()=>{}} onSessionReloaded={()=>{}} quoteSelectionEnabled={false} onQuoteSelectionChange={()=>{}} /></I18nProvider>);
window.renderFixture();
`;

async function electronMain() {
 const { app, BrowserWindow } = require("electron");
 const fs = require("node:fs/promises");
 const path = require("node:path");
 const { pathToFileURL } = require("node:url");
 const dir = __dirname, checks = [], rendererErrors = [];
 let win;
 const timeout = setTimeout(() => app.exit(2), 45000);
 try {
  app.disableHardwareAcceleration();
  app.setPath("userData", path.join(dir,"profile"));
  await app.whenReady();
  win = new BrowserWindow({width:1100,height:800,useContentSize:true,show:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  win.setMenu(null);
  win.webContents.on("console-message", details => {if(details.level === "error")rendererErrors.push(details.message);});
  await win.loadURL(pathToFileURL(path.join(dir,"fixture.html")).href);
  const run = (fn, ...args) => win.webContents.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`);
  const settle = () => run(() => new Promise(r=>setTimeout(r,30)));
  const wait = async (fn) => {const deadline=Date.now()+6000;while(!await run(fn)){if(Date.now()>deadline)throw Error("Timed out: "+fn);await settle();}await settle();};
  const check = async (name, fn) => {const passed=await run(fn);checks.push({name,passed});if(!passed)throw Error(name);};
  const click = async (selector,index=0) => {
   const point=await run((s,i)=>{const e=document.querySelectorAll(s)[i];if(!e||e.disabled)throw Error("Unavailable "+s);e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;if(!e.contains(document.elementFromPoint(x,y)))throw Error("Clipped "+s);return{x:Math.round(x),y:Math.round(y)};},selector,index);
   win.webContents.sendInputEvent({type:"mouseDown",button:"left",clickCount:1,...point});win.webContents.sendInputEvent({type:"mouseUp",button:"left",clickCount:1,...point});await settle();
  };
  const screenshot=async(name)=>{await settle();await fs.writeFile(path.join(dir,name+".png"),(await win.webContents.capturePage()).toPNG());};
  await wait(()=>document.querySelectorAll('[role="tabpanel"]:not([hidden]) .config-sidebar-item').length===6);
  const selectPlugin=async(name)=>{await run(n=>{document.querySelectorAll('#selected-nav-plugin').forEach(e=>e.removeAttribute('id'));[...document.querySelectorAll('[role="tabpanel"]:not([hidden]) .config-sidebar-item')].find(e=>e.textContent.includes(n)).id="selected-nav-plugin";},name);await click("#selected-nav-plugin");};
  const returnPlugins=async()=>{await click('[role="tab"][id$="-plugins-tab"]');};
  const assertPage=async(page,content)=>{await wait(()=>!!document.querySelector('[role="tabpanel"]:not([hidden])'));const passed=await run(p=>{const e=document.querySelector('[role="tabpanel"]:not([hidden])');return e.id.endsWith("-"+p+"-panel")&&e.textContent.trim().length>0;},page);checks.push({name:"navigation reaches real "+page+" panel",passed});if(!passed)throw Error("Wrong navigation panel: "+page);await screenshot("navigation-"+page);};
  await selectPlugin("Subagents");
  await click('[role="tabpanel"]:not([hidden]) .config-detail .config-button');
  await assertPage("agents");
  await returnPlugins();await selectPlugin("Host tools");
  await run(()=>{[...document.querySelectorAll('[role="tabpanel"]:not([hidden]) .config-detail button')].filter(e=>e.textContent==="打开设置")[0].id="tools-link";});
  await click("#tools-link");
  await assertPage("general");
  await returnPlugins();await selectPlugin("Host tools");
  await run(()=>{[...document.querySelectorAll('[role="tabpanel"]:not([hidden]) .config-detail button')].filter(e=>e.textContent==="打开设置")[1].id="todo-link";});
  await click("#todo-link");
  await assertPage("general");
  await returnPlugins();await selectPlugin("Shared entries");
  await run(()=>{[...document.querySelectorAll('[role="tabpanel"]:not([hidden]) .config-detail button')].find(e=>e.textContent==="打开设置").id="mcp-link";});
  await click("#mcp-link");await assertPage("mcp");
  await settle();
  await check("no renderer errors",()=>window.fixture.errors.length===0);
  checks.push({name:"no Chromium errors",passed:rendererErrors.length===0,errors:rendererErrors});
 } catch(error) {checks.push({name:"browser scenario",passed:false,error:error.stack,rendererErrors,dom:win ? await win.webContents.executeJavaScript("document.body.innerText") : null});if(win)await fs.writeFile(path.join(dir,"failure.png"),(await win.webContents.capturePage()).toPNG());}
 await fs.writeFile(path.join(dir,"result.json"),JSON.stringify(checks,null,2));
 console.log(JSON.stringify({checks,output:dir}));
 clearTimeout(timeout);if(win&&!win.isDestroyed())win.destroy();app.exit(checks.every(c=>c.passed)?0:1);
}

try {
 const globals = await readFile(path.join(root,"app/globals.css"),"utf8");
 const theme = globals.slice(globals.indexOf(":root,"),globals.indexOf('[data-theme="mist"]'));
 const settings = await readFile(path.join(root,"app/settings.css"),"utf8");
 const catalog = await readFile(path.join(root,"renderer/catalog-settings.css"),"utf8");
 await build({stdin:{contents:fixture,loader:"tsx",resolveDir:root},bundle:true,platform:"browser",format:"iife",jsx:"automatic",alias:{"@":root},outfile:path.join(output,"fixture.js"),define:{"process.env.NODE_ENV":'"test"'},logLevel:"silent"});
 await writeFile(path.join(output,"fixture.html"),'<!doctype html><html><head><meta charset="utf-8"><style>'+theme+'*{box-sizing:border-box}html,body,#root{height:100%;width:100%;margin:0}body{font-family:Arial,"Microsoft YaHei",sans-serif;font-size:14px;background:var(--bg);color:var(--text)}button,input,textarea{font:inherit}'+settings+catalog+'</style></head><body><div id="root"></div><script src="fixture.js"></script></body></html>');
 await writeFile(path.join(output,"main.cjs"),"("+electronMain.toString()+")();");
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(createRequire(import.meta.url)("electron"),[path.join(output,"main.cjs")],{env,stdio:"inherit",windowsHide:true});
 const timeout=setTimeout(()=>child.kill(),60000);
 const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);}).finally(()=>clearTimeout(timeout));
 console.log("Browser evidence: "+output);process.exitCode=code===0?0:1;
} catch(error) {console.error(error);console.log("Browser evidence: "+output);process.exitCode=1;}

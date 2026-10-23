import { build } from "esbuild";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = await mkdtemp(path.join(tmpdir(), "pi-local-plugins-browser-"));
const fixture = `
import React from "react";
import { createRoot } from "react-dom/client";
import { PluginsConfig } from "${path.join(root, "components/PluginsConfig.tsx").replace(/\\/g, "/")}";
import { I18nProvider } from "${path.join(root, "hooks/useI18n.tsx").replace(/\\/g, "/")}";
localStorage.setItem("pi-locale", "zh-CN");
const state = window.fixture = { requests: [], reloads: 0, failReload: false, failSave: false, errors: [],
  navigation: [], failCatalog: false, extraPackages: [], extraExtensions: [], options:{excludedProviders:["anthropic"]},
  runtime: {loaded:[{path:"C:/linked/widget.ts",resolvedPath:"c:/USER/plugins/unseen-widget/entry.ts"},{path:"C:/local/shared/responses.ts"},{path:"C:/local/shared/preference.ts"}],errors:[]},
  plugins: [
    {id:"shared",name:"Shared entries",path:"C:/local/shared",version:"1.0.0",description:"Shared desktop features.",origin:"user",enabled:true,configured:true,errors:[],extensions:[
      {id:"responses-instructions",name:"responses-instructions",path:"C:/local/shared/responses.ts",enabled:true,settingsPage:"responses-instructions"},
      {id:"codemode-preference",name:"codemode-preference",path:"C:/local/shared/preference.ts",enabled:true},
      {id:"model-thinking-memory",name:"model-thinking-memory",path:"C:/local/shared/memory.ts",enabled:false},
      {id:"mcp",name:"mcp",path:"C:/local/shared/mcp.ts",enabled:false,settingsPage:"mcp"}]},
    {id:"unknown",name:"Unseen widget",path:"C:/user/plugins/unseen-widget",version:"2.4.1",origin:"user",enabled:true,configured:false,errors:[],extensions:[{name:"widget",path:"C:/user/plugins/unseen-widget/entry.ts",enabled:true}]},
    {id:"subagents",name:"Subagents",path:"C:/project/plugins/agents",origin:"project",enabled:true,configured:true,settingsPage:"subagents",errors:[],extensions:[{name:"executor",path:"C:/project/plugins/agents/entry.ts",enabled:true}]},
    {id:"broken",name:"Broken manifest",path:"C:/project/plugins/broken",origin:"project",enabled:false,configured:false,errors:["Invalid fixture manifest"],extensions:[]}
  ] };
window.confirm = () => { state.confirmations = (state.confirmations || 0) + 1; return true; };
window.addEventListener("error", e => state.errors.push(e.message));
window.addEventListener("unhandledrejection", e => state.errors.push(String(e.reason)));
window.fetch = async (url, init = {}) => {
 const route = String(url).split("?")[0], body = init.body ? JSON.parse(init.body) : null;
 state.requests.push({ route, method: init.method || "GET", body });
 if (route === "/api/plugins/options") {
  if(init.method === "PUT") {
   if(state.failSave) return Response.json({error:"fixture save failure"},{status:500});
   state.options=body.options;
  }
  return Response.json({options:structuredClone(state.options)});
 }
 if (route === "/api/plugins/check") return Response.json({updates:state.extraPackages.map(p=>({...p,state:"update-available"}))});
 if (route === "/api/plugins/local") {
  if (state.failCatalog && !init.method) return Response.json({error:"fixture catalog failure"},{status:500});
  if (init.method === "POST") {
   if(state.failSave) return Response.json({error:"fixture save failure"},{status:500});
   const plugin=state.plugins.find(p=>p.path===body.path);
   if(body.action) {
    if(state.failMutation) return Response.json({error:"fixture local modifications"},{status:409});
    if(body.action==="remove") state.plugins=state.plugins.filter(p=>p.path!==body.path);
    if(body.action==="update") plugin.version="1.1.0";
   } else {
    if(body.entryPath) plugin.extensions.find(e=>e.path===body.entryPath).enabled=body.enabled;
    else plugin.extensions.forEach(e=>e.enabled=body.enabled);
    plugin.enabled=plugin.extensions.some(e=>e.enabled);
   }
  }
  return Response.json({plugins:structuredClone(state.plugins),diagnostics:[{path:"C:/project/plugins/skip",message:"fixture discovery diagnostic"}]});
 }
 if (route === "/api/plugins") {
  if(init.method==="POST" && body.action==="install") state.extraPackages.push({source:body.source,packageName:body.source,scope:body.scope,installedPath:"C:/agent/npm/node_modules/installed",status:"loaded",disabled:false,counts:{extensions:1,skills:0,prompts:0,themes:0},resources:[],canCheckForUpdates:true});
  return Response.json({cwd:"C:/fixture",projectResourcesLoaded:!state.untrusted,npmRoots:["C:/agent/npm","C:/fixture/.pi/npm"],packages:[{source:"C:/user/plugins/unseen-widget",scope:"global",installedPath:"C:/user/plugins/unseen-widget",status:"loaded",disabled:false,counts:{extensions:1,skills:0,prompts:0,themes:0},resources:[],canCheckForUpdates:false},{source:"npm:old-package",packageName:"Old npm package",installedPath:"C:/agent/npm/node_modules/old-package",scope:"global",status:"loaded",disabled:false,counts:{extensions:1,skills:0,prompts:0,themes:0},resources:[],canCheckForUpdates:false},...state.extraPackages],standaloneExtensions:[{name:"duplicate widget",path:"C:/user/plugins/unseen-widget/entry.ts",scope:"global",enabled:true},{name:"responses-instructions",path:"C:/user/extensions/responses-instructions.ts",scope:"global",enabled:true},...state.extraExtensions],diagnostics:[],totals:{extensions:3,skills:0,prompts:0,themes:0}});
 }
 if (route.startsWith("/api/agent/")) {
  if (body.type === "get_state") {
   state.stateReads = (state.stateReads || 0) + 1;
   const snapshot = structuredClone(state.runtime || {loaded:[],errors:[]});
   if(state.holdState) await new Promise(resolve => { state.releaseState = resolve; });
   if(state.failState) return Response.json({error:"fixture sleeping"},{status:409});
   return Response.json({success:true,data:{extensionRuntime:snapshot}});
  }
  if(body.type !== "reload") throw new Error("Unexpected agent command: " + body.type);
  state.reloads++;
  return state.failReload ? Response.json({error:"fixture reload failure"},{status:500}) : Response.json({success:true,data:{}});
 }
 throw new Error("Unexpected fetch: " + route);
};
const fixtureRoot = createRoot(document.getElementById("root"));
window.renderFixture = (sessionId = "fixture-session") => fixtureRoot.render(<I18nProvider><PluginsConfig cwd="C:/fixture" sessionId={sessionId} onClose={()=>{}} onOpenSettings={page=>state.navigation.push(page)} embedded /></I18nProvider>);
window.renderFixture();
`;

async function electronMain() {
 const { app, BrowserWindow } = require("electron");
 const fs = require("node:fs/promises");
 const path = require("node:path");
 const { pathToFileURL } = require("node:url");
 const dir = __dirname, checks = [], rendererErrors = [];
 let win;
 const timeout = setTimeout(() => app.exit(2), 60000);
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
  const selectPlugin=async name=>{
   await run(n=>{document.querySelectorAll("#fixture-target").forEach(e=>e.removeAttribute("id"));const e=[...document.querySelectorAll(".config-sidebar-item")].find(e=>e.textContent.includes(n));if(!e)throw Error("Missing plugin "+n);e.id="fixture-target";},name);
   await click("#fixture-target");
  };
  const detailButton=async label=>{
   await run(n=>{document.querySelectorAll("#fixture-button").forEach(e=>e.removeAttribute("id"));const e=[...document.querySelectorAll(".config-detail button")].find(e=>e.textContent.trim()===n);if(!e)throw Error("Missing action "+n);e.id="fixture-button";},label);
   await click("#fixture-button");
  };
  const refresh=()=>click(".config-footer button",0);
  await wait(()=>document.querySelectorAll(".config-sidebar-item").length===6);
  await check("three ordinary groups and same-name user extensions remain visible",()=>{
   const groups=[...document.querySelectorAll(".config-sidebar-group")],text=document.querySelector(".config-sidebar").textContent;
   return groups.length===3&&["本地插件","项目插件","npm 插件"].every(s=>text.includes(s))&&!text.includes("内置")&&!text.includes("duplicate widget")&&text.includes("responses-instructions");
  });
  await check("all package entries have regular switches",()=>document.querySelectorAll(".catalog-flow-row").length===4&&document.querySelectorAll('[role="switch"]').length===5&&!document.querySelector('.catalog-flow-row:last-child [role="switch"]').disabled);
  await run(()=>window.fixture.beforeCheck=window.fixture.reloads);
  await detailButton("检查");
  await settle();
  await check("local check refreshes without mutation or reload",()=>window.fixture.reloads===window.fixture.beforeCheck&&!window.fixture.requests.some(r=>r.route==="/api/plugins/local"&&r.method==="POST"));
  await screenshot("local-package-light-1100");
  await click(".catalog-flow-title",0);
  await wait(()=>!!document.querySelector("textarea")&&!document.querySelector("textarea").disabled);
  await check("friendly entry title and ordinary package controls",()=>{
   const text=document.querySelector(".config-detail").innerText;
   return text.includes("Responses 指令适配")&&text.includes("instructions")&&text.includes("已启用")&&text.includes("更新")&&text.includes("移除")&&!!document.querySelector('label[for="plugin-excluded-providers"]')&&!document.querySelector(".catalog-facts").open;
  });
  await screenshot("local-options-light-1100");
  await click(".catalog-facts > summary");
  await check("details expose package and entry paths",()=>document.querySelector(".catalog-facts").open&&document.querySelector(".catalog-facts").textContent.includes("C:/local/shared/responses.ts"));
  await run(()=>{const e=document.querySelector("textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,"anthropic, google\nopenrouter, google");e.dispatchEvent(new Event("input",{bubbles:true}));window.fixture.failSave=true;});
  await settle();await detailButton("保存");
  await wait(()=>document.body.textContent.includes("fixture save failure"));
  await check("failed option save preserves editable draft",()=>document.querySelector("textarea").value.includes("google")&&!document.querySelector(".config-button-primary").disabled&&window.fixture.options.excludedProviders.length===1);
  await run(()=>{window.fixture.failSave=false;window.fixture.failReload=true;});
  await detailButton("保存");
  await check("option save persists without automatic reload",()=>window.fixture.reloads===0&&window.fixture.options.excludedProviders.length===3);
  await detailButton("重新加载会话");
  await wait(()=>document.body.textContent.includes("fixture reload failure"));
  await check("options use package and entry addresses without enabled",()=>{
   const request=window.fixture.requests.filter(r=>r.route==="/api/plugins/options"&&r.method==="PUT").at(-1);
   return request.body.path==="C:/local/shared"&&request.body.entryPath==="C:/local/shared/responses.ts"&&!("enabled" in request.body)&&JSON.stringify(window.fixture.options.excludedProviders)===JSON.stringify(["anthropic","google","openrouter"]);
  });
  await check("saved options and enabled state survive reload failure",()=>window.fixture.plugins[0].extensions[0].enabled&&document.querySelector("textarea").value==="anthropic\ngoogle\nopenrouter"&&document.querySelectorAll(".config-footer button").length===2);
  await screenshot("local-reload-failure-1100");
  await run(()=>window.fixture.failReload=false);
  await click(".config-footer button",0);
  await wait(()=>!document.body.textContent.includes("fixture reload failure")&&!!document.querySelector("textarea")&&!document.querySelector("textarea").disabled);
  await selectPlugin("Shared entries");await click(".catalog-flow-title",1);
  await check("other entries have no provider options",()=>document.querySelector(".config-detail").textContent.includes("Codemode 编排偏好")&&!document.querySelector("textarea"));
  await run(()=>window.fixture.beforeToggle=window.fixture.reloads);
  await click('[role="switch"]');
  await wait(()=>document.querySelector('[role="switch"]').getAttribute("aria-checked")==="false");
  await check("entry toggle persists only its file without reload",()=>{const r=window.fixture.requests.filter(r=>r.route==="/api/plugins/local"&&r.method==="POST").at(-1);return r.body.entryPath==="C:/local/shared/preference.ts"&&!r.body.enabled&&window.fixture.plugins[0].extensions[0].enabled&&window.fixture.reloads===window.fixture.beforeToggle;});
  await selectPlugin("Shared entries");await click('.catalog-flow-row:last-child [role="switch"]');
  await wait(()=>window.fixture.plugins[0].extensions[3].enabled);
  await check("settings-linked entries can be enabled normally",()=>window.fixture.plugins[0].extensions[3].enabled);
  await detailButton("打开设置");
  await check("existing settings link works",()=>window.fixture.navigation.at(-1)==="mcp");
  await selectPlugin("Unseen widget");
  await check("resolved entry paths count as loaded",()=>document.querySelector(".catalog-state").textContent.includes("已启用")&&!document.querySelector(".catalog-state").textContent.includes("待会话重载"));
  await run(()=>{window.fixture.runtime={loaded:[],errors:[]};});await refresh();
  await wait(()=>document.querySelector(".config-detail").textContent.includes("待会话重载"));
  await screenshot("local-pending-light-1100");
  await run(()=>{window.fixture.runtime={loaded:[],errors:[{path:"C:/user/plugins/unseen-widget/entry.ts",error:"fixture loader exception"}]};});await refresh();
  await wait(()=>document.querySelector(".config-detail").textContent.includes("fixture loader exception"));
  await check("loader failure replaces enabled status",()=>document.querySelector(".catalog-state").textContent.includes("加载失败")&&!document.querySelector(".catalog-state").textContent.includes("已启用"));
  await screenshot("local-load-error-light-1100");
  await run(()=>{window.fixture.before=window.fixture.reloads;window.fixture.failState=true;});await refresh();
  await wait(()=>!document.querySelector(".config-detail").textContent.includes("fixture loader exception"));
  await check("unavailable runtime does not change settings",()=>window.fixture.before===window.fixture.reloads&&window.fixture.plugins[1].enabled);
  await run(()=>window.fixture.failState=false);
  await click('[role="switch"]',0);
  await wait(()=>document.querySelector('[role="switch"]').getAttribute("aria-checked")==="false");
  await check("package toggle applies to the package",()=>{const r=window.fixture.requests.filter(r=>r.route==="/api/plugins/local"&&r.method==="POST").at(-1);return !r.body.enabled&&!("entryPath" in r.body);});
  await run(()=>{window.fixture.runtime={loaded:[{path:"C:/user/plugins/unseen-widget/entry.ts"}],errors:[]};});await refresh();
  await run(()=>{window.fixture.failReload=true;window.fixture.beforeToggle=window.fixture.reloads;});await click('[role="switch"]',0);
  await check("package enable requires explicit reload",()=>window.fixture.plugins[1].enabled&&window.fixture.reloads===window.fixture.beforeToggle);
  await detailButton("重新加载会话");
  await wait(()=>document.body.textContent.includes("fixture reload failure"));
  await check("toggle persists enabled state and status despite reload failure",()=>window.fixture.plugins[1].enabled&&document.querySelector('[role="switch"]').getAttribute("aria-checked")==="true"&&document.querySelector(".catalog-state").textContent.includes("已启用")&&document.querySelectorAll(".config-footer button").length===2);
  await run(()=>window.fixture.failReload=false);await click(".config-footer button",0);
  await wait(()=>!document.body.textContent.includes("fixture reload failure"));
  await selectPlugin("Broken manifest");
  await check("invalid manifest blocks enable but exposes remove",()=>document.querySelector('[role="switch"]').disabled&&[...document.querySelectorAll(".config-detail button")].some(e=>e.textContent==="移除"));
  await selectPlugin("Shared entries");await click(".catalog-flow-title",0);
  await run(()=>window.fixture.failMutation=true);await detailButton("更新");
  await wait(()=>document.body.textContent.includes("fixture local modifications"));
  await check("update conflict keeps data without extra confirmation",()=>window.fixture.plugins[0].version==="1.0.0"&&!window.fixture.confirmations&&!!document.querySelector("textarea"));
  await run(()=>{window.fixture.failMutation=false;window.fixture.beforeUpdate=window.fixture.reloads;});await detailButton("更新");
  await wait(()=>document.body.textContent.includes("插件已更新")||document.body.textContent.includes("包已更新")||window.fixture.plugins[0].version==="1.1.0");
  await wait(()=>!!document.querySelector("textarea")&&!document.querySelector("textarea").disabled);
  await check("entry update targets whole package",()=>{const r=window.fixture.requests.filter(r=>r.route==="/api/plugins/local"&&r.method==="POST").at(-1);return r.body.action==="update"&&r.body.path==="C:/local/shared"&&!("entryPath" in r.body)&&window.fixture.plugins[0].version==="1.1.0"&&window.fixture.reloads===window.fixture.beforeUpdate;});
  for(const dark of [false,true]) {
   await run(d=>{document.documentElement.dataset.theme=d?"dark":"light";document.documentElement.classList.toggle("dark",d);},dark);
   for(const width of [1100,560,360]) {
    win.setContentSize(width,850);await settle();
    await check((dark?"dark":"light")+" "+width+"px: no horizontal overflow",()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector(".config-sidebar").scrollWidth<=document.querySelector(".config-sidebar").clientWidth+1&&document.querySelector("textarea").getBoundingClientRect().right<=innerWidth);
    await screenshot("local-options-"+(dark?"dark":"light")+"-"+width);
   }
  }
  win.setContentSize(1100,800);await settle();
  await run(()=>{window.fixture.failReload=true;window.fixture.beforeRemove=window.fixture.reloads;});await detailButton("移除");
  await wait(()=>!window.fixture.plugins.some(p=>p.path==="C:/local/shared"));
  await check("remove persists without automatic reload",()=>window.fixture.reloads===window.fixture.beforeRemove&&document.querySelectorAll(".config-footer button").length===2);
  await click(".config-footer button",0);
  await wait(()=>document.body.textContent.includes("fixture reload failure"));
  await check("entry remove deletes whole package and keeps reload retry",()=>!window.fixture.plugins.some(p=>p.path==="C:/local/shared")&&!document.querySelector(".config-sidebar").textContent.includes("Shared entries")&&document.querySelectorAll(".config-footer button").length===2);
  await run(()=>window.fixture.failReload=false);await click(".config-footer button",0);
  await wait(()=>!document.body.textContent.includes("fixture reload failure"));
  await run(()=>window.fixture.failCatalog=true);await refresh();
  await wait(()=>document.body.textContent.includes("fixture catalog failure"));
  await check("catalog failure preserves npm management",()=>document.querySelector(".config-sidebar").textContent.includes("Old npm package"));
  await run(()=>{window.fixture.failCatalog=false;window.fixture.extraPackages=[{source:"npm:project-widget",packageName:"Project npm package",scope:"project",installedPath:"C:/fixture/.pi/npm/node_modules/project-widget",status:"loaded",disabled:false,counts:{extensions:1,skills:0,prompts:0,themes:0},resources:[],canCheckForUpdates:true},{source:"git:https://host/widget",packageName:"Git package",scope:"project",installedPath:"C:/fixture/git/widget",status:"loaded",disabled:false,counts:{extensions:1,skills:0,prompts:0,themes:0},resources:[],canCheckForUpdates:true}];});await refresh();
  await wait(()=>!document.body.textContent.includes("fixture catalog failure")&&document.querySelector(".config-sidebar").textContent.includes("Project npm package"));
  await check("project npm retains project scope in npm group and git stays project",()=>{const groups=[...document.querySelectorAll(".config-sidebar-group")];const npm=groups.find(e=>e.textContent.includes("npm 插件")),project=groups.find(e=>e.textContent.includes("项目插件"));return npm.textContent.includes("Project npm package项目")&&project.textContent.includes("Git package")&&!project.textContent.includes("Project npm package");});
  await run(()=>window.fixture.beforeNpm=window.fixture.reloads);
  await click(".config-footer button",0);
  await wait(()=>document.querySelector(".config-footer").textContent.includes("更新全部"));
  await click(".config-footer button",0);
  await wait(()=>window.fixture.requests.some(r=>r.route==="/api/plugins"&&r.body?.action==="update"&&!r.body?.source));
  await check("existing check and update-all commands remain wired",()=>window.fixture.requests.some(r=>r.route==="/api/plugins/check")&&window.fixture.requests.some(r=>r.route==="/api/plugins"&&r.body?.action==="update"&&!r.body?.source));
  await click(".config-list-action");
  await check("installation retains inline form and default global scope",()=>document.querySelector('.catalog-segmented button[aria-pressed="true"]').textContent==="全局"&&!document.querySelector('[role="dialog"]'));
  await run(()=>{const e=document.querySelector("#plugin-source");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,"npm:fixture-installed");e.dispatchEvent(new Event("input",{bubbles:true}));});await settle();await detailButton("安装");
  await wait(()=>window.fixture.requests.some(r=>r.body?.action==="install"));
  await check("existing install command uses global by default",()=>window.fixture.requests.find(r=>r.body?.action==="install").body.scope==="global");
  await check("npm mutations never auto reload",()=>window.fixture.reloads===window.fixture.beforeNpm);
  await click(".config-footer button",0);
  await wait(()=>window.fixture.reloads>window.fixture.beforeNpm);
  await screenshot("plugin-groups-1100");
  await check("no retired builtin endpoint requests",()=>window.fixture.requests.every(r=>r.route!=="/api/plugins/builtins"));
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
 const timeout=setTimeout(()=>child.kill(),70000);
 const code=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);}).finally(()=>clearTimeout(timeout));
 console.log("Browser evidence: "+output);process.exitCode=code===0?0:1;
} catch(error) {console.error(error);console.log("Browser evidence: "+output);process.exitCode=1;}

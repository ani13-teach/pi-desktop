import { build } from "esbuild";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = await mkdtemp(path.join(tmpdir(), "pi-builtin-settings-browser-"));
const fixture = `
import React from "react";
import { createRoot } from "react-dom/client";
import { PluginsConfig } from "${path.join(root, "components/PluginsConfig.tsx").replace(/\\/g, "/")}";
import { I18nProvider } from "${path.join(root, "hooks/useI18n.tsx").replace(/\\/g, "/")}";
localStorage.setItem("pi-locale", "zh-CN");
const state = window.fixture = { requests: [], reloads: 0, failReload: false, failSave: false, errors: [],
  builtins: [{id:"responses-instructions",enabled:true,options:{excludedProviders:["anthropic"]}},
    {id:"codemode-preference",enabled:true},{id:"model-thinking-memory",enabled:false}] };
window.addEventListener("error", e => state.errors.push(e.message));
window.addEventListener("unhandledrejection", e => state.errors.push(String(e.reason)));
window.fetch = async (url, init = {}) => {
 const route = String(url).split("?")[0], body = init.body ? JSON.parse(init.body) : null;
 state.requests.push({ route, method: init.method || "GET", body });
 if (route === "/api/plugins/builtins") {
  if (init.method === "PUT") {
   if (state.failSave) return Response.json({error:"fixture save failure"},{status:500});
   const entry=state.builtins.find(b=>b.id===body.id);Object.assign(entry, body);
  }
  return Response.json({builtins:structuredClone(state.builtins)});
 }
 if (route === "/api/plugins") return Response.json({cwd:"C:/fixture",projectResourcesLoaded:true,packages:[],standaloneExtensions:[],diagnostics:[],totals:{extensions:3,skills:0,prompts:0,themes:0}});
 if (route === "/api/agent/fixture-session") {
  state.reloads++;
  return state.failReload ? Response.json({error:"fixture reload failure"},{status:500}) : Response.json({success:true,data:{}});
 }
 throw new Error("Unexpected fetch: " + route);
};
createRoot(document.getElementById("root")).render(<I18nProvider><PluginsConfig cwd="C:/fixture" sessionId="fixture-session" onClose={()=>{}} embedded /></I18nProvider>);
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
  app.setPath("userData", path.join(dir,"profile"));
  await app.whenReady();
  win = new BrowserWindow({width:1100,height:800,useContentSize:true,show:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.setMenu(null);
  win.webContents.on("console-message", details => {if(details.level === "error")rendererErrors.push(details.message);});
  await win.loadURL(pathToFileURL(path.join(dir,"fixture.html")).href);
  const run = (fn, ...args) => win.webContents.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`);
  const settle = () => run(() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const wait = async (fn) => {const deadline=Date.now()+6000;while(!await run(fn)){if(Date.now()>deadline)throw Error("Timed out: "+fn);await settle();}await settle();};
  const check = async (name, fn) => {const passed=await run(fn);checks.push({name,passed});if(!passed)throw Error(name);};
  const click = async (selector,index=0) => {
   const point=await run((s,i)=>{const e=document.querySelectorAll(s)[i];if(!e||e.disabled)throw Error("Unavailable "+s);e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;if(!e.contains(document.elementFromPoint(x,y)))throw Error("Clipped "+s);return{x:Math.round(x),y:Math.round(y)};},selector,index);
   win.webContents.sendInputEvent({type:"mouseDown",button:"left",clickCount:1,...point});win.webContents.sendInputEvent({type:"mouseUp",button:"left",clickCount:1,...point});await settle();
  };
  const screenshot=async(name)=>{await settle();await fs.writeFile(path.join(dir,name+".png"),(await win.webContents.capturePage()).toPNG());};
  await wait(()=>document.querySelectorAll(".config-sidebar-item").length===3&&document.querySelector("textarea"));
  await check("three builtin entries, provider label, no package actions",()=>document.querySelectorAll(".config-sidebar-item").length===3&&!!document.querySelector('label[for="builtin-excluded-providers"]')&&document.querySelectorAll(".config-detail button").length===2);
  await screenshot("responses-light-1100");
  await click(".config-sidebar-item",1);
  await check("independent codemode selection",()=>!document.querySelector("textarea")&&document.querySelector('[role="switch"]').getAttribute("aria-checked")==="true");
  await click('[role="switch"]');
  await wait(()=>window.fixture.reloads===1&&document.querySelector('[role="switch"]').getAttribute("aria-checked")==="false");
  await check("toggle saves only selected builtin and reloads",()=>window.fixture.builtins[0].enabled&&!window.fixture.builtins[1].enabled&&!window.fixture.builtins[2].enabled&&window.fixture.requests.filter(r=>r.method==="PUT").length===1);
  await click(".config-sidebar-item",2);
  await run(()=>window.fixture.failReload=true);
  await click('[role="switch"]');
  await wait(()=>document.body.textContent.includes("fixture reload failure"));
  await check("reload failure retains enabled setting and retry action",()=>window.fixture.builtins[2].enabled&&document.querySelectorAll(".config-footer button").length>0);
  await screenshot("reload-error-1100");
  await run(()=>window.fixture.failReload=false);
  await click(".config-footer button",0);
  await wait(()=>window.fixture.reloads===3&&!document.body.textContent.includes("fixture reload failure"));
  await click(".config-sidebar-item",0);
  await run(()=>{const e=document.querySelector("textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,"anthropic, google\nopenrouter");e.dispatchEvent(new Event("input",{bubbles:true}));});
  await settle();
  await run(()=>window.fixture.failSave=true);
  await click(".config-detail .config-button-primary");
  await wait(()=>document.body.textContent.includes("fixture save failure"));
  await check("failed save retains editable provider draft",()=>document.querySelector("textarea").value.includes("google")&&!document.querySelector(".config-detail .config-button-primary").disabled);
  await run(()=>window.fixture.failSave=false);
  await click(".config-detail .config-button-primary");
  await wait(()=>window.fixture.reloads===4&&document.querySelector("textarea").value==="anthropic\ngoogle\nopenrouter");
  await check("provider comma/newline values saved and reloaded",()=>JSON.stringify(window.fixture.builtins[0].options.excludedProviders)===JSON.stringify(["anthropic","google","openrouter"]));
  for(const dark of [false,true]) {
   await run(d=>{document.documentElement.dataset.theme=d?"dark":"light";document.documentElement.classList.toggle("dark",d);},dark);
   for(const width of [1100,560,360]) {
    win.setContentSize(width,850);await settle();
    await check(`${dark?"dark":"light"} ${width}px: no horizontal overflow`,()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector("textarea").getBoundingClientRect().right<=innerWidth);
    await screenshot(`responses-${dark?"dark":"light"}-${width}`);
   }
  }
  await check("no renderer errors, no package mutations",()=>window.fixture.errors.length===0&&window.fixture.requests.every(r=>r.route!=="/api/plugins"||r.method==="GET"));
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

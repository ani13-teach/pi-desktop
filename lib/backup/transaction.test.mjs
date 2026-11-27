import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {createHash} from "node:crypto";
import test from "node:test";
import {executeRestore,recoverTransactions,ensurePrivateDirectory} from "./transaction.ts";
import {buildRestorePlan,planRestore} from "./restore-plan.ts";
import {BACKUP_SDK_VERSION} from "./runtime.ts";
import {permissions,fileState,verifyPrivate} from "./platform.ts";
const hash = s=>createHash("sha256").update(s).digest("hex");
async function fixture(t){const home=await fs.mkdtemp(path.join(os.tmpdir(),"pi-restore-tx-"));t.after(()=>fs.rm(home,{recursive:true,force:true}));const agentDir=path.join(home,"agent"),stageDir=path.join(home,"stage");await fs.mkdir(agentDir);await ensurePrivateDirectory(stageDir);await fs.writeFile(path.join(stageDir,"0"),"NEW");const manifest={formatVersion:2,archiveId:"fixture",appVersion:"test",sdkVersion:BACKUP_SDK_VERSION,createdAt:new Date().toISOString(),roots:[{id:"agent",kind:"agent",label:"Agent",originalPath:"old"}],resources:[{id:"auth",rootId:"agent",relativePath:"auth.json",label:"Credentials",kind:"auth",executable:false,sensitive:true,availability:"offlineReady"}],entries:[{path:"agent/auth.json",relativePath:"auth.json",rootId:"agent",resourceId:"auth",kind:"auth",size:3,sha256:hash("NEW")}],warnings:[]};return {home,agentDir,stageDir,manifest,decisions:[{resourceId:"auth",conflict:"replace",activation:"enable"}],configurationConsent:true};}
test("new restore parent directories are protected before files are published",async t=>{const f=await fixture(t);f.manifest.resources[0]={...f.manifest.resources[0],relativePath:"themes/example",kind:"themes"};f.manifest.entries[0]={...f.manifest.entries[0],path:"agent/themes/example/theme.json",relativePath:"themes/example/theme.json",kind:"themes"};await executeRestore(f);for(const relative of ["themes","themes/example"])await verifyPrivate(path.join(f.agentDir,relative),true);});
test("fault after publishing rolls back originals and removes coordination files",async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.agentDir,"auth.json"),"OLD");await assert.rejects(executeRestore({...f,fault:p=>{if(p==="published")throw new Error("injected");}}),/injected/);assert.equal(await fs.readFile(path.join(f.agentDir,"auth.json"),"utf8"),"OLD");assert.deepEqual(await fs.readdir(path.join(f.agentDir,".backup-transactions")),[]);});
test("restart recovers publication without completion record",async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.agentDir,"auth.json"),"OLD");await assert.rejects(executeRestore({...f,fault:p=>{if(p==="published")throw Object.assign(new Error("crash"),{simulatedCrash:true});}}),/crash/);assert.equal(await fs.readFile(path.join(f.agentDir,"auth.json"),"utf8"),"NEW");const r=await recoverTransactions({agentDir:f.agentDir});assert.equal(r.blocked,false,r.warnings.join());assert.equal(r.recovered,1);assert.equal(await fs.readFile(path.join(f.agentDir,"auth.json"),"utf8"),"OLD");});
test("original-moved interruption is recoverable without a published target",async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.agentDir,"auth.json"),"OLD");await assert.rejects(executeRestore({...f,fault:p=>{if(p==="original-moved")throw Object.assign(new Error("crash"),{simulatedCrash:true});}}));const r=await recoverTransactions({agentDir:f.agentDir});assert.equal(r.blocked,false,r.warnings.join());assert.equal(await fs.readFile(path.join(f.agentDir,"auth.json"),"utf8"),"OLD");});
test("external target mutation blocks recovery instead of deleting user changes",async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.agentDir,"auth.json"),"OLD");await assert.rejects(executeRestore({...f,fault:p=>{if(p==="published")throw Object.assign(new Error("crash"),{simulatedCrash:true});}}));await fs.writeFile(path.join(f.agentDir,"auth.json"),"EXTERNAL");const r=await recoverTransactions({agentDir:f.agentDir});assert.equal(r.blocked,true);assert.equal(await fs.readFile(path.join(f.agentDir,"auth.json"),"utf8"),"EXTERNAL");});
test("target state fingerprint rejects changes since preview",async t=>{const f=await fixture(t);const p=await planRestore(f);await fs.writeFile(path.join(f.agentDir,"auth.json"),"OTHER");await assert.rejects(executeRestore({...f,expectedFingerprint:p.fingerprint}),/changed/);assert.equal(await fs.readFile(path.join(f.agentDir,"auth.json"),"utf8"),"OTHER");});
test("UI keys and original absence roll back on partial persistence failure",async t=>{const f=await fixture(t);f.manifest.uiState={"pi-theme":"dark","pi-locale":"zh-CN"};f.decisions.push({resourceId:"ui-preferences",conflict:"replace",activation:"enable"});let state={"pi-theme":"light"};let first=true;const ui={read:async()=>({...state}),write:async next=>{state={...next};if(first){first=false;throw new Error("UI injected");}}};await assert.rejects(executeRestore({...f,ui}),/UI injected/);assert.deepEqual(state,{"pi-theme":"light"});await assert.rejects(fs.stat(path.join(f.agentDir,"auth.json")),{code:"ENOENT"});});
test("executable target-only files are retained and unsafe mixed restore is blocked",async t=>{const f=await fixture(t);f.manifest.resources[0]={...f.manifest.resources[0],id:"skill",relativePath:"skills/example",kind:"skills",executable:true};f.manifest.entries[0]={...f.manifest.entries[0],path:"agent/skills/example/SKILL.md",relativePath:"skills/example/SKILL.md",resourceId:"skill",kind:"skills"};f.decisions[0].resourceId="skill";await fs.mkdir(path.join(f.agentDir,"skills","example"),{recursive:true});await fs.writeFile(path.join(f.agentDir,"skills","example","only.txt"),"PRESERVE");const plan=await planRestore(f);assert.equal(plan.resources[0].blocked,true);await assert.rejects(executeRestore(f),/Blocked/);assert.equal(await fs.readFile(path.join(f.agentDir,"skills","example","only.txt"),"utf8"),"PRESERVE");});
test("commit persistence uncertainty blocks until startup resolves the journal",async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.agentDir,"auth.json"),"OLD");await assert.rejects(executeRestore({...f,fault:p=>{if(p==="commit-persist")throw new Error("write failed");}}),/Recovery required/);assert.equal(await fs.readFile(path.join(f.agentDir,"auth.json"),"utf8"),"NEW");const recovered=await recoverTransactions({agentDir:f.agentDir});assert.equal(recovered.blocked,false,recovered.warnings.join());assert.equal(await fs.readFile(path.join(f.agentDir,"auth.json"),"utf8"),"OLD");});
test("corrupt journal cannot delete originals or write outside approved roots",async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.agentDir,"auth.json"),"OLD");await assert.rejects(executeRestore({...f,fault:p=>{if(p==="published")throw Object.assign(new Error("crash"),{simulatedCrash:true});}}));const base=path.join(f.agentDir,".backup-transactions");const id=(await fs.readdir(base))[0];await fs.writeFile(path.join(base,id,"journal.json"),'{"body":"truncated","hash":"wrong"}');const recovered=await recoverTransactions({agentDir:f.agentDir});assert.equal(recovered.blocked,true);assert.equal(await fs.readFile(path.join(f.agentDir,"auth.json"),"utf8"),"NEW");assert.ok((await fs.readdir(base)).includes(id));});
test("preferences honor keep/replace, preserve target-only keys and defer tool policy",async t=>{const f=await fixture(t);f.manifest.uiState={"pi-theme":"dark","pi-tool-preset":"[]"};let state={"pi-theme":"light","pi-locale":"en"};const ui={read:async()=>({...state}),write:async next=>{state={...next};}};f.decisions.push({resourceId:"ui-preferences",conflict:"keep",activation:"enable"});await executeRestore({...f,ui});assert.deepEqual(state,{"pi-theme":"light","pi-locale":"en"});f.decisions.at(-1).conflict="replace";f.decisions.at(-1).activation="defer";await executeRestore({...f,ui});assert.deepEqual(state,{"pi-theme":"light","pi-locale":"en"});f.decisions.at(-1).activation="enable";await executeRestore({...f,ui});assert.deepEqual(state,{"pi-theme":"dark","pi-tool-preset":"[]","pi-locale":"en"});});
test("startup reverses partially persisted UI preferences before files are loaded",async t=>{const f=await fixture(t);f.manifest.uiState={"pi-theme":"dark","pi-locale":"zh-CN"};f.decisions.push({resourceId:"ui-preferences",conflict:"replace",activation:"enable"});let state={"pi-theme":"light"};const ui={read:async()=>({...state}),write:async next=>{state={...next};}};await assert.rejects(executeRestore({...f,ui,fault:p=>{if(p==="ui-applied")throw Object.assign(new Error("crash"),{simulatedCrash:true});}}));assert.equal(state['pi-theme'],'dark');const recovered=await recoverTransactions({agentDir:f.agentDir,ui});assert.equal(recovered.blocked,false,recovered.warnings.join());assert.deepEqual(state,{"pi-theme":"light"});await assert.rejects(fs.stat(path.join(f.agentDir,"auth.json")),{code:"ENOENT"});});
test("incompatible runtime SDK is rejected before staging or target writes",async t=>{const f=await fixture(t);f.manifest.sdkVersion="999.0.0";await assert.rejects(executeRestore(f),/incompatible/);assert.deepEqual(await fs.readdir(f.agentDir),[]);});
test("mapped resource prefix overlaps are rejected even with a lexically interleaving sibling",async t=>{const f=await fixture(t);await fs.mkdir(path.join(f.agentDir,'skills','a'),{recursive:true});const make=(id,rootId,relativePath)=>({id,rootId,relativePath,label:id,kind:'skills',executable:true,sensitive:false,availability:'offlineReady'});f.manifest.resources.push(make('parent','agent','skills/a'),make('sibling','agent','skills/a-b'),make('nested','external','nested'));f.manifest.roots.push({id:'external',kind:'external',label:'External',originalPath:'/old'});await assert.rejects(planRestore({...f,mappings:{external:path.join(f.agentDir,'skills','a')}}),/Overlapping effective restore/);});
test("link parents and path traversal are refused",async t=>{const f=await fixture(t);f.manifest.entries[0].relativePath="../escape";await assert.rejects(planRestore(f),/Invalid|relative|boundary/);});

test("planning reads archived target content once and retains content and permission fingerprints",async t=>{
  const f=await fixture(t),target=path.join(f.agentDir,"auth.json");
  await fs.writeFile(target,"OLD");
  const originalOpen=fs.open;let reads=0;
  fs.open=async function(file,...args){if(file===target)reads++;return originalOpen.call(this,file,...args);};
  let plan;
  try {plan=await buildRestorePlan(f);} finally {fs.open=originalOpen;}
  assert.equal(reads,1);
  assert.equal(plan.preview.resources[0].blocked,false);
  assert.equal(plan.preview.resources[0].existing,1);
  assert.equal(plan.entries[0].state.hash,hash("OLD"));
  const perms=await permissions(target);
  for(const [key,value] of Object.entries(perms))assert.equal(plan.entries[0].state[key],value);
  assert.equal((await planRestore(f)).fingerprint,plan.preview.fingerprint);
  await fs.writeFile(target,"CHANGED");
  assert.notEqual((await planRestore(f)).fingerprint,plan.preview.fingerprint);
});

async function skillFixture(t) {
  const f=await fixture(t);
  f.manifest.resources[0]={...f.manifest.resources[0],relativePath:"skills/example",kind:"skills",executable:true};
  f.manifest.entries[0]={...f.manifest.entries[0],path:"agent/skills/example/SKILL.md",relativePath:"skills/example/SKILL.md",kind:"skills"};
  const directory=path.join(f.agentDir,"skills","example"),target=path.join(directory,"SKILL.md");
  await fs.mkdir(directory,{recursive:true});
  return {...f,directory,target};
}

for(const mutation of ["content","replace","remove","appear"])test(`planning refuses archived target ${mutation} changes between enumeration and read`,async t=>{
  const f=await skillFixture(t);
  if(mutation!=="appear")await fs.writeFile(f.target,"OLD");
  const readdir=fs.readdir;let visits=0,mutated=false;
  fs.readdir=async function(directory,...args){
    if(directory===f.directory && ++visits===2){
      if(mutation==="replace"||mutation==="remove")await fs.rm(f.target);
      if(mutation!=="remove")await fs.writeFile(f.target,mutation==="content"?"NEW CONTENT":"NEW");
      mutated=true;
    }
    return readdir.call(this,directory,...args);
  };
  let preview;
  try {preview=await planRestore(f);} finally {fs.readdir=readdir;}
  assert.equal(mutated,true);
  assert.equal(preview.resources[0].blocked,true);
  assert.ok(preview.resources[0].warnings.some(warning=>/changed during restore planning/.test(warning)));
});

test("planning rejects mutation after its pre-read stat even if the file handle reads a stable new version",async t=>{
  const f=await skillFixture(t);await fs.writeFile(f.target,"OLD");
  const open=fs.open;let mutated=false;
  fs.open=async function(file,...args){
    if(file===f.target && !mutated){mutated=true;await fs.writeFile(f.target,"STABLE NEW VERSION");}
    return open.call(this,file,...args);
  };
  let preview;
  try {preview=await planRestore(f);} finally {fs.open=open;}
  assert.equal(mutated,true);
  assert.equal(preview.resources[0].blocked,true);
  assert.ok(preview.resources[0].warnings.some(warning=>/changed during restore planning/.test(warning)));
});

test("target-only content and permissions still affect the plan fingerprint",async t=>{
  const f=await skillFixture(t),extra=path.join(f.directory,"only.txt");
  await fs.writeFile(f.target,"OLD");await fs.writeFile(extra,"EXTRA");
  const original=await planRestore(f);
  assert.equal(original.resources[0].blocked,true);
  assert.deepEqual(original.resources[0].extraFiles,["skills/example/only.txt"]);
  await fs.writeFile(extra,"EDITED");
  const changed=await planRestore(f);
  assert.notEqual(changed.fingerprint,original.fingerprint);
  if(process.platform!=="win32")await fs.chmod(extra,0o600);
  else {
    const {protect}=await import("./platform.ts");
    await protect(extra);
  }
  assert.notEqual((await planRestore(f)).fingerprint,changed.fingerprint);
});

test("planning reports a separate stage and cancellation during target reads is not converted to a blocked preview",async t=>{
  const f=await skillFixture(t);await fs.writeFile(f.target,"OLD");
  const progress=[];
  await planRestore({...f,operationId:"plan-progress",progress:update=>progress.push(update)});
  assert.deepEqual(progress.filter(p=>!p.resource).map(p=>[p.operationId,p.phase,p.completed,p.total]),[["plan-progress","plan",0,1],["plan-progress","plan",1,1]]);
  const detail=progress.find(p=>p.resource);
  assert.equal(detail.resource,f.manifest.resources[0].label);
  assert.equal(detail.completed,0);
  assert.ok(detail.checked>0);
  const controller=new AbortController(),open=fs.open;
  fs.open=async function(file,...args){if(file===f.target)controller.abort(new Error("cancelled target planning"));return open.call(this,file,...args);};
  try {await assert.rejects(planRestore({...f,signal:controller.signal}),/cancelled target planning/);} finally {fs.open=open;}
});

for(const name of ["node_modules",".git"])for(const securityPolicy of [false,true])test(`unarchived ${name} blocks ${securityPolicy?"policy":"executable"} mixing without reading its descendants`,async t=>{
  const f=await skillFixture(t);
  if(securityPolicy){
    f.directory=path.join(f.agentDir,"themes","example");f.target=path.join(f.directory,"theme.json");await fs.mkdir(f.directory,{recursive:true});
    f.manifest.resources[0]={...f.manifest.resources[0],relativePath:"themes/example",kind:"themes",executable:false,securityPolicy:true};
    f.manifest.entries[0]={...f.manifest.entries[0],path:"agent/themes/example/theme.json",relativePath:"themes/example/theme.json",kind:"themes"};
  }
  const dependency=path.join(f.directory,name),hidden=path.join(dependency,"package","index.js");
  await fs.mkdir(path.dirname(hidden),{recursive:true});await fs.writeFile(hidden,"EXISTING DEPENDENCY");await fs.writeFile(f.target,"OLD");
  const readdir=fs.readdir,open=fs.open;let traversed=0,reads=0;
  fs.readdir=async function(directory,...args){if(directory===dependency||String(directory).startsWith(dependency+path.sep))traversed++;return readdir.call(this,directory,...args);};
  fs.open=async function(file,...args){if(String(file).startsWith(dependency+path.sep))reads++;return open.call(this,file,...args);};
  let plan;
  try {plan=await buildRestorePlan(f);} finally {fs.readdir=readdir;fs.open=open;}
  assert.equal(traversed,0);assert.equal(reads,0);
  assert.equal(plan.preview.resources[0].blocked,true);
  assert.equal(plan.resourceExists.auth,true);
  assert.match(plan.preview.resources[0].warnings.join(),/Target-only dependency directory/);
  await assert.rejects(executeRestore(f),/Blocked restore resource/);
  assert.equal(await fs.readFile(f.target,"utf8"),"OLD");
  assert.equal(await fs.readFile(hidden,"utf8"),"EXISTING DEPENDENCY");
  assert.ok(!(await fs.readdir(f.agentDir)).includes(".backup-transactions"));
});

test("archived dependency content still receives full state validation",async t=>{
  const f=await skillFixture(t),rel="skills/example/node_modules/package/index.js";
  f.manifest.entries.push({...f.manifest.entries[0],path:"agent/"+rel,relativePath:rel});
  await fs.mkdir(path.dirname(path.join(f.agentDir,rel)),{recursive:true});await fs.writeFile(path.join(f.agentDir,rel),"OLD");
  const plan=await buildRestorePlan(f);
  assert.equal(plan.preview.resources[0].blocked,false);
  assert.equal(plan.entries[1].state.hash,hash("OLD"));
  const before=plan.preview.fingerprint;await fs.writeFile(path.join(f.agentDir,rel),"CHANGED");
  assert.notEqual((await planRestore(f)).fingerprint,before);
});

test("target-only dependency content remains fingerprinted for ordinary data",async t=>{
  const f=await fixture(t);
  f.manifest.resources[0]={...f.manifest.resources[0],relativePath:"themes/example",kind:"themes"};
  f.manifest.entries[0]={...f.manifest.entries[0],path:"agent/themes/example/theme.json",relativePath:"themes/example/theme.json",kind:"themes"};
  const dependency=path.join(f.agentDir,"themes","example","node_modules","only.txt");await fs.mkdir(path.dirname(dependency),{recursive:true});await fs.writeFile(dependency,"OLD");
  const before=await planRestore(f);assert.equal(before.resources[0].blocked,false);
  await fs.writeFile(dependency,"CHANGED");assert.notEqual((await planRestore(f)).fingerprint,before.fingerprint);
});

test("target hashing aborts during streaming and releases its file handle",async t=>{
  const f=await skillFixture(t);await fs.writeFile(f.target,Buffer.alloc(4*1024*1024));
  const controller=new AbortController(),open=fs.open;let handle,stream,bytes=0;
  fs.open=async function(file,...args){
    const h=await open.call(this,file,...args);if(file!==f.target)return h;
    handle=h;const create=h.createReadStream.bind(h);
    h.createReadStream=options=>{stream=create(options);stream.on("data",chunk=>{bytes+=chunk.length;controller.abort(new Error("cancelled streaming"));});return stream;};return h;
  };
  try {await assert.rejects(fileState(f.target,controller.signal),/abort|cancelled/i);}finally{fs.open=open;}
  assert.ok(bytes>0&&bytes<4*1024*1024);assert.equal(stream.destroyed,true);assert.equal(handle.fd,-1);
});

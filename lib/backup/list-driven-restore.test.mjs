import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {createBackup, collectBackup, restoreBackup, recoverTransactions} from "./index.ts";
import {writeArchive} from "./archive.ts";
import {checkpointPath} from "./checkpoints.ts";
import {IDENTITY_FILE} from "./snapshot-rules.ts";
import {permissions} from "./platform.ts";

async function fixture(t) {
  const base=await fs.mkdtemp(path.join(os.tmpdir(),"pi-list-restore-"));
  t.after(()=>fs.rm(base,{recursive:true,force:true}));
  const source=path.join(base,"source"),agentDir=path.join(base,"target"),homeDir=path.join(base,"home"),archivePath=path.join(base,"archive.pibak");
  await Promise.all([source,agentDir,homeDir].map(p=>fs.mkdir(p)));
  return {base,source,agentDir,homeDir,archivePath,
    create:()=>createBackup({agentDir:source,homeDir,outputPath:archivePath,password:"source-password"}),
    restore:extra=>restoreBackup({agentDir,homeDir,archivePath,password:"source-password",checkpointPassword:"device-password",mode:"merge",...extra})};
}
async function put(root,rel,body){const file=path.join(root,rel);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,body);return file;}
function rejectReads(t,predicate){
  const calls=[];
  for(const name of ["open","readFile","readdir"]){const original=fs[name];t.mock.method(fs,name,async function(file,...args){
    const target=path.resolve(String(file));calls.push([name,target]);
    if(predicate(target,name))throw new Error("Unrelated resource accessed: "+target);
    return original.call(this,file,...args);
  });}
  return calls;
}

test("legacy merge never walks same-name tools or unrelated global resources, and rollback is equally scoped",async t=>{
  const f=await fixture(t);
  await put(f.source,"extensions/pi-automode/index.js","INCOMING");
  const collection=await collectBackup({agentDir:f.source,homeDir:f.homeDir});
  collection.manifest.formatVersion=2;delete collection.manifest.snapshot;
  for(const resource of collection.manifest.resources)delete resource.stableId;
  await writeArchive({outputPath:f.archivePath,password:"source-password",collection});
  const old=path.join(f.agentDir,"extensions/pi-automode");
  await put(old,"index.js","LOCAL");await put(old,"node_modules/dependency/index.js","DO NOT READ");
  await put(f.agentDir,"skills/unrelated/SKILL.md","UNRELATED");await put(f.homeDir,".agents/skills/global/SKILL.md","GLOBAL");
  await put(f.agentDir,"settings.json","{BROKEN UNRELATED JSON");
  const global=path.join(f.homeDir,".agents"),unrelated=path.join(f.agentDir,"skills");
  const events=[];
  const calls=rejectReads(t,p=>p===old||p.startsWith(old+path.sep)||p.startsWith(global+path.sep)||p===global||p===unrelated||p.startsWith(unrelated+path.sep)||p===path.join(f.agentDir,"settings.json"));
  let imported,rollback;
  try {
    imported=await f.restore({progress:p=>events.push(p)});
    rollback=await f.restore({mode:"full",archivePath:checkpointPath(f.agentDir,imported.rollbackId),password:"device-password",progress:p=>events.push(p)});
  } finally {t.mock.restoreAll();}
  assert.equal(imported.committed,true);assert.equal(rollback.committed,true);
  assert.ok(!events.some(p=>p.phase==="scan"));
  assert.ok(calls.length>0);
  assert.equal(await fs.readFile(path.join(old,"index.js"),"utf8"),"LOCAL");
  assert.equal(await fs.readFile(path.join(f.agentDir,"settings.json"),"utf8"),"{BROKEN UNRELATED JSON");
  assert.deepEqual(await fs.readdir(path.join(f.agentDir,"extensions")),["pi-automode"]);
});

test("stale UUID metadata cannot overwrite a recreated same-name tool or mix its dependencies",async t=>{
  const f=await fixture(t);await put(f.source,"skills/tool/SKILL.md","ORIGINAL");await f.create();
  await f.restore();
  const tool=path.join(f.agentDir,"skills/tool"), state=await fs.lstat(tool);
  const catalog=JSON.parse(await fs.readFile(path.join(f.agentDir,IDENTITY_FILE),"utf8"));
  const identity=catalog.items.find(item=>item.path===tool);
  assert.ok(identity);assert.equal(identity.dev,state.dev);assert.equal(identity.ino,state.ino);assert.equal(identity.birthtimeMs,state.birthtimeMs);
  // Rename the old directory away rather than relying on inode reuse timing.
  await fs.rename(tool,path.join(f.base,"retired-tool"));
  await put(tool,"SKILL.md","INDEPENDENT NEW TOOL");await put(tool,"node_modules/old/index.js","INDEPENDENT DEPENDENCY");
  const calls=rejectReads(t,p=>p===tool||p.startsWith(tool+path.sep));
  try {assert.equal((await f.restore()).committed,true);} finally {t.mock.restoreAll();}
  assert.ok(!calls.some(([name,p])=>name==="readdir"&&p===tool));
  assert.equal(await fs.readFile(path.join(tool,"SKILL.md"),"utf8"),"INDEPENDENT NEW TOOL");
  const alias=(await fs.readdir(path.join(f.agentDir,"skills"))).find(n=>n.startsWith("tool-backup-"));
  assert.ok(alias);assert.equal(await fs.readFile(path.join(f.agentDir,"skills",alias,"SKILL.md"),"utf8"),"ORIGINAL");
  await assert.rejects(fs.stat(path.join(f.agentDir,"skills",alias,"node_modules")),{code:"ENOENT"});
});

test("full restore does not follow resource declarations or loaded resources into external trees",async t=>{
  const f=await fixture(t);await f.create();
  const external=path.join(f.base,"external");await put(external,"index.js","EXTERNAL");
  await put(f.agentDir,"settings.json",JSON.stringify({extensions:[external]}));
  rejectReads(t,p=>p===external||p.startsWith(external+path.sep));
  try {assert.equal((await f.restore({mode:"full",resourceSnapshot:[{path:external,kind:"extensions"}]})).committed,true);} finally {t.mock.restoreAll();}
  assert.equal(await fs.readFile(path.join(external,"index.js"),"utf8"),"EXTERNAL");
});

test("checkpoint restores raw identity, configuration, device preferences, empty directories and their permissions",async t=>{
  const f=await fixture(t);await f.create();
  const raw=Buffer.from("{not valid JSON\n\0");await put(f.agentDir,IDENTITY_FILE,raw);await put(f.agentDir,"settings.json",raw);
  const empty=path.join(f.agentDir,"skills/old/empty");await fs.mkdir(empty,{recursive:true});
  const originalPermissions=await permissions(empty);
  let state={"pi-theme":"light","pi-desktop:last-custom-cwd":"C:/before"};
  const ui={read:async()=>({...state}),write:async value=>{state={...value};}};
  const result=await f.restore({mode:"full",ui});
  await assert.rejects(fs.stat(empty),{code:"ENOENT"});
  state["pi-desktop:last-custom-cwd"]="C:/after";
  const undo=await f.restore({mode:"full",ui,archivePath:checkpointPath(f.agentDir,result.rollbackId),password:"device-password"});
  assert.equal(undo.committed,true);
  assert.deepEqual(await fs.readFile(path.join(f.agentDir,IDENTITY_FILE)),raw);
  assert.deepEqual(await fs.readFile(path.join(f.agentDir,"settings.json")),raw);
  assert.deepEqual(await permissions(empty),originalPermissions);
  assert.deepEqual(state,{"pi-theme":"light","pi-desktop:last-custom-cwd":"C:/before"});
});

for(const crash of [false,true])test(`directory replay is journaled during ${crash?"startup":"in-process"} rollback`,async t=>{
  const f=await fixture(t);await f.create();const empty=path.join(f.agentDir,"skills/old/empty");await fs.mkdir(empty,{recursive:true});
  const first=await f.restore({mode:"full"});let fault=false;
  await assert.rejects(f.restore({mode:"full",archivePath:checkpointPath(f.agentDir,first.rollbackId),password:"device-password",fault:phase=>{
    if(phase==="before-commit"&&!fault){fault=true;const e=new Error("directory-replay-fault");if(crash)e.simulatedCrash=true;throw e;}
  }}),/directory-replay-fault/);
  if(crash){const recovery=await recoverTransactions({agentDir:f.agentDir});assert.equal(recovery.blocked,false);}
  await assert.rejects(fs.stat(empty),{code:"ENOENT"});
});

test("external archives cannot request internal raw checkpoint restoration",async t=>{
  const f=await fixture(t);await f.create();const result=await f.restore({mode:"full"});
  const copy=path.join(f.base,"copied-checkpoint.pibak");await fs.copyFile(checkpointPath(f.agentDir,result.rollbackId),copy);
  await assert.rejects(f.restore({archivePath:copy,password:"device-password"}),/internal checkpoints|Invalid checkpoint/);
});

for (const phase of ["identities-bound", "prepared"]) test(`new resource identity binding is recoverable after a crash at ${phase}`, async t=>{
  const f=await fixture(t);await put(f.source,"skills/tool/SKILL.md","ORIGINAL");await f.create();
  let injected=false;
  await assert.rejects(f.restore({fault:current=>{
    if(current===phase&&!injected){injected=true;const e=new Error("identity-binding-crash");e.simulatedCrash=true;throw e;}
  }}),/identity-binding-crash/);
  assert.equal(injected,true);
  const recovered=await recoverTransactions({agentDir:f.agentDir});
  assert.equal(recovered.blocked,false);assert.equal(recovered.recovered,1);
  await assert.rejects(fs.stat(path.join(f.agentDir,"skills/tool")),{code:"ENOENT"});
  await assert.rejects(fs.stat(path.join(f.agentDir,IDENTITY_FILE)),{code:"ENOENT"});
});

for (const scope of ["agent", "home"]) test(`empty ${scope} directories survive repeated checkpoint undo and redo without scans`,async t=>{
  const f=await fixture(t);await f.create();
  const empty=scope==="agent"?path.join(f.agentDir,"skills/local/empty"):path.join(f.homeDir,".agents/skills/local/empty");
  await fs.mkdir(empty,{recursive:true});const original=await permissions(empty);
  const initial=await f.restore({mode:"full"});
  await assert.rejects(fs.stat(empty),{code:"ENOENT"});
  const undo=await f.restore({archivePath:checkpointPath(f.agentDir,initial.rollbackId),password:"device-password"});
  assert.deepEqual(await permissions(empty),original);
  const calls=rejectReads(t,()=>false);
  let redo;
  try {redo=await f.restore({archivePath:checkpointPath(f.agentDir,undo.rollbackId),password:"device-password"});}finally{t.mock.restoreAll();}
  assert.ok(!calls.some(([method,p])=>method==="readdir"&&p.startsWith(empty)));
  await assert.rejects(fs.stat(empty),{code:"ENOENT"});
  await f.restore({archivePath:checkpointPath(f.agentDir,redo.rollbackId),password:"device-password"});
  assert.deepEqual(await permissions(empty),original);
});

test("rolled-back directory cleanup retries after a transient failure without discarding its journal",async t=>{
  const f=await fixture(t);await put(f.source,"skills/tool/SKILL.md","ORIGINAL");await f.create();
  await assert.rejects(f.restore({fault:phase=>{
    if(phase==="identities-bound"){const e=new Error("identity-binding-crash");e.simulatedCrash=true;throw e;}
  }}),/identity-binding-crash/);
  const tool=path.join(f.agentDir,"skills/tool"),rmdir=fs.rmdir;
  let injected=false;
  t.mock.method(fs,"rmdir",async function(target,...args){
    if(path.resolve(String(target))===tool&&!injected){injected=true;const e=new Error("temporary directory lock");e.code="EBUSY";throw e;}
    return rmdir.call(this,target,...args);
  });
  let first;
  try{first=await recoverTransactions({agentDir:f.agentDir});}finally{t.mock.restoreAll();}
  assert.equal(injected,true);assert.equal(first.blocked,true);
  const journals=await fs.readdir(path.join(f.agentDir,".backup-transactions"));
  assert.equal(journals.length,1);
  const envelope=JSON.parse(await fs.readFile(path.join(f.agentDir,".backup-transactions",journals[0],"journal.json"),"utf8"));
  assert.equal(JSON.parse(envelope.body).state,"rolledback");
  assert.equal((await fs.stat(tool)).isDirectory(),true);
  const second=await recoverTransactions({agentDir:f.agentDir});
  assert.equal(second.blocked,false);assert.equal(second.recovered,1);
  await assert.rejects(fs.stat(tool),{code:"ENOENT"});
  assert.deepEqual(await fs.readdir(path.join(f.agentDir,".backup-transactions")),[]);
});

test("checkpoint directory replay refuses a directory created after checkpoint capture",async t=>{
  const f=await fixture(t);await f.create();const empty=path.join(f.agentDir,"skills/local/empty");
  await fs.mkdir(empty,{recursive:true});const initial=await f.restore({mode:"full"});
  await assert.rejects(f.restore({archivePath:checkpointPath(f.agentDir,initial.rollbackId),password:"device-password",beforeCommit:async()=>{
    await fs.mkdir(empty,{recursive:true});
  }}),/directory changed after checkpoint/);
  assert.equal((await fs.lstat(empty)).isDirectory(),true);
});

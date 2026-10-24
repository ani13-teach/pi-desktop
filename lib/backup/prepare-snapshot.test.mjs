import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {prepareSnapshot} from "./prepare-snapshot.ts";
import {restoreSnapshot} from "./snapshot.ts";
import {collectRestoreState} from "./restore-state.ts";
import {validateManifest} from "./archive.ts";
import {digest} from "./platform.ts";
import {BACKUP_SDK_VERSION} from "./runtime.ts";
import {IDENTITY_FILE, UNAVAILABLE_DIR, SNAPSHOT_CATEGORIES} from "./snapshot-rules.ts";
const sourceId="11111111-1111-4111-8111-111111111111", priorId="22222222-2222-4222-8222-222222222222", otherId="33333333-3333-4333-8333-333333333333";
const raw=JSON.stringify({providers:{broken:{models:"invalid"}}}), different=JSON.stringify({providers:{older:{models:"invalid"}}});
async function put(root,relative,bytes){const file=path.join(root,relative);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);return file;}
const record=(id,agent,source=sourceId)=>({id,rootKind:"agent",kind:"models",path:path.join(agent,UNAVAILABLE_DIR,id),unavailable:{reason:"Raw configuration",originalTarget:path.join(agent,"models.json"),originalRelativePath:"models.json",originalRootKind:"agent",originalKind:"models",...(source===undefined?{}:{sourceId:source})}});
async function fixture(t,{archived=true,stable=true,active=raw,locals=[[priorId,raw,sourceId]]}={}){
 const base=await fs.mkdtemp(path.join(os.tmpdir(),"prepare-raw-"));t.after(()=>fs.rm(base,{recursive:true,force:true}));const agent=path.join(base,"agent"),home=path.join(base,"home");await fs.mkdir(agent);await fs.mkdir(home);
 const items=[];for(const [id,bytes,source]of locals){await put(agent,`${UNAVAILABLE_DIR}/${id}/models.json`,bytes);items.push(record(id,agent,source));}await put(agent,IDENTITY_FILE,JSON.stringify({version:1,items,entities:[]}));
 const manifest={formatVersion:stable?3:2,archiveId:"synthetic-raw",createdAt:new Date().toISOString(),appVersion:"test",sdkVersion:BACKUP_SDK_VERSION,roots:[{id:"agent",kind:"agent",label:"Agent",originalPath:agent},{id:"home",kind:"home",label:"Home",originalPath:home}],resources:[],entries:[],warnings:[],uiState:{},...(stable?{snapshot:{ruleVersion:1,complete:true,categories:[...SNAPSHOT_CATEGORIES],platform:{os:process.platform,arch:process.arch}}}:{})};
 const bytes=[];
 function add(id,relativePath,data,stableId,kind="models") {manifest.resources.push({id,rootId:"agent",relativePath,label:id,kind,executable:false,sensitive:true,availability:"offlineReady",...(stableId?{stableId}:{})});const file=kind==="models"&&relativePath.startsWith(UNAVAILABLE_DIR+"/")?relativePath+"/models.json":relativePath;manifest.entries.push({resourceId:id,rootId:"agent",relativePath:file,path:"agent/"+file,kind,size:Buffer.byteLength(data),sha256:digest(data)});bytes.push(data);}
 if(active!==null)add("incoming-models","models.json",active,stable?sourceId:undefined);
 if(archived)add("resource-"+priorId,`${UNAVAILABLE_DIR}/${priorId}`,raw,priorId);
 add("identity-catalog",IDENTITY_FILE,JSON.stringify({version:1,items:archived?[record(priorId,agent)]:[],entities:[]}),undefined,"configuration");
 validateManifest(manifest);
 let round=0;
 const stage=async()=>{const directory=path.join(base,"stage-"+round++);await fs.mkdir(directory);for(const [index,data]of bytes.entries())await fs.writeFile(path.join(directory,String(index)),data);return directory;};
 const prepare=async(mode="merge")=>{const directory=await stage(),roots={agent};const current=await collectRestoreState({agentDir:agent,homeDir:home,manifest,roots,mode,indexOnly:true});assert.deepEqual(current.preview.blockers,[]);const result=await prepareSnapshot({agentDir:agent,mode},manifest,directory,current,roots);validateManifest(result.manifest);for(const [index,entry]of result.manifest.entries.entries()){const data=await fs.readFile(path.join(directory,String(index)));assert.equal(data.length,entry.size);assert.equal(digest(data),entry.sha256);}return {...result,stage:directory,current};};
 const restore=async(mode="merge",extra={})=>restoreSnapshot({agentDir:agent,homeDir:home,mode,checkpointPassword:"synthetic-checkpoint",...extra},structuredClone(manifest),await stage());
 const catalog=async()=>JSON.parse(await fs.readFile(path.join(agent,IDENTITY_FILE),"utf8"));
 return {base,agent,home,manifest,stage,prepare,restore,catalog};
}
function quarantines(manifest){return manifest.resources.filter(r=>r.relativePath.startsWith(UNAVAILABLE_DIR+"/"));}
test("archive raw copy plus same-source catalog reuses one descriptor and preserves stage indices",async t=>{
 const f=await fixture(t);const result=await f.prepare();assert.equal(quarantines(result.manifest).length,1);assert.equal(quarantines(result.manifest)[0].stableId,priorId);assert.equal(result.manifest.entries.length,3);assert.deepEqual(JSON.parse(await fs.readFile(path.join(result.stage,"0"),"utf8")),{providers:{}});assert.equal(await fs.readFile(path.join(result.stage,"1"),"utf8"),raw);
});
test("different local bytes sharing archive UUID survive and repeated imports do not grow",async t=>{
 const f=await fixture(t,{locals:[[priorId,different,sourceId]]});for(let i=0;i<3;i++){const result=await f.restore();assert.equal(result.committed,true);const items=(await f.catalog()).items.filter(i=>i.unavailable?.sourceId===sourceId);assert.equal(items.length,2,JSON.stringify({round:i,items}));const contents=await Promise.all(items.map(i=>fs.readFile(path.join(i.path,"models.json"),"utf8")));assert.deepEqual(contents.sort(),[raw,different].sort());assert.equal(await fs.readFile(path.join(f.agent,UNAVAILABLE_DIR,priorId,"models.json"),"utf8"),different);}
});
test("all same-source candidates are searched instead of growing after the first mismatch",async t=>{
 const f=await fixture(t,{archived:false,locals:[[priorId,different,sourceId],[otherId,raw,sourceId]]});for(let i=0;i<2;i++){await f.restore();const items=(await f.catalog()).items.filter(i=>i.unavailable?.sourceId===sourceId);assert.equal(items.length,2);assert.ok(items.some(i=>i.id===otherId));}
});
test("missing stableId cannot match a catalog record with missing sourceId",async t=>{
 const f=await fixture(t,{archived:false,stable:false,locals:[[priorId,raw,sourceId]]});const catalog=await f.catalog();delete catalog.items[0].unavailable.sourceId;await put(f.agent,IDENTITY_FILE,JSON.stringify(catalog));const result=await f.prepare();const copies=quarantines(result.manifest);assert.equal(copies.length,1);assert.notEqual(copies[0].stableId,priorId);
});
test("full retains only related historical versions, not unrelated quarantine",async t=>{
 const unrelated="44444444-4444-4444-8444-444444444444";const f=await fixture(t,{locals:[[priorId,different,sourceId],[otherId,"UNRELATED",unrelated]]});assert.equal((await f.restore("full")).committed,true);const items=(await f.catalog()).items.filter(i=>i.unavailable);assert.equal(items.length,2);assert.ok(items.every(i=>i.unavailable.sourceId===sourceId));assert.equal(await fs.readFile(path.join(f.agent,UNAVAILABLE_DIR,priorId,"models.json"),"utf8"),different);await assert.rejects(fs.stat(path.join(f.agent,UNAVAILABLE_DIR,otherId,"models.json")),{code:"ENOENT"});
});
test("a publication fault rolls back raw copies, active configuration and catalog",async t=>{
 const f=await fixture(t,{locals:[[priorId,different,sourceId]]});const before=await fs.readFile(path.join(f.agent,IDENTITY_FILE));let injected=false;await assert.rejects(f.restore("merge",{fault:phase=>{if(phase==="published"&&!injected){injected=true;throw new Error("raw-copy-fault");}}}),/raw-copy-fault/);assert.equal(injected,true);assert.deepEqual(await fs.readFile(path.join(f.agent,IDENTITY_FILE)),before);assert.equal(await fs.readFile(path.join(f.agent,UNAVAILABLE_DIR,priorId,"models.json"),"utf8"),different);assert.deepEqual(await fs.readdir(path.join(f.agent,UNAVAILABLE_DIR)),[priorId]);await assert.rejects(fs.stat(path.join(f.agent,"models.json")),{code:"ENOENT"});
});
for(const mode of ["merge","full"])for(const active of [JSON.stringify({providers:{}}),null])test(`${mode} standalone archive quarantine preserves UUID conflicts and related history (${active===null?"no active config":"valid active config"})`,async t=>{
 const unrelatedSource="44444444-4444-4444-8444-444444444444",unrelatedId="55555555-5555-4555-8555-555555555555",history=JSON.stringify({providers:{historical:{models:"invalid"}}});
 const f=await fixture(t,{active,locals:[[priorId,different,sourceId],[otherId,history,sourceId],[unrelatedId,"UNRELATED",unrelatedSource]]});
 const prepared=await f.prepare(mode);assert.equal(quarantines(prepared.manifest).length,3);assert.equal(await fs.readFile(path.join(f.agent,UNAVAILABLE_DIR,priorId,"models.json"),"utf8"),different);
 let ids;
 for(let round=0;round<3;round++){
  assert.equal((await f.restore(mode)).committed,true);const related=(await f.catalog()).items.filter(item=>item.unavailable?.sourceId===sourceId);assert.equal(related.length,3);
  const next=related.map(item=>item.id).sort();if(ids)assert.deepEqual(next,ids);ids=next;
  assert.deepEqual((await Promise.all(related.map(item=>fs.readFile(path.join(item.path,"models.json"),"utf8")))).sort(),[raw,different,history].sort());
 }
 if(mode==="full"){await assert.rejects(fs.stat(path.join(f.agent,UNAVAILABLE_DIR,unrelatedId,"models.json")),{code:"ENOENT"});assert.ok(!(await f.catalog()).items.some(item=>item.id===unrelatedId));}
 else assert.equal(await fs.readFile(path.join(f.agent,UNAVAILABLE_DIR,unrelatedId,"models.json"),"utf8"),"UNRELATED");
});
for(const shape of ["multiple-files","nested-directory","linked-directory"])test(`fallback refuses a ${shape} catalog candidate`,async t=>{
 const f=await fixture(t,{archived:false,locals:[[otherId,raw,sourceId]]}),base=path.join(f.agent,UNAVAILABLE_DIR,otherId);
 if(shape==="multiple-files")await put(base,"extra.txt","EXTRA");
 if(shape==="nested-directory"){await fs.rm(path.join(base,"models.json"));await put(base,"models.json/nested.txt",raw);}
 if(shape==="linked-directory"){const outside=path.join(f.base,"outside");await fs.rename(base,outside);await fs.symlink(outside,base,process.platform==="win32"?"junction":"dir");}
 if(shape==="linked-directory")await assert.rejects(f.prepare(),/Link\/reparse|Reparse parent/);
 else {const result=await f.prepare();assert.ok(quarantines(result.manifest).every(resource=>resource.stableId!==otherId));assert.equal(quarantines(result.manifest).length,1);}
});
test("internal prepared-manifest errors are fixed and do not expose archive authentication or config",async t=>{
 const f=await fixture(t,{locals:[]});const invalid=structuredClone(f.manifest);invalid.resources[0].stableId=priorId;let error;try{await restoreSnapshot({agentDir:f.agent,homeDir:f.home,mode:"merge",checkpointPassword:"synthetic"},invalid,await f.stage());}catch(e){error=e;}assert.ok(error);assert.equal(error.message,"PREPARED_SNAPSHOT_INVALID");assert.equal(error.cause,undefined);assert.ok(!error.message.includes(raw));
});

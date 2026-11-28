import assert from "node:assert/strict";
import {createCipheriv,createDecipheriv} from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import test from "node:test";
import {build} from "esbuild";
const bundled=await build({entryPoints:[fileURLToPath(new URL('./backup-controller.ts',import.meta.url))],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
const {BackupController}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
async function fixture(t){const home=await fs.mkdtemp(path.join(os.tmpdir(),"pi-backup-controller-"));t.after(()=>fs.rm(home,{recursive:true,force:true}));const agent=path.join(home,'agent'),target=path.join(home,'target'),userHome=path.join(home,'user');await Promise.all([agent,target,userHome].map(p=>fs.mkdir(p)));await fs.writeFile(path.join(agent,'auth.json'),'{"key":"SYNTHETIC"}');let current=agent,uiState={'pi-theme':'dark'},frozen=false,blocked=false;const events=[];const host={homeDir:userHome,appVersion:'test',applicationDir:path.join(home,'application'),pickProjects:async()=>[],pickMapping:async()=>target,pickArchive:async()=>path.join(home,'archive.pibak'),saveArchive:async()=>path.join(home,'archive.pibak'),info:async()=>({agentDir:current,cwd:home}),stopped:async work=>work(current,{resources:[],sessionDirs:[],warnings:[]}),ui:{read:async()=>({...uiState}),write:async s=>{uiState={...s};}},progress:(_owner,p)=>events.push(p),freezeUi:async v=>{frozen=v;},recoveryRequired:()=>{blocked=true;},checkpointPassword:async()=>"synthetic-device-password",stopRuntime:async()=>{},activate:async()=>({warnings:[],generation:"synthetic-generation"})};const controller=new BackupController(host);t.after(()=>controller.release(1));return{home,agent,target,controller,events,host,setTarget:()=>{current=target;uiState={'pi-theme':'light'};},state:()=>({uiState,frozen,blocked})};}
test('native selection token ownership, password confirmation and no-password inspection',async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.home,'archive.pibak'),'selected-file');const selected=await f.controller.inspect(1,{kind:'select'});assert.ok(selected.token);await assert.rejects(f.controller.inspect(2,{kind:'unlock',token:selected.token,password:'test-password',operationId:'other'}),/expired/);await assert.rejects(f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'',operationId:'empty'}),/password/);const scan=await f.controller.scan(1,{projectTokens:[],operationId:'scan',uiState:{}});await assert.rejects(f.controller.export(1,{token:scan.token,password:'test-password',confirmPassword:'wrong',operationId:'export',acknowledgeWarnings:true}),/match/);});
test('full controller flow freezes preferences, restores effective credentials and releases unlock key',async t=>{const f=await fixture(t);const scan=await f.controller.scan(1,{projectTokens:[],operationId:'scan',uiState:{'pi-theme':'dark'}});await f.controller.export(1,{token:scan.token,password:'test-password',confirmPassword:'test-password',operationId:'export',acknowledgeWarnings:true});f.setTarget();const selected=await f.controller.inspect(1,{kind:'select'});const unlocked=await f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'test-password',operationId:'unlock'});const result=await f.controller.restore(1,{token:selected.token,mode:'full',operationId:'restore',planFingerprint:unlocked.preview.fingerprint});assert.equal(result.committed,true);assert.equal(JSON.parse(await fs.readFile(path.join(f.target,'auth.json'),'utf8')).key,'SYNTHETIC');assert.deepEqual(f.state(),{uiState:{'pi-theme':'dark'},frozen:false,blocked:false});await assert.rejects(f.controller.restore(1,{token:selected.token,decisions:[],configurationConsent:true,operationId:'again',planFingerprint:'stale'}),/expired/);assert.ok(f.events.some(p=>p.phase==='export'));const unlockEvents=f.events.filter(p=>p.operationId==='unlock');const firstPlan=unlockEvents.findIndex(p=>p.phase==='plan');assert.ok(firstPlan>0);assert.ok(unlockEvents.slice(0,firstPlan).every(p=>p.phase==='verify'));assert.deepEqual(unlockEvents[firstPlan],{operationId:'unlock',phase:'plan',completed:unlocked.preview.resources.length,total:unlocked.preview.resources.length});assert.equal(unlockEvents.filter(p=>p.phase==='plan').length,1);assert.ok(unlocked.preview.resources.every(r=>r.existing===0&&r.extraFiles.length===0));});
test('failed archive authentication never emits a manifest preview',async t=>{const f=await fixture(t);const scan=await f.controller.scan(1,{projectTokens:[],operationId:'scan',uiState:{'pi-theme':'dark'}});await f.controller.export(1,{token:scan.token,password:'test-password',confirmPassword:'test-password',operationId:'export',acknowledgeWarnings:true});const selected=await f.controller.inspect(1,{kind:'select'});await assert.rejects(f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'wrong-password',operationId:'bad-unlock'}));assert.ok(!f.events.some(p=>p.operationId==='bad-unlock'&&p.phase==='plan'));});
test('cancellation after authentication prevents retained manifest preview and unlock access',async t=>{const f=await fixture(t);const scan=await f.controller.scan(1,{projectTokens:[],operationId:'scan',uiState:{'pi-theme':'dark'}});await f.controller.export(1,{token:scan.token,password:'test-password',confirmPassword:'test-password',operationId:'export',acknowledgeWarnings:true});const selected=await f.controller.inspect(1,{kind:'select'});f.host.progress=(_owner,p)=>{f.events.push(p);if(p.operationId==='cancel-plan'&&p.phase==='plan')void f.controller.cancel(1,{operationId:'cancel-plan'});};await assert.rejects(f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'test-password',operationId:'cancel-plan'}),/BACKUP_CANCELLED/);await assert.rejects(f.controller.restore(1,{token:selected.token,decisions:[],configurationConsent:true,operationId:'restore',planFingerprint:'unused'}),/Invalid restore plan/);});
test('unlock reads only the selected archive, not target files, home resources or preferences',async t=>{
  const f=await fixture(t);await f.controller.create(1,{password:'test-password',confirmPassword:'test-password',operationId:'create'});f.setTarget();
  await fs.mkdir(path.join(f.target,'extensions','local','node_modules'),{recursive:true});
  await fs.writeFile(path.join(f.target,'extensions','local','node_modules','dependency.js'),'LOCAL EXECUTABLE');
  await fs.mkdir(path.join(f.host.homeDir,'.agents','skills','local'),{recursive:true});
  await fs.writeFile(path.join(f.host.homeDir,'.agents','skills','local','SKILL.md'),'LOCAL SKILL');
  const selected=await f.controller.inspect(1,{kind:'select'}),calls=[];
  f.host.ui.read=async()=>{throw new Error('Unlock must not read UI preferences');};
  for(const name of ['open','readFile','readdir','stat','lstat','access','realpath']){
    const original=fs[name];t.mock.method(fs,name,function(file,...args){calls.push({name,file:String(file)});return original.call(this,file,...args);});
  }
  let unlocked;
  try{unlocked=await f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'test-password',operationId:'archive-only'});}
  finally{t.mock.restoreAll();}
  assert.ok(calls.some(call=>call.name==='open'));
  assert.ok(calls.every(call=>path.resolve(call.file)===path.join(f.home,'archive.pibak')),JSON.stringify(calls));
  assert.ok(unlocked.preview.resources.every(r=>r.existing===0&&r.extraFiles.length===0&&!r.blocked));
  const fingerprint=unlocked.preview.fingerprint;
  await fs.writeFile(path.join(f.target,'auth.json'),'LOCAL MODIFICATION');
  const again=await f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'test-password',operationId:'inspect-again'});
  assert.equal(again.preview.fingerprint,fingerprint);
});
test('project restore stays in automatic managed roots and refuses obsolete remapping',async t=>{
  const f=await fixture(t),project=path.join(f.home,'project');
  await fs.mkdir(path.join(project,'.pi','skills','saved'),{recursive:true});
  await fs.writeFile(path.join(project,'.pi','skills','saved','SKILL.md'),'---\nname: saved\ndescription: saved\n---\nSaved');
  f.host.pickProjects=async()=>[project];
  const picked=await f.controller.selectProjects(1);
  const scan=await f.controller.scan(1,{projectTokens:picked.projects.map(p=>p.token),operationId:'scan-project',uiState:{'pi-theme':'dark'}});
  await f.controller.export(1,{token:scan.token,password:'test-password',confirmPassword:'test-password',operationId:'export-project',acknowledgeWarnings:true});
  f.setTarget();const selected=await f.controller.inspect(1,{kind:'select'});
  const unlocked=await f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'test-password',operationId:'unlock-project'});
  const root=unlocked.preview.roots.find(r=>r.kind==='project');assert.ok(root);
  assert.ok(root.originalPath.startsWith(path.join(f.target,'backup-managed')));
  f.host.ui.read=async()=>{throw new Error('Mapping must not read preferences');};
  const calls=[];
  for(const name of ['open','readFile','readdir','stat','lstat','access','realpath'])t.mock.method(fs,name,(...args)=>{calls.push([name,args[0]]);throw new Error('Mapping must not scan destination');});
  try{await assert.rejects(f.controller.map(1,{token:selected.token,rootId:root.id}),/受管目录/);}finally{t.mock.restoreAll();}
  assert.deepEqual(calls,[]);
  const again=await f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'test-password',operationId:'unlock-mapped'});
  assert.equal(again.preview.fingerprint,unlocked.preview.fingerprint);
});
test('restore rejects a stale preview token and accepts mode choice after local changes',async t=>{
  const f=await fixture(t);await f.controller.create(1,{password:'test-password',confirmPassword:'test-password',operationId:'create'});f.setTarget();
  const selected=await f.controller.inspect(1,{kind:'select'}),unlocked=await f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'test-password',operationId:'unlock'});
  await assert.rejects(f.controller.restore(1,{token:selected.token,mode:'merge',operationId:'stale',planFingerprint:'wrong'}),/Invalid restore plan/);
  await fs.writeFile(path.join(f.target,'auth.json'),'{}');
  const result=await f.controller.restore(1,{token:selected.token,mode:'merge',operationId:'restore',planFingerprint:unlocked.preview.fingerprint});
  assert.equal(result.committed,true);
  assert.equal(JSON.parse(await fs.readFile(path.join(f.target,'auth.json'),'utf8')).key,'SYNTHETIC');
});
test('archive hash remains bound after unlock and failed restore releases its key',async t=>{
  const f=await fixture(t);await f.controller.create(1,{password:'test-password',confirmPassword:'test-password',operationId:'create'});f.setTarget();
  const selected=await f.controller.inspect(1,{kind:'select'}),unlocked=await f.controller.inspect(1,{kind:'unlock',token:selected.token,password:'test-password',operationId:'unlock'});
  const key=f.controller.sessions.get(selected.token).key;
  const file=path.join(f.home,'archive.pibak'),bytes=await fs.readFile(file),header=Buffer.from(bytes.subarray(0,48));
  const decipher=createDecipheriv('aes-256-gcm',key,header.subarray(36));decipher.setAAD(header);decipher.setAuthTag(bytes.subarray(-16));
  const plaintext=Buffer.concat([decipher.update(bytes.subarray(48,-16)),decipher.final()]);
  header[36]^=1;
  const cipher=createCipheriv('aes-256-gcm',key,header.subarray(36));cipher.setAAD(header);
  await fs.writeFile(file,Buffer.concat([header,cipher.update(plaintext),cipher.final(),cipher.getAuthTag()]));
  await assert.rejects(f.controller.restore(1,{token:selected.token,mode:'merge',operationId:'changed-archive',planFingerprint:unlocked.preview.fingerprint}),/Backup changed after preview/);
  assert.ok(key.every(byte=>byte===0));
  await assert.rejects(f.controller.restore(1,{token:selected.token,mode:'merge',operationId:'expired',planFingerprint:unlocked.preview.fingerprint}),/expired/);
});
test('cancel and navigation release selected archive tokens',async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.home,'archive.pibak'),'selected-file');const s=await f.controller.inspect(1,{kind:'select'});await f.controller.cancel(1,{token:s.token});await assert.rejects(f.controller.inspect(1,{kind:'unlock',token:s.token,password:'pw',operationId:'expired'}),/expired/);const s2=await f.controller.inspect(1,{kind:'select'});f.controller.release(1);await assert.rejects(f.controller.inspect(1,{kind:'unlock',token:s2.token,password:'pw',operationId:'navigation'}),/expired/);});

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
const bundled = await build({entryPoints:['desktop/backup-controller.ts'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
const {BackupController} = await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const activation = await build({entryPoints:['desktop/backup-activation.ts'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
const {readRuntimeIntent,writeRuntimeIntent} = await import('data:text/javascript;base64,'+Buffer.from(activation.outputFiles[0].text).toString('base64'));
const library = await build({entryPoints:['lib/backup/index.ts'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
const {readArchive,checkpointPath} = await import('data:text/javascript;base64,'+Buffer.from(library.outputFiles[0].text).toString('base64'));
const password='synthetic-backup-password',devicePassword='synthetic-device-password';
async function fixture(t) {
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'pi-snapshot-controller-'));
  t.after(()=>fs.rm(base,{recursive:true,force:true}));
  const source=path.join(base,'source'),target=path.join(base,'target'),homeDir=path.join(base,'home'),archive=path.join(base,'snapshot.pibak');
  await Promise.all([source,target,homeDir].map(p=>fs.mkdir(p)));
  await fs.mkdir(path.join(source,'skills','saved'),{recursive:true}); await fs.writeFile(path.join(source,'skills','saved','SKILL.md'),'---\nname: saved\ndescription: saved\n---\nSaved content');
  await fs.mkdir(path.join(target,'skills','old'),{recursive:true}); await fs.writeFile(path.join(target,'skills','old','SKILL.md'),'---\nname: old\ndescription: old\n---\nOld content');
  await fs.writeFile(path.join(source,'auth.json'),JSON.stringify({provider:{type:'api_key',key:'SYNTHETIC_SOURCE_SECRET'}}));
  await fs.writeFile(path.join(target,'auth.json'),JSON.stringify({provider:{type:'api_key',key:'SYNTHETIC_LOCAL_SECRET'}}));
  let current=source,ui={'pi-theme':'dark'},blocked=false,freezes=[],activations=0;
  const progress=[];
  const host={homeDir,appVersion:'test',applicationDir:path.join(base,'application'),pickProjects:async()=>[],pickMapping:async()=>null,pickArchive:async()=>archive,saveArchive:async()=>archive,
    info:async()=>({agentDir:current,cwd:base}),stopped:async(work,signal)=>{signal?.throwIfAborted();return work(current,{resources:[],sessionDirs:[],warnings:[],sessions:[]});},
    ui:{read:async()=>({...ui}),write:async(value)=>{ui={...value};}},progress:(_owner,p)=>progress.push(p),freezeUi:async(value)=>freezes.push(value),
    recoveryRequired:()=>{blocked=true;},checkpointPassword:async()=>devicePassword,stopRuntime:async()=>{},
    activate:async()=>{activations++;assert.ok(await readRuntimeIntent(target),'activation intent must survive until health acknowledgement');return {warnings:[],generation:randomUUID()};}};
  const controller=new BackupController(host);t.after(()=>controller.release(1));
  return {base,source,target,archive,host,controller,progress,state:()=>({ui,blocked,freezes,activations}),
    async export(){return controller.create(1,{password,confirmPassword:password,operationId:randomUUID()});},
    useTarget(){current=target;ui={'pi-theme':'light','pi-chat-content-width':'1200'};},
    async inspect(){const s=await controller.inspect(1,{kind:'select'});const u=await controller.inspect(1,{kind:'unlock',token:s.token,password,operationId:randomUUID()});return {token:s.token,planFingerprint:u.preview.fingerprint,operationId:randomUUID()};}};
}
test('one-click export includes content and validates password before opening native save',async t=>{
  const f=await fixture(t);let picked=0;const pick=f.host.saveArchive;f.host.saveArchive=async()=>{picked++;return pick();};
  await assert.rejects(f.controller.create(1,{password,confirmPassword:'different',operationId:randomUUID()}),/一致/);assert.equal(picked,0);
  const result=await f.export();assert.ok(result.entries>0);assert.equal(picked,1);
  const decoded=await readArchive({archivePath:f.archive,password});try{assert.equal(decoded.manifest.formatVersion,3);assert.ok(decoded.manifest.snapshot.complete);}finally{decoded.key.fill(0);}
});
test('native full restore deletes local-only resources, replaces preferences and verifies runtime before success',async t=>{
  const f=await fixture(t);await f.export();f.useTarget();const input=await f.inspect();
  const result=await f.controller.restore(1,{...input,mode:'full'});
  assert.equal(result.runtimeVerified,true);assert.ok(result.rollbackId);assert.ok(result.deleted>0);
  await assert.rejects(fs.stat(path.join(f.target,'skills','old')),/ENOENT/);assert.match(await fs.readFile(path.join(f.target,'skills','saved','SKILL.md'),'utf8'),/Saved content/);
  assert.deepEqual(f.state().ui,{'pi-theme':'dark'});assert.equal(await readRuntimeIntent(f.target),null);
  const file=checkpointPath(f.target,result.rollbackId);assert.ok(!(await fs.readFile(file)).includes(Buffer.from('SYNTHETIC_LOCAL_SECRET')));
  await assert.rejects(readArchive({archivePath:file,password}),/./);const old=await readArchive({archivePath:file,password:devicePassword});old.key.fill(0);
  assert.ok(f.progress.some(p=>p.phase==='checkpoint'));assert.ok(f.progress.some(p=>p.phase==='reload'&&p.completed===1));
});
test('merge keeps local-only resources and uses the same encrypted checkpoint workflow',async t=>{
  const f=await fixture(t);await f.export();f.useTarget();const result=await f.controller.restore(1,{...await f.inspect(),mode:'merge'});
  assert.equal(result.runtimeVerified,true);assert.ok(result.rollbackId);assert.ok(await fs.stat(path.join(f.target,'skills','old','SKILL.md')));assert.ok(await fs.stat(path.join(f.target,'skills','saved','SKILL.md')));
  assert.equal(f.state().ui['pi-chat-content-width'],'1200');
});
test('default native restore cannot bypass automatic checkpoint using old decision payload',async t=>{
  const f=await fixture(t);await f.export();f.useTarget();
  const result=await f.controller.restore(1,{...await f.inspect(),decisions:[],configurationConsent:false});assert.ok(result.rollbackId);assert.equal(result.runtimeVerified,true);
});
test('core runtime failure automatically rolls back bytes and preferences without exposing secrets',async t=>{
  const f=await fixture(t);await f.export();f.useTarget();let calls=0;f.host.activate=async()=>{assert.ok(await readRuntimeIntent(f.target));if(++calls===1)throw new Error('SYNTHETIC_SECRET_INTERNAL');return {warnings:[],generation:randomUUID()};};
  await assert.rejects(f.controller.restore(1,{...await f.inspect(),mode:'full'}),e=>e.message.includes('已自动恢复')&&!e.message.includes('SYNTHETIC_SECRET'));
  assert.equal(calls,2);assert.ok(await fs.stat(path.join(f.target,'skills','old','SKILL.md')));await assert.rejects(fs.stat(path.join(f.target,'skills','saved')),/ENOENT/);
  assert.equal(JSON.parse(await fs.readFile(path.join(f.target,'auth.json'),'utf8')).provider.key,'SYNTHETIC_LOCAL_SECRET');assert.equal(f.state().ui['pi-theme'],'light');assert.equal(f.state().blocked,false);assert.equal(await readRuntimeIntent(f.target),null);
});
test('failed automatic rollback keeps durable intent and blocks reopening live configuration',async t=>{
  const f=await fixture(t);await f.export();f.useTarget();f.host.activate=async()=>{throw new Error('core failure');};f.host.stopRuntime=async()=>{throw new Error('shutdown failure');};
  await assert.rejects(f.controller.restore(1,{...await f.inspect(),mode:'full'}),/Recovery required/);assert.equal(f.state().blocked,true);assert.ok(await readRuntimeIntent(f.target));
});
test('unavailable device key never starts restore or creates a runtime intent',async t=>{
  const f=await fixture(t);await f.export();f.useTarget();f.host.checkpointPassword=async()=>{throw new Error('secure storage unavailable');};
  await assert.rejects(f.controller.restore(1,{...await f.inspect(),mode:'full'}),/secure storage/);assert.ok(await fs.stat(path.join(f.target,'skills','old','SKILL.md')));assert.equal(await readRuntimeIntent(f.target),null);assert.equal(f.state().activations,0);
});
test('manual rollback is itself transactional and restart recovery handles an unacknowledged commit',async t=>{
  const f=await fixture(t);await f.export();f.useTarget();const restored=await f.controller.restore(1,{...await f.inspect(),mode:'full'});
  const listed=await f.controller.checkpoints(1);assert.ok(listed.checkpoints.some(c=>c.id===restored.rollbackId));
  const rolled=await f.controller.rollback(1,{id:restored.rollbackId,operationId:randomUUID()});assert.equal(rolled.runtimeVerified,true);assert.ok(rolled.rollbackId);assert.ok(await fs.stat(path.join(f.target,'skills','old','SKILL.md')));
  await writeRuntimeIntent(f.target,rolled.rollbackId);assert.equal(await f.controller.recoverPendingRuntime(f.target),true);
  assert.ok(await fs.stat(path.join(f.target,'skills','saved','SKILL.md')));assert.equal(await readRuntimeIntent(f.target),null);assert.equal(await f.controller.recoverPendingRuntime(f.target),false);
});
test('post-commit staging cleanup failure still verifies runtime for restore and manual rollback',async t=>{
  const f=await fixture(t);await f.export();f.useTarget();
  const originalRm=fs.rm;let failures=0;
  fs.rm=async(file,options)=>{if(/^\.backup-restore-full-[a-f0-9-]+$/.test(path.basename(String(file)))){failures++;throw Object.assign(new Error('synthetic Windows file lock'),{code:'EBUSY'});}return originalRm(file,options);};
  try {
    const restored=await f.controller.restore(1,{...await f.inspect(),mode:'full'});
    assert.equal(restored.runtimeVerified,true);assert.ok(restored.warnings.some(w=>w.includes('临时文件')));assert.equal(await readRuntimeIntent(f.target),null);
    const rolled=await f.controller.rollback(1,{id:restored.rollbackId,operationId:randomUUID()});
    assert.equal(rolled.runtimeVerified,true);assert.ok(rolled.warnings.some(w=>w.includes('临时文件')));assert.equal(await readRuntimeIntent(f.target),null);
    assert.equal(f.state().blocked,false);assert.equal(f.state().activations,2);assert.equal(failures,2);
    assert.ok(await fs.stat(path.join(f.target,'skills','old','SKILL.md')));
  } finally {fs.rm=originalRm;}
});
test('checkpoint path traversal and damaged runtime journal fail closed',async t=>{
  const f=await fixture(t);f.useTarget();await assert.rejects(f.controller.rollback(1,{id:'../../auth.json',operationId:randomUUID()}),/Invalid checkpoint/);
  const intent=path.join(f.target,'.backup-history','pending-runtime.json');await fs.mkdir(path.dirname(intent));await fs.writeFile(intent,'{"version":1,"rollbackId":"../auth.json"}',{mode:0o600});
  await assert.rejects(f.controller.recoverPendingRuntime(f.target));assert.ok(await fs.stat(intent));
});

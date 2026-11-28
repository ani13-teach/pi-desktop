import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {StateBackupStorage} from './state-backup-storage.ts';
import {runGitCommand} from '../lib/backup/state-repository.ts';
const code=await build({entryPoints:['desktop/backup-controller.ts'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
const {BackupController}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].text).toString('base64'));
const password='fixture-password-123';
const secure={isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from('fixture-cipher:'+Buffer.from(value).toString('base64')),decryptString:bytes=>Buffer.from(bytes.toString().slice(15),'base64').toString()};
async function fixture(t){
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'pi-state-controller-'));t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const remote=path.join(base,'remote.git');await runGitCommand('git',['init','--bare','-b','main',remote],base);
 const runner=async(command,args,cwd,signal)=>{if(command==='gh')return JSON.stringify({nameWithOwner:'fixture/state',visibility:'PRIVATE',defaultBranchRef:{name:'main'}});if(['fetch','push','ls-remote'].some(c=>args.includes(c)))args=args.map(a=>a==='origin'?remote:a);return runGitCommand(command,args,cwd,signal);};
 const homeDir=path.join(base,'home');await fs.mkdir(homeDir);
 const make=async name=>{
  const agentDir=path.join(base,name,'agent');await fs.mkdir(agentDir,{recursive:true});let ui={},fail=false;const freezes=[];const archive=path.join(base,name+'.pistate');
  const stateStorage=new StateBackupStorage(path.join(base,name,'security'),secure);
  const host={homeDir,appVersion:'test',applicationDir:path.join(base,'app'),stateStorage,stateDirectory:path.join(base,name,'git'),gitRunner:runner,
   pickProjects:async()=>[],pickMapping:async()=>null,pickArchive:async()=>null,saveArchive:async()=>null,pickStateFile:async()=>archive,saveStateFile:async()=>archive,
   info:async()=>({agentDir,cwd:base}),stopped:async(work,signal)=>{signal?.throwIfAborted();return work(agentDir,{resources:[],sessionDirs:[],warnings:[],sessions:[]});},
   ui:{read:async()=>ui,write:async value=>{ui=value;}},progress:()=>{},freezeUi:async value=>{freezes.push(value);},recoveryRequired:()=>assert.fail('recovery blocked'),checkpointPassword:async()=>'device-password',stopRuntime:async()=>{},activate:async()=>{if(fail){fail=false;throw Error('SYNTHETIC_SECRET');}return{generation:randomUUID(),warnings:[]};}};
  const controller=new BackupController(host);t.after(()=>controller.release(1));
  const put=async(rel,content)=>{const p=path.join(agentDir,rel);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,content);};
  return {controller,stateStorage,agentDir,put,archive,freezes,fail(){fail=true;},async configure(primary=true,rememberPassword=true){return controller.stateConfigure(1,{repository:'fixture/state',primary,automatic:false,rememberPassword,password,confirmPassword:password,operationId:randomUUID()});}};
 };
 return{base,make};
}
test('primary uploads and reader restores memory, credentials and can roll back',async t=>{
 const f=await fixture(t),a=await f.make('primary');await a.put('settings.json','{}');await a.put('auth.json','{"demo":{"type":"api_key","key":"SYNTHETIC_SECRET_123456"}}');await a.put('agent-memory/demo/MEMORY.md','saved memory');
 await a.configure();const uploaded=await a.controller.stateSync(1,{operationId:randomUUID()});assert.equal(uploaded.changed,true);const noChange=await a.controller.stateSync(1,{operationId:randomUUID()});assert.equal(noChange.changed,false);
 const b=await f.make('reader');await b.put('auth.json','{"key":"LOCAL"}');await b.put('agent-memory/demo/MEMORY.md','old memory');await b.configure(false);
 await assert.rejects(b.configure(true),/另一台主力/);await assert.rejects(b.controller.stateSync(1,{operationId:randomUUID()}),/主力/);
 const preview=await b.controller.stateInspect(1,{operationId:randomUUID()});assert.ok(preview.token);await assert.rejects(b.controller.stateRestore(2,{token:preview.token,paths:{},allowInstall:false,operationId:randomUUID()}),/expired/);
 const result=await b.controller.stateRestore(1,{token:preview.token,paths:{},allowInstall:false,operationId:randomUUID()});assert.equal(result.runtimeVerified,true);assert.deepEqual(result.stateVerification,{credentials:true,memoryExpected:1,memoryVerified:1,mcp:true});
 assert.equal(await fs.readFile(path.join(b.agentDir,'agent-memory/demo/MEMORY.md'),'utf8'),'saved memory');assert.match(await fs.readFile(path.join(b.agentDir,'auth.json'),'utf8'),/SYNTHETIC_SECRET_123456/);
 await b.controller.rollback(1,{id:result.rollbackId,operationId:randomUUID()});assert.equal(await fs.readFile(path.join(b.agentDir,'agent-memory/demo/MEMORY.md'),'utf8'),'old memory');
 const status=await a.controller.stateStatus();assert.equal(status.passwordSaved,true);assert.equal(status.lastCommit,uploaded.commit);assert.ok(!JSON.stringify(status).includes(password));
});
test('portable file restore rejects wrong password and rolls back failed activation',async t=>{
 const f=await fixture(t),a=await f.make('source');await a.put('auth.json','{"key":"SYNTHETIC_FILE_KEY"}');await a.put('agent-memory/demo/MEMORY.md','from file');
 const created=await a.controller.stateExport(1,{password,confirmPassword:password,operationId:randomUUID()});assert.ok(created.entries>0);
 const b=await f.make('target');await b.put('auth.json','{"key":"LOCAL"}');await fs.copyFile(a.archive,b.archive);
 await assert.rejects(b.controller.stateInspect(1,{source:'file',password:'wrong-password-123',operationId:randomUUID()}),/密码/);
 const preview=await b.controller.stateInspect(1,{source:'file',password,operationId:randomUUID()});b.fail();
 await assert.rejects(b.controller.stateRestore(1,{token:preview.token,password,paths:{},allowInstall:false,operationId:randomUUID()}),/自动恢复/);
 assert.equal(JSON.parse(await fs.readFile(path.join(b.agentDir,'auth.json'),'utf8')).key,'LOCAL');
});
test('a different installed plugin version is preserved and reported explicitly',async t=>{
 const f=await fixture(t),a=await f.make('plugin-source');await a.put('settings.json',JSON.stringify({packages:['npm:demo@1.2.3']}));await a.put('npm/node_modules/demo/package.json',JSON.stringify({name:'demo',version:'1.2.3'}));
 await a.controller.stateExport(1,{password,confirmPassword:password,operationId:randomUUID()});const b=await f.make('plugin-target');await b.put('settings.json',JSON.stringify({packages:['npm:demo@9.9.9']}));await b.put('npm/node_modules/demo/package.json',JSON.stringify({name:'demo',version:'9.9.9'}));await fs.copyFile(a.archive,b.archive);
 const preview=await b.controller.stateInspect(1,{source:'file',password,operationId:randomUUID()});const result=await b.controller.stateRestore(1,{token:preview.token,password,paths:{},allowInstall:false,operationId:randomUUID()});assert.equal(result.extensions[0].status,'unresolved');assert.match(result.extensions[0].message,/9\.9\.9.*1\.2\.3/);assert.equal(JSON.parse(await fs.readFile(path.join(b.agentDir,'settings.json'),'utf8')).packages[0],'npm:demo@9.9.9');
});
test('sensitive metadata failure unfreezes preferences and allows the next export', async t => {
 const f = await fixture(t), a = await f.make('sensitive-metadata'), token = 'sk-fixture123456789012345678901234';
 await a.put('settings.json', '{}'); await a.put('skills/demo/' + token + '.txt', 'ordinary text');
 await assert.rejects(a.controller.stateExport(1, { password, confirmPassword: password, operationId: randomUUID() }), error => {
  assert.match(error.message, /敏感内容检查未通过：manifest\/state\.json/); assert.ok(!error.message.includes(token)); return true;
 });
 assert.deepEqual(a.freezes, [true, false]);
 assert.equal(await fs.stat(a.archive).catch(() => null), null);
 await fs.rm(path.join(a.agentDir, 'skills/demo/' + token + '.txt'));
 const result = await a.controller.stateExport(1, { password, confirmPassword: password, operationId: randomUUID() });
 assert.ok(result.entries > 0); assert.deepEqual(a.freezes, [true, false, true, false]);
});
test('system storage is required only when remembering a password',async t=>{
 const f=await fixture(t),a=await f.make('local');a.stateStorage.storage={...secure,isEncryptionAvailable:()=>false};
 await assert.rejects(a.configure(true,true),/安全存储/);await a.configure(true,false);assert.equal((await a.controller.stateStatus()).passwordSaved,false);
 await assert.rejects(a.controller.stateSync(1,{operationId:randomUUID()}),/请输入/);
});

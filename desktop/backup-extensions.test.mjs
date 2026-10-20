import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {collectBackup,readArchive} from '../lib/backup/index.ts';
import {writeArchive} from '../lib/backup/archive.ts';
import {archiveExtensionBindings} from '../lib/backup/extensions.ts';
const bundled=await build({entryPoints:['desktop/backup-controller.ts'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
const {BackupController}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
async function put(root,rel,value){const file=path.join(root,rel);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,typeof value==='string'?value:JSON.stringify(value));return file;}
async function fixture(t){
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'extension-controller-'));t.after(()=>fs.rm(base,{recursive:true,force:true}));const source=path.join(base,'source'),target=path.join(base,'target'),home=path.join(base,'home'),archive=path.join(base,'backup.pibak');await Promise.all([source,target,home].map(p=>fs.mkdir(p)));
 let current=source,failDownload=true,failActivation=false;const calls=[],events=[];
 const host={homeDir:home,appVersion:'test',applicationDir:path.join(base,'app'),info:async()=>({agentDir:current,cwd:base}),pickProjects:async()=>[],pickMapping:async()=>null,pickArchive:async()=>archive,saveArchive:async()=>archive,stopped:async work=>work(current,{resources:[],sessionDirs:[],warnings:[],sessions:[]}),ui:{read:async()=>({}),write:async()=>{}},progress:(_owner,p)=>events.push(p),freezeUi:async()=>{},recoveryRequired:()=>assert.fail('unexpected recovery block'),checkpointPassword:async()=>'device-password',stopRuntime:async()=>{},activate:async()=>{
   if(failActivation){const value=JSON.parse(await fs.readFile(path.join(target,'settings.json'),'utf8'));if(Object.values(value.backupExtensionSources??{}).some(item=>item.name==='load-fail'))throw new Error('SECRET_ACTIVATION');}return {generation:randomUUID(),warnings:[]};
 },extensionRunner:async(command,args,options)=>{
   calls.push({command,args,options});assert.equal(options.shell,false);assert.ok(options.timeout>0);assert.ok(!Object.values(options.env).includes('SECRET'));assert.ok(args.includes('--ignore-scripts'));assert.ok(args.includes('--no-audit'));assert.ok(args.includes('--no-fund'));
   const spec=args.at(-1),at=spec.lastIndexOf('@'),name=spec.slice(0,at),version=spec.slice(at+1);if(name==='download-fail'&&failDownload)throw new Error('SECRET_COMMAND_URL');const prefix=args[args.indexOf('--prefix')+1];await put(prefix,'node_modules/'+name+'/package.json',{name,version});await put(prefix,'node_modules/'+name+'/main.js','FAKE INSTALL');
 }};
 const controller=new BackupController(host);t.after(()=>controller.release(1));return{base,archive,source,target,home,host,controller,calls,events,setTarget(){current=target;},setDownload(v){failDownload=v;},setActivation(v){failActivation=v;},async export(names,declarations=names.map(name=>'npm:'+name+'@latest')){for(const name of names)await put(source,'npm/node_modules/'+name+'/package.json',{name,version:'1.2.3'});await put(source,'settings.json',{packages:declarations});await controller.create(1,{password:'backup-password',confirmPassword:'backup-password',operationId:randomUUID()});},async restore(){const s=await controller.inspect(1,{kind:'select'});const u=await controller.inspect(1,{kind:'unlock',token:s.token,password:'backup-password',operationId:randomUUID()});return controller.restore(1,{token:s.token,planFingerprint:u.preview.fingerprint,operationId:randomUUID(),mode:'full'});}};
}
test('base commits before isolated fixed installs; disabled exact identity skips; failure does not cancel next item; owner-bound retry rechecks',async t=>{
 const f=await fixture(t);await f.export(['existing','download-fail','good']);await put(f.target,'npm/node_modules/existing/package.json',{name:'existing',version:'9.9.9'});const local={packages:[{source:'npm:existing@9.9.9',extensions:[]}],exclusive:{local:true}};await put(f.target,'settings.json',local);f.setTarget();const result=await f.restore();assert.equal(result.committed,true);assert.deepEqual(result.extensions.map(r=>r.status),['skipped','failed','installed']);assert.equal(f.calls.length,2);assert.equal(f.calls[1].args.at(-1),'good@1.2.3');assert.ok(!JSON.stringify(result).includes('SECRET'));assert.ok(f.events.findIndex(e=>e.phase==='reload'&&e.completed===1)<f.events.findIndex(e=>e.phase==='install'));
 const failed=result.extensions.find(r=>r.status==='failed');await assert.rejects(f.controller.retryExtensions(2,{taskId:result.extensionTaskId,extensionIds:[failed.id],operationId:randomUUID()}),/expired/);await assert.rejects(f.controller.retryExtensions(1,{taskId:result.extensionTaskId,extensionIds:['arbitrary-source'],operationId:randomUUID()}),/无效/);
 f.setDownload(false);const retried=await f.controller.retryExtensions(1,{taskId:result.extensionTaskId,extensionIds:[failed.id],operationId:randomUUID()});assert.equal(f.calls.length,3);assert.equal(retried.extensions.find(r=>r.id===failed.id).status,'installed');assert.equal(retried.committed,true);
 const current=JSON.parse(await fs.readFile(path.join(f.target,'settings.json'),'utf8'));assert.deepEqual(current.packages[0],local.packages[0]);assert.deepEqual(current.exclusive,local.exclusive);
});
test('one activation failure rolls back only that item settings and owned directory, retaining successful sibling',async t=>{
 const f=await fixture(t);await f.export(['good','load-fail']);await put(f.target,'settings.json',{packages:[],exclusive:'KEEP'});f.setTarget();f.setActivation(true);const result=await f.restore();assert.equal(result.committed,true);assert.deepEqual(result.extensions.map(r=>r.status),['installed','failed']);assert.ok(!JSON.stringify(result).includes('SECRET'));const settings=JSON.parse(await fs.readFile(path.join(f.target,'settings.json'),'utf8'));assert.equal(Object.values(settings.backupExtensionSources).length,1);assert.equal(Object.values(settings.backupExtensionSources)[0].name,'good');assert.equal((await fs.readdir(path.join(f.target,'backup-managed/extensions'))).length,1);
});
test('retry sees externally installed disabled matching package and skips without network',async t=>{
 const f=await fixture(t);await f.export(['download-fail']);f.setTarget();const result=await f.restore(),failed=result.extensions[0];await put(f.target,'npm/node_modules/download-fail/package.json',{name:'download-fail',version:'8.8.8'});await put(f.target,'settings.json',{packages:[{source:'npm:download-fail@8.8.8',extensions:[]}]});const retried=await f.controller.retryExtensions(1,{taskId:result.extensionTaskId,extensionIds:[failed.id],operationId:randomUUID()});assert.equal(retried.extensions[0].status,'skipped');assert.equal(f.calls.length,1);
});

test('authenticated declaration filters and disabled patterns survive installation, retry and registry re-export',async t=>{
 const f=await fixture(t),declaration={source:'npm:download-fail@latest',extensions:['!**'],skills:['SKILL.md','!private/**'],prompts:[],themes:['dark.json']};
 await f.export(['download-fail'],[declaration]);f.setTarget();const restored=await f.restore();assert.equal(restored.extensions[0].status,'failed');assert.equal(restored.committed,true);f.setDownload(false);
 const retried=await f.controller.retryExtensions(1,{taskId:restored.extensionTaskId,extensionIds:[restored.extensions[0].id],operationId:randomUUID()});assert.equal(retried.extensions[0].status,'installed');
 const settings=JSON.parse(await fs.readFile(path.join(f.target,'settings.json'),'utf8')),installed=settings.packages.find(item=>typeof item==='object'&&item.source.includes('backup-managed'));
 assert.deepEqual({...installed,source:declaration.source},declaration);assert.notEqual(installed.source,declaration.source);
 const second=path.join(f.base,'second.pibak');f.host.saveArchive=async()=>second;await f.controller.create(1,{password:'backup-password',confirmPassword:'backup-password',operationId:randomUUID()});
 const stage=path.join(f.base,'reexport-stage');await fs.mkdir(stage);const decoded=await readArchive({archivePath:second,password:'backup-password',stageDir:stage});
 try{const bindings=await archiveExtensionBindings(decoded.manifest,stage);assert.equal(bindings.length,1);assert.equal(bindings[0].unresolved,false);assert.deepEqual({...bindings[0].declaration,source:declaration.source},declaration);assert.equal(bindings[0].extension.version,'1.2.3');}finally{decoded.key.fill(0);}
});
for(const ambiguous of [false,true])test('legacy project package never matches or installs into same-name global scope; ambiguous='+ambiguous,async t=>{
 const f=await fixture(t),project=path.join(f.base,'project');await put(project,'.pi/settings.json',{packages:[{source:'npm:scope-demo@1.2.3',extensions:['!**']}]});
 if(ambiguous)await put(f.source,'settings.json',{packages:['npm:scope-demo@1.2.3']});
 const collection=await collectBackup({agentDir:f.source,homeDir:f.home,projectDirs:[project],captureUnavailable:true});await writeArchive({outputPath:f.archive,password:'backup-password',collection});
 const local={packages:[{source:'npm:scope-demo@9.9.9',extensions:[],skills:['!**']}],exclusive:'GLOBAL-KEEP'};await put(f.target,'npm/node_modules/scope-demo/package.json',{name:'scope-demo',version:'9.9.9'});await put(f.target,'settings.json',local);f.setTarget();
 const result=await f.restore();assert.equal(result.committed,true);assert.ok(result.extensions.length);assert.ok(result.extensions.every(item=>item.status==='unresolved'));assert.equal(f.calls.length,0);const after=JSON.parse(await fs.readFile(path.join(f.target,'settings.json'),'utf8'));assert.deepEqual(after.packages,local.packages);assert.equal(after.exclusive,local.exclusive);
});
test('local dependency gaps report retained source without network or blocking independent restoration',async t=>{
 const f=await fixture(t);
 await put(f.source,'settings.json',{theme:'dark',extensions:['extensions/local']});
 await put(f.source,'extensions/local/package.json',{name:'local',version:'1.0.0',dependencies:{missing:'1.2.3'}});
 await put(f.source,'extensions/local/index.js','LOCAL SOURCE');
 await put(f.source,'extensions/local/package-lock.json',{lockfileVersion:3});
 await f.controller.create(1,{password:'backup-password',confirmPassword:'backup-password',operationId:randomUUID()});
 f.setTarget();const result=await f.restore();
 assert.equal(result.committed,true);assert.equal(f.calls.length,0);assert.equal(result.extensions[0].status,'unresolved');
 assert.equal(result.extensions[0].retryable,false);assert.ok(result.extensions[0].message.includes('依赖需要单独安装'));
 const settings=JSON.parse(await fs.readFile(path.join(f.target,'settings.json'),'utf8'));
 assert.equal(settings.theme,'dark');assert.deepEqual(settings.extensions,[]);
 await assert.rejects(fs.stat(path.join(f.target,'extensions/local')),{code:'ENOENT'});
 const catalog=JSON.parse(await fs.readFile(path.join(f.target,'.backup-identities.json'),'utf8'));
 const retained=catalog.items.find(item=>item.unavailable?.originalRelativePath==='extensions/local');
 assert.ok(retained);assert.equal(await fs.readFile(path.join(retained.path,'local/index.js'),'utf8'),'LOCAL SOURCE');
});
test('duplicate legacy external proxies bind once to a uniquely authenticated global declaration',async t=>{
 const f=await fixture(t);await put(f.source,'settings.json',{packages:[{source:'npm:one-demo@1.2.3',extensions:['!**']}]});
 const collection=await collectBackup({agentDir:f.source,homeDir:f.home,captureUnavailable:true}),resource=collection.manifest.resources.find(r=>r.kind==='package');
 collection.manifest.roots.push({id:'legacy-duplicate',kind:'external',label:'Duplicate proxy',originalPath:''});collection.manifest.resources.push({...resource,id:'duplicate-package',rootId:'legacy-duplicate',relativePath:'duplicate'});
 await writeArchive({outputPath:f.archive,password:'backup-password',collection});f.setTarget();const result=await f.restore();assert.equal(result.extensions.length,1);assert.equal(result.extensions[0].status,'installed');assert.equal(f.calls.length,1);const settings=JSON.parse(await fs.readFile(path.join(f.target,'settings.json'),'utf8'));assert.deepEqual(settings.packages[0].extensions,['!**']);
});

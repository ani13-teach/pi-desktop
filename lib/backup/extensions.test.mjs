import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createBackup,readArchive,restoreBackup,collectBackup} from './index.ts';
import {writeArchive,validateManifest} from './archive.ts';
import {archiveExtensionBindings} from './extensions.ts';
import {extensionNodeModules,remoteExtension,sameExtension,installableExtension,normalizeExtension,resourceExtension} from '../../shared/backup-extension-rules.ts';
async function fixture(t){const base=await fs.mkdtemp(path.join(os.tmpdir(),'extension-rules-'));t.after(()=>fs.rm(base,{recursive:true,force:true}));const source=path.join(base,'source'),target=path.join(base,'target'),home=path.join(base,'home');await Promise.all([source,target,home].map(p=>fs.mkdir(p)));return {base,source,target,home,outputPath:path.join(base,'archive.pibak')};}
async function put(root,rel,value){const file=path.join(root,rel);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,typeof value==='string'?value:JSON.stringify(value));return file;}
test('shared identity ignores version, separates source/scope and rejects unfixed or malicious inputs',()=>{
 const a=remoteExtension('npm:demo@latest','1.2.3','agent','demo');assert.equal(a.version,'1.2.3');assert.ok(sameExtension(a,remoteExtension('npm:demo@9.0.0','9.0.0','agent')));assert.ok(!sameExtension(a,{...a,scope:'project'}));assert.ok(!sameExtension(a,{...a,source:'https://example.org/a/b'}));
 for(const source of ['npm:../escape@1.0.0','npm:demo@https://user:SECRET@example.org/a','git:file:///tmp/p','https://user:SECRET@example.org/a/b','https://127.0.0.1/a/b','git:--upload-pack=evil'])assert.equal(remoteExtension(source,undefined,'agent'),undefined,source);
 for(const version of ['latest','^1.0.0','main','1.2'])assert.ok(!installableExtension(remoteExtension('npm:demo@'+version,undefined,'agent')));
 assert.ok(extensionNodeModules('a/NODE_MODULES/x'));assert.ok(!extensionNodeModules('a/node_modules-file'));
});
for(const mode of ['full','merge'])test(`${mode}: actual export/read/restore excludes remote bodies and dependencies while protecting whole existing disabled extension`,async t=>{
 const f=await fixture(t);const pkg='npm/node_modules/demo';await put(f.source,pkg+'/package.json',{name:'demo',version:'1.2.3'});await put(f.source,pkg+'/main.js','REMOTE');await put(f.source,pkg+'/node_modules/transitive/file.js','DO NOT EXPORT');
 await put(f.source,'extensions/local/package.json',{name:'not-npm',version:'2.0.0',dependencies:{dep:'1.0.0'}});await put(f.source,'extensions/local/package-lock.json',{lockfileVersion:3});await put(f.source,'extensions/local/src/main.ts','LOCAL SOURCE');await put(f.source,'extensions/local/src/node_modules/nested/file.js','EXCLUDED');
 await put(f.source,'settings.json',{packages:['npm:demo@latest'],extensions:['extensions/local'],customExtension:{remote:true}});await put(f.source,'models.json',{providers:{}});
 await createBackup({agentDir:f.source,homeDir:f.home,outputPath:f.outputPath,password:'synthetic-password',resourceSnapshot:[{path:path.join(f.source,pkg,'main.js'),kind:'extensions'}]});
 const decoded=await readArchive({archivePath:f.outputPath,password:'synthetic-password'});t.after(()=>decoded.key.fill(0));assert.equal(decoded.manifest.snapshot.ruleVersion,2);const remote=decoded.manifest.resources.find(r=>r.kind==='package');assert.equal(remote.extension.source,'npm:demo');assert.equal(remote.extension.version,'1.2.3');assert.ok(!decoded.manifest.entries.some(e=>extensionNodeModules(e.relativePath)));assert.ok(decoded.manifest.entries.some(e=>e.relativePath.endsWith('local/package-lock.json')));assert.ok(!decoded.manifest.resources.some(r=>r.kind==='extensions'&&r.relativePath==='demo'));
 const keep=await put(f.target,'extensions/existing/node_modules/old/file.js','EXISTING DEPENDENCY');await put(f.target,'extensions/existing/main.js','EXISTING CODE');await put(f.target,'npm/node_modules/demo/package.json',{name:'demo',version:'9.9.9'});await put(f.target,'settings.json',{packages:[{source:'npm:demo@9.9.9',extensions:[]}],extensions:['!extensions/existing'],customExtension:{local:true}});
 const originalReaddir=fs.readdir;const accessed=[];fs.readdir=async function(file,...args){accessed.push(String(file));return originalReaddir.call(this,file,...args);};let result;
 try{result=await restoreBackup({agentDir:f.target,homeDir:f.home,archivePath:f.outputPath,password:'synthetic-password',mode,checkpointPassword:'synthetic-checkpoint'});}finally{fs.readdir=originalReaddir;}
 assert.equal(result.committed,true);assert.equal(await fs.readFile(keep,'utf8'),'EXISTING DEPENDENCY');assert.ok(!accessed.some(p=>p.includes(path.join('extensions','existing'))));const settings=JSON.parse(await fs.readFile(path.join(f.target,'settings.json'),'utf8'));assert.deepEqual(settings.packages,[{source:'npm:demo@9.9.9',extensions:[]}]);assert.ok(settings.extensions.includes('!extensions/existing'));assert.deepEqual(settings.customExtension,{local:true});
});
test('rule1 authenticates original stream before derived dependency filtering and keeps local source',async t=>{
 const f=await fixture(t);await put(f.source,'extensions/local/main.js','LOCAL');await put(f.source,'extensions/local/package.json',{name:'local',version:'1.0.0'});await put(f.source,'extensions/local/node_modules/dep/file.js','OLD DEPENDENCY');
 const collection=await collectBackup({agentDir:f.source,homeDir:f.home,captureUnavailable:true});collection.manifest.snapshot.ruleVersion=1;await writeArchive({outputPath:f.outputPath,password:'synthetic-password',collection});const decoded=await readArchive({archivePath:f.outputPath,password:'synthetic-password'});decoded.key.fill(0);assert.ok(decoded.manifest.entries.some(e=>extensionNodeModules(e.relativePath)));
 const result=await restoreBackup({agentDir:f.target,homeDir:f.home,archivePath:f.outputPath,password:'synthetic-password',mode:'full',checkpointPassword:'synthetic-checkpoint'});assert.equal(result.committed,true);assert.equal(await fs.readFile(path.join(f.target,'extensions/local/main.js'),'utf8'),'LOCAL');await assert.rejects(fs.stat(path.join(f.target,'extensions/local/node_modules')),{code:'ENOENT'});
});

test('shared semantic normalization prevents pinned-source aliases and rejects contradictory identity or scope',async t=>{
 const f=await fixture(t),collection=await collectBackup({agentDir:f.source,homeDir:f.home}),manifest=collection.manifest;
 manifest.roots.push({id:'remote',kind:'external',label:'Remote extension',originalPath:''});
 const resource={id:'remote-package',rootId:'remote',relativePath:'package-demo',label:'demo',kind:'package',executable:true,sensitive:false,availability:'requiresReinstall',source:'npm:demo@1.2.3',version:'1.2.3',extension:{kind:'npm',name:'demo',source:'npm:demo@1.2.3',version:'1.2.3',scope:'agent'}};
 manifest.resources.push(resource);validateManifest(manifest);
 assert.ok(sameExtension(resourceExtension(resource,manifest),remoteExtension('npm:demo','9.9.9','agent')));
 const git={kind:'git',name:'team/Repo',source:'git:https://EXAMPLE.org/team/Repo.git#'+'a'.repeat(40),version:'a'.repeat(40),scope:'agent'};
 assert.equal(normalizeExtension(git,true).source,'https://example.org/team/Repo');
 assert.ok(sameExtension(git,{...git,source:'https://example.org/team/Repo'}));
 assert.equal(normalizeExtension({...git,name:'same-package-display-name'},true),undefined);
 assert.equal(remoteExtension('npm:Demo@1.2.3',undefined,'agent'),undefined);
 for(const patch of [
   {extension:{...resource.extension,name:'different'}},
   {extension:{...resource.extension,kind:'git'}},
   {extension:{...resource.extension,source:'npm:demo@9.9.9'}},
   {extension:{...resource.extension,version:'latest'}},
   {extension:{...resource.extension,version:'1.0.0-01',source:'npm:demo'}},
   {extension:{...resource.extension,version:undefined,source:'npm:demo'},version:undefined,source:'npm:demo'},
   {extension:{...resource.extension,scope:'missing-project'}},
   {extension:{...resource.extension,scope:'../agent'}},
   {source:'npm:other@1.2.3'},
   {source:'npm:demo@latest'},
   {version:'4.5.6'},
 ]){
   const bad=structuredClone(manifest);Object.assign(bad.resources.find(r=>r.id===resource.id),patch);assert.throws(()=>validateManifest(bad));
 }
 const noDescriptor=structuredClone(manifest);delete noDescriptor.resources.find(r=>r.id===resource.id).extension;assert.throws(()=>validateManifest(noDescriptor));
 await writeArchive({outputPath:f.outputPath,password:'semantic-password',collection});
 const read=await readArchive({archivePath:f.outputPath,password:'semantic-password'});try{assert.equal(resourceExtension(read.manifest.resources.find(r=>r.id===resource.id),read.manifest).source,'npm:demo');}finally{read.key.fill(0);}
 const stage=path.join(f.base,'semantic-stage');await fs.mkdir(stage);const staged=await readArchive({archivePath:f.outputPath,password:'semantic-password',stageDir:stage});try{const binding=(await archiveExtensionBindings(staged.manifest,stage))[0];assert.equal(binding.unresolved,true);assert.equal(binding.declaration,undefined);}finally{staged.key.fill(0);}
 const bad=structuredClone(collection);bad.manifest.resources.find(r=>r.id===resource.id).extension.name='wrong';await assert.rejects(writeArchive({outputPath:path.join(f.base,'bad.pibak'),password:'semantic-password',collection:bad}));
});
test('a configured floating npm without installed fixed version blocks export; missing pinned version remains recoverable',async t=>{
 const f=await fixture(t);await put(f.source,'settings.json',{packages:['npm:missing-demo@latest']});
 const collection=await collectBackup({agentDir:f.source,homeDir:f.home});assert.ok(collection.preview.blockers.some(message=>message.includes('fixed recoverable')));
 await assert.rejects(createBackup({agentDir:f.source,homeDir:f.home,outputPath:f.outputPath,password:'synthetic-password'}),/fixed recoverable/);
 await assert.rejects(fs.stat(f.outputPath),{code:'ENOENT'});
 await put(f.source,'settings.json',{packages:['npm:missing-demo@2.3.4']});
 await createBackup({agentDir:f.source,homeDir:f.home,outputPath:f.outputPath,password:'synthetic-password'});
 const read=await readArchive({archivePath:f.outputPath,password:'synthetic-password'});try{const remote=read.manifest.resources.find(r=>r.kind==='package');assert.equal(resourceExtension(remote,read.manifest).version,'2.3.4');}finally{read.key.fill(0);}
});
test('legacy external scope is derived only from authenticated settings and ambiguous global/project sources remain unresolved',async t=>{
 const f=await fixture(t),project=path.join(f.base,'project');await put(project,'.pi/settings.json',{packages:[{source:'npm:shared-demo@1.2.3',extensions:['!**']}]});
 const collection=await collectBackup({agentDir:f.source,homeDir:f.home,projectDirs:[project],captureUnavailable:true});
 assert.equal(collection.manifest.snapshot.ruleVersion,1);await writeArchive({outputPath:f.outputPath,password:'legacy-password',collection});
 const stage=path.join(f.base,'stage');await fs.mkdir(stage);const read=await readArchive({archivePath:f.outputPath,password:'legacy-password',stageDir:stage});
 try{
   const bindings=await archiveExtensionBindings(read.manifest,stage),projectRoot=read.manifest.roots.find(r=>r.kind==='project');assert.ok(bindings.length);assert.ok(bindings.every(item=>item.extension.scope===projectRoot.id&&!item.unresolved));
   const settingsIndex=read.manifest.entries.findIndex(entry=>entry.rootId===read.manifest.roots.find(r=>r.kind==='agent').id&&entry.relativePath==='settings.json');
   assert.equal(settingsIndex,-1);
   const projectSettings=read.manifest.entries.findIndex(entry=>entry.relativePath==='.pi/settings.json');
   const clone=structuredClone(read.manifest),agentRoot=clone.roots.find(r=>r.kind==='agent');
   const extra={...clone.entries[projectSettings],rootId:agentRoot.id,relativePath:'settings.json',path:agentRoot.id+'/settings.json',resourceId:'global-settings'};
   clone.entries.push(extra);clone.resources.push({id:'global-settings',rootId:agentRoot.id,relativePath:'settings.json',label:'Settings',kind:'settings',executable:true,sensitive:true,availability:'offlineReady'});
   await fs.writeFile(path.join(stage,String(clone.entries.length-1)),JSON.stringify({packages:['npm:shared-demo@1.2.3']}));
   const ambiguous=await archiveExtensionBindings(clone,stage);assert.ok(ambiguous.every(item=>item.unresolved&&item.extension===undefined));
   for(const resource of read.manifest.resources.filter(r=>r.kind==='package'))assert.equal(resourceExtension(resource,read.manifest),undefined);
 }finally{read.key.fill(0);}
});

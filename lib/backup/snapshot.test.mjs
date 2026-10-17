import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {createBackup, restoreBackup, readArchive, collectBackup, planRestore, recoverTransactions} from "./index.ts";
import {writeArchive} from "./archive.ts";
import {checkpointPath, listCheckpoints} from "./checkpoints.ts";
import {IDENTITY_FILE, SNAPSHOT_CATEGORIES} from "./snapshot-rules.ts";
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "snapshot-v3-"));
  t.after(() => fs.rm(base,{recursive:true,force:true}));
  const source=path.join(base,"source"), target=path.join(base,"target"), home=path.join(base,"home");
  await Promise.all([source,target,home].map(p=>fs.mkdir(p)));
  const archivePath=path.join(base,"source.pibak");
  return {base,source,target,home,archivePath,create: extra=>createBackup({agentDir:source,homeDir:home,outputPath:archivePath,password:"export-password",...extra}),restore: extra=>restoreBackup({agentDir:target,homeDir:home,archivePath,password:"export-password",mode:"full",checkpointPassword:"checkpoint-secret",...extra})};
}
async function put(root,rel,value){const p=path.join(root,rel);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,value);return p;}
async function missing(p){await assert.rejects(fs.stat(p),e=>e.code==="ENOENT");}
test("v3 empty categories delete owned local files, retain histories/caches and encrypt reversible checkpoint",async t=>{
 const f=await fixture(t);await f.create();
 await put(f.target,"skills/local/SKILL.md","local-only");await put(f.target,"sessions/history.jsonl","history");await put(f.target,"skills/cache/node_modules/x.js","cache");
 const result=await f.restore();assert.equal(result.committed,true);assert.equal(result.deleted,1);assert.ok(result.rollbackId);
 await missing(path.join(f.target,"skills/local/SKILL.md"));assert.equal(await fs.readFile(path.join(f.target,"sessions/history.jsonl"),"utf8"),"history");
 const checkpoint=checkpointPath(f.target,result.rollbackId);const raw=await fs.readFile(checkpoint);assert.equal(raw.subarray(0,8).toString(),"PIDESK02");assert.ok(!raw.includes(Buffer.from("local-only")));
 assert.equal((await listCheckpoints({agentDir:f.target})).length,1);await assert.rejects(readArchive({archivePath:checkpoint,password:"wrong"}));
 const rollback=await f.restore({archivePath:checkpoint,password:"checkpoint-secret"});assert.equal(await fs.readFile(path.join(f.target,"skills/local/SKILL.md"),"utf8"),"local-only");assert.notEqual(rollback.rollbackId,result.rollbackId);
 assert.throws(()=>checkpointPath(f.target,"../escape"));
});
test("missing category proof and legacy full restore cause zero deletion and zero checkpoints",async t=>{
 const f=await fixture(t);const c=await collectBackup({agentDir:f.source,homeDir:f.home});c.manifest.snapshot.categories=c.manifest.snapshot.categories.filter(c=>c!=="skills");
 await writeArchive({outputPath:f.archivePath,password:"export-password",collection:c});await put(f.target,"skills/local/SKILL.md","KEEP");
 await assert.rejects(f.restore(),/category proof/);assert.equal(await fs.readFile(path.join(f.target,"skills/local/SKILL.md"),"utf8"),"KEEP");assert.deepEqual(await listCheckpoints({agentDir:f.target}),[]);
 const legacy=path.join(f.base,"v2.pibak");c.manifest.formatVersion=2;delete c.manifest.snapshot;await writeArchive({outputPath:legacy,password:"export-password",collection:c});await assert.rejects(f.restore({archivePath:legacy}),/category proof/);await f.restore({archivePath:legacy,mode:"merge"});assert.equal(await fs.readFile(path.join(f.target,"skills/local/SKILL.md"),"utf8"),"KEEP");
});
test("merge preserves local unique resources and resolves same-name different UUID without overwriting",async t=>{
 const f=await fixture(t);await put(f.source,"skills/shared/SKILL.md","SOURCE");await f.create();await put(f.target,"skills/shared/SKILL.md","LOCAL");await put(f.target,"skills/unique/SKILL.md","UNIQUE");
 const result=await f.restore({mode:"merge"});assert.equal(result.deleted,0);assert.equal(await fs.readFile(path.join(f.target,"skills/shared/SKILL.md"),"utf8"),"LOCAL");
 const names=await fs.readdir(path.join(f.target,"skills"));const imported=names.find(n=>n.startsWith("shared-"));assert.ok(imported);assert.equal(await fs.readFile(path.join(f.target,"skills",imported,"SKILL.md"),"utf8"),"SOURCE");assert.equal(await fs.readFile(path.join(f.target,"skills/unique/SKILL.md"),"utf8"),"UNIQUE");
 const catalog=JSON.parse(await fs.readFile(path.join(f.target,IDENTITY_FILE),"utf8"));assert.ok(catalog.items.some(i=>i.path.endsWith(imported)));
});
test("foreign external and project actual content auto maps only to managed directories",async t=>{
 const f=await fixture(t);const external=path.join(f.base,"external-tool"),project=path.join(f.base,"project");await put(external,"SKILL.md","EXTERNAL");await put(project,".pi/skills/project/SKILL.md","PROJECT");await put(project,"business.ts","BUSINESS");
 await f.create({projectDirs:[project],resourceSnapshot:[{path:external,kind:"skills"}]});const archive=await readArchive({archivePath:f.archivePath,password:"export-password"});t.after(()=>archive.key.fill(0));
 const preview=await planRestore({manifest:archive.manifest,agentDir:f.target,homeDir:f.home});assert.equal(preview.summary.complete,true);assert.ok(preview.resources.every(r=>r.mapped));
 await fs.rm(external,{recursive:true});await fs.rm(project,{recursive:true});const result=await f.restore();assert.equal(result.committed,true);
 const walk=async p=>{const result=[];for(const name of await fs.readdir(p)){const q=path.join(p,name);if((await fs.stat(q)).isDirectory())result.push(...await walk(q));else result.push([q,await fs.readFile(q,"utf8")]);}return result;};const content=await walk(path.join(f.target,"backup-managed"));assert.ok(content.some(([,v])=>v==="EXTERNAL"));assert.ok(content.some(([,v])=>v==="PROJECT"));assert.ok(!content.some(([,v])=>v==="BUSINESS"));await missing(external);await missing(project);
});
test("wrong password and missing checkpoint password never change current state or history",async t=>{
 const f=await fixture(t);await f.create();await put(f.target,"settings.json",'{"local":1}');
 await assert.rejects(f.restore({password:"wrong"}));await assert.rejects(f.restore({checkpointPassword:undefined}),/checkpoint password/);assert.equal(await fs.readFile(path.join(f.target,"settings.json"),"utf8"),'{"local":1}');assert.deepEqual(await listCheckpoints({agentDir:f.target}),[]);await missing(path.join(f.target,IDENTITY_FILE));
});
test("full replaces portable configuration and UI fields while retaining machine-only fields; merge combines",async t=>{
 const f=await fixture(t);await put(f.source,"settings.json",JSON.stringify({incoming:1,sessionDir:"foreign-history",machineId:"foreign"}));await f.create({uiState:{"pi-thinking-expanded":"false"}});await put(f.target,"settings.json",JSON.stringify({local:2,sessionDir:"my-history",machineId:"local"}));
 let state={"pi-thinking-expanded":"true","pi-sound-enabled":"false"};const ui={read:async()=>({...state}),write:async value=>{state={...value};}};
 await f.restore({ui});assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.target,"settings.json"),"utf8")),{incoming:1,sessionDir:"my-history",machineId:"local"});assert.deepEqual(state,{"pi-thinking-expanded":"false"});
 await put(f.target,"settings.json",JSON.stringify({local:2,sessionDir:"my-history"}));await f.restore({ui,mode:"merge"});assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.target,"settings.json"),"utf8")),{local:2,sessionDir:"my-history",incoming:1});
});
for(const crash of [false,true])test(`delete failure ${crash?"startup":"in-process"} recovery restores bytes and identity catalog`,async t=>{
 const f=await fixture(t);await f.create();await put(f.target,"skills/local/SKILL.md","ORIGINAL");let injected=false;
 await assert.rejects(f.restore({fault:phase=>{if(phase==="deleted"&&!injected){injected=true;const error=new Error("injected");if(crash)error.simulatedCrash=true;throw error;}}}),/injected/);
 if(crash){const recovery=await recoverTransactions({agentDir:f.target});assert.equal(recovery.blocked,false);assert.equal(recovery.recovered,1);}
 assert.equal(await fs.readFile(path.join(f.target,"skills/local/SKILL.md"),"utf8"),"ORIGINAL");await missing(path.join(f.target,IDENTITY_FILE));
});
for (const mode of ["full", "merge"]) test(`${mode} indexes multiple resource kinds before reading mutation content and retains complete undo`, async t => {
 const f = await fixture(t);
 const tools = [["extensions/plugin", "main.js"], ["skills/tool", "SKILL.md"]];
 for (const [directory, filename] of tools) await put(f.source, directory + "/" + filename, "NEW-" + directory);
 await f.create();
 const archive = await readArchive({archivePath: f.archivePath, password: "export-password"});
 const catalog = {version: 1, items: [], entities: []}, watched = new Set();
 for (const [directory, filename] of tools) {
   const target = path.join(f.target, directory);
   watched.add(await put(f.target, directory + "/" + filename, "OLD-" + directory));
   watched.add(await put(f.target, directory + "/old.txt", "OLD-EXTRA"));
   watched.add(await put(f.target, directory + "/settings.json", '{"machineId":"TOOL-DATA"}'));
   watched.add(await put(f.target, directory + "/node_modules/dev-tool/index.js", "OLD-DEPENDENCY"));
   const stat = await fs.lstat(target), incoming = archive.manifest.resources.find(resource => resource.relativePath === directory);
   assert.ok(incoming?.stableId);
   catalog.items.push({id: incoming.stableId, rootKind: "agent", path: target, kind: incoming.kind, dev: stat.dev, ino: stat.ino, birthtimeMs: stat.birthtimeMs});
 }
 archive.key.fill(0);
 await put(f.target, IDENTITY_FILE, JSON.stringify(catalog));
 const unrelated = await put(f.target, "sessions/history.jsonl", "UNRELATED");
 let indexing = true, indexReports = 0;
 const originals = {open: fs.open, readFile: fs.readFile};
 for (const method of Object.keys(originals)) fs[method] = async function(file, ...args) {
   const target = typeof file === "string" ? path.resolve(file) : "";
   assert.notEqual(target, unrelated, "restore must not read session history");
   if (indexing) assert.ok(!watched.has(target), "indexing must not read resource content: " + target);
   return originals[method].call(this, file, ...args);
 };
 let result;
 try {
   result = await f.restore({mode, progress: progress => {
     if (progress.phase === "plan" && progress.total > 0) indexing = false;
     if (progress.phase === "plan" && progress.total === 0 && progress.checked > 0) indexReports++;
   }});
 } finally { Object.assign(fs, originals); }
 assert.equal(result.committed, true); assert.ok(indexReports > 0); assert.equal(indexing, false);
 for (const [directory, filename] of tools) {
   assert.equal(await fs.readFile(path.join(f.target, directory, filename), "utf8"), "NEW-" + directory);
   await missing(path.join(f.target, directory, "old.txt"));
   await missing(path.join(f.target, directory, "settings.json"));
   await missing(path.join(f.target, directory, "node_modules/dev-tool/index.js"));
 }
 const undoPath = checkpointPath(f.target, result.rollbackId);
 await f.restore({archivePath: undoPath, password: "checkpoint-secret"});
 for (const [directory, filename] of tools) {
   assert.equal(await fs.readFile(path.join(f.target, directory, filename), "utf8"), "OLD-" + directory);
   assert.equal(await fs.readFile(path.join(f.target, directory, "old.txt"), "utf8"), "OLD-EXTRA");
   assert.equal(await fs.readFile(path.join(f.target, directory, "settings.json"), "utf8"), '{"machineId":"TOOL-DATA"}');
   assert.equal(await fs.readFile(path.join(f.target, directory, "node_modules/dev-tool/index.js"), "utf8"), "OLD-DEPENDENCY");
 }
 assert.equal(await fs.readFile(unrelated, "utf8"), "UNRELATED");
});
test("full deletion groups old resource files without treating nested configuration names as app settings", async t => {
 const f = await fixture(t); await f.create();
 const contents = new Map([
   ["extensions/obsolete/main.js", "OLD"],
   ["extensions/obsolete/settings.json", '{"machineId":"PLUGIN-DATA"}'],
   ["extensions/obsolete/node_modules/dev-tool/models.json", '{"machineId":"DEPENDENCY-DATA"}'],
   ["skills/obsolete/SKILL.md", "OLD-SKILL"],
   ["skills/obsolete/settings.json", '{"machineId":"SKILL-DATA"}']
 ]);
 for (const [relative, content] of contents) await put(f.target, relative, content);
 const result = await f.restore(); assert.equal(result.deleted, contents.size);
 for (const relative of contents.keys()) await missing(path.join(f.target, relative));
 const checkpoint = checkpointPath(f.target, result.rollbackId);
 const undo = await readArchive({archivePath: checkpoint, password: "checkpoint-secret"});
 try {
   assert.equal(undo.manifest.resources.filter(resource => resource.relativePath === "extensions/obsolete").length, 1);
   assert.equal(undo.manifest.resources.filter(resource => resource.relativePath === "skills/obsolete").length, 1);
 } finally { undo.key.fill(0); }
 await f.restore({archivePath: checkpoint, password: "checkpoint-secret"});
 for (const [relative, content] of contents) assert.equal(await fs.readFile(path.join(f.target, relative), "utf8"), content);
});
test("persistent resource UUID survives rename and preview does not write catalog",async t=>{
 const f=await fixture(t);await put(f.source,"skills/first/SKILL.md","BODY");const scan=await collectBackup({agentDir:f.source,homeDir:f.home});await missing(path.join(f.source,IDENTITY_FILE));await f.create();
 const id=scan.manifest.resources.find(r=>r.kind==="skills").stableId;await fs.rename(path.join(f.source,"skills/first"),path.join(f.source,"skills/renamed"));const after=await collectBackup({agentDir:f.source,homeDir:f.home});assert.equal(after.manifest.resources.find(r=>r.kind==="skills").stableId,id);assert.equal(after.manifest.snapshot.categories.length,SNAPSHOT_CATEGORIES.length);
});

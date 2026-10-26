import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";
const dir=await mkdtemp(join(tmpdir(),"grill-session-delete-"));
const previous=process.env.PI_CODING_AGENT_DIR;process.env.PI_CODING_AGENT_DIR=dir;
test.after(async()=>{if(previous===undefined)delete process.env.PI_CODING_AGENT_DIR;else process.env.PI_CODING_AGENT_DIR=previous;await rm(dir,{recursive:true,force:true});});
const jiti=createJiti(import.meta.url,{tsconfigPaths:true});
const {DELETE}=await jiti.import("./[id]/route.ts");
const {grillDraftStore}=await jiti.import("../../../lib/grill-draft-store.ts");
const {cacheSessionPath}=await jiti.import("../../../lib/session-reader.ts");
const command={type:"grill_draft",action:"read",requestId:"r",revision:"1",clientId:"a",editSeq:1,expectedStamp:null};
const target=scope=>({scope,taskId:"task",screen:"question",fingerprint:"f"});
const read=scope=>grillDraftStore.execute(command,()=>target(scope));
const put=scope=>grillDraftStore.execute({...command,action:"write",draft:{text:scope}},()=>target(scope));
test("DELETE cleanup failure reports partial outcome, invalidates deleted paths and does not claim success",async()=>{
  const id="cleanup-failure",file=join(dir,"cleanup-failure.jsonl");
  await writeFile(file,JSON.stringify({type:"session",version:3,id,timestamp:new Date().toISOString(),cwd:dir})+"\n");
  cacheSessionPath(id,file);await put(id);
  const draftFile=join(dir,"grill-drafts-v2.json"), original=await readFile(draftFile,"utf8");
  await writeFile(draftFile,"{broken store");
  let response;
  try { response=await DELETE(new Request("http://localhost/api/sessions/"+id,{method:"DELETE"}),{params:Promise.resolve({id})}); }
  finally { await writeFile(draftFile,original); }
  const result=await response.json();assert.equal(response.status,500);assert.equal(result.sessionDeleted,true);
  assert.equal(result.code,"session_deleted_draft_cleanup_failed");assert.deepEqual(result.cleanupFailedSessionIds,[id]);
  assert.deepEqual(result.deletedSessionIds,[id]);assert.match(result.error,/Do not retry session deletion/);
  await assert.rejects(readFile(file),{code:"ENOENT"});
  assert.equal(globalThis.__piSessionPathCache.has(id),false);assert.equal((await read(id)).current.text,id);
});
test("successful DELETE clears draft scope including cascaded child; failed DELETE preserves drafts",async()=>{
  const parent="draft-parent", child="draft-child", other="draft-unrelated";
  const parentPath=join(dir,"parent.jsonl"),childPath=join(dir,"child.jsonl");
  const header=id=>({type:"session",version:3,id,timestamp:new Date().toISOString(),cwd:dir});
  await writeFile(parentPath,JSON.stringify(header(parent))+"\n");
  await writeFile(childPath,[JSON.stringify(header(child)),JSON.stringify({type:"custom",customType:"pi-desktop:subagent",id:"meta",parentId:null,timestamp:new Date().toISOString(),data:{version:1,parentSessionId:parent,parentSessionPath:parentPath,profile:"Explore",description:"child"}}),""].join("\n"));
  cacheSessionPath(parent,parentPath);cacheSessionPath(child,childPath);
  await put(parent);await put(child);await put(other);
  const failed=await DELETE(new Request("http://localhost/api/sessions/"+other,{method:"DELETE"}),{params:Promise.resolve({id:other})});
  assert.equal(failed.status,404);assert.equal((await read(other)).current.text,other);
  const response=await DELETE(new Request("http://localhost/api/sessions/"+parent,{method:"DELETE"}),{params:Promise.resolve({id:parent})});
  assert.equal(response.status,200,await response.text());
  assert.equal((await read(parent)).stamp,null);assert.equal((await read(child)).stamp,null);assert.equal((await read(other)).current.text,other);
});

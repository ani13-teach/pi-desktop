import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { GrillDraftStore, GRILL_DRAFT_TTL_MS, GRILL_DRAFT_MAX_ENTRIES, GRILL_DRAFT_MAX_OPTION_LENGTH, draftTarget } = await jiti.import("./grill-draft-store.ts");
const { GrillDraftClient } = await jiti.import("./grill-drafts.ts");
const target = { scope: "chat-a", taskId: "task", screen: "question", stageId: "scope", questionId: "q", fingerprint: "abc" };
const command = (action, expectedStamp = null, extra = {}) => ({ type: "grill_draft", action, requestId: "request", revision: "1", clientId: "a", editSeq: 1, expectedStamp, ...extra });
async function fixture(t, now) {
  const dir = await mkdtemp(join(tmpdir(), "grill-drafts-")); t.after(() => rm(dir, {recursive:true,force:true}));
  const file = join(dir,"v2.json"); const store = new GrillDraftStore(file, now); return { dir, file, store };
}
test("single owner serializes two clients' interleaved writes and conditional deletes", async t => {
  const {store} = await fixture(t);
  const a = await store.execute(command("write", null, {draft:{text:"a"}}), () => target);
  const [b, lateDelete] = await Promise.all([
    store.execute(command("write", a.stamp, {clientId:"b",draft:{text:"b"}}), () => target),
    store.execute(command("clear", a.stamp, {editSeq:2}), () => target),
  ]);
  assert.equal(b.conflict,false); assert.equal(lateDelete.conflict,true); assert.equal(lateDelete.current.text,"b");
  const stale = await store.execute(command("write", a.stamp, {editSeq:3,draft:{text:"late"}}), () => target);
  assert.equal(stale.conflict,true); assert.equal(stale.current.text,"b");
  assert.equal((await store.execute(command("clear", b.stamp, {clientId:"b",editSeq:2}), () => target)).stamp,null);
});
test("old accepted receipt with null stamp cannot clear a newer fingerprint", async t => {
  const {store,file}=await fixture(t);
  assert.equal((await store.execute(command("read"),()=>target)).stamp,null);
  const newer={...target,fingerprint:"new-content"};
  const saved=await store.execute(command("write",null,{clientId:"new-window",draft:{text:"new question draft"}}),()=>newer);
  await store.execute(command("clear",null,{editSeq:2}),()=>target);
  const current=await store.execute(command("read"),()=>newer);
  assert.equal(current.stamp,saved.stamp);assert.equal(current.current.text,"new question draft");
  assert.equal(JSON.parse(await readFile(file,"utf8"))[0].target.fingerprint,"new-content");
});
test("lazy expiry persists on read, observe and unrelated clearScope without rewriting unchanged reads", async t => {
  for(const operation of ["read","observe","clearScope"]){
    let now=1000;const {store,file}=await fixture(t,()=>now);
    await store.execute(command("write",null,{draft:{text:"sensitive expired content"}}),()=>target);
    now+=GRILL_DRAFT_TTL_MS;
    let writes=0;const save=store.save.bind(store);store.save=async rows=>{writes++;await save(rows);};
    const perform=()=>operation==="read"?store.execute(command("read"),()=>target):operation==="observe"?store.observe(target):store.clearScope("unrelated");
    await perform();assert.deepEqual(JSON.parse(await readFile(file,"utf8")),[],operation);
    assert.equal(writes,1);await perform();assert.equal(writes,1,"unchanged operation must not rewrite");
  }
});
test("read persists the 500-row cap and validates option length at write and disk load", async t => {
  const {store,file}=await fixture(t,()=>1000);
  const rows=Array.from({length:GRILL_DRAFT_MAX_ENTRIES+5},(_,i)=>({target:{...target,questionId:String(i)},draft:{text:String(i)},stamp:String(i),updated:1000,clientId:"a",editSeq:1}));
  await writeFile(file,JSON.stringify(rows));await store.execute(command("read"),()=>target);
  assert.equal(JSON.parse(await readFile(file,"utf8")).length,GRILL_DRAFT_MAX_ENTRIES);
  await assert.rejects(store.execute(command("write",null,{draft:{text:"x",option:"a".repeat(GRILL_DRAFT_MAX_OPTION_LENGTH+1)}}),()=>target),/Invalid draft/);
  const saved=await store.execute(command("write",null,{draft:{text:"x",option:"a".repeat(500)}}),()=>target);assert.equal(saved.conflict,false);
  await writeFile(file,JSON.stringify([{...rows[0],draft:{text:"x",option:"a".repeat(GRILL_DRAFT_MAX_OPTION_LENGTH+1)}}]));
  await store.execute(command("read"),()=>target);assert.deepEqual(JSON.parse(await readFile(file,"utf8")),[]);
});
test("two independent clients cannot silently overwrite or clear remote edits; explicit load resolves conflict", async t => {
  const {store} = await fixture(t); const send = c => store.execute(c, () => target);
  const a = new GrillDraftClient("r","1",send), b = new GrillDraftClient("r","1",send);
  await Promise.all([a.load(),b.load()]); await a.save({text:"first"});
  await assert.rejects(b.save({text:"other"}),/conflict/); await assert.rejects(b.flush(),/conflict/);
  assert.equal((await b.load()).text,"first"); await b.save({text:"second"});
  await assert.rejects(a.clear(await a.flush()),/conflict/);
  assert.equal((await a.load()).text,"second");
});
test("same-window edits remain ordered; delayed old response never supplies a remote stamp for clear", async t => {
  const {store} = await fixture(t); let release; let delayed = false;
  const a = new GrillDraftClient("r","1",async c => { const result=await store.execute(c,()=>target); if(c.action==="write"&&!delayed){delayed=true;await new Promise(r=>release=r);} return result; });
  await a.load(); const first=a.save({text:"first"}); const second=a.save({text:"second"});
  while(!release) await new Promise(r=>setImmediate(r)); release(); await Promise.all([first,second]);
  const stamp=await a.flush();
  await store.execute(command("write",stamp,{clientId:"b",draft:{text:"remote"}}),()=>target);
  await assert.rejects(a.clear(stamp),/conflict/);
  assert.equal((await store.execute(command("read"),()=>target)).current.text,"remote");
});
test("content change, terminal task and session cascade cleanup are backend-owned", async t => {
  const {store} = await fixture(t);
  const put = x => store.execute(command("write",null,{draft:{text:"old"}}),()=>x);
  await put(target); await store.observe({...target,fingerprint:"changed"});
  assert.equal((await store.execute(command("read"),()=>target)).stamp,null);
  await put(target); await put({...target,scope:"child"});
  await store.clearScope(target.scope,target.taskId);
  assert.equal((await store.execute(command("read"),()=>target)).stamp,null);
  assert.notEqual((await store.execute(command("read"),()=>({...target,scope:"child"}))).stamp,null);
  await store.clearScope("child"); assert.equal((await store.execute(command("read"),()=>({...target,scope:"child"}))).stamp,null);
  assert.equal((await store.execute(command("write",null,{draft:{text:"obsolete"}}),()=>undefined)).conflict,true);
});
test("30 day lazy expiry and 500 row limit, atomic reload; storage failure is not success", async t => {
  let now=1000; const {store,file,dir} = await fixture(t,()=>now);
  await store.execute(command("write",null,{draft:{text:"persisted"}}),()=>target);
  const loaded = new GrillDraftStore(file,()=>now);
  assert.equal((await loaded.execute(command("read"),()=>target)).current.text,"persisted");
  now += GRILL_DRAFT_TTL_MS;
  assert.equal((await store.execute(command("read"),()=>target)).stamp,null);
  const rows=Array.from({length:GRILL_DRAFT_MAX_ENTRIES+5},(_,i)=>({target:{...target,questionId:String(i)},draft:{text:String(i)},stamp:String(i),updated:now+i,clientId:"a",editSeq:1}));
  await writeFile(file,JSON.stringify(rows)); await store.execute(command("write",null,{draft:{text:"new"}}),()=>target);
  assert.equal(JSON.parse(await readFile(file,"utf8")).length,GRILL_DRAFT_MAX_ENTRIES);
  const blocked=join(dir,"blocked"); await writeFile(blocked,"not a directory");
  const broken=new GrillDraftStore(join(blocked,"v2.json"));
  await assert.rejects(broken.execute(command("write",null,{draft:{text:"x"}}),()=>target));
});
test("backend failure keeps local input for retry, without localStorage; mount is read-only", async () => {
  let down=true; const calls=[]; let saved={current:{text:""},stamp:null,conflict:false};
  const client=new GrillDraftClient("r","1",async c=>{calls.push(c);if(down)throw Error("offline");if(c.action==="write") saved={current:c.draft,stamp:"saved",conflict:false};return saved;});
  await assert.rejects(client.load(),/offline/); await assert.rejects(client.save({text:"in this window"}),/unavailable/);
  await assert.rejects(client.flush(),/unavailable/); down=false; await client.retry(); assert.equal(saved.current.text,"in this window");
  const second=new GrillDraftClient("r","1",async c=>{calls.push(c);assert.equal(c.action,"read");return saved;});
  assert.equal((await second.load()).text,"in this window");
});
test("200ms bounded batching writes only latest burst and flush saves the last edit immediately", async () => {
  const writes=[];const client=new GrillDraftClient("r","1",async c=>{if(c.action==="read")return {current:{text:""},stamp:null,conflict:false};writes.push(c);return {current:c.draft,stamp:String(writes.length),conflict:false};});
  await client.load();const saves=[];
  for(let i=0;i<100;i++)saves.push(client.save({text:"edit-"+i}));
  assert.equal(writes.length,0);await Promise.all(saves);assert.equal(writes.length,1);assert.equal(writes[0].draft.text,"edit-99");
  const last=client.save({text:"last character"});await client.flush();await last;
  assert.equal(writes.length,2);assert.equal(writes[1].draft.text,"last character");
  await new Promise(r=>setTimeout(r,250));assert.equal(writes.length,2);client.dispose();
});
test("dispose cancels pending timers and queued edits without reviving ended requests", async () => {
  let writes=0;const client=new GrillDraftClient("r","1",async c=>{if(c.action==="write")writes++;return {current:{text:""},stamp:null,conflict:false};});
  await client.load();const saved=client.save({text:"pending"});const rejected=assert.rejects(saved,/disposed/);client.dispose();await rejected;
  await new Promise(r=>setTimeout(r,250));assert.equal(writes,0);await assert.rejects(client.flush(),/unavailable/);
});
test("raw 500-character option remains legal and raw 501-character input is still rejected by protocol", async () => {
  const {newSnapshot,putQuestion}=await jiti.import("../builtin/pi-grill-me/src/state.ts");
  const snapshot=newSnapshot({owner:{sessionId:"s",workspace:process.cwd()},token:"t"},"query","reason");
  const input={id:"q",question:"question",options:["a".repeat(500),"other"],recommendation:"a".repeat(500),prerequisites:[]};
  assert.equal(putQuestion(snapshot,input).questions[0].options[0].length,500);
  assert.throws(()=>putQuestion(snapshot,{...input,options:["a".repeat(501),"other"],recommendation:"a".repeat(501)}),/option/);
});
test("backend derives SHA256 identity including stage and exact question content", () => {
  const grill={sessionId:"task",screen:"question",stageId:"stage",questionId:"q",body:"body",actions:[{kind:"answer",option:"a",label:"A"}]};
  const one=draftTarget("scope","title",grill); assert.match(one.fingerprint,/^[a-f0-9]{64}$/);
  assert.notEqual(one.fingerprint,draftTarget("scope","title",{...grill,body:"new"}).fingerprint);
  assert.equal(one.fingerprint,draftTarget("scope","title",{...grill,revision:"2"}).fingerprint);
});

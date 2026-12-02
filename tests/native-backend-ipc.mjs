import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { NativeFrameDecoder, encodeNativeFrame } from "../desktop/native-transport.ts";

test("standalone backend serves framed requests without Electron and exits on EOF", { timeout: 30_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "pi-native-ipc-"));
  const child = spawn(process.execPath, ["dist/main/backend.mjs"], {
    env: { ...process.env, PI_CODING_AGENT_DIR: dir, PI_NATIVE_TRANSPORT: "stdio" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let logs = "";
  child.stderr.on("data", b => { logs = (logs + b).slice(-10_000); });
  let id = 0;
  const pending = new Map();
  const decoder = new NativeFrameDecoder(message => {
    if (message.kind !== "response") return;
    const { id, ...reply } = message.envelope;
    pending.get(id)?.(reply); pending.delete(id);
  });
  child.stdout.on("data", b => decoder.push(b));
  function call(method, params = {}) {
    const requestId = String(++id);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout ${method}: ${logs}`)), 15_000);
      pending.set(requestId, reply => { clearTimeout(timer); resolve(reply); });
      child.stdin.write(encodeNativeFrame({ kind: "request", envelope: { id: requestId, method, params } }));
    });
  }
  try {
    const info = await call("app.info");
    assert.equal(info.ok, true, logs);
    assert.equal(info.result.electron, null);
    assert.equal(info.result.pid, child.pid);
    const composer=await call("native.composer-ui",{operation:"history",messages:[{role:"user",content:"中文🙂"},{role:"assistant",content:"ignore"},{role:"user",content:"中文🙂"}]});assert.equal(composer.ok,true);assert.deepEqual(composer.result,{history:["中文🙂"]});
    const at=await call("native.composer-ui",{operation:"insert-file",text:"前面 @src 后面",prefix:"前面 @src",entry:{path:"src/中文.ts",isDir:false}});assert.equal(at.ok,true);assert.equal(at.result.text,"前面 @src/中文.ts  后面");assert.equal(at.result.cursorByte,Buffer.byteLength("前面 @src/中文.ts "));
    assert.equal((await call("native.composer-ui",{operation:"files",prefix:"@",files:[1]})).ok,false);
    const slash=await call("native.composer-ui",{operation:"slash",text:"/",commands:[],dormancy:{},locale:"zh-CN",streaming:true});assert.equal(slash.ok,true);assert.deepEqual(slash.result.commands.map(command=>command.name),["copy","session"]);assert.ok(slash.result.commands.every(command=>command.displayDescription));
    const timestamp=1767225600000, date=new Date(timestamp);
    const times=await call("native.message-times",{timestamps:[timestamp],locale:"zh-CN"});
    assert.equal(times.ok,true,JSON.stringify(times));
    const current=new Date();
    const today=date.getFullYear()===current.getFullYear()&&date.getMonth()===current.getMonth()&&date.getDate()===current.getDate();
    const clock=date.toLocaleTimeString(["zh-CN"],{hour:"2-digit",minute:"2-digit"});
    assert.deepEqual(times.result,[{timestamp,label:today?clock:`${date.toLocaleDateString(["zh-CN"],{month:"short",day:"numeric",year:date.getFullYear()!==current.getFullYear()?"numeric":undefined})} ${clock}`}]);
    assert.equal((await call("native.message-times",{timestamps:Array(1001).fill(timestamp)})).ok,false);
    const response = await call("http.request", { method: "GET", url: "/api/sessions" });
    assert.equal(response.result.status, 200, logs);
    assert.deepEqual(JSON.parse(Buffer.from(response.result.bodyBase64, "base64")).sessions, []);
    const validate = await call("http.request", { method: "POST", url: "/api/cwd/validate", headers: { "content-type": "application/json" }, bodyBase64: Buffer.from(JSON.stringify({ cwd: dir })).toString("base64") });
    assert.equal(validate.result.status, 200, logs);
    async function request(url, method="GET", body) {
      const reply=await call("http.request",{url,method,...(body===undefined?{}:{headers:{"content-type":"application/json"},bodyBase64:Buffer.from(JSON.stringify(body)).toString("base64")})});
      assert.equal(reply.ok,true,logs);
      return {status:reply.result.status,value:JSON.parse(Buffer.from(reply.result.bodyBase64,"base64").toString("utf8"))};
    }
    const folder=join(dir,"中文目录");await mkdir(folder);
    const file=join(folder,"说明.txt");await writeFile(file,"中文分段文件内容", "utf8");
    const list=await request(`/api/files/${encodeURIComponent(folder)}?type=list`);
    assert.equal(list.status,200,JSON.stringify(list));assert.equal(list.value.entries[0].name,"说明.txt");
    const text=await request(`/api/files/${encodeURIComponent(file)}?type=read&offset=0`);
    assert.equal(text.value.content,"中文分段文件内容");assert.equal(text.value.truncated,false);
    assert.equal((await request(`/api/files/${encodeURIComponent(tmpdir())}?type=list`)).status,403);
    const uploadTo=join(dir,"upload-target"); await mkdir(uploadTo);
    const uploadSource=join(folder,"上传 空格.bin");
    const uploadBytes=Buffer.alloc(17*1024*1024,0x6a);await writeFile(uploadSource,uploadBytes);
    const uploadResult=await call("native.upload",{cwd:uploadTo,paths:[uploadSource]});
    assert.equal(uploadResult.ok,true,JSON.stringify(uploadResult));
    assert.equal(uploadResult.result.status,200);
    assert.deepEqual(JSON.parse(Buffer.from(uploadResult.result.bodyBase64,"base64")).uploaded,["上传 空格.bin"]);
    assert.deepEqual(await readFile(join(uploadTo,"上传 空格.bin")),uploadBytes);
    const streamId="native-binary-preview";
    const streamed=await call("http.request",{method:"GET",url:`/api/files/${encodeURIComponent(join(uploadTo,"上传 空格.bin"))}?type=download`,streamId,streamResponse:true});
    assert.equal(streamed.result.streamed,true);assert.equal(streamed.result.status,200);
    const chunks=[];let total=0;
    for(;;){const chunk=await call("http.pull",{streamId});assert.equal(chunk.ok,true);const bytes=Buffer.from(chunk.result.chunkBase64??"","base64");assert.ok(bytes.length<=256*1024);chunks.push(bytes);total+=bytes.length;if(chunk.result.done)break;}
    assert.equal(total,uploadBytes.length);assert.deepEqual(Buffer.concat(chunks),uploadBytes);
    await call("http.cancel",{streamId});
    const conflict=await call("native.upload",{cwd:uploadTo,paths:[uploadSource]});assert.equal(conflict.result.status,409);
    await writeFile(uploadSource,"replacement");
    assert.equal((await call("native.upload",{cwd:uploadTo,paths:[uploadSource],conflict:"skip"})).result.status,200);
    assert.equal((await readFile(join(uploadTo,"上传 空格.bin"))).length,uploadBytes.length);
    assert.equal((await call("native.upload",{cwd:uploadTo,paths:[uploadSource],conflict:"overwrite"})).result.status,200);
    assert.equal(await readFile(join(uploadTo,"上传 空格.bin"),"utf8"),"replacement");
    assert.equal((await call("native.upload",{cwd:tmpdir(),paths:[uploadSource]})).result.status,403);
    assert.equal((await call("native.upload",{cwd:uploadTo,paths:[folder]})).ok,false);
    await writeFile(join(dir,"mcp.json"),JSON.stringify({mcpServers:{fixture:{command:process.execPath,args:["sensitive-fixture-argument"],env:{TOKEN:"retained-fixture-token"}}}}));
    const mcpUrl=`/api/mcp?cwd=${encodeURIComponent(dir)}`;
    const overview=await request(mcpUrl);assert.equal(overview.status,200,JSON.stringify(overview));
    assert.equal(overview.value.config.global.servers[0].config.args,"__PI_DESKTOP_REDACTED__");
    assert.ok(!JSON.stringify(overview).includes("retained-fixture-token"));
    const change={scope:"global",name:"fixture",revision:overview.value.config.global.revision,operation:"upsert",config:{enabled:false}};
    assert.equal((await request(mcpUrl,"PUT",change)).status,200);
    assert.equal((await request(mcpUrl,"PUT",change)).status,409);
    const saved=JSON.parse(await readFile(join(dir,"mcp.json"),"utf8"));
    assert.equal(saved.mcpServers.fixture.enabled,false);assert.equal(saved.mcpServers.fixture.env.TOKEN,"retained-fixture-token");
    assert.deepEqual(saved.mcpServers.fixture.args,["sensitive-fixture-argument"]);
    const projectSkill=join(dir,".agents","skills","project-fixture");
    await mkdir(projectSkill,{recursive:true});
    await writeFile(join(projectSkill,"SKILL.md"),"---\nname: project-fixture\ndescription: local trust fixture\n---\nRead files.\n");
    const trustUrl=`/api/project-trust?cwd=${encodeURIComponent(dir)}`;
    const untrusted=await request(trustUrl);assert.equal(untrusted.status,200);assert.equal(untrusted.value.requiresTrust,true);assert.equal(untrusted.value.trusted,false);
    const trusted=await request("/api/project-trust","POST",{cwd:dir});assert.equal(trusted.status,200);assert.equal(trusted.value.trusted,true);
    assert.equal((await request(trustUrl)).value.trusted,true);
    const models = await call("http.request", { method: "GET", url: `/api/models?cwd=${encodeURIComponent(dir)}` });
    assert.equal(models.result.status, 200, logs);
    const largeSession="11111111-1111-4111-8111-111111111111";
    const largeSessions=join(dir,"sessions","native-large");await mkdir(largeSessions,{recursive:true});
    const imageData=Buffer.alloc(9*1024*1024,0x44).toString("base64");
    const stamp="2026-01-01T00:00:00.000Z";
    await writeFile(join(largeSessions,`fixture_${largeSession}.jsonl`),[
      {type:"session",version:3,id:largeSession,cwd:dir,timestamp:stamp},
      {type:"message",id:"image-entry",parentId:null,timestamp:stamp,message:{role:"user",content:[{type:"image",mimeType:"image/png",data:imageData}],timestamp:1767225600000}},
    ].map(entry=>JSON.stringify(entry)+"\n").join(""));
    const historyId="native-large-history";
    const largeHistory=await call("http.request",{method:"GET",url:`/api/sessions/${largeSession}?deferThinking=1&deferMedia=1`,streamId:historyId});
    assert.equal(largeHistory.result.status,200,JSON.stringify(largeHistory));assert.equal(largeHistory.result.streamed,true);
    const historyChunks=[];
    for(;;){const reply=await call("http.pull",{streamId:historyId});assert.equal(reply.ok,true);if(reply.result.done)break;const bytes=Buffer.from(reply.result.chunkBase64,"base64");assert.ok(bytes.length<=256*1024);historyChunks.push(bytes);}
    const history=JSON.parse(Buffer.concat(historyChunks).toString("utf8"));
    assert.equal(history.context.messages[0].content[0].data,imageData);
    const cancelId="native-large-cancel";
    assert.equal((await call("http.request",{method:"GET",url:`/api/sessions/${largeSession}`,streamId:cancelId})).result.streamed,true);
    assert.equal((await call("http.cancel",{streamId:cancelId})).result.cancelled,true);
    assert.equal((await call("http.pull",{streamId:cancelId})).result.done,true);
    assert.equal((await call("invalid")).ok, false);
    assert.equal((await call("runtime.status")).result.busy, false);
    const exit = once(child, "exit");
    child.stdin.end();
    const [code] = await exit;
    assert.equal(code, 0, logs);
    decoder.end();
  } finally {
    if (child.exitCode === null) child.kill();
    await rm(dir, { recursive: true, force: true });
  }
});

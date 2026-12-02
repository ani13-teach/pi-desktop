import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sendNativeAgentInput } from "./native-agent-input.ts";
import { limitNativeStream, nativeBufferedStream, NATIVE_STREAM_CHUNK_BYTES } from "./native-stream.ts";
import { MAX_ATTACHED_IMAGES, MAX_ATTACHED_IMAGE_BYTES } from "../lib/image-attachments.ts";

test("native image input preserves multipart bytes and shared limits without JSON image frames", async () => {
 const dir=await mkdtemp(join(tmpdir(),"pi-native-images-")); const saved=process.env.PI_NATIVE_TRANSPORT;
 try {
 process.env.PI_NATIVE_TRANSPORT="stdio";
 const source=join(dir,"中文 图片.png"); const bytes=Buffer.from([137,80,78,71,0,255]); await writeFile(source,bytes);
 const input={sessionId:"fixture-session",command:{type:"prompt",message:"看图"},images:[{path:source,mimeType:"image/png"}]};
 let called=0;
 const request=async value=>{called++; assert.equal(value.url,"/api/agent/fixture-session"); const form=await new Request("http://localhost",{method:"POST",headers:value.headers,body:value.bodyStream,duplex:"half"}).formData(); assert.deepEqual(JSON.parse(form.get("command")),{type:"prompt",message:"看图"}); const image=form.get("image"); assert.equal(image.name,"中文 图片.png"); assert.equal(image.type,"image/png"); assert.deepEqual(Buffer.from(await image.arrayBuffer()),bytes); return {status:200};};
 assert.deepEqual(await sendNativeAgentInput(input,request),{status:200}); assert.equal(called,1);
 await assert.rejects(sendNativeAgentInput({...input,sessionId:"../secret"},request),/session ID/);
 await assert.rejects(sendNativeAgentInput({...input,images:Array(MAX_ATTACHED_IMAGES+1).fill(input.images[0])},request),/Too many/);
 await assert.rejects(sendNativeAgentInput({...input,images:[{path:dir,mimeType:"image/png"}]},request),/file/);
 await assert.rejects(sendNativeAgentInput({...input,images:[{path:source,mimeType:"text/plain"}]},request),/attachment/);
 await writeFile(source,Buffer.alloc(MAX_ATTACHED_IMAGE_BYTES+1)); await assert.rejects(sendNativeAgentInput(input,request),/10MB/);
 process.env.PI_NATIVE_TRANSPORT="electron"; await assert.rejects(sendNativeAgentInput(input,request),/stdio/); assert.equal(called,1);
 } finally {if(saved===undefined)delete process.env.PI_NATIVE_TRANSPORT;else process.env.PI_NATIVE_TRANSPORT=saved;await rm(dir,{recursive:true,force:true});}
});

test("native image prompt forwards original atomic streaming behavior and rejects unknown values",async()=>{const saved=process.env.PI_NATIVE_TRANSPORT;try{process.env.PI_NATIVE_TRANSPORT="stdio";for(const streamingBehavior of ["steer","followUp"]){let called=0;await sendNativeAgentInput({sessionId:"fixture-session",command:{type:"prompt",message:"中文追加",streamingBehavior},images:[]},async value=>{called++;const form=await new Request("http://localhost",{method:"POST",headers:value.headers,body:value.bodyStream,duplex:"half"}).formData();assert.deepEqual(JSON.parse(form.get("command")),{type:"prompt",message:"中文追加",streamingBehavior});return {status:200};});assert.equal(called,1);}await assert.rejects(sendNativeAgentInput({sessionId:"fixture-session",command:{type:"prompt",message:"x",streamingBehavior:"unknown"},images:[]},async()=>assert.fail("Invalid prompt was sent")),/Invalid streaming behavior/);}finally{if(saved===undefined)delete process.env.PI_NATIVE_TRANSPORT;else process.env.PI_NATIVE_TRANSPORT=saved;}});

test("native streams split a single large Unicode SSE event and preserve every byte", async () => {
 const bytes=Buffer.from(`data: ${JSON.stringify({text:"中文😀".repeat(2000000)})}\n\n`); let cancelled=false;
 const stream=new ReadableStream({start(c){c.enqueue(bytes);},cancel(){cancelled=true;}});
 const reader=limitNativeStream(stream).getReader(); const chunks=[];let size=0;
 while(size<bytes.length){const result=await reader.read();assert.ok(result.value.length<=NATIVE_STREAM_CHUNK_BYTES);chunks.push(result.value);size+=result.value.length;}
 assert.deepEqual(Buffer.concat(chunks),bytes);await reader.cancel();assert.equal(cancelled,true);
 const decoded=[];for await(const chunk of nativeBufferedStream(bytes.toString("base64"))){assert.ok(chunk.length<=NATIVE_STREAM_CHUNK_BYTES);decoded.push(chunk);}
 assert.deepEqual(Buffer.concat(decoded),bytes);
});

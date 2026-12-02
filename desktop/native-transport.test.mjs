import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { NativeFrameDecoder, encodeNativeFrame, MAX_NATIVE_FRAME, formatNativeMessageTimes } from "./native-transport.ts";

test("native message times match system-local chat display and reject unbounded input", () => {
  const now=new Date(2026,5,20,14,30);
  for(const value of [new Date(2026,5,20,8,5),new Date(2026,0,1,8,5),new Date(2025,0,1,8,5)]){
    const stamp=value.getTime(),same=value.getDate()===now.getDate()&&value.getMonth()===now.getMonth()&&value.getFullYear()===now.getFullYear();
    const time=value.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
    const date=value.toLocaleDateString([],{month:"short",day:"numeric",year:value.getFullYear()!==now.getFullYear()?"numeric":undefined});
    assert.deepEqual(formatNativeMessageTimes({timestamps:[stamp]},now),[{timestamp:stamp,label:same?time:`${date} ${time}`}]);
  }
  const stamp=new Date(2026,0,1,8,5).getTime();
  for(const locale of ["zh-CN","zh-TW","en-US","en-GB"]){
    const value=new Date(stamp);assert.equal(formatNativeMessageTimes({timestamps:[stamp],locale},now)[0].label,`${value.toLocaleDateString([locale],{month:"short",day:"numeric"})} ${value.toLocaleTimeString([locale],{hour:"2-digit",minute:"2-digit"})}`);
  }
  for(const locale of [null,1,"", "x".repeat(86),"invalid-locale!"])assert.throws(()=>formatNativeMessageTimes({timestamps:[stamp],locale}));
  assert.deepEqual(formatNativeMessageTimes({timestamps:[0]},now),[{timestamp:0,label:""}]);
  for(const timestamps of [[NaN],[Infinity],["123"],[8.64e15+1],Array(1001).fill(1),null])assert.throws(()=>formatNativeMessageTimes({timestamps}),/Invalid/);
});

test("native frames survive arbitrary splits and unicode", () => {
  const messages = [{ a: "中文\n消息" }, { kind: "response", value: [1, true, null] }];
  const wire = Buffer.concat(messages.map(encodeNativeFrame));
  for (let size = 1; size < wire.length; size++) {
    const actual = [];
    const decoder = new NativeFrameDecoder(m => actual.push(m));
    for (let i = 0; i < wire.length; i += size) decoder.push(wire.subarray(i, i + size));
    decoder.end();
    assert.deepEqual(actual, messages);
  }
});

test("native SDK child-process output stays off the framed protocol", { timeout: 20000 }, async () => {
  const script=`import {installNativeTransport} from ${JSON.stringify(new URL("./native-transport.ts",import.meta.url).href)};
    await installNativeTransport();console.log("DIRECT_CONSOLE");process.stdout.write("DIRECT_WRITE");
    const {DefaultPackageManager,SettingsManager}=await import("@earendil-works/pi-coding-agent");
    const manager=new DefaultPackageManager({cwd:process.cwd(),agentDir:process.cwd(),settingsManager:SettingsManager.inMemory()});
    await manager.runCommand(process.execPath,["-e","process.stdout.write('SDK_CHILD_STDOUT');process.stderr.write('SDK_CHILD_STDERR')"]);
    await manager.runCommand("npm",["--version"]);
    process.send({kind:"response",envelope:{id:"sdk-output",ok:true,result:{clean:true}}});`;
  const child=spawn(process.execPath,["--input-type=module","-e",script],{env:{...process.env,PI_NATIVE_TRANSPORT:"stdio",PATH:process.platform==="win32"?process.env.SystemRoot+"\\System32":"/usr/bin:/bin"},stdio:["pipe","pipe","pipe"]});
  let stderr="";const chunks=[];child.stdout.on("data",data=>chunks.push(data));child.stderr.on("data",data=>stderr+=data);child.stdin.end();
  const [code]=await once(child,"close");assert.equal(code,0,stderr);const received=[];const decoder=new NativeFrameDecoder(value=>received.push(value));decoder.push(Buffer.concat(chunks));decoder.end();
  assert.deepEqual(received,[{kind:"response",envelope:{id:"sdk-output",ok:true,result:{clean:true}}}]);
  for(const marker of ["DIRECT_CONSOLE","DIRECT_WRITE","SDK_CHILD_STDOUT","SDK_CHILD_STDERR"])assert.ok(stderr.includes(marker),stderr);
  assert.match(stderr,/\d+\.\d+\.\d+/,stderr);
});

test("Electron transport leaves stdout and SDK output policy untouched", { timeout: 20000 }, async () => {
  const script=`import {installNativeTransport} from ${JSON.stringify(new URL("./native-transport.ts",import.meta.url).href)};await installNativeTransport();process.stdout.write("ELECTRON_STDOUT");`;
  const env={...process.env};delete env.PI_NATIVE_TRANSPORT;const child=spawn(process.execPath,["--input-type=module","-e",script],{env,stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",data=>stdout+=data);child.stderr.on("data",data=>stderr+=data);const[code]=await once(child,"close");assert.equal(code,0,stderr);assert.equal(stdout,"ELECTRON_STDOUT");
});

test("native frames reject oversized, zero, invalid and truncated inputs", () => {
  for (const length of [0, MAX_NATIVE_FRAME + 1]) {
    const header = Buffer.alloc(4); header.writeUInt32LE(length);
    assert.throws(() => new NativeFrameDecoder(() => {}).push(header), /length/);
  }
  const decoder = new NativeFrameDecoder(() => {});
  decoder.push(encodeNativeFrame({ a: 1 }).subarray(0, 5));
  assert.throws(() => decoder.end(), /Truncated/);
  assert.throws(() => encodeNativeFrame("a".repeat(MAX_NATIVE_FRAME)), /limit/);
  const invalid = Buffer.from([1, 0, 0, 0, 123]);
  assert.throws(() => new NativeFrameDecoder(() => {}).push(invalid), SyntaxError);
});

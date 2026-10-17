import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {resourceIdentity} from "./identities.ts";

test("resource UUID does not alias a recycled inode and remains stable for atomically replaced singleton files",async t=>{
  const agent=await fs.mkdtemp(path.join(os.tmpdir(),"backup-identity-"));t.after(()=>fs.rm(agent,{recursive:true,force:true}));
  const catalog={version:1,items:[]};
  const first=resourceIdentity(catalog,agent,"agent",path.join(agent,"models.json"),{dev:1,ino:1,birthtimeMs:100,isFile:()=>true});
  const second=resourceIdentity(catalog,agent,"agent",path.join(agent,"auth.json"),{dev:1,ino:1,birthtimeMs:200,isFile:()=>true});
  assert.notEqual(first,second);
  assert.equal(resourceIdentity(catalog,agent,"agent",path.join(agent,"models.json"),{dev:1,ino:2,birthtimeMs:300,isFile:()=>true}),first);
});
test("a scan gives distinct logical resources separate UUIDs even when file identities are shared",async t=>{
  const agent=await fs.mkdtemp(path.join(os.tmpdir(),"backup-identity-"));t.after(()=>fs.rm(agent,{recursive:true,force:true}));
  const catalog={version:1,items:[]},used=new Set();
  const stat={dev:1,ino:1,birthtimeMs:100,isFile:()=>true};
  const first=resourceIdentity(catalog,agent,"agent",path.join(agent,"models.json"),stat,used);
  const second=resourceIdentity(catalog,agent,"agent",path.join(agent,"auth.json"),stat,used);
  assert.notEqual(first,second);
  const next=new Set();
  assert.equal(resourceIdentity(catalog,agent,"agent",path.join(agent,"models.json"),stat,next),first);
  assert.equal(resourceIdentity(catalog,agent,"agent",path.join(agent,"auth.json"),stat,next),second);
});

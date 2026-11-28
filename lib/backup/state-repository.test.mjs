import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {StateRepository, runGitCommand, validateRepository} from './state-repository.ts';
import {exportState, STATE_LIMITS} from './portable-state.ts';
async function fixture(t){
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'pi-state-git-'));t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const remote=path.join(base,'remote.git');await runGitCommand('git',['init','--bare','-b','main',remote],base);
 let visibility='PRIVATE';
 const runner=async(command,args,cwd,signal)=>{
  if(command==='gh')return JSON.stringify({nameWithOwner:'fixture/state',visibility,defaultBranchRef:{name:''}});
  if(['fetch','push','ls-remote'].some(c=>args.includes(c)))args=args.map(a=>a==='origin'?remote:a);
  return runGitCommand(command,args,cwd,signal);
 };
 const agentDir=path.join(base,'agent'),homeDir=path.join(base,'home');await fs.mkdir(agentDir);await fs.mkdir(homeDir);await fs.writeFile(path.join(agentDir,'settings.json'),'{}');
 const options={agentDir,homeDir,password:'fixture-password-123',writer:randomUUID()};
 return {base,remote,runner,options,public(){visibility='PUBLIC';},repo(name){return new StateRepository(path.join(base,name),'fixture/state',runner);}};
}
test('Git publishes only state, verifies remote and skips unchanged commits',async t=>{
 const f=await fixture(t),r=f.repo('local');assert.equal((await r.open()).size,0);const files=await exportState(f.options);
 const first=await r.publish(files);assert.equal(first.changed,true);assert.match(first.commit,/^[a-f0-9]{40}$/);
 const previous=await r.open(),next=await exportState({...f.options,previous});const second=await r.publish(next);assert.equal(second.changed,false);assert.equal(second.commit,first.commit);
 const reader=f.repo('reader');assert.deepEqual(new Map(await reader.open()),files);
});
test('Git accepts encrypted aggregates over 32 MB and rejects oversized remote blobs before checkout', async t => {
 const f = await fixture(t), a = f.repo('writer'); await a.open();
 const files = await exportState(f.options); files.set('secrets.enc', Buffer.alloc(STATE_LIMITS.file + 1));
 await a.publish(files);
 assert.deepEqual(await f.repo('reader').open(), files);
 for (const [name, size] of [['secrets.enc', STATE_LIMITS.secrets + 1], ['state/agent/oversized.txt', STATE_LIMITS.file + 1]]) {
  const runner = async (command, args, cwd, signal) => command === 'git' && args.includes('ls-tree')
   ? '100644 blob ' + 'a'.repeat(40) + ' ' + size + '\t' + name + '\0'
   : f.runner(command, args, cwd, signal);
  const reader = new StateRepository(path.join(f.base, 'blocked-' + size), 'fixture/state', runner);
  await assert.rejects(reader.open(), /超大数据/);
  assert.equal(await fs.stat(path.join(reader.directory, 'secrets.enc')).catch(() => null), null);
 }
});
test('public repository is refused before any data is written',async t=>{
 const f=await fixture(t);f.public();await assert.rejects(f.repo('local').open(),/私有/);assert.equal(await fs.stat(path.join(f.base,'local','.git')).catch(()=>null),null);
});
test('concurrent commits reject push and divergence without force',async t=>{
 const f=await fixture(t),a=f.repo('a');await a.open();await a.publish(await exportState(f.options));
 const b=f.repo('b');await b.open();await fs.writeFile(path.join(f.options.agentDir,'settings.json'),'{"theme":"dark"}');await a.publish(await exportState({...f.options,previous:await a.open()}));
 await fs.writeFile(path.join(f.options.agentDir,'settings.json'),'{"theme":"light"}');await assert.rejects(b.publish(await exportState(f.options)),/Git 操作失败/);await assert.rejects(b.open(),/冲突/);
});
test('remote symbolic links and unrelated files are never checked out',async t=>{
 const f=await fixture(t),a=f.repo('a');await a.open();await a.publish(await exportState(f.options));
 await fs.writeFile(path.join(a.directory,'unrelated.txt'),'do not checkout');await runGitCommand('git',['add','unrelated.txt'],a.directory);await runGitCommand('git',['-c','user.name=Fixture','-c','user.email=test@example.test','-c','commit.gpgsign=false','commit','-m','fixture'],a.directory);await runGitCommand('git',['push',f.remote,'HEAD:main'],a.directory);
 const b=f.repo('b');await assert.rejects(b.open(),/不支持/);assert.equal(await fs.stat(path.join(b.directory,'unrelated.txt')).catch(()=>null),null);
});
test('interrupted first commit resumes from its private pending snapshot',async t=>{
 const f=await fixture(t);let failed=false;
 const runner=async(command,args,cwd,signal)=>{if(command==='git'&&args.includes('commit')&&!failed){failed=true;throw Error('fixture interruption');}return f.runner(command,args,cwd,signal);};
 const a=new StateRepository(path.join(f.base,'resume'),'fixture/state',runner);await a.open();const files=await exportState(f.options);
 await assert.rejects(a.publish(files),/interruption/);const resumed=new StateRepository(a.directory,'fixture/state',f.runner);assert.deepEqual(await resumed.open(),files);const result=await resumed.publish(files);assert.equal(result.changed,false);assert.match(result.commit,/^[a-f0-9]{40}$/);
});
test('repository names reject command and path injection',()=>{for(const value of ['../x','x/..','https://github.com/a/b','a/b;calc','-a/b'])assert.throws(()=>validateRepository(value));});

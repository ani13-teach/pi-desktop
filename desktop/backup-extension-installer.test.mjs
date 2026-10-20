import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {prepareExtension, runExtensionCommand, createExtensionCommandRunner} from './backup-extension-installer.ts';
import {remoteExtension} from '../shared/backup-extension-rules.ts';
async function fixture(t){const agent=await fs.mkdtemp(path.join(os.tmpdir(),'extension-installer-'));t.after(()=>fs.rm(agent,{recursive:true,force:true}));return agent;}
test('malicious and unfixed requests cannot start a command or create installation directories',async t=>{
 const agent=await fixture(t);let calls=0;const runner=async()=>{calls++;};
 for(const item of [{kind:'npm',name:'../escape',source:'npm:demo',version:'1.0.0',scope:'agent'},{kind:'npm',name:'demo',source:'npm:demo',version:'latest',scope:'agent'},{kind:'git',name:'repo',source:'file:///tmp/repo',version:'a'.repeat(40),scope:'agent'}])await assert.rejects(prepareExtension(agent,item,undefined,runner));
 assert.equal(calls,0);assert.deepEqual(await fs.readdir(agent),[]);
});
test('git uses an exact commit, HTTPS-only commands and no shell, with packed commit verification',async t=>{
 const agent=await fixture(t),commit='a'.repeat(40),item=remoteExtension('git:https://example.org/team/repo#'+commit,undefined,'agent'),calls=[];
 const prepared=await prepareExtension(agent,item,undefined,async(command,args,options)=>{
   calls.push({command,args,options});assert.equal(command,'git');assert.equal(options.shell,false);assert.equal(options.env.GIT_ALLOW_PROTOCOL,'https');assert.equal(options.env.GIT_TERMINAL_PROMPT,'0');assert.ok(options.timeout>0);
   if(args.includes('checkout')){assert.ok(args.includes(commit));await fs.mkdir(path.join(options.cwd,'.git'),{recursive:true});await fs.writeFile(path.join(options.cwd,'.git','HEAD'),commit+'\n');await fs.writeFile(path.join(options.cwd,'main.js'),'SOURCE');}
 });
 assert.equal(calls.length,2);assert.ok(calls[0].args.includes('--no-recurse-submodules'));assert.equal(await fs.readFile(path.join(prepared.runtimePath,'main.js'),'utf8'),'SOURCE');await prepared.discard();
});
test('npm validates actual package name/version before publication',async t=>{
 const agent=await fixture(t),item=remoteExtension('npm:demo@1.2.3',undefined,'agent');await assert.rejects(prepareExtension(agent,item,undefined,async(_command,args)=>{const prefix=args[args.indexOf('--prefix')+1];await fs.mkdir(path.join(prefix,'node_modules/demo'),{recursive:true});await fs.writeFile(path.join(prefix,'node_modules/demo/package.json'),JSON.stringify({name:'other',version:'1.2.3'}));}));assert.deepEqual(await fs.readdir(path.join(agent,'backup-managed/extensions')),[]);
});
test('no-replace publication never overwrites or removes a colliding directory',async t=>{
 const agent=await fixture(t),item=remoteExtension('npm:demo@1.2.3',undefined,'agent');let collision;
 await assert.rejects(prepareExtension(agent,item,undefined,async(_command,args,options)=>{const prefix=args[args.indexOf('--prefix')+1];await fs.mkdir(path.join(prefix,'node_modules/demo'),{recursive:true});await fs.writeFile(path.join(prefix,'node_modules/demo/package.json'),JSON.stringify({name:'demo',version:'1.2.3'}));const id=path.basename(path.dirname(prefix)).replace('.backup-restore-install-','');collision=path.join(agent,'backup-managed/extensions',id);await fs.mkdir(collision);await fs.writeFile(path.join(collision,'existing'),'KEEP');}));assert.equal(await fs.readFile(path.join(collision,'existing'),'utf8'),'KEEP');
});

test('pre-aborted installation creates no workspace and runs no command', async t => {
  const agent = await fixture(t), abort = new AbortController();
  abort.abort(new Error('cancelled'));
  let calls = 0;
  await assert.rejects(prepareExtension(agent, remoteExtension('npm:demo@1.2.3', undefined, 'agent'), abort.signal, async () => { calls++; }));
  assert.equal(calls, 0);
  assert.deepEqual(await fs.readdir(agent), []);
});

test('npm arguments and environment constrain scripts, configuration, cache and prefix', async t => {
  const agent = await fixture(t), item = remoteExtension('npm:demo@1.2.3', undefined, 'agent');
  const prepared = await prepareExtension(agent, item, undefined, async (_command, args, options) => {
    for (const flag of ['--ignore-scripts', '--global=false', '--no-audit', '--no-fund', '--save-exact']) assert.ok(args.includes(flag));
    assert.equal(options.shell, false);
    const prefix = args[args.indexOf('--prefix') + 1], cache = args[args.indexOf('--cache') + 1];
    assert.ok(prefix.startsWith(agent + path.sep));
    assert.ok(cache.startsWith(agent + path.sep));
    assert.equal(options.env.NPM_CONFIG_IGNORE_SCRIPTS, 'true');
    assert.equal(options.env.NPM_CONFIG_CACHE, cache);
    assert.equal(await fs.readFile(options.env.NPM_CONFIG_USERCONFIG, 'utf8'), '');
    for (const key of Object.keys(process.env).filter(key => /(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY)/i.test(key))) assert.equal(options.env[key], undefined);
    await fs.mkdir(path.join(prefix, 'node_modules/demo'), {recursive:true});
    await fs.writeFile(path.join(prefix, 'node_modules/demo/package.json'), JSON.stringify({name:'demo',version:'1.2.3'}));
  });
  assert.ok(!((await fs.readdir(agent)).some(name => name.startsWith('.backup-restore-install-'))));
  await prepared.discard();
});

test('a linked runtime package is rejected before publication without changing the external folder', async t => {
  const agent = await fixture(t), outside = path.join(agent, 'outside');
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, 'package.json'), JSON.stringify({name:'demo',version:'1.2.3'}));
  await assert.rejects(prepareExtension(agent, remoteExtension('npm:demo@1.2.3', undefined, 'agent'), undefined, async (_command, args) => {
    const prefix = args[args.indexOf('--prefix') + 1];
    await fs.mkdir(path.join(prefix, 'node_modules'), {recursive:true});
    await fs.symlink(outside, path.join(prefix, 'node_modules/demo'), process.platform === 'win32' ? 'junction' : 'dir');
  }), /Link|Reparse/);
  assert.equal(JSON.parse(await fs.readFile(path.join(outside, 'package.json'), 'utf8')).version, '1.2.3');
  assert.deepEqual(await fs.readdir(path.join(agent,'backup-managed/extensions')), []);
});

test('a command failure never exposes stdout, stderr, command arguments or spawn errors', async t => {
  const cwd = await fixture(t);
  await assert.rejects(runExtensionCommand(process.execPath, ['-e', 'process.stdout.write("SENSITIVE");process.stderr.write("SENSITIVE");process.exit(2)'],
    {cwd,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},shell:false,timeout:20000}),
    error => error.message === 'Extension command failed' && !JSON.stringify(error).includes('SENSITIVE'));
});

test('timeout invokes identity-bound tree cleanup and waits for it', async t => {
  const cwd = await fixture(t), events = [];
  const runner = createExtensionCommandRunner(async (_pid, timeout, identity) => {
    events.push('cleanup-start');
    assert.equal(timeout, 6000);
    assert.equal(identity.isCurrent(), true);
    await new Promise(resolve => setTimeout(resolve, 80));
    // This fixture has one local process, no children.
    process.kill(_pid);
    events.push('cleanup-finished');
  });
  await assert.rejects(runner(process.execPath, ['-e','setTimeout(()=>{},5000)'],
    {cwd,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},shell:false,timeout:100}), /installation stopped/);
  events.push('rejected');
  assert.deepEqual(events, ['cleanup-start','cleanup-finished','rejected']);
});

test('unconfirmed process cleanup retains its private work directory', async t => {
  const agent = await fixture(t);
  await assert.rejects(prepareExtension(agent, remoteExtension('npm:demo@1.2.3', undefined, 'agent'), undefined, async () => {
    throw Object.assign(new Error('cleanup failed'), {code:'EXTENSION_CLEANUP_FAILED'});
  }), error => error.code === 'EXTENSION_CLEANUP_FAILED');
  assert.equal((await fs.readdir(agent)).filter(name => name.startsWith('.backup-restore-install-')).length, 1);
  assert.deepEqual(await fs.readdir(path.join(agent,'backup-managed/extensions')), []);
});

test('actual local process-tree cancellation stops the spawned child before returning', {skip:process.platform !== 'win32'}, async t => {
  const cwd = await fixture(t), marker = path.join(cwd,'child.pid'), abort = new AbortController();
  const script = "const{spawn}=require('node:child_process');const fs=require('node:fs');const child=spawn(process.execPath,['-e','setTimeout(()=>{},15000)'],{stdio:'ignore',env:process.env});child.once('spawn',()=>fs.writeFileSync(process.argv[1],String(child.pid)));setTimeout(()=>{},20000);";
  const running = runExtensionCommand(process.execPath, ['-e', script, marker],
    {cwd,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},signal:abort.signal,shell:false,timeout:30000});
  // Attach immediately so an early spawn failure cannot become unhandled.
  const outcome = running.then(() => ({ok:true}), error => ({error}));
  t.after(async () => {abort.abort();await outcome;});
  let pid;
  for(let attempt=0;attempt<100;attempt++){
    pid = Number(await fs.readFile(marker,'utf8').catch(()=>''));
    if(pid > 0) break;
    await new Promise(resolve => setTimeout(resolve,25));
  }
  assert.ok(pid > 0);
  abort.abort();
  const result = await outcome;
  assert.match(result.error?.message ?? '', /installation stopped/);
  assert.throws(() => process.kill(pid,0), error => error.code === 'ESRCH');
});

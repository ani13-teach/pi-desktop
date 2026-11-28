import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID, createHash} from 'node:crypto';
import {exportState, importState, validateStateFiles, packState, unpackState, readStateDirectory, stateFileLimit, STATE_LIMITS} from './portable-state.ts';
import {writeArchive} from './archive.ts';
import {restoreBackup} from './index.ts';
async function fixture(t) {
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'pi-portable-')); t.after(()=>fs.rm(base,{recursive:true,force:true}));
  const agentDir=path.join(base,'source'),homeDir=path.join(base,'home'); await fs.mkdir(agentDir);await fs.mkdir(homeDir);
  const put=async(rel,value)=>{const p=path.join(agentDir,rel);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,typeof value==='string'?value:JSON.stringify(value));};
  await put('settings.json',{theme:'dark'});await put('auth.json',{demo:{type:'api_key',key:'SYNTHETIC_KEY_123456789'}});
  await put('skills/demo/SKILL.md',`---\nname: demo\ndescription: Demo\n---\nRead ${agentDir}/skills/demo/data.txt`);
  await put('skills/demo/data.txt','text');await put('agent-memory/demo/MEMORY.md','remember this');
  await put('sessions/private.jsonl','DO_NOT_EXPORT');
  const options={agentDir,homeDir,password:'fixture-password-123',writer:randomUUID(),appVersion:'0.5.0'};
  return {base,agentDir,homeDir,put,options};
}
test('portable state separates secrets, includes memory and renders new paths',async t=>{
  const f=await fixture(t),files=await exportState(f.options),state=validateStateFiles(files);
  assert.ok(state.manifest.entries.some(e=>e.kind==='memory'));assert.ok(![...files.keys()].some(p=>p.includes('sessions')));
  const rawAuthHash=createHash('sha256').update(await fs.readFile(path.join(f.agentDir,'auth.json'))).digest('hex');
  for(const [p,b]of files)if(p!=='secrets.enc'){assert.ok(!b.includes(Buffer.from(f.agentDir)),p);assert.ok(!b.includes(Buffer.from('SYNTHETIC_KEY_123456789')),p);assert.ok(!b.includes(Buffer.from(rawAuthHash)),p);}
  const target=path.join(f.base,'target'),home=path.join(f.base,'new-home');await fs.mkdir(target);await fs.mkdir(home);
  const restored=await importState(files,{password:f.options.password,agentDir:target,homeDir:home});
  assert.match(restored.entries.find(e=>e.relativePath==='auth.json').data.toString(),/SYNTHETIC_KEY_123456789/);
  assert.ok(restored.entries.find(e=>e.relativePath==='skills/demo/SKILL.md').data.toString().includes(target));
});
test('wrong password and edited public state fail authentication',async t=>{
  const f=await fixture(t),files=await exportState(f.options);
  await assert.rejects(importState(files,{password:'wrong-password-123',agentDir:f.agentDir,homeDir:f.homeDir}),/密码/);
  const tampered=new Map(files);tampered.set('manifest/runtime.json',Buffer.from('{}'));
  await assert.rejects(importState(tampered,{password:f.options.password,agentDir:f.agentDir,homeDir:f.homeDir}),/密码|修改/);
});
test('unchanged export is byte stable including encrypted secrets',async t=>{
  const f=await fixture(t),first=await exportState(f.options),second=await exportState({...f.options,previous:first});
  assert.deepEqual([...second],[...first]);
});
test('state restores through existing transactional engine and memory can roll back',async t=>{
  const f=await fixture(t),files=await exportState(f.options),agentDir=path.join(f.base,'target');await fs.mkdir(agentDir);
  await fs.mkdir(path.join(agentDir,'agent-memory/demo'),{recursive:true});await fs.writeFile(path.join(agentDir,'agent-memory/demo/MEMORY.md'),'previous memory');
  await fs.mkdir(path.join(agentDir,'agent-memory/stale'),{recursive:true});await fs.writeFile(path.join(agentDir,'agent-memory/stale/MEMORY.md'),'stale memory');
  const collection=await importState(files,{password:f.options.password,agentDir,homeDir:f.homeDir}),archive=path.join(f.base,'internal.pibak');
  await writeArchive({outputPath:archive,password:f.options.password,collection});
  const result=await restoreBackup({agentDir,homeDir:f.homeDir,archivePath:archive,password:f.options.password,checkpointPassword:'device-secret',mode:'full',ui:{read:async()=>({}),write:async()=>{}}});
  assert.equal(result.committed,true);assert.equal(await fs.readFile(path.join(agentDir,'agent-memory/demo/MEMORY.md'),'utf8'),'remember this');
  assert.equal(await fs.stat(path.join(agentDir,'agent-memory/stale/MEMORY.md')).catch(()=>null),null);
  await restoreBackup({agentDir,homeDir:f.homeDir,archivePath:path.join(agentDir,'.backup-history',result.rollbackId+'.pibak'),password:'device-secret',checkpointPassword:'device-secret',mode:'full',ui:{read:async()=>({}),write:async()=>{}}});
  assert.equal(await fs.readFile(path.join(agentDir,'agent-memory/demo/MEMORY.md'),'utf8'),'previous memory');
  assert.equal(await fs.readFile(path.join(agentDir,'agent-memory/stale/MEMORY.md'),'utf8'),'stale memory');
});
test('runtime directories and platform binaries become requirements, not state bytes',async t=>{
 const f=await fixture(t);await f.put('skills/demo/.venv/lib/dependency.txt','RUNTIME_ONLY');await f.put('skills/demo/assets/helper.exe','BINARY_ONLY');
 const files=await exportState(f.options);assert.ok(![...files.keys()].some(p=>p.includes('.venv')||p.endsWith('.exe')));const runtime=JSON.parse(files.get('manifest/runtime.json'));assert.ok(runtime.requirements.some(r=>r.path.endsWith('helper.exe')));assert.ok(runtime.requirements.some(r=>r.path.endsWith('.venv')));
});
test('external machine paths require explicit bindings before restoration',async t=>{
 const f=await fixture(t);await f.put('skills/demo/config.json',{executable:'Z:/outside/python.exe'});const files=await exportState(f.options),state=validateStateFiles(files);assert.equal(state.bindings.length,1);
 await assert.rejects(importState(files,{password:f.options.password,agentDir:f.agentDir,homeDir:f.homeDir}),/目标路径/);
 const replacement=path.join(f.base,'tools','python.exe'),collection=await importState(files,{password:f.options.password,agentDir:f.agentDir,homeDir:f.homeDir,paths:{[state.bindings[0].id]:replacement}});assert.equal(JSON.parse(collection.entries.find(e=>e.relativePath.endsWith('config.json')).data).executable,replacement);
});
test('external binding labels matching credential patterns export and restore unchanged', async t => {
  const f = await fixture(t);
  const labels = ['sk-fixture123456789012345678901234', 'ghp_fixture123456789012345678901234', 'github_pat_fixture123456789012345678901234', 'AKIA1234567890123456', 'xoxb-fixture123456789012345678901234', 'password=fixture12345678901234567890', 'tool?token=fixture12345678901234567890'];
  await f.put('skills/demo/config.json', { tools: labels.map(label => 'Z:/outside/' + label), api_key: 'sk-private123456789012345678901234' });
  const files = await exportState(f.options), state = validateStateFiles(files);
  assert.deepEqual(state.bindings.map(b => b.label).sort(), [...labels].sort());
  for (const [name, bytes] of files) if (name !== 'secrets.enc') {
    assert.ok(!bytes.includes(Buffer.from('sk-private123456789012345678901234')), name);
  }
  const paths = Object.fromEntries(state.bindings.map(b => [b.id, path.join(f.base, 'tools', b.label)]));
  const restored = await importState(files, { password: f.options.password, agentDir: f.agentDir, homeDir: f.homeDir, paths });
  assert.deepEqual(JSON.parse(restored.entries.find(e => e.relativePath === 'skills/demo/config.json').data), {
    tools: labels.map(label => path.join(f.base, 'tools', label)), api_key: 'sk-private123456789012345678901234'
  });
  assert.deepEqual([...await exportState({ ...f.options, previous: files })], [...files]);
  const tampered = new Map(files);
  tampered.set('manifest/state.json', Buffer.from(JSON.stringify({ ...state, bindings: state.bindings.map(b => ({ ...b, label: 'changed' })) })));
  await assert.rejects(importState(tampered, { password: f.options.password, agentDir: f.agentDir, homeDir: f.homeDir, paths }), /密码|修改/);
});
test('long external path labels stay bounded without changing binding identities or restore paths', async t => {
  const f = await fixture(t);
  const labels = ['a'.repeat(256), 'b'.repeat(342) + 'x', 'b'.repeat(342) + 'y', 'c'.repeat(254) + '😀' + 'd'.repeat(90)];
  const original = labels.map(label => 'Z:/outside/' + label);
  await f.put('skills/demo/config.json', { tools: original });
  const files = await exportState(f.options), state = validateStateFiles(files);
  assert.equal(state.bindings.length, labels.length);
  assert.equal(new Set(state.bindings.map(b => b.id)).size, labels.length);
  assert.ok(state.bindings.every(b => b.label.length <= 256 && b.label.isWellFormed()));
  assert.ok(state.bindings.some(b => b.label === labels[0]));
  const paths = Object.fromEntries(original.map((absolute, i) => ['p-' + createHash('sha256').update(absolute).digest('hex').slice(0, 24), path.join(f.base, 'tools', 'replacement-' + i)]));
  const restored = await importState(files, { password: f.options.password, agentDir: f.agentDir, homeDir: f.homeDir, paths });
  assert.deepEqual(JSON.parse(restored.entries.find(e => e.relativePath === 'skills/demo/config.json').data).tools, Object.values(paths));
  assert.deepEqual([...await exportState({ ...f.options, previous: files })], [...files]);
});
test('state export skips Quark search records, keeps skill sources and preserves local records during restore', async t => {
  const f = await fixture(t), prefix = 'skills/quarkclouddrive/';
  const record = prefix + 'codex/search/fixture/search-20260101.jsonl';
  const content = JSON.stringify({ path: 'Z:/runtime/' + 'x'.repeat(342) });
  await f.put(prefix + 'SKILL.md', 'Quark skill');
  await f.put(prefix + 'scripts/quark-drive.cjs', 'module.exports = {};');
  await f.put(prefix + 'codex/config.json', { mode: 'fixture' });
  await f.put(prefix + 'codex/upload/storage.json', { completed: true });
  await f.put(record, content);
  await f.put(prefix + 'fixtures/codex/search/example.jsonl', 'fixture source');
  await f.put('skills/other/codex/search/example.jsonl', 'other skill source');
  const files = await exportState(f.options), state = validateStateFiles(files);
  assert.equal(state.bindings.length, 0);
  assert.ok(!state.manifest.entries.some(e => e.relativePath.startsWith(prefix + 'codex/search/')));
  assert.ok(!JSON.parse(files.get('manifest/runtime.json')).requirements.some(r => r.path.includes('codex/search')));
  for (const relative of ['SKILL.md', 'scripts/quark-drive.cjs', 'codex/config.json', 'codex/upload/storage.json', 'fixtures/codex/search/example.jsonl'])
    assert.ok(state.manifest.entries.some(e => e.relativePath === prefix + relative), relative);
  assert.ok(state.manifest.entries.some(e => e.relativePath === 'skills/other/codex/search/example.jsonl'));
  assert.equal(await fs.readFile(path.join(f.agentDir, record), 'utf8'), content);
  const target = path.join(f.base, 'target');
  const localRecord = path.join(target, record);
  await fs.mkdir(path.dirname(localRecord), { recursive: true });
  await fs.writeFile(localRecord, 'LOCAL_SEARCH_RECORD');
  const collection = await importState(files, { password: f.options.password, agentDir: target, homeDir: f.homeDir });
  const archive = path.join(f.base, 'internal.pibak');
  await writeArchive({ outputPath: archive, password: f.options.password, collection });
  const result = await restoreBackup({ agentDir: target, homeDir: f.homeDir, archivePath: archive, password: f.options.password, checkpointPassword: 'device-secret', mode: 'full', ui: { read: async () => ({}), write: async () => {} } });
  assert.equal(result.committed, true);
  assert.equal(await fs.readFile(localRecord, 'utf8'), 'LOCAL_SEARCH_RECORD');
  assert.equal(await fs.readFile(path.join(target, prefix + 'SKILL.md'), 'utf8'), 'Quark skill');
});
test('encrypted aggregate over 32 MB survives packing and directory reads while other limits stay enforced', async t => {
  const f = await fixture(t), files = await exportState(f.options);
  const aggregate = Buffer.alloc(STATE_LIMITS.file + 1);
  files.set('secrets.enc', aggregate);
  assert.equal(stateFileLimit('secrets.enc'), 96 * 1024 ** 2);
  assert.equal(stateFileLimit('state/agent/file.txt'), 32 * 1024 ** 2);
  assert.equal(validateStateFiles(files).version, 1);
  assert.deepEqual(unpackState(packState(files)), files);
  const directory = path.join(f.base, 'state');
  for (const [name, bytes] of files) {
    const target = path.join(directory, name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes);
  }
  assert.deepEqual(await readStateDirectory(directory), files);
  const oversized = new Map(files).set('state/agent/oversized.txt', aggregate);
  assert.throws(() => validateStateFiles(oversized), /范围或大小限制/);
  await fs.mkdir(path.join(directory, 'state/agent'), { recursive: true });
  await fs.writeFile(path.join(directory, 'state/agent/oversized.txt'), aggregate);
  await assert.rejects(readStateDirectory(directory), /备份文件不受支持/);
  const overTotal = new Map(files);
  for (let i = 0; i < 8; i++) overTotal.set('state/agent/part-' + i, aggregate.subarray(0, STATE_LIMITS.file));
  assert.throws(() => validateStateFiles(overTotal), /范围或大小限制/);
  assert.throws(() => validateStateFiles(new Map(files).set('secrets.enc', Buffer.alloc(STATE_LIMITS.secrets + 1))), /加密汇总文件超过 96 MB/);
});
test('invalid state manifests and binding limits report specific errors without exposing values', async t => {
  const f = await fixture(t), files = await exportState(f.options), state = validateStateFiles(files);
  const withState = value => new Map(files).set('manifest/state.json', Buffer.from(JSON.stringify(value)));
  const bindings = Array.from({ length: 1001 }, (_, i) => ({ id: 'p-' + createHash('sha256').update(String(i)).digest('hex').slice(0, 24), label: 'tool' }));
  assert.equal(validateStateFiles(withState({ ...state, bindings: bindings.slice(0, 1000) })).bindings.length, 1000);
  assert.throws(() => validateStateFiles(withState({ ...state, bindings })), /外部路径超过 1000 个/);
  assert.throws(() => validateStateFiles(withState({ ...state, bindings: [{ ...bindings[0], label: 's'.repeat(257) }] })), error => /路径显示名超过 256 个字符/.test(error.message) && !error.message.includes('s'.repeat(257)));
  for (const value of [null, {}, { ...state, writer: 'invalid' }, { ...state, bindings: [null] }, { ...state, bindings: [bindings[0], bindings[0]] }])
    assert.throws(() => validateStateFiles(withState(value)), /无效的备份清单/);
});
test('credential-named JSON and env files remain restorable without exposing opaque values',async t=>{
 const f=await fixture(t);await f.put('skills/demo/credentials.json',{custom:'opaque-sensitive-value'});await f.put('skills/demo/.env','CUSTOM=env-only-opaque-value');await f.put('skills/demo/notes.md','Copied values: opaque-sensitive-value and env-only-opaque-value');const files=await exportState(f.options);
 assert.ok(![...files].filter(([p])=>p!=='secrets.enc').some(([,b])=>b.includes(Buffer.from('opaque-sensitive-value'))||b.includes(Buffer.from('env-only-opaque-value'))));
 const collection=await importState(files,{password:f.options.password,agentDir:f.agentDir,homeDir:f.homeDir});assert.equal(JSON.parse(collection.entries.find(e=>e.relativePath.endsWith('credentials.json')).data).custom,'opaque-sensitive-value');
});
test('sensitive UI preferences stay encrypted, restore exactly and remain byte stable', async t => {
  const f = await fixture(t), token = 'sk-fixture123456789012345678901234';
  const uiState = { 'pi-model-favorites': JSON.stringify(['demo/' + token]), 'pi-theme': 'dark', 'pi-tool-preset': 'SYNTHETIC_KEY_123456789' };
  const files = await exportState({ ...f.options, uiState });
  for (const [name, bytes] of files) if (name !== 'secrets.enc') {
    assert.ok(!bytes.includes(Buffer.from(token)), name);
    assert.ok(!bytes.includes(Buffer.from('SYNTHETIC_KEY_123456789')), name);
  }
  const restored = await importState(files, { password: f.options.password, agentDir: f.agentDir, homeDir: f.homeDir });
  assert.deepEqual(restored.manifest.uiState, uiState);
  assert.deepEqual([...await exportState({ ...f.options, uiState, previous: files })], [...files]);
});
test('credential values matching schema or placeholder words do not block encrypted state', async t => {
  const f = await fixture(t);
  await f.put('skills/demo/config.json', { password: 'secret', api_key: 'password' });
  const uiState = { 'pi-tool-preset': 'secret' };
  const files = await exportState({ ...f.options, uiState });
  assert.match(validateStateFiles(files).manifest.uiState['pi-tool-preset'], /^\$\{pi:secret:s-/);
  const restored = await importState(files, { password: f.options.password, agentDir: f.agentDir, homeDir: f.homeDir });
  assert.deepEqual(restored.manifest.uiState, uiState);
  assert.deepEqual(JSON.parse(restored.entries.find(e => e.relativePath === 'skills/demo/config.json').data), { password: 'secret', api_key: 'password' });
});
test('unsafe structural metadata fails closed with a field locator and no secret in the error', async t => {
  const f = await fixture(t), token = 'sk-fixture123456789012345678901234';
  await f.put('skills/demo/config.json', { executable: 'Z:/outside/' + token });
  await f.put('skills/demo/' + token + '.txt', 'ordinary content');
  await assert.rejects(exportState(f.options), error => {
    assert.match(error.message, /敏感内容检查未通过：manifest\/state\.json/);
    assert.match(error.message, /\$\.manifest\.resources\[\d+\]\.relativePath|\$\.manifest\.entries\[\d+\]\.(?:path|relativePath)/);
    assert.ok(!error.message.includes(token));
    return true;
  });
});
test('export refuses a destination inside the source tool tree',async t=>{const f=await fixture(t);await assert.rejects(exportState({...f.options,destination:path.join(f.agentDir,'skills/demo/state.pistate')}),/目录之外/);});
test('sensitive text outside config is encrypted and forbidden paths rejected',async t=>{
  const f=await fixture(t);await f.put('skills/demo/.env','API_KEY=sk-123456789012345678901234567890');
  const files=await exportState(f.options);assert.ok(![...files].filter(([p])=>p!=='secrets.enc').some(([,b])=>b.includes(Buffer.from('sk-123456789012345678901234567890'))));
  const bad=new Map(files);bad.set('state/agent/../../evil',Buffer.from('x'));assert.throws(()=>validateStateFiles(bad),/范围/);
});

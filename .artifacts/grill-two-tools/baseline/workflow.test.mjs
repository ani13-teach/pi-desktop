import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const directory = dirname(fileURLToPath(import.meta.url));
const sandbox = await mkdtemp(join(directory, '.grill-test-'));
after(async () => { await rm(sandbox, { recursive: true, force: true }); });
const bundle = join(sandbox, 'extension.mjs');
await build({ entryPoints: [join(directory, '..', 'extension.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: bundle, logLevel: 'silent' });
const { default: register } = await import(pathToFileURL(bundle).href);
const stateBundle = join(sandbox, 'state.mjs');
await build({ entryPoints: [join(directory, '..', 'src', 'state.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: stateBundle, logLevel: 'silent' });
const state = await import(pathToFileURL(stateBundle).href);

async function harness() {
  const cwd = await mkdtemp(join(sandbox, 'workspace-'));
  const h = { branch: [], sessionId: randomUUID(), tools: new Map(), commands: new Map(), hooks: new Map(), selections: [], inputs: [], confirms: [], dialogs: [], messages: [], notices: [], metadata: [], count: 0, idle: 0 };
  h.ctx = {
    cwd, hasUI: true, signal: undefined,
    sessionManager: { getSessionId: () => h.sessionId, getBranch: () => h.branch },
    waitForIdle: async () => { h.idle++; },
    ui: {
      select: async (...args) => { h.dialogs.push(['select', ...args]); const next = h.selections.shift(); return typeof next === 'function' ? next(...args) : next; },
      input: async (...args) => { h.dialogs.push(['input', ...args]); const next = h.inputs.shift(); return typeof next === 'function' ? next(...args) : next; },
      confirm: async (...args) => { h.dialogs.push(['confirm', ...args]); const next = h.confirms.shift(); return typeof next === 'function' ? next(...args) : next ?? false; },
      notify: (...args) => h.notices.push(args),
    },
  };
  h.pi = {
    registerTool: tool => h.tools.set(tool.name, tool),
    registerCommand: (name, command) => h.commands.set(name, command),
    on: (name, hook) => h.hooks.set(name, hook),
    appendEntry: (customType, data) => h.branch.push({ id: `entry-${++h.count}`, type: 'custom', customType, data: structuredClone(data) }),
    sendUserMessage: message => h.messages.push(message),
    getAllTools: () => h.metadata,
  };
  h.reload = () => { register(h.pi); };
  h.reload();
  h.call = async (name, params, signal) => {
    const result = await h.tools.get(name).execute('test-call', params, signal, undefined, h.ctx);
    return { ...result, value: JSON.parse(result.content[0].text) };
  };
  h.command = (name, args = '') => h.commands.get(name).handler(args, h.ctx);
  h.hook = (name, event = {}) => h.hooks.get(name)(event, h.ctx);
  h.latest = () => structuredClone([...h.branch].reverse().find(e => e.customType === state.ENTRY)?.data);
  h.begin = async (query = '选择交付范围') => (await h.call('grill_begin', { query, reason: '范围有歧义' })).value.session_id;
  h.question = (id, qid = 'scope', extra = {}) => h.call('grill_question', { session_id: id, question_id: qid, question: `选择 ${qid}`, options: ['全部', '部分'], recommendation: '全部', ...extra });
  h.guard = name => h.hook('tool_call', { toolName: name, input: {}, toolCallId: 'guard' });
  return h;
}

test('registers seven model-only sequential tools, five separate commands, auto-begin rule; ordinary requests remain unblocked', async () => {
  const h = await harness();
  assert.equal(h.tools.size, 7); assert.equal(h.commands.size, 5);
  for (const t of h.tools.values()) { assert.equal(t.exposure, 'model-only'); assert.equal(t.executionMode, 'sequential'); assert.equal(t.defaultActive, true); assert.equal(t.parameters.additionalProperties, false); }
  const event = { prompt: '修正拼写', systemPrompt: 'original', systemPromptOptions: { sections: { existing: '保留其他规则' } } };
  const result = h.hook('before_agent_start', event);
  assert.equal(result, undefined);
  assert.match(event.systemPromptOptions.sections.grill_rules, /立即调用 grill_begin/);
  assert.match(event.systemPromptOptions.sections.grill_rules, /没有歧义且用户没启动时正常执行/);
  assert.match(event.systemPromptOptions.sections.grill_rules, /无需确认或复述/);
  assert.equal(event.systemPromptOptions.sections.existing, '保留其他规则');
  assert.equal(event.systemPromptOptions.sections.grill_state, undefined);
  assert.equal(event.systemPrompt, 'original');
  assert.equal(h.guard('write'), undefined);
  assert.deepEqual(h.messages, []); assert.deepEqual(h.branch, []);
  const id = await h.begin();
  assert.equal(h.latest().status, 'open'); assert.ok(id); assert.equal(h.guard('write').block, true);
});

test('system sections replace without duplication, reflect current branch, and clear inactive state', async () => {
  const h = await harness();
  const event = { prompt: 'hi', systemPromptOptions: { sections: { existing: '保留' } } };
  const refresh = () => {
    assert.equal(h.hook('before_agent_start', event), undefined);
    assert.equal(event.systemPromptOptions.sections.existing, '保留');
    assert.deepEqual(h.messages, []);
    return event.systemPromptOptions.sections;
  };
  const rules = refresh().grill_rules;
  assert.equal(refresh().grill_rules, rules);
  assert.equal(refresh().grill_state, undefined);
  const id = await h.begin('选择本地插件范围'); await h.question(id);
  const oldBranch = structuredClone(h.branch);
  const current = () => JSON.parse(refresh().grill_state.slice('当前分支：'.length));
  assert.equal(current().session_id, id); assert.equal(current().status, 'open');
  assert.deepEqual(current().frontier, ['scope']);
  await h.command('grill-pause'); assert.equal(current().status, 'paused');
  h.branch = structuredClone(oldBranch); h.hook('session_tree');
  assert.equal(current().status, 'open');
  h.inputs.push('全部'); await h.call('grill_answer', { session_id: id, question_id: 'scope' });
  assert.equal(current().questions[0].answer, '全部');
  assert.deepEqual(current().frontier, []);
  h.confirms.push(true);
  await h.call('grill_settle', { session_id: id, boundary: '全部功能' });
  assert.equal(refresh().grill_state, undefined);
  await h.call('grill_archive', { session_id: id }); assert.equal(refresh().grill_state, undefined);
  await h.begin('第二个需求'); assert.match(refresh().grill_state, /第二个需求/);
  h.confirms.push(true); await h.command('grill-cancel');
  assert.equal(refresh().grill_state, undefined);
  h.branch = structuredClone(oldBranch); h.hook('session_tree'); assert.equal(current().session_id, id);
  h.branch = []; h.hook('session_start'); assert.equal(refresh().grill_state, undefined);
  assert.equal(refresh().grill_rules, rules);
  assert.deepEqual(Object.keys(refresh()).sort(), ['existing', 'grill_rules']);
});

test('full dependency workflow and complete real UI boundary approval, followed by archive', async () => {
  const h = await harness(); const id = await h.begin();
  await h.question(id); await h.question(id, 'delivery', { prerequisites: ['scope'], recommendation_reason: '保持交付一致' });
  await assert.rejects(h.call('grill_answer', { session_id: id, question_id: 'delivery' }), /前置问题未答/);
  assert.deepEqual((await h.call('grill_frontier', { session_id: id })).value.frontier, ['scope']);
  h.selections.push((_title, choices) => choices[0]);
  await h.call('grill_ask', { session_id: id });
  assert.equal(h.dialogs.length, 1); assert.equal(h.latest().questions[0].answer, '全部'); assert.equal(h.latest().questions[1].answer, undefined);
  await assert.rejects(h.question(id), /冻结/);
  h.selections.push((_title, choices) => choices[2]); h.inputs.push('下周交付');
  await h.call('grill_ask', { session_id: id });
  assert.equal(h.latest().questions[1].answer, '下周交付');
  h.confirms.push(() => {
    assert.equal(h.latest().status, 'open');
    assert.equal(h.latest().approvedAt, undefined);
    assert.equal(h.guard('write').block, true);
    return true;
  });
  const result = await h.call('grill_settle', { session_id: id, boundary: '只交付本地插件，保留全部功能。' });
  assert.equal(result.value.status, 'settled');
  assert.match(h.dialogs.at(-1)[2], /只交付本地插件，保留全部功能。/);
  assert.match(h.dialogs.at(-1)[2], /全部/); assert.match(h.dialogs.at(-1)[2], /下周交付/);
  assert.equal(h.latest().boundaryHash, state.boundaryHash(h.latest().boundary)); assert.ok(h.latest().approvedAt);
  assert.equal(h.guard('write'), undefined);
  assert.equal((await h.call('grill_archive', { session_id: id })).value.status, 'archived');
  const revisions = await readdir(join(h.ctx.cwd, '.grill-me'));
  assert.equal(revisions.length, h.branch.length);
  const disk = JSON.parse(await readFile(join(h.ctx.cwd, '.grill-me', h.latest().revision, 'session.json'), 'utf8'));
  assert.deepEqual(disk, h.latest());
});

test('requires unique nonempty 2–8 options, first recommendation, existing acyclic prerequisites; frozen answers', async () => {
  const h = await harness(); const id = await h.begin();
  for (const options of [[], ['全部'], ['全部', '全部'], ['全部', ' '], Array.from({ length: 9 }, (_, i) => String(i))]) {
    await assert.rejects(h.question(id, 'invalid', { options }));
  }
  await assert.rejects(h.question(id, 'bad', { recommendation: '部分' }), /首个/);
  await assert.rejects(h.question(id, 'bad', { prerequisites: ['missing'] }), /已存在/);
  await h.question(id, 'a'); await h.question(id, 'b', { prerequisites: ['a'] });
  await assert.rejects(h.question(id, 'a', { prerequisites: ['b'] }), /成环/);
  await assert.rejects(h.call('grill_settle', { session_id: id, boundary: '全部' }), /所有问题均须回答/);
  const snapshot = h.latest(); snapshot.questions.forEach(q => { q.prerequisites = ['missing']; });
  assert.throws(() => state.validateSnapshot(snapshot), /未知依赖/);
});

test('skip remains unresolved, never reasks within the round; numbered controls cannot collide with business options', async () => {
  const h = await harness(); const id = await h.begin();
  await h.question(id, 'scope', { options: ['暂停澄清', '本轮跳过'], recommendation: '暂停澄清' });
  await h.question(id, 'second');
  h.selections.push((_t, choices) => choices[choices.length - 2], (_t, choices) => choices[0]);
  const result = await h.call('grill_ask', { session_id: id });
  assert.equal(h.dialogs.filter(d => d[0] === 'select').length, 2); assert.equal(result.terminate, true);
  assert.equal(h.latest().questions[0].answer, undefined); assert.equal(h.latest().questions[1].answer, '全部');
  assert.equal(result.value.remaining, 1); assert.equal(h.guard('edit').block, true);
  h.selections.push((_t, choices) => choices[0]); await h.call('grill_ask', { session_id: id });
  assert.equal(h.latest().questions[0].answer, '暂停澄清');
});

test('selection and custom input cancellation or abort never write answers; paused tools terminate without dialog retry', async () => {
  for (const mode of ['selection', 'custom', 'abort', 'throw-abort', 'pause']) {
    const h = await harness(); const id = await h.begin(); await h.question(id);
    const controller = new AbortController();
    if (mode === 'custom') { h.selections.push((_t, choices) => choices[2]); h.inputs.push(undefined); }
    if (mode === 'abort') h.selections.push((_t, choices) => { controller.abort(); return choices[0]; });
    if (mode === 'throw-abort') h.selections.push(() => { controller.abort(); throw new Error('aborted'); });
    if (mode === 'pause') h.selections.push((_t, choices) => choices.at(-1));
    const result = await h.call('grill_ask', { session_id: id }, controller.signal);
    assert.equal(result.value.status, 'paused'); assert.equal(result.terminate, true);
    assert.equal(h.latest().questions[0].answer, undefined); assert.equal(h.guard('write').block, true);
    const count = h.dialogs.length; await h.call('grill_answer', { session_id: id, question_id: 'scope' }); assert.equal(h.dialogs.length, count);
  }
});

test('model cannot forge answer/approval, missing UI fails with guard preserved', async () => {
  const h = await harness(); const id = await h.begin(); await h.question(id);
  await assert.rejects(h.call('grill_answer', { session_id: id, question_id: 'scope', answer: '伪造' }), /禁止模型/);
  await assert.rejects(h.call('grill_settle', { session_id: id, boundary: '伪造', approved: true }), /禁止模型/);
  assert.equal(h.dialogs.length, 0); assert.equal(h.latest().questions[0].answer, undefined);
  h.ctx.hasUI = false;
  await assert.rejects(h.call('grill_ask', { session_id: id }), /没有人工对话框/);
  await assert.rejects(h.call('grill_answer', { session_id: id, question_id: 'scope' }), /没有人工对话框/);
  assert.equal(h.guard('bash').block, true);
  h.ctx.hasUI = true; h.inputs.push('真正用户填写'); await h.call('grill_answer', { session_id: id, question_id: 'scope' });
  assert.equal(h.latest().questions[0].answer, '真正用户填写');
});

test('rejected or aborted confirmation stays open, requires all questions and nonempty boundary', async () => {
  const h = await harness(); const id = await h.begin(); await h.question(id);
  await assert.rejects(h.call('grill_settle', { session_id: id, boundary: '全部' }), /所有问题/);
  h.inputs.push('部分'); await h.call('grill_answer', { session_id: id, question_id: 'scope' });
  await assert.rejects(h.call('grill_settle', { session_id: id, boundary: ' ' }), /非空/);
  h.confirms.push(false);
  const rejected = await h.call('grill_settle', { session_id: id, boundary: '全部' });
  assert.equal(rejected.value.status, 'open'); assert.equal(rejected.terminate, true); assert.equal(h.latest().approvedAt, undefined);
  const controller = new AbortController(); h.confirms.push(() => { controller.abort(); return true; });
  await h.call('grill_settle', { session_id: id, boundary: '全部' }, controller.signal);
  assert.equal(h.latest().status, 'open'); assert.equal(h.latest().approvedAt, undefined); assert.equal(h.guard('write').block, true);
});

test('pause/resume/cancel commands wait for idle; archive cannot bypass; cancellation requires UI', async () => {
  const h = await harness(); const id = await h.begin();
  await h.command('grill-pause'); assert.equal(h.latest().status, 'paused'); assert.equal(h.guard('write').block, true);
  await assert.rejects(h.call('grill_archive', { session_id: id }), /不能归档/);
  await h.command('grill-resume'); assert.equal(h.latest().status, 'open'); assert.equal(h.messages.length, 1);
  h.confirms.push(false); await h.command('grill-cancel'); assert.equal(h.latest().status, 'open');
  h.confirms.push(true); await h.command('grill-cancel'); assert.equal(h.latest().status, 'cancelled'); assert.equal(h.guard('write'), undefined);
  assert.equal(h.idle, 4);
});

test('strict guard checks dangerous names before annotations, blocks user_bash and unknown custom tools, allows facts', async () => {
  const h = await harness(); await h.begin();
  const denied = ['write', 'edit', 'bash', 'powershell', 'codemode', 'Agent', 'functions.Agent', 'mcp__x__bash', 'run_code', 'subagents', 'unknown'];
  h.metadata = denied.map(name => ({ name, annotations: { readOnlyHint: true, destructiveHint: false } }));
  for (const name of denied.filter(n => n !== 'unknown')) assert.equal(h.guard(name).block, true, name);
  h.metadata = h.metadata.filter(m => m.name !== 'unknown'); assert.equal(h.guard('unknown').block, true);
  h.metadata.push({ name: 'weather', annotations: { readOnlyHint: true, destructiveHint: false } }, { name: 'danger', annotations: { readOnlyHint: true, destructiveHint: true } });
  assert.equal(h.guard('weather'), undefined); assert.equal(h.guard('danger').block, true);
  for (const name of ['read', 'grep', 'find', 'ls', 'tool_search', 'grill_begin', 'grill_ask']) assert.equal(h.guard(name), undefined, name);
  h.metadata.push({ name: 'read', annotations: { destructiveHint: true } });
  assert.equal(h.guard('read').block, true);
  assert.equal(h.hook('user_bash').result.exitCode, 1);
  assert.equal(h.hook('tool_call', { toolName: 'write', parentToolCallId: 'nested', input: {} }).block, true);
  await h.command('grill-pause'); assert.equal(h.hook('user_bash').result.exitCode, 1);
});

test('new query replacement needs user approval; bare command resumes, recent user fallback and input fallback', async () => {
  const h = await harness(); const original = await h.begin('原始需求');
  h.confirms.push(false); assert.equal((await h.call('grill_begin', { query: '新需求', reason: '冲突' })).value.session_id, original);
  h.confirms.push(true); const next = (await h.call('grill_begin', { query: '新需求', reason: '冲突' })).value.session_id;
  assert.notEqual(original, next); assert.equal(h.branch.at(-2).data.status, 'cancelled');
  await h.command('grill-pause'); const questions = h.latest().questions;
  await h.command('grill-me'); assert.equal(h.latest().status, 'open'); assert.deepEqual(h.latest().questions, questions);
  const h2 = await harness(); h2.branch.push({ id: 'user', type: 'message', message: { role: 'user', content: [{ type: 'text', text: '最近需求' }] } });
  await h2.command('grill-me'); assert.equal(h2.latest().query, '最近需求');
  const h3 = await harness(); h3.inputs.push('输入需求'); await h3.command('grill-me'); assert.equal(h3.latest().query, '输入需求');
  const h4 = await harness(); await h4.command('grill-me', 'resume'); assert.equal(h4.latest().query, 'resume');
});

test('branch-authoritative persistence: reload and older branch restore never read future disk; sessions and workspaces isolated; fork rebinds owner', async () => {
  const h = await harness(); const id = await h.begin(); await h.question(id);
  const oldBranch = structuredClone(h.branch);
  h.inputs.push('旧分支之后的答案'); await h.call('grill_answer', { session_id: id, question_id: 'scope' });
  h.reload(); assert.equal((await h.call('grill_frontier', { session_id: id })).value.questions[0].answer, '旧分支之后的答案');
  h.branch = structuredClone(oldBranch); h.hook('session_tree');
  assert.equal((await h.call('grill_frontier', { session_id: id })).value.questions[0].answer, undefined);
  h.inputs.push('另一分支答案'); await h.call('grill_answer', { session_id: id, question_id: 'scope' });
  assert.notEqual(h.latest().revision, oldBranch.at(-1).data.revision);
  const forkBranch = structuredClone(h.branch); h.sessionId = randomUUID(); h.branch = []; h.hook('session_start');
  assert.equal(h.guard('write'), undefined); await assert.rejects(h.call('grill_frontier', { session_id: id }), /当前会话分支/);
  h.branch = forkBranch; h.hook('session_start'); await h.command('grill-pause'); assert.equal(h.latest().owner.sessionId, h.sessionId);
  const otherWorkspace = await mkdtemp(join(sandbox, 'other-')); h.ctx.cwd = otherWorkspace;
  assert.throws(() => h.guard('write'), /不属于当前工作目录/);
});

test('revision and branch change during UI cannot commit an answer or approval', async () => {
  const h = await harness(); const id = await h.begin(); await h.question(id);
  h.inputs.push(async () => { await h.command('grill-pause'); return '不能保存'; });
  await assert.rejects(h.call('grill_answer', { session_id: id, question_id: 'scope' }), /版本变化/);
  assert.equal(h.latest().questions[0].answer, undefined);
  await h.command('grill-resume'); h.inputs.push('真实答案'); await h.call('grill_answer', { session_id: id, question_id: 'scope' });
  h.confirms.push(async () => { await h.command('grill-pause'); return true; });
  await assert.rejects(h.call('grill_settle', { session_id: id, boundary: '边界' }), /版本变化/);
  assert.equal(h.latest().approvedAt, undefined); assert.equal(h.latest().status, 'paused');
  await h.command('grill-resume'); h.confirms.push(() => { h.branch = []; return true; });
  await assert.rejects(h.call('grill_settle', { session_id: id, boundary: '边界' }), /版本变化/);
  assert.equal(h.latest(), undefined);
});

test('concurrent writes serialize and stale revision fails rather than losing a question', async () => {
  const h = await harness(); const id = await h.begin();
  const results = await Promise.allSettled([h.question(id, 'a'), h.question(id, 'b')]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter(r => r.status === 'rejected').length, 1);
  assert.equal(h.latest().questions.length, 1);
});

test('abort before UI and UI session replacement preserve unanswered state; arbitrary owner text never becomes a path', async () => {
  const h = await harness(); h.sessionId = '../../session-owner';
  const id = await h.begin(); await h.question(id);
  const cancelled = new AbortController(); cancelled.abort();
  const entries = h.branch.length;
  await assert.rejects(h.call('grill_answer', { session_id: id, question_id: 'scope' }, cancelled.signal), /已中止/);
  assert.equal(h.branch.length, entries); assert.equal(h.dialogs.length, 0);
  const original = structuredClone(h.branch);
  h.inputs.push(() => { h.sessionId = 'another-session'; h.branch = []; return '不得跨会话'; });
  await assert.rejects(h.call('grill_answer', { session_id: id, question_id: 'scope' }), /版本变化/);
  assert.equal(original.at(-1).data.questions[0].answer, undefined); assert.equal(h.branch.length, 0);
  for (const folder of await readdir(join(h.ctx.cwd, '.grill-me'))) assert.match(folder, /^[0-9a-f-]{36}$/);
});

test('corrupt branch snapshot fails closed rather than silently removing guard', async () => {
  const h = await harness(); await h.begin();
  h.branch.at(-1).data.status = 'forged';
  assert.throws(() => h.guard('write'), /格式无效/);
  assert.throws(() => h.hook('session_start'), /格式无效/);
});

test('random paths reject traversal; symlink state root rejected without modifying external directory; failed persistence retains guard', async () => {
  const h = await harness();
  const outside = await mkdtemp(join(sandbox, 'outside-'));
  await writeFile(join(outside, 'sentinel'), 'keep');
  await symlink(outside, join(h.ctx.cwd, '.grill-me'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(h.begin(), /符号链接/);
  assert.equal(h.latest().status, 'open'); assert.equal(h.guard('write').block, true);
  assert.deepEqual(await readdir(outside), ['sentinel']);
  const view = state.readView(h.ctx);
  const bad = { ...view.snapshot, revision: '../../outside' };
  await assert.rejects(state.writeMirror(bad), /路径标识无效/);
  const h2 = await harness(); const id = await h2.begin();
  await assert.rejects(h2.call('grill_frontier', { session_id: '../../sentinel' }), /当前会话分支/);
  assert.ok(id);
  const own = await readFile(join(directory, '..', 'LICENSE'));
  assert.match(own.toString('utf8'), /Copyright \(c\) 2026/);
});

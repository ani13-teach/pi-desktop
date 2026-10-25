import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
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
const first = (_title, choices) => choices[0];
const question = (id = 'scope', extra = {}) => ({ question_id: id, question: `选择 ${id}`, options: ['全部', '部分'], recommendation: '全部', ...extra });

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
    assert.ok(h.tools.has(name), `not registered: ${name}`);
    const result = await h.tools.get(name).execute('test-call', params, signal, undefined, h.ctx);
    return { ...result, value: JSON.parse(result.content[0].text) };
  };
  h.command = (name, args = '') => h.commands.get(name).handler(args, h.ctx);
  h.hook = (name, event = {}) => h.hooks.get(name)(event, h.ctx);
  h.latest = () => structuredClone([...h.branch].reverse().find(e => e.customType === state.ENTRY)?.data);
  h.begin = async (query = '选择交付范围') => { await h.command('grill-me', query); return h.latest().id; };
  h.clarify = (params = {}, signal) => h.call('grill_clarify', params, signal);
  h.confirm = (id, boundary = '只交付本地插件', signal) => h.call('grill_confirm', { session_id: id, boundary }, signal);
  h.status = id => h.clarify({ mode: 'status', ...(id ? { session_id: id } : {}) });
  // Seed branch snapshots directly for focused legacy/guard tests, never register legacy tools.
  h.seed = async (questions = [question()], changes = {}) => {
    const view = state.readView(h.ctx);
    let next = view.snapshot;
    for (const q of questions) next = state.putQuestion(next, { id: q.question_id, question: q.question, options: q.options,
      recommendation: q.recommendation, recommendationReason: q.recommendation_reason, prerequisites: q.prerequisites ?? [] });
    return state.commit(h.pi, h.ctx, view, { ...next, ...changes });
  };
  h.guard = name => h.hook('tool_call', { toolName: name, input: {}, toolCallId: 'guard' });
  return h;
}

test('registers only two model-only sequential tools, five commands; ordinary requests remain unblocked', async () => {
  const h = await harness();
  assert.deepEqual([...h.tools.keys()], ['grill_clarify', 'grill_confirm']); assert.equal(h.commands.size, 5);
  for (const t of h.tools.values()) {
    assert.equal(t.exposure, 'model-only'); assert.equal(t.executionMode, 'sequential');
    assert.equal(t.defaultActive, true); assert.equal(t.parameters.additionalProperties, false);
  }
  const event = { prompt: '修正拼写', systemPrompt: 'original', systemPromptOptions: { sections: { existing: '保留' } } };
  assert.equal(h.hook('before_agent_start', event), undefined);
  const sections = event.systemPromptOptions.sections;
  assert.match(sections.grill_rules, /全部可确定的问题一次带入 grill_clarify/);
  assert.match(sections.grill_rules, /没有歧义且用户没启动时正常执行/);
  assert.match(sections.grill_rules, /无需确认或复述/);
  assert.doesNotMatch(sections.grill_rules, /grill_begin|grill_question|grill_settle/);
  assert.equal(sections.existing, '保留'); assert.equal(sections.grill_state, undefined); assert.equal(event.systemPrompt, 'original');
  assert.equal(h.guard('write'), undefined); assert.deepEqual(h.branch, []); assert.deepEqual(h.messages, []);
  await h.begin(); assert.equal(h.latest().confirmation, 'scope-review'); assert.equal(h.guard('write').block, true);
});

test('prompt and tool descriptions distinguish starting, continuing, replacing and status calls', async () => {
  const h = await harness();
  const event = { systemPromptOptions: { sections: {} } };
  h.hook('before_agent_start', event);
  const clarify = h.tools.get('grill_clarify');
  for (const guidance of [event.systemPromptOptions.sections.grill_rules, clarify.description]) {
    for (const required of ['新建需求', '继续当前流程', '更换为另一项需求', 'reason 虽在参数表中可选，但启动新需求时必填',
      '省略 query 和 reason', '省略旧 session_id', '逐字一致', 'grill_clarify({mode:"status"})',
      '启动新需求必须提供 reason', 'session_id 与 query 不匹配', '暂停、取消、中止不属于参数错误恢复']) {
      assert.ok(guidance.includes(required), required);
    }
  }
  const fields = clarify.parameters.properties;
  assert.match(fields.query.description, /同时提供非空 reason、省略 session_id/);
  assert.match(fields.reason.description, /新建或更换需求时必填/);
  assert.match(fields.session_id.description, /省略 query\/reason/);
  assert.match(fields.mode.description, /不要混用变更参数/);
  assert.match(fields.questions.description, /不改写 query/);
  assert.match(fields.scope_change.description, /新建需求仍须 query\/reason/);
  const id = await h.begin(); h.hook('before_agent_start', event);
  const current = JSON.parse(event.systemPromptOptions.sections.grill_state.slice('当前分支：'.length));
  assert.equal(current.session_id, id);
  assert.match(current.detail_tool, /省略 query\/reason，不改写当前 query/);
});

test('documented start and continuation forms preserve query and require human boundary confirmation', async () => {
  const h = await harness();
  for (const extra of [{}, { questions: [question()] }, { scope_change: '增加筛选功能' }]) {
    await assert.rejects(h.clarify({ query: '原始需求', ...extra }), /启动新需求必须提供 reason/);
    assert.deepEqual(h.branch, []); assert.deepEqual(h.dialogs, []);
  }
  h.selections.push(first);
  const started = await h.clarify({ query: '原始需求', reason: '需要决定筛选范围', questions: [question()], scope_change: '增加筛选功能' });
  const id = started.value.session_id;
  assert.equal(started.value.status, 'open'); assert.equal(h.latest().approvedAt, undefined);
  const before = structuredClone(h.branch);
  await assert.rejects(h.clarify({ session_id: id, query: '改写后的需求摘要', reason: '继续', questions: [question('delivery')] }), /session_id 与 query 不匹配/);
  assert.deepEqual(h.branch, before);
  const status = await h.clarify({ mode: 'status' });
  assert.equal(status.value.session_id, id); assert.equal(status.value.query, '原始需求'); assert.deepEqual(h.branch, before);
  h.selections.push(first);
  const continued = await h.clarify({ session_id: status.value.session_id, questions: [question('delivery')], scope_change: '补充交付范围' });
  assert.equal(continued.value.session_id, id); assert.equal(h.latest().query, '原始需求');
  assert.equal(h.latest().questions.length, 2); assert.equal(h.latest().status, 'open');
  assert.equal((await h.clarify({ session_id: id })).value.session_id, id);
  h.confirms.push(true); await h.confirm(id);
  assert.equal(h.latest().status, 'archived'); assert.equal(h.latest().approvalKind, 'boundary-confirm');
});

test('documented replacement form omits old ID and asks before discarding the active requirement', async () => {
  const h = await harness(); const oldId = await h.begin('原始需求');
  h.confirms.push(true); h.selections.push(first, first);
  const result = await h.clarify({ query: '另一项完整需求', reason: '用户改变了交付目标，需要重新确定范围', questions: [question()] });
  assert.notEqual(result.value.session_id, oldId); assert.equal(h.latest().query, '另一项完整需求');
  assert.equal(h.branch[1].data.status, 'cancelled');
  const replacement = h.dialogs.find(d => d[0] === 'confirm');
  assert.match(replacement[1], /原始需求/); assert.match(replacement[2], /放弃当前需求及其问答/);
  assert.equal(h.latest().status, 'archived');
});

test('one call starts, atomically batches, advances dependencies and receives genuine scope judgment then archives', async () => {
  const h = await harness();
  h.selections.push(first, (_title, choices) => choices[2], (_title, choices) => {
    assert.equal(h.latest().status, 'open'); assert.equal(h.latest().approvedAt, undefined); assert.equal(h.guard('write').block, true);
    return choices[0];
  });
  h.inputs.push('下周交付');
  const result = await h.clarify({ query: '选择交付范围', reason: '交付不明确', questions: [question(), question('delivery', { prerequisites: ['scope'], recommendation_reason: '保持交付一致' })] });
  assert.equal(result.value.status, 'archived'); assert.equal(h.latest().schema, 1);
  assert.equal(h.branch[0].data.questions.length, 2); assert.equal(h.branch.length, 4);
  assert.deepEqual(h.latest().questions.map(q => q.answer), ['全部', '下周交付']);
  assert.equal(h.latest().approvalKind, 'scope-review'); assert.ok(h.latest().approvedAt);
  assert.equal(h.latest().boundary, state.decisionBoundary(h.latest()));
  assert.equal(h.latest().decisionHash, state.decisionHash(h.latest())); assert.equal(h.guard('write'), undefined);
  assert.equal(h.dialogs.filter(d => d[0] === 'confirm').length, 0);
  const scopeTitle = h.dialogs.at(-1)[1];
  for (const content of ['选择交付范围', '选择 scope', '选择 delivery', '全部', '下周交付']) assert.ok(scopeTitle.includes(content));
  assert.ok(scopeTitle.indexOf('当前需求') < scopeTitle.indexOf('累计问答')); assert.ok(scopeTitle.indexOf('累计问答') < scopeTitle.indexOf('本次动作'));
  const revisions = await readdir(join(h.ctx.cwd, '.grill-me')); assert.equal(revisions.length, h.branch.length);
  const disk = JSON.parse(await readFile(join(h.ctx.cwd, '.grill-me', h.latest().revision, 'session.json'), 'utf8')); assert.deepEqual(disk, h.latest());
});

test('invalid batches are atomic, reject duplicate IDs, unknown prerequisites, cycles and frozen answers', async () => {
  const h = await harness(); const id = await h.begin();
  for (const questions of [
    [question('a'), question('b', { options: ['x'] })], [question('a'), question('a')],
    [question('a'), question('b', { prerequisites: ['missing'] })], [question('a', { answer: '伪造' })],
  ]) {
    const before = structuredClone(h.branch); await assert.rejects(h.clarify({ session_id: id, questions })); assert.deepEqual(h.branch, before);
  }
  const fresh = await harness();
  await assert.rejects(fresh.clarify({ query: '新需求', reason: '歧义', questions: [question('a'), question('a')] }), /重复/);
  assert.equal(fresh.branch.length, 0);
  await h.seed([question('a'), question('b', { prerequisites: ['a'] })]);
  await assert.rejects(h.clarify({ session_id: id, questions: [question('a', { prerequisites: ['b'] })] }), /成环/);
  await h.seed([], { confirmation: 'required' }); h.selections.push(first, first); await h.clarify({ session_id: id });
  await assert.rejects(h.clarify({ session_id: id, questions: [question('a')] }), /冻结/);
  const corrupted = h.latest(); corrupted.questions[0].prerequisites = ['missing']; assert.throws(() => state.validateSnapshot(corrupted), /未知依赖/);
});

test('option and batch runtime constraints reject invalid input without writes', async () => {
  const h = await harness(); const id = await h.begin();
  for (const options of [[], ['全部'], ['全部', '全部'], ['全部', ' '], Array.from({ length: 9 }, (_, i) => String(i))]) {
    await assert.rejects(h.clarify({ session_id: id, questions: [question('invalid', { options })] }));
  }
  for (const extra of [{ recommendation: '部分' }, { prerequisites: ['scope'] }, { prerequisites: ['x', 'x'] }, { prerequisites: 'x' }, { recommendation_reason: '' }]) {
    await assert.rejects(h.clarify({ session_id: id, questions: [question('bad', extra)] }));
  }
  for (const questions of [null, {}, [null], [question('a', { unknown: 1 })], Array.from({ length: 65 }, (_, i) => question(String(i)))]) {
    await assert.rejects(h.clarify({ session_id: id, questions }));
  }
  assert.equal(h.branch.length, 1); assert.equal(h.dialogs.length, 0);
});

test('scope change forces final confirmation; business answers alone cannot release guard; valid approval is archived', async () => {
  const h = await harness(); h.selections.push(first);
  const answered = await h.clarify({ query: '插件', reason: '范围歧义', scope_change: '增加联网授权', questions: [question()] });
  const id = answered.value.session_id;
  assert.equal(answered.value.status, 'open'); assert.equal(answered.value.confirmation, 'required'); assert.equal(h.dialogs.length, 1);
  assert.equal(h.latest().approvedAt, undefined); assert.equal(h.guard('write').block, true);
  const count = h.dialogs.length; await h.clarify({ session_id: id }); assert.equal(h.dialogs.length, count);
  h.confirms.push(() => { assert.equal(h.guard('write').block, true); return true; });
  const result = await h.confirm(id, '只交付本地插件，允许新增联网操作。');
  assert.equal(result.value.status, 'archived'); assert.equal(h.latest().approvalKind, 'boundary-confirm'); assert.equal(h.guard('write'), undefined);
  assert.match(h.dialogs.at(-1)[1], /插件[\s\S]*选择 scope[\s\S]*全部[\s\S]*本次动作/);
  assert.match(h.dialogs.at(-1)[2], /只交付本地插件，允许新增联网操作。/);
});

test('human escalation requests confirm once and never repeats scope review', async () => {
  const h = await harness(); h.selections.push(first, (_title, choices) => choices[1]);
  const result = await h.clarify({ query: '新增功能', reason: '范围歧义', questions: [question()] }); const id = result.value.session_id;
  assert.equal(result.value.confirmation, 'required'); assert.equal(h.latest().status, 'open'); assert.equal(h.latest().approvedAt, undefined);
  const n = h.dialogs.length; await h.clarify({ session_id: id }); assert.equal(h.dialogs.length, n);
  h.confirms.push(true); await h.confirm(id); assert.equal(h.latest().status, 'archived');
});

test('custom answers receive full human scope review, never an automatic grant', async () => {
  const h = await harness(); h.inputs.push('增加外部发布和费用');
  h.selections.push((_title, choices) => choices[2], (_title, choices) => {
    assert.match(h.dialogs.at(-1)[1], /增加外部发布和费用/); assert.equal(h.guard('write').block, true); return choices[2];
  });
  const result = await h.clarify({ query: '功能', reason: '歧义', questions: [question()] });
  assert.equal(result.terminate, true); assert.equal(h.latest().status, 'paused'); assert.equal(h.latest().approvedAt, undefined);
});

test('legacy snapshots without confirmation conservatively require confirm, including legacy settled archive', async () => {
  const h = await harness(); const id = await h.begin(); await h.seed([question()], { confirmation: undefined });
  delete h.branch.at(-1).data.confirmation;
  h.inputs.push('部分'); await h.clarify({ session_id: id, question_id: 'scope', input_only: true });
  assert.equal(h.dialogs.length, 1); assert.equal((await h.status(id)).value.confirmation, 'required'); assert.equal(h.guard('write').block, true);
  h.confirms.push(true); await h.confirm(id); assert.equal(h.latest().status, 'archived');
  const old = h.latest(); delete old.confirmation; delete old.approvalKind; delete old.decisionHash; old.status = 'settled';
  h.branch.at(-1).data = old;
  const before = h.branch.length; await h.status(id); assert.equal(h.branch.length, before); assert.equal(h.latest().status, 'settled');
  await h.clarify({ session_id: id }); assert.equal(h.latest().status, 'archived'); assert.equal(h.dialogs.length, 2);
});

test('scope review over 12000 characters escalates without truncation or approval', async () => {
  const h = await harness(); const id = await h.begin('需'.repeat(8000));
  await h.seed([question('a'), question('b')]); h.inputs.push('答'.repeat(4000)); h.selections.push(first);
  await h.clarify({ session_id: id, question_id: 'a', input_only: true });
  assert.equal(h.latest().confirmation, 'required'); assert.equal(h.latest().approvedAt, undefined);
  assert.equal(h.dialogs.length, 2); assert.equal(h.guard('write').block, true);
  h.confirms.push(true); await h.confirm(id, '完整边界');
  assert.ok(h.dialogs.at(-1)[1].length > 12000); assert.ok(h.dialogs.at(-1)[1].includes('答'.repeat(4000)));
});

test('skip persists paused, asks other independent questions in same round, and cannot auto retry', async () => {
  const h = await harness(); const id = await h.begin();
  h.selections.push((_t, choices) => choices.at(-2), first);
  const result = await h.clarify({ session_id: id, questions: [question('a', { options: ['暂停澄清', '本轮跳过'], recommendation: '暂停澄清' }), question('b'), question('c', { prerequisites: ['a'] })] });
  assert.equal(h.dialogs.length, 2); assert.equal(result.terminate, true); assert.equal(h.latest().status, 'paused');
  assert.deepEqual(h.latest().questions.map(q => q.answer), [undefined, '全部', undefined]); assert.equal(result.value.remaining, 2);
  const before = structuredClone(h.branch);
  await h.clarify({ query: '选择交付范围', reason: '绕过暂停', questions: [question('d')] });
  await h.clarify({ session_id: id }); await h.confirm(id); assert.deepEqual(h.branch, before); assert.equal(h.dialogs.length, 2);
  await h.command('grill-resume'); h.selections.push(first, first, first); await h.clarify({ session_id: id });
  assert.equal(h.latest().status, 'archived'); assert.equal(h.latest().questions[0].answer, '暂停澄清');
});

test('selection, input cancellation, empty input, explicit pause and abort pause without committing answers', async () => {
  for (const mode of ['selection', 'custom', 'empty', 'abort', 'throw-abort', 'pause', 'pre-abort']) {
    const h = await harness(); const id = await h.begin(); await h.seed();
    const controller = new AbortController();
    if (mode === 'custom' || mode === 'empty') { h.selections.push((_t, choices) => choices[2]); h.inputs.push(mode === 'empty' ? ' ' : undefined); }
    if (mode === 'abort') h.selections.push((_t, choices) => { controller.abort(); return choices[0]; });
    if (mode === 'throw-abort') h.selections.push(() => { controller.abort(); throw new Error('aborted'); });
    if (mode === 'pause') h.selections.push((_t, choices) => choices.at(-1));
    if (mode === 'pre-abort') controller.abort();
    const result = await h.clarify({ session_id: id }, controller.signal);
    assert.equal(result.value.status, 'paused', mode); assert.equal(result.terminate, true); assert.equal(h.latest().questions[0].answer, undefined);
    assert.equal(h.guard('write').block, true); const count = h.dialogs.length;
    await h.clarify({ session_id: id, question_id: 'scope', input_only: true }); assert.equal(h.dialogs.length, count);
  }
});

test('scope judgment cancellation, pause, abort and thrown abort preserve guard and require manual resume', async () => {
  for (const mode of ['cancel', 'pause', 'abort', 'throw-abort']) {
    const h = await harness(); const id = await h.begin(); await h.seed(); const controller = new AbortController();
    h.selections.push(first, (_t, choices) => {
      if (mode.includes('abort')) { controller.abort(); if (mode === 'throw-abort') throw new Error('aborted'); return choices[0]; }
      return mode === 'pause' ? choices[2] : undefined;
    });
    const result = await h.clarify({ session_id: id }, controller.signal);
    assert.equal(result.terminate, true); assert.equal(h.latest().status, 'paused'); assert.equal(h.latest().approvedAt, undefined);
    assert.equal(h.latest().questions[0].answer, '全部'); assert.equal(h.guard('write').block, true);
  }
});

test('final confirmation rejection, cancellation and abort persist paused; requires full answers and nonempty boundary', async () => {
  const h = await harness(); const id = await h.begin(); await h.seed([], { confirmation: 'required' });
  await h.seed([question(), question('later', { prerequisites: ['scope'] })]);
  await assert.rejects(h.confirm(id), /所有问题/);
  h.selections.push(first, first); await h.clarify({ session_id: id });
  await assert.rejects(h.confirm(id, ' '), /非空/);
  for (const mode of ['reject', 'cancel', 'abort', 'throw-abort', 'pre-abort']) {
    const controller = new AbortController();
    if (mode === 'pre-abort') controller.abort();
    else h.confirms.push(() => {
      if (mode.includes('abort')) { controller.abort(); if (mode === 'throw-abort') throw new Error('aborted'); return true; }
      return mode === 'reject' ? false : undefined;
    });
    const result = await h.confirm(id, '边界', controller.signal);
    assert.equal(result.terminate, true); assert.equal(h.latest().status, 'paused'); assert.equal(h.latest().approvedAt, undefined);
    assert.equal(h.guard('write').block, true); await h.command('grill-resume');
  }
});

test('status is strictly read-only even paused, settled and aborted; mutation fields cannot mix', async () => {
  const h = await harness(); assert.equal((await h.status()).value.status, 'none'); const id = await h.begin(); await h.command('grill-pause');
  const before = structuredClone(h.branch); const c = new AbortController(); c.abort();
  const result = await h.clarify({ mode: 'status', session_id: id }, c.signal);
  assert.equal(result.value.status, 'paused'); assert.equal(result.terminate, undefined);
  for (const extra of [{ query: 'x' }, { questions: [] }, { scope_change: '新增范围' }, { input_only: false }, { reason: 'x' }, { question_id: 'x' }]) {
    await assert.rejects(h.clarify({ session_id: id, mode: 'status', ...extra }), /纯读/);
  }
  assert.deepEqual(h.branch, before); assert.equal(h.dialogs.length, 0);
});

test('direct calls cannot forge answers, grants, scope judgment or extra parameters; validation precedes UI and writes', async () => {
  const h = await harness(); const id = await h.begin();
  for (const extra of [{ answer: '伪造' }, { approved: true }, { confirmation: 'scope-review' }, { scope_approved: true }, { scope_change: true }, { unexpected: 1 }, { input_only: true }, { input_only: 'true', question_id: 'a' }, { mode: 'other' }]) {
    await assert.rejects(h.clarify({ session_id: id, ...extra }));
  }
  for (const extra of [{ answer: '伪造' }, { approved: true }, { confirmation: 'scope-review' }]) {
    await assert.rejects(h.call('grill_confirm', { session_id: id, boundary: '边界', ...extra }), /禁止模型/);
  }
  for (const extra of [{ answer: '伪造' }, { approved: true }, { id: 'fake' }]) {
    await assert.rejects(h.clarify({ session_id: id, questions: [question('a', extra)] }), /禁止模型/);
  }
  assert.equal(h.branch.length, 1); assert.equal(h.dialogs.length, 0); assert.equal(h.guard('edit').block, true);
  await h.command('grill-pause');
  const before = structuredClone(h.branch);
  await assert.rejects(h.clarify({ session_id: id, questions: [question('a', { answer: '伪造' })] }), /禁止模型/);
  await assert.rejects(h.clarify({ session_id: id, questions: [question('a'), question('a')] }), /重复/);
  assert.deepEqual(h.branch, before);
});

test('missing UI and ordinary UI errors never fabricate answers or approval', async () => {
  const h = await harness(); const id = await h.begin(); await h.seed(); h.ctx.hasUI = false;
  await assert.rejects(h.clarify({ session_id: id }), /没有人工对话框/);
  await assert.rejects(h.clarify({ session_id: id, question_id: 'scope', input_only: true }), /没有人工对话框/);
  assert.equal(h.latest().questions[0].answer, undefined); assert.equal(h.guard('bash').block, true);
  h.ctx.hasUI = true; h.inputs.push('真正用户填写'); h.selections.push((_t, choices) => choices[1]);
  await h.clarify({ session_id: id, question_id: 'scope', input_only: true }); h.ctx.hasUI = false;
  await assert.rejects(h.confirm(id), /没有人工对话框/); assert.equal(h.latest().approvedAt, undefined);
  h.ctx.hasUI = true; h.confirms.push(() => { throw new Error('UI unavailable'); });
  await assert.rejects(h.confirm(id), /UI unavailable/); assert.equal(h.guard('write').block, true);
});

test('exact valid approval reuses without dialog; different boundary restores guard and clears old approval before UI', async () => {
  const h = await harness(); h.selections.push(first, first);
  const initial = await h.clarify({ query: '范围', reason: '歧义', questions: [question()] }); const id = initial.value.session_id;
  const approved = h.latest(); const before = structuredClone(h.branch); const count = h.dialogs.length;
  await h.confirm(id, approved.boundary); assert.deepEqual(h.branch, before); assert.equal(h.dialogs.length, count);
  h.confirms.push(() => { assert.equal(h.guard('write').block, true); assert.equal(h.latest().status, 'open'); assert.equal(h.latest().approvedAt, undefined); assert.equal(h.latest().boundary, undefined); return false; });
  const rejected = await h.confirm(id, '增加发布范围'); assert.equal(rejected.terminate, true); assert.equal(h.latest().status, 'paused');
  await h.command('grill-resume'); h.confirms.push(true); await h.confirm(id, '增加发布范围'); assert.equal(h.latest().status, 'archived');
  const n = h.dialogs.length; h.branch.at(-1).data.status = 'settled';
  await h.confirm(id, '增加发布范围'); assert.equal(h.dialogs.length, n); assert.equal(h.latest().status, 'settled');
  await h.clarify({ session_id: id }); assert.equal(h.latest().status, 'archived');
});

test('approval reuse requires byte-identical boundary and scope_change reopens archived guard', async () => {
  const h = await harness(); const id = await h.begin();
  h.selections.push(first); await h.clarify({ session_id: id });
  const boundary = h.latest().boundary;
  h.confirms.push(() => { assert.equal(h.guard('write').block, true); assert.equal(h.latest().approvedAt, undefined); return true; });
  await h.confirm(id, ` ${boundary} `);
  assert.equal(h.latest().boundary, ` ${boundary} `); assert.equal(h.latest().status, 'archived');
  const count = h.dialogs.length;
  await h.confirm(id, ` ${boundary} `); assert.equal(h.dialogs.length, count);
  const result = await h.clarify({ session_id: id, scope_change: '新增范围需要再次确认' });
  assert.equal(result.value.status, 'open'); assert.equal(result.value.confirmation, 'required');
  assert.equal(h.latest().boundary, undefined); assert.equal(h.latest().approvedAt, undefined); assert.equal(h.latest().decisionHash, undefined);
  assert.equal(h.guard('write').block, true); assert.equal(h.dialogs.length, count);
});

test('approval binding detects changed questions, query, boundary or invalid modes', async () => {
  const h = await harness(); h.selections.push(first, first); await h.clarify({ query: '范围', reason: '歧义', questions: [question()] });
  for (const alter of [s => { s.questions[0].answer = '被修改'; }, s => { s.query = '新需求'; }, s => { s.questions[0].options[1] = '其他'; }, s => { s.boundary = '被修改'; }, s => { s.confirmation = 'invalid'; }, s => { s.approvalKind = 'invalid'; }, s => { delete s.decisionHash; }]) {
    const snapshot = h.latest(); alter(snapshot); assert.throws(() => state.validateSnapshot(snapshot));
  }
  const changedBoundary = h.latest(); changedBoundary.boundary = '伪造边界'; changedBoundary.boundaryHash = state.boundaryHash(changedBoundary.boundary);
  assert.throws(() => state.validateSnapshot(changedBoundary), /范围判断批准无效/);
});

test('pause/resume/cancel commands wait for idle and human cancel cannot be replaced by a tool', async () => {
  const h = await harness(); const id = await h.begin(); const initialIdle = h.idle;
  await h.command('grill-status'); assert.match(h.notices.at(-1)[0], /scope-review/);
  await h.command('grill-pause'); assert.equal(h.latest().status, 'paused'); assert.equal(h.guard('write').block, true);
  await h.command('grill-resume'); assert.equal(h.latest().status, 'open'); assert.equal(h.messages.length, 2);
  h.confirms.push(false); await h.command('grill-cancel'); assert.equal(h.latest().status, 'open');
  h.confirms.push(true); await h.command('grill-cancel'); assert.equal(h.latest().status, 'cancelled'); assert.equal(h.guard('write'), undefined);
  assert.equal(h.idle - initialIdle, 5); assert.ok(id); assert.equal(h.tools.has('grill_archive'), false);
});

test('strict guard denies dangerous names, legacy tool names even with readOnly hints, nested calls and user bash', async () => {
  const h = await harness(); await h.begin();
  const denied = ['write', 'edit', 'bash', 'powershell', 'codemode', 'Agent', 'functions.Agent', 'mcp__x__bash', 'run_code', 'subagents',
    'grill_begin', 'grill_question', 'grill_ask', 'grill_answer', 'grill_frontier', 'grill_settle', 'grill_archive'];
  h.metadata = denied.map(name => ({ name, annotations: { readOnlyHint: true, destructiveHint: false } }));
  for (const name of denied) assert.equal(h.guard(name).block, true, name);
  assert.equal(h.guard('unknown').block, true);
  h.metadata.push({ name: 'weather', annotations: { readOnlyHint: true } }, { name: 'danger', annotations: { readOnlyHint: true, destructiveHint: true } });
  assert.equal(h.guard('weather'), undefined); assert.equal(h.guard('danger').block, true);
  for (const name of ['read', 'grep', 'find', 'ls', 'tool_search', 'grill_clarify', 'grill_confirm']) assert.equal(h.guard(name), undefined, name);
  h.metadata.push({ name: 'read', annotations: { destructiveHint: true } }); assert.equal(h.guard('read').block, true);
  assert.equal(h.hook('user_bash').result.exitCode, 1);
  assert.equal(h.hook('tool_call', { toolName: 'write', parentToolCallId: 'nested', input: {} }).block, true);
  await h.command('grill-pause'); assert.equal(h.hook('user_bash').result.exitCode, 1);
});

test('query replacement refuses or cancels with terminate and never adds questions to old query; IDs cannot mismatch', async () => {
  const h = await harness(); const id = await h.begin('原始需求');
  await assert.rejects(h.clarify({ session_id: id, query: '新需求', reason: '冲突', questions: [question()] }), /不匹配/);
  for (const answer of [false, undefined]) {
    h.confirms.push(answer);
    const refused = await h.clarify({ query: '新需求', reason: '冲突', questions: [question()] });
    assert.equal(refused.terminate, true); assert.equal(h.latest().query, '原始需求'); assert.equal(h.latest().questions.length, 0); assert.equal(h.latest().status, 'paused');
    await h.command('grill-resume');
  }
  const before = h.branch.length; h.confirms.push(true);
  await assert.rejects(h.clarify({ query: '新需求', reason: '冲突', questions: [question('a'), question('a')] }), /重复/);
  assert.equal(h.branch.length, before); assert.equal(h.confirms.length, 1);
  h.selections.push(first, first); const replaced = await h.clarify({ query: '新需求', reason: '冲突', questions: [question()] });
  assert.notEqual(replaced.value.session_id, id); assert.equal(h.branch[before].data.status, 'cancelled'); assert.equal(h.latest().status, 'archived');
});

test('same query without ID resumes current branch, paused cannot bypass, command fallbacks stay compatible', async () => {
  const h = await harness(); const id = await h.begin(); await h.seed();
  await h.command('grill-pause'); const before = structuredClone(h.branch);
  const refused = await h.clarify({ query: '选择交付范围', reason: '继续' }); assert.equal(refused.terminate, true); assert.deepEqual(h.branch, before);
  await h.command('grill-me'); assert.equal(h.latest().status, 'open');
  h.selections.push(first, first); const done = await h.clarify({ query: '选择交付范围', reason: '继续' }); assert.equal(done.value.session_id, id); assert.equal(h.latest().status, 'archived');
  const h2 = await harness(); h2.branch.push({ id: 'user', type: 'message', message: { role: 'user', content: [{ type: 'text', text: '最近需求' }] } });
  await h2.command('grill-me'); assert.equal(h2.latest().query, '最近需求'); assert.equal(h2.latest().approvedAt, undefined);
  const h3 = await harness(); h3.inputs.push('输入需求'); await h3.command('grill-me'); assert.equal(h3.latest().query, '输入需求');
  const h4 = await harness(); await h4.command('grill-me', 'resume'); assert.equal(h4.latest().query, 'resume');
});

test('branch-authoritative reload and older branch restore ignore future mirror; fork owner and workspace isolation', async () => {
  const h = await harness(); const id = await h.begin(); await h.seed([question()], { confirmation: 'required' });
  const oldBranch = structuredClone(h.branch); h.inputs.push('旧分支之后的答案'); await h.clarify({ session_id: id, question_id: 'scope', input_only: true });
  h.reload(); assert.equal((await h.status(id)).value.questions[0].answer, '旧分支之后的答案');
  h.branch = structuredClone(oldBranch); h.hook('session_tree'); assert.equal((await h.status(id)).value.questions[0].answer, undefined);
  h.inputs.push('另一分支答案'); await h.clarify({ session_id: id, question_id: 'scope', input_only: true }); assert.notEqual(h.latest().revision, oldBranch.at(-1).data.revision);
  const fork = structuredClone(h.branch); h.sessionId = randomUUID(); h.branch = []; h.hook('session_start');
  assert.equal(h.guard('write'), undefined); await assert.rejects(h.status(id), /当前会话分支/);
  h.branch = fork; h.hook('session_start'); await h.command('grill-pause'); assert.equal(h.latest().owner.sessionId, h.sessionId);
  const other = await mkdtemp(join(sandbox, 'other-')); h.ctx.cwd = other; assert.throws(() => h.guard('write'), /不属于当前工作目录/);
});

test('answer, scope review and confirm UI stale revisions or branch changes never adopt input', async () => {
  const h = await harness(); const id = await h.begin(); await h.seed();
  h.inputs.push(async () => { await h.command('grill-pause'); return '不能保存'; });
  await assert.rejects(h.clarify({ session_id: id, question_id: 'scope', input_only: true }), /版本变化/); assert.equal(h.latest().questions[0].answer, undefined);
  await h.command('grill-resume'); h.inputs.push('真实答案');
  h.selections.push(async (_t, choices) => { await h.command('grill-pause'); return choices[0]; });
  await assert.rejects(h.clarify({ session_id: id, question_id: 'scope', input_only: true }), /版本变化/); assert.equal(h.latest().approvedAt, undefined);
  await h.command('grill-resume'); h.confirms.push(async () => { await h.command('grill-pause'); return true; });
  await assert.rejects(h.confirm(id), /版本变化/); assert.equal(h.latest().approvedAt, undefined); assert.equal(h.latest().status, 'paused');
  await h.command('grill-resume'); h.confirms.push(() => { h.branch = []; return true; });
  await assert.rejects(h.confirm(id), /版本变化/); assert.equal(h.latest(), undefined);
});

test('concurrent batch writes serialize with stale rejection instead of lost questions', async () => {
  const h = await harness(); const id = await h.begin();
  h.ctx.hasUI = false;
  const results = await Promise.allSettled([h.clarify({ session_id: id, questions: [question('a')] }), h.clarify({ session_id: id, questions: [question('b')] })]);
  assert.equal(results.filter(r => r.status === 'rejected').length, 2);
  assert.equal(results.filter(r => r.status === 'rejected' && /版本已变化/.test(r.reason.message)).length, 1);
  assert.equal(h.latest().questions.length, 1); assert.equal(h.branch.length, 2); assert.equal(h.guard('write').block, true);
});

test('UI session replacement and abort with branch change fail stale, arbitrary session text never becomes a path', async () => {
  const h = await harness(); h.sessionId = '../../session-owner'; const id = await h.begin(); await h.seed();
  const original = structuredClone(h.branch);
  h.inputs.push(() => { h.sessionId = 'another-session'; h.branch = []; return '不得跨会话'; });
  await assert.rejects(h.clarify({ session_id: id, question_id: 'scope', input_only: true }), /版本变化/);
  assert.equal(original.at(-1).data.questions[0].answer, undefined); assert.equal(h.branch.length, 0);
  h.sessionId = original.at(-1).data.owner.sessionId; h.branch = original;
  const controller = new AbortController(); h.selections.push((_t, choices) => { controller.abort(); h.branch = []; return choices[0]; });
  await assert.rejects(h.clarify({ session_id: id }, controller.signal), /版本变化/); assert.equal(h.branch.length, 0);
  for (const folder of await readdir(join(h.ctx.cwd, '.grill-me'))) assert.match(folder, /^[0-9a-f-]{36}$/);
});

test('system sections remain idempotent and branch-specific, inactive state clears and only two tools are described', async () => {
  const h = await harness(); const event = { prompt: 'hi', systemPromptOptions: { sections: { existing: '保留' } } };
  const refresh = () => { h.hook('before_agent_start', event); return event.systemPromptOptions.sections; };
  const rules = refresh().grill_rules; assert.equal(refresh().grill_rules, rules); assert.equal(refresh().grill_state, undefined);
  const id = await h.begin('选择本地插件范围'); await h.seed(); const oldBranch = structuredClone(h.branch);
  const current = () => JSON.parse(refresh().grill_state.slice('当前分支：'.length));
  assert.equal(current().session_id, id); assert.equal(current().status, 'open'); assert.deepEqual(current().frontier, ['scope']);
  assert.match(current().detail_tool, /grill_clarify/); assert.match(current().detail_tool, /grill_confirm/); assert.doesNotMatch(current().detail_tool, /grill_frontier/);
  await h.command('grill-pause'); assert.equal(current().status, 'paused');
  h.branch = structuredClone(oldBranch); h.hook('session_tree'); assert.equal(current().status, 'open');
  h.selections.push(first, first); await h.clarify({ session_id: id }); assert.equal(refresh().grill_state, undefined);
  h.branch = structuredClone(oldBranch); assert.equal(current().session_id, id);
  h.branch = []; h.hook('session_start'); assert.equal(refresh().grill_state, undefined);
  assert.equal(refresh().grill_rules, rules); assert.deepEqual(Object.keys(refresh()).sort(), ['existing', 'grill_rules']);
});

test('corrupt state fails closed and symlink mirror failure retains authoritative execution gate', async () => {
  const corrupt = await harness(); await corrupt.begin(); corrupt.branch.at(-1).data.status = 'forged';
  assert.throws(() => corrupt.guard('write'), /格式无效/); assert.throws(() => corrupt.hook('session_start'), /格式无效/);
  const h = await harness(); const outside = await mkdtemp(join(sandbox, 'outside-')); await writeFile(join(outside, 'sentinel'), 'keep');
  await symlink(outside, join(h.ctx.cwd, '.grill-me'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(h.begin(), /符号链接/); assert.equal(h.latest().status, 'open'); assert.equal(h.guard('write').block, true);
  assert.deepEqual(await readdir(outside), ['sentinel']);
  const view = state.readView(h.ctx); await assert.rejects(state.writeMirror({ ...view.snapshot, revision: '../../outside' }), /路径标识无效/);
  const h2 = await harness(); await h2.begin(); await assert.rejects(h2.status('../../sentinel'), /当前会话分支/);
  const license = await readFile(join(directory, '..', 'LICENSE')); assert.match(license.toString('utf8'), /Copyright \(c\) 2026/);
});

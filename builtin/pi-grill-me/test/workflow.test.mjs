import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { ExtensionRunner } from '../../../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/runner.js';
import { stream as streamAnthropic } from '../../../node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { convertToLlm } from '../../../node_modules/@earendil-works/pi-coding-agent/dist/core/messages.js';
import { buildSystemPromptSections, diffSystemPromptSections, normalizeBuildSystemPromptOptions } from '../../../node_modules/@earendil-works/pi-coding-agent/dist/core/system-prompt.js';

const directory = dirname(fileURLToPath(import.meta.url));
const sandbox = await mkdtemp(join(directory, '.grill-test-'));
after(async () => { await rm(sandbox, { recursive: true, force: true }); });
const bundle = join(sandbox, 'extension.mjs');
await build({ entryPoints: [join(directory, '..', 'extension.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: bundle, logLevel: 'silent' });
const { default: register } = await import(pathToFileURL(bundle).href);
const stateBundle = join(sandbox, 'state.mjs');
await build({ entryPoints: [join(directory, '..', 'src', 'state.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: stateBundle, logLevel: 'silent' });
const state = await import(pathToFileURL(stateBundle).href);
const flowBundle = join(sandbox, 'flow.mjs');
await build({ entryPoints: [join(directory, '..', 'src', 'flow.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: flowBundle, logLevel: 'silent' });
const { planBatch } = await import(pathToFileURL(flowBundle).href);
const presentationBundle = join(sandbox, 'presentation.mjs');
await build({ entryPoints: [join(directory, '..', 'src', 'presentation.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: presentationBundle, logLevel: 'silent' });
const { finalBody } = await import(pathToFileURL(presentationBundle).href);
const first = (_title, choices) => choices[0];
const contextState = result => {
  const message = result.messages.find(m => m.role === 'custom' && m.customType === 'grill-me/context');
  return message ? JSON.parse(message.content.split('\n当前分支：')[1]) : undefined;
};
const question = (id = 'scope', extra = {}) => ({ question_id: id, question: `选择 ${id}`, options: ['全部', '部分'], recommendation: '全部', ...extra });

async function harness() {
  const cwd = await mkdtemp(join(sandbox, 'workspace-'));
  const h = { branch: [], sessionId: randomUUID(), tools: new Map(), commands: new Map(), hooks: new Map(), selections: [], inputs: [], confirms: [], dialogs: [], messages: [], notices: [], metadata: [], count: 0, idle: 0 };
  h.ctx = {
    cwd, hasUI: true, signal: undefined,
    sessionManager: { getSessionId: () => h.sessionId, getBranch: () => h.branch },
    waitForIdle: async () => { h.idle++; },
    ui: {
      select: async (...args) => {
        h.dialogs.push(['select', ...args]);
        const metadata = args[2]?.grill;
        if (metadata) {
          assert.deepEqual(metadata.actions.map(a => a.option), args[1]);
          assert.equal(new Set(args[1]).size, args[1].length);
          assert.equal(metadata.sessionId, h.latest().id); assert.equal(metadata.revision, h.latest().revision);
        }
        if (metadata?.actions[0]?.option === '确认并继续' && h.latest().checkpoint?.confirmation === 'required' && h.confirms.length) {
          const next = h.confirms.shift(); const result = typeof next === 'function' ? await next(...args) : next;
          return result === true ? args[1][0] : result === false ? args[1].at(-1) : undefined;
        }
        const next = h.selections.shift(); return typeof next === 'function' ? next(...args) : next;
      },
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
  h.project = (messages = []) => h.hook('context', { messages });
  h.sdkProject = messages => ExtensionRunner.prototype.emitContext.call({
    extensions: [{ path: 'grill-me', handlers: new Map([['context', [h.hooks.get('context')]]]) }],
    createContext: () => h.ctx, emitError: error => { throw new Error(error.error); },
  }, messages);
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

test('validated unchanged planning returns original snapshot and empty batches commit nothing', async () => {
  const h = await harness();
  const initial = await h.clarify({ query: '空批次规划', reason: '需要规划', stages: [{ stage_id: 's', title: '阶段' }] });
  const snapshot = h.latest(); const before = structuredClone(h.branch);
  assert.strictEqual(planBatch(snapshot, [], {}), snapshot);
  assert.strictEqual(planBatch(snapshot, [], { stages: [{ stage_id: 's', title: '阶段' }] }), snapshot);
  await h.clarify({ session_id: initial.value.session_id });
  await h.clarify({ session_id: initial.value.session_id, questions: [], stages: [{ stage_id: 's', title: '阶段' }] });
  assert.deepEqual(h.branch, before); assert.deepEqual(h.dialogs, []);
  const invalid = structuredClone(snapshot); invalid.stages[0].questionsComplete = 'invalid';
  assert.throws(() => planBatch(invalid, [], {}), /阶段格式/);
});

test('cancelled identical query restarts only with explicit new query and reason, archived identical query stays frozen', async () => {
  const h = await harness(); const oldId = await h.begin('同一需求');
  h.confirms.push(true); await h.command('grill-cancel'); const cancelled = structuredClone(h.branch);
  h.hook('before_agent_start', { systemPromptOptions: { sections: {} } }); h.project();
  await h.hook('input', { source: 'interactive', text: '普通聊天' });
  await assert.rejects(h.clarify({ session_id: oldId }), /需要进行中的澄清/);
  await assert.rejects(h.clarify({ query: '同一需求' }), /必须提供 reason/);
  await assert.rejects(h.clarify({ session_id: oldId, query: '同一需求', reason: '不应复活旧ID' }), /需要进行中的澄清/);
  assert.deepEqual(h.branch, cancelled);
  h.selections.push(first, first);
  const restarted = await h.clarify({ query: '同一需求', reason: '显式重新澄清', questions: [question()] });
  assert.notEqual(restarted.value.session_id, oldId); assert.equal(restarted.value.status, 'archived');
  const archived = structuredClone(h.branch);
  await assert.rejects(h.clarify({ query: '同一需求', reason: '不能解冻', questions: [question('new')] }), /已冻结/);
  assert.deepEqual(h.branch, archived);
});

test('identical final boundary appears once, different boundary and feedback remain complete without changing hashes', async () => {
  const h = await harness(); await h.begin('唯一需求正文');
  await h.seed([question('scope', { question: '唯一问题正文' })], { questions: [{ id: 'scope', question: '唯一问题正文', options: ['全部', '部分'], recommendation: '全部', prerequisites: [], answer: '唯一答案正文', answeredAt: 1 }],
    feedback: [{ text: '完整反馈正文', screen: 'final-review', createdAt: 1 }] });
  const s = h.latest(); const boundary = state.decisionBoundary(s); const hash = state.decisionHash(s);
  const once = finalBody(s, boundary);
  for (const part of ['唯一需求正文', '唯一问题正文', '唯一答案正文', '完整反馈正文']) assert.equal(once.split(part).length - 1, 1);
  assert.equal(once, boundary + '\n\n待核对反馈：\n完整反馈正文');
  const explicit = boundary + '\n显式不同边界'; const both = finalBody(s, explicit);
  assert.ok(both.includes('完整边界：\n' + explicit)); assert.ok(both.includes('完整反馈正文'));
  assert.equal(state.decisionHash(s), hash); assert.notEqual(state.boundaryHash(explicit), state.boundaryHash(boundary));
});

test('SDK compaction restore keeps tool pairs and system while checkpoint projection excludes approval body', async () => {
  const h = await harness(); await h.begin(); await h.seed();
  h.selections.push(first); await h.clarify({ session_id: h.latest().id, scope_change: '新增边界' });
  const s = h.latest();
  const boundary = '不可投影的完整审批正文'; await state.commit(h.pi, h.ctx, state.readView(h.ctx), { ...s, checkpoint: { screen: 'final-review', boundary, confirmation: 'required' } });
  const messages = [{ role: 'system', content: '系统保留', timestamp: 1 },
    { role: 'compactionSummary', summary: '旧状态 open；完整保留', tokensBefore: 100, timestamp: 1 },
    { role: 'assistant', content: [{ type: 'toolCall', id: 'paired', name: 'read', arguments: {} }], timestamp: 1 },
    { role: 'toolResult', toolCallId: 'paired', toolName: 'read', content: [{ type: 'text', text: '事实' }], isError: false, timestamp: 1 }];
  const original = structuredClone(messages); const projected = await h.sdkProject(messages);
  assert.deepEqual(messages, original); assert.deepEqual(projected.slice(0, -1), original);
  assert.equal(contextState({ messages: projected }).checkpoint.screen, 'final-review');
  assert.doesNotMatch(projected.at(-1).content, /不可投影/);
  await h.command('grill-pause'); assert.equal(contextState({ messages: await h.sdkProject(messages) }).status, 'paused');
  const fork = randomUUID(); h.sessionId = fork; assert.equal(h.guard('write').block, true);
  h.branch = []; assert.deepEqual(await h.sdkProject(messages), original); assert.equal(h.guard('write'), undefined);
});

test('registers only two model-only sequential tools, five commands; ordinary requests remain unblocked', async () => {
  const h = await harness();
  assert.deepEqual([...h.tools.keys()], ['grill_clarify', 'grill_confirm']); assert.equal(h.commands.size, 5);
  for (const t of h.tools.values()) {
    assert.equal(t.exposure, 'model-only'); assert.equal(t.executionMode, 'sequential');
    assert.equal(t.defaultActive, true); assert.equal(t.parameters.additionalProperties, false);
  }
  const event = { prompt: '修正拼写', systemPrompt: 'original', systemPromptOptions: { sections: { existing: '保留' } } };
  assert.equal(h.hook('before_agent_start', event), undefined);
  assert.deepEqual(h.project([]), { messages: [] });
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
  assert.doesNotMatch(event.systemPromptOptions.sections.grill_rules, /调用前先区分操作|题目填写规则|questions_complete 与 requirements_complete/);
  for (const guidance of [clarify.description]) {
    for (const required of ['新建需求', '继续当前流程', '更换为另一项需求', 'reason 虽在参数表中可选，但启动新需求时必填',
      '省略 query 和 reason', '省略旧 session_id', '逐字一致', 'grill_clarify({mode:"status"})',
      '已批准/已归档流程的处理', '直接实施', '先由用户执行 /grill-me', 'scope_change',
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
  const id = await h.begin();
  const current = contextState(h.project());
  assert.equal(current.session_id, id);
  assert.equal(current.query, undefined);
  assert.equal(current.questions, undefined);
});

test('archived clarification error explains whether to continue, edit, expand or start over', async () => {
  const h = await harness(); h.selections.push(first, first);
  const result = await h.clarify({ query: '已批准需求', reason: '范围需要确认', questions: [question()] });
  await assert.rejects(
    h.clarify({ session_id: result.value.session_id, questions: [question('new-question')] }),
    /当前流程已人工确认并归档[\s\S]*直接实施[\s\S]*\/grill-me[\s\S]*scope_change[\s\S]*新的完整 query 和 reason/,
  );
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
  assert.equal(h.branch[0].data.questions.length, 2); assert.equal(h.branch.length, 7);
  assert.deepEqual(h.latest().questions.map(q => q.answer), ['全部', '下周交付']);
  assert.equal(h.latest().approvalKind, 'scope-review'); assert.ok(h.latest().approvedAt);
  assert.equal(h.latest().boundary, state.decisionBoundary(h.latest()));
  assert.equal(h.latest().decisionHash, state.decisionHash(h.latest())); assert.equal(h.guard('write'), undefined);
  assert.equal(h.dialogs.filter(d => d[0] === 'confirm').length, 0);
  const scopeTitle = h.dialogs.at(-1)[1];
  for (const content of ['选择交付范围', '选择 scope', '选择 delivery', '全部', '下周交付']) assert.ok(scopeTitle.includes(content));
  assert.ok(scopeTitle.indexOf('当前需求') < scopeTitle.indexOf('累计问答')); assert.ok(scopeTitle.indexOf('累计问答') < scopeTitle.indexOf('确认方案'));
  assert.deepEqual(await readdir(h.ctx.cwd), []);
  h.reload(); assert.equal((await h.status()).value.status, 'archived');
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

test('question guidance and field descriptions allow recommendations at any position', async () => {
  const h = await harness();
  const event = { systemPromptOptions: { sections: {} } };
  h.hook('before_agent_start', event);
  const clarify = h.tools.get('grill_clarify');
  for (const guidance of [clarify.description]) {
    for (const required of ['必须与 options 中某一项文字完全一致', '可位于任意位置', '保留选项原有顺序',
      '不手写编号', 'recommendation_reason', '不要仅为消除报错而改选第一个选项',
      'options:["在线服务","本地工具"],recommendation:"本地工具"']) assert.ok(guidance.includes(required), required);
    assert.doesNotMatch(guidance, /推荐选项必须是首个选项|推荐项必须置首/);
  }
  const fields = clarify.parameters.properties.questions.items.properties;
  assert.match(fields.options.description, /保留原有顺序/);
  assert.match(fields.recommendation.description, /文字完全一致，可位于任意位置/);
  assert.match(fields.recommendation_reason.description, /单独填写/);
});

test('first, middle and last recommendations preserve order, labels, selected answers and persisted state in legacy and staged flows', async () => {
  const options = ['在线服务', '本地工具', '命令行工具'];
  for (const staged of [false, true]) for (const index of [0, 1, 2]) {
    const h = await harness();
    const recommendation = options[index];
    const labels = options.map((option, i) => (i + 1) + '. ' + option + (i === index ? '（推荐）' : ''));
    h.selections.push((_title, choices, metadata) => {
      assert.deepEqual(choices.slice(0, options.length), labels);
      assert.deepEqual(metadata.grill.actions.filter(a => a.kind === 'answer').map(a => a.option), labels);
      assert.match(metadata.grill.body, /推荐理由：按实际使用方式选择/);
      return choices[index];
    }, first);
    const result = await h.clarify({ query: '交付方式', reason: '需要选择交付形式',
      ...(staged ? { stages: [{ stage_id: 'scope', title: '交付范围', questions_complete: true }], requirements_complete: true } : {}),
      questions: [question('delivery', { ...(staged ? { stage_id: 'scope' } : {}), options, recommendation,
        recommendation_reason: '按实际使用方式选择' })] });
    assert.equal(result.value.status, 'archived');
    const saved = h.latest();
    assert.deepEqual(saved.questions[0].options, options);
    assert.equal(saved.questions[0].recommendation, recommendation);
    assert.equal(saved.questions[0].answer, recommendation);
    assert.equal(state.validateSnapshot(saved).decisionHash, saved.decisionHash);
    assert.deepEqual(await readdir(h.ctx.cwd), []);
    h.reload();
    const before = structuredClone(h.branch);
    const status = await h.status();
    assert.equal(status.value.questions[0].recommendation, recommendation);
    assert.deepEqual(status.value.questions[0].options, options);
    assert.deepEqual(h.branch, before);
  }
});

test('out-of-list and decorated recommendations reject whole legacy and staged batches without writes or dialogs', async () => {
  for (const staged of [false, true]) {
    const h = await harness();
    for (const recommendation of ['不存在', '1. 全部', '全部（推荐）', '全部，因为更全面']) {
      await assert.rejects(h.clarify({ query: '无效推荐', reason: '校验',
        ...(staged ? { stages: [{ stage_id: 'scope', title: '范围' }] } : {}),
        questions: [question('valid', { recommendation: '部分', ...(staged ? { stage_id: 'scope' } : {}) }),
          question('invalid', { recommendation, ...(staged ? { stage_id: 'scope' } : {}) })] }), /recommendation 必须与 options 中某一项文字一致/);
      assert.deepEqual(h.branch, []); assert.deepEqual(h.dialogs, []);
    }
    await h.begin(); await h.seed();
    const corrupted = h.latest(); corrupted.questions[0].recommendation = '不存在';
    assert.throws(() => state.validateSnapshot(corrupted), /问题快照无效/);
  }
});

test('option and batch runtime constraints reject invalid input without writes', async () => {
  const h = await harness(); const id = await h.begin();
  for (const options of [[], ['全部'], ['全部', '全部'], ['全部', ' '], Array.from({ length: 9 }, (_, i) => String(i))]) {
    await assert.rejects(h.clarify({ session_id: id, questions: [question('invalid', { options })] }));
  }
  for (const extra of [{ recommendation: '不存在' }, { prerequisites: ['scope'] }, { prerequisites: ['x', 'x'] }, { prerequisites: 'x' }, { recommendation_reason: '' }]) {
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
  assert.match(h.dialogs.at(-1)[1], /插件[\s\S]*选择 scope[\s\S]*全部[\s\S]*确认方案/);
  assert.match(h.dialogs.at(-1)[3].grill.body, /只交付本地插件，允许新增联网操作。/);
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
  assert.equal(h.latest().checkpoint.questionId, 'a');
  h.selections.push(first, first, first); await h.command('grill-resume');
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
    if (h.latest().status === 'paused') {
      h.confirms.push(true); await h.command('grill-resume');
      await state.commit(h.pi, h.ctx, state.readView(h.ctx), state.reopen(h.latest()));
    }
    const controller = new AbortController();
    if (mode === 'pre-abort') controller.abort();
    else h.confirms.push(() => {
      if (mode.includes('abort')) { controller.abort(); if (mode === 'throw-abort') throw new Error('aborted'); return true; }
      return mode === 'reject' ? false : undefined;
    });
    const result = await h.confirm(id, '边界', controller.signal);
    assert.equal(result.terminate, true); assert.equal(h.latest().status, 'paused'); assert.equal(h.latest().approvedAt, undefined);
    assert.equal(h.guard('write').block, true);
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
  assert.equal((await h.clarify({ session_id: id, questions: [question('a', { answer: '伪造' })] })).value.status, 'paused');
  assert.equal((await h.clarify({ session_id: id, questions: [question('a'), question('a')] })).value.status, 'paused');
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
  h.confirms.push(true); await h.command('grill-resume'); await h.confirm(id, '增加发布范围'); assert.equal(h.latest().status, 'archived');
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
  const refused = await h.clarify({ query: '选择交付范围', reason: '继续' }); assert.equal(refused.terminate, undefined); assert.deepEqual(h.branch, before);
  await h.command('grill-me'); assert.equal(h.latest().status, 'open');
  h.selections.push(first, first); const done = await h.clarify({ query: '选择交付范围', reason: '继续' }); assert.equal(done.value.session_id, id); assert.equal(h.latest().status, 'archived');
  const h2 = await harness(); h2.branch.push({ id: 'user', type: 'message', message: { role: 'user', content: [{ type: 'text', text: '最近需求' }] } });
  await h2.command('grill-me'); assert.equal(h2.latest().query, '最近需求'); assert.equal(h2.latest().approvedAt, undefined);
  const h3 = await harness(); h3.inputs.push('输入需求'); await h3.command('grill-me'); assert.equal(h3.latest().query, '输入需求');
  const h4 = await harness(); await h4.command('grill-me', 'resume'); assert.equal(h4.latest().query, 'resume');
});

test('branch-authoritative reload and older branch restore work without mirrors; fork owner and workspace isolation', async () => {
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
  h.selections.push(first, async (_t, choices) => { await h.command('grill-pause'); return choices[0]; });
  await assert.rejects(h.command('grill-resume'), /版本变化/); assert.equal(h.latest().approvedAt, undefined);
  h.selections.push((_t, choices) => choices[1]); await h.command('grill-resume');
  h.confirms.push(async () => { await h.command('grill-pause'); return true; });
  await assert.rejects(h.confirm(id), /版本变化/); assert.equal(h.latest().approvedAt, undefined); assert.equal(h.latest().status, 'paused');
  h.confirms.push(() => { h.branch = []; return true; });
  await assert.rejects(h.command('grill-resume'), /版本变化/); assert.equal(h.latest(), undefined);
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
  assert.deepEqual(await readdir(h.ctx.cwd), []);
});

test('idle turns append no messages; projection is stable, minimal and branch-local without persistence', async () => {
  const h = await harness();
  const event = { systemPromptOptions: { sections: { existing: '保留', grill_state: '旧版状态' } } };
  for (let i = 0; i < 4; i++) {
    assert.equal(h.hook('before_agent_start', event), undefined); assert.deepEqual(h.project(), { messages: [] });
  }
  assert.deepEqual(h.branch, []); assert.deepEqual(h.messages, []);
  const sections = structuredClone(event.systemPromptOptions.sections);
  const id = await h.begin('绝不投影的需求正文'); await h.seed([question('scope', { question: '绝不投影的问题正文' })]);
  const open = structuredClone(h.branch);
  const old = { role: 'custom', customType: 'grill-me/context', content: '旧状态', display: false, timestamp: 1 };
  const untouched = [
    { role: 'system', content: '原有系统', timestamp: 0 },
    { role: 'user', customType: 'grill-me/context', content: '真实用户', timestamp: 1 },
    { role: 'assistant', content: [{ type: 'toolCall', id: 'pair', name: 'read', arguments: {} }], timestamp: 1 },
    { role: 'toolResult', toolCallId: 'pair', toolName: 'read', content: [{ type: 'text', text: '事实' }], isError: false, timestamp: 1 },
    { role: 'custom', customType: 'other-extension', content: '保留', display: false, timestamp: 1 },
    { role: 'compactionSummary', summary: '旧摘要含 grill-me/context 和旧状态 paused；不得改写', tokensBefore: 12, timestamp: 1 },
  ];
  const source = [old, ...untouched, old]; const before = structuredClone(source);
  const request = h.project(source); const projected = request.messages.at(-1);
  assert.deepEqual(request.messages.slice(0, -1), untouched); assert.deepEqual(source, before); assert.deepEqual(h.branch, open);
  assert.deepEqual(h.project(source), request); assert.deepEqual(h.project(request.messages), request);
  assert.equal(request.messages.filter(m => m.role === 'custom' && m.customType === 'grill-me/context').length, 1);
  assert.equal(projected.timestamp, h.latest().updatedAt); assert.match(projected.content, /当前分支状态优先于压缩摘要/);
  assert.doesNotMatch(projected.content, /绝不投影/);
  assert.deepEqual(contextState(request), { session_id: id, revision: h.latest().revision, status: 'open', confirmation: 'scope-review', frontier: ['scope'] });
  await h.command('grill-pause'); assert.equal(contextState(h.project(source)).status, 'paused');
  h.branch = structuredClone(open); assert.equal(contextState(h.project(source)).status, 'open');
  h.confirms.push(true); await h.command('grill-cancel'); assert.equal(contextState(h.project()).status, 'cancelled');
  h.branch = structuredClone(open); h.selections.push(first, first); await h.clarify({ session_id: id });
  assert.equal(contextState(h.project()).status, 'archived');
  h.branch = []; assert.deepEqual(h.project(source).messages, untouched);
  h.hook('before_agent_start', event); assert.deepEqual(event.systemPromptOptions.sections, sections);
});

test('SDK clone and Anthropic offline payload preserve system, tools and historical prefix across pure projections', async () => {
  const h = await harness(); const history = []; let previousPrefix, previousSystem, previousTools, networkCalls = 0;
  const model = { id: 'grill-cache-fixture', provider: 'offline-fixture', api: 'anthropic-messages',
    baseUrl: 'https://unused.invalid', reasoning: false, input: ['text'], contextWindow: 200000, maxTokens: 16,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const tools = [...h.tools.values()].map(({ name, description, parameters }) => ({ name, description, parameters }));
  const withoutBreakpoints = value => JSON.parse(JSON.stringify(value, (key, item) => key === 'cache_control' ? undefined : item));
  const capture = async expectedStatus => {
    const event = { systemPromptOptions: normalizeBuildSystemPromptOptions({ cwd: h.ctx.cwd, selectedTools: [] }) };
    assert.equal(h.hook('before_agent_start', event), undefined);
    const sections = buildSystemPromptSections(event.systemPromptOptions);
    if (history.length) assert.equal(diffSystemPromptSections(history[0].sections, sections), undefined);
    else history.push({ role: 'system', content: '', sections, toolsAdded: tools, timestamp: 0 });
    history.push({ role: 'user', content: '下一步', timestamp: 0 },
      { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
        content: [{ type: 'text', text: '收到' }], stopReason: 'stop', timestamp: 0,
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: model.cost } });
    const before = structuredClone(history); const branchBefore = structuredClone(h.branch);
    const projected = await h.sdkProject(history);
    assert.equal(contextState({ messages: projected })?.status, expectedStatus);
    assert.deepEqual(history, before); assert.deepEqual(h.branch, branchBefore); assert.equal(projected[0].role, 'system');
    assert.deepEqual(await h.sdkProject(history), projected);
    let payload;
    const response = await streamAnthropic(model, { messages: convertToLlm(projected) }, {
      apiKey: 'offline-fixture', maxRetries: 0, cacheRetention: 'short',
      onPayload(value) { payload = structuredClone(value); throw new Error('OFFLINE_CAPTURE_DONE'); },
      fetch() { networkCalls++; throw new Error('NETWORK_FORBIDDEN'); },
    }).result();
    assert.ok(payload, response.errorMessage); assert.equal(response.stopReason, 'error'); assert.match(response.errorMessage, /OFFLINE_CAPTURE_DONE/);
    assert.doesNotMatch(JSON.stringify(payload.system), /<grill_state>/);
    assert.equal(payload.messages.filter(m => JSON.stringify(m.content).includes('当前分支：')).length, expectedStatus ? 1 : 0);
    if (previousSystem) {
      assert.deepEqual(payload.system, previousSystem); assert.deepEqual(payload.tools, previousTools);
      assert.deepEqual(withoutBreakpoints(payload.messages.slice(0, previousPrefix.length)), previousPrefix);
    }
    previousSystem = payload.system; previousTools = payload.tools;
    previousPrefix = withoutBreakpoints(expectedStatus ? payload.messages.slice(0, -1) : payload.messages);
  };
  await capture(undefined); await capture(undefined);
  const id = await h.begin(); await h.seed(); const unanswered = structuredClone(h.branch); await capture('open'); await capture('open');
  await h.seed([], { questions: [{ ...h.latest().questions[0], answer: '全部', answeredAt: 1 }] }); await capture('open');
  await h.command('grill-pause'); await capture('paused'); assert.equal(h.guard('write').block, true);
  h.branch = structuredClone(unanswered); await capture('open');
  history.push({ role: 'compactionSummary', summary: '旧状态 paused，当前分支以请求投影为准', tokensBefore: 20, timestamp: 0 }); await capture('open');
  h.selections.push(first, first); await h.clarify({ session_id: id }); await capture('archived'); assert.equal(h.guard('write'), undefined);
  h.branch = structuredClone(unanswered); h.confirms.push(true); await h.command('grill-cancel'); await capture('cancelled');
  h.branch = []; await capture(undefined); assert.equal(networkCalls, 0);
});

test('corrupt state fails closed and existing legacy mirror symlink is never touched', async () => {
  const corrupt = await harness(); await corrupt.begin(); corrupt.branch.at(-1).data.status = 'forged';
  assert.throws(() => corrupt.guard('write'), /格式无效/); assert.throws(() => corrupt.hook('session_start'), /格式无效/);
  const h = await harness(); const outside = await mkdtemp(join(sandbox, 'outside-')); await writeFile(join(outside, 'sentinel'), 'keep');
  await symlink(outside, join(h.ctx.cwd, '.grill-me'), process.platform === 'win32' ? 'junction' : 'dir');
  await h.begin(); assert.equal(h.latest().status, 'open'); assert.equal(h.guard('write').block, true);
  h.reload(); assert.equal((await h.status()).value.status, 'open');
  assert.deepEqual(await readdir(outside), ['sentinel']);
  assert.equal(await readFile(join(outside, 'sentinel'), 'utf8'), 'keep');
  assert.deepEqual(await readdir(h.ctx.cwd), ['.grill-me']);
  const h2 = await harness(); await h2.begin(); await assert.rejects(h2.status('../../sentinel'), /当前会话分支/);
  const license = await readFile(join(directory, '..', 'LICENSE')); assert.match(license.toString('utf8'), /Copyright \(c\) 2026/);
});

const stage = (id, complete = true) => ({ stage_id: id, title: `阶段 ${id}`, questions_complete: complete });
const staged = (id, stageId, extra = {}) => question(id, { stage_id: stageId, ...extra });
const action = (kind, targetId) => (_title, options, opts) => {
  const selected = opts.grill.actions.find(a => a.kind === kind && (targetId === undefined || a.targetId === targetId));
  assert.ok(selected, `missing action ${kind} ${targetId}`); assert.ok(options.includes(selected.option)); return selected.option;
};

test('dynamic stages never finalize unclosed planning, persist review and only ask next stage after human next', async () => {
  const h = await harness(); h.selections.push(first);
  const started = await h.clarify({ query: '动态需求', reason: '分阶段决策', stages: [stage('a', false)], questions: [staged('a1', 'a')] });
  const id = started.value.session_id;
  assert.equal(started.value.flow_state, 'needs_planning'); assert.equal(h.latest().status, 'open'); assert.equal(h.dialogs.length, 1);
  assert.equal(h.guard('write').block, true);
  h.selections.push(action('next'), (_t, _o, opts) => {
    assert.equal(h.latest().stages[0].reviewed, true); assert.equal(opts.grill.questionId, 'b1'); return opts.grill.actions[0].option;
  }, action('confirm'));
  const done = await h.clarify({ session_id: id, stages: [stage('a'), stage('b')], questions: [staged('b1', 'b')], requirements_complete: true });
  assert.equal(done.value.status, 'archived');
  assert.equal(h.dialogs.filter(d => d[3]?.grill?.screen === 'stage-review').length, 1);
  assert.equal(h.dialogs.at(-1)[3].grill.screen, 'final-review');
});

test('stage_complete hands control to planning without repeating reviewed stage or granting authorization', async () => {
  const h = await harness(); h.selections.push(first, action('next'));
  const initial = await h.clarify({ query: '逐步需求', reason: '待规划', stages: [stage('a')], questions: [staged('a1', 'a')] });
  const id = initial.value.session_id;
  assert.equal(initial.value.flow_state, 'stage_complete'); assert.equal(h.latest().stages[0].reviewed, true);
  const n = h.dialogs.length;
  assert.equal((await h.clarify({ session_id: id })).value.flow_state, 'needs_planning'); assert.equal(h.dialogs.length, n);
  h.selections.push(action('confirm')); await h.clarify({ session_id: id, requirements_complete: true });
  assert.equal(h.latest().status, 'archived'); assert.equal(h.latest().flowVersion, 2);
});

test('conditional branches evaluate true, false and custom as active, inactive and pending, with AND and inactive propagation', async () => {
  for (const mode of ['true', 'false', 'custom']) {
    const h = await harness();
    h.selections.push(mode === 'custom' ? action('custom') : (_t, options) => options[mode === 'true' ? 0 : 1]);
    if (mode === 'custom') h.inputs.push('另行决定');
    if (mode === 'true') h.selections.push(first, first);
    if (mode !== 'custom') h.selections.push(action('confirm'));
    const result = await h.clarify({ query: `条件 ${mode}`, reason: '分支决策', stages: [stage('a')], requirements_complete: true,
      questions: [staged('root', 'a'), staged('child', 'a', { when: [{ question_id: 'root', op: 'eq', values: ['全部'] }] }),
        staged('leaf', 'a', { when: [{ question_id: 'child', op: 'oneOf', values: ['全部', '全部'] }] })] });
    const states = state.branchStates(h.latest());
    assert.equal(states.child, mode === 'true' ? 'active' : mode === 'false' ? 'inactive' : 'pending');
    assert.equal(states.leaf, states.child);
    assert.equal(h.latest().questions[0].answerKind, mode === 'custom' ? 'custom' : 'option');
    if (mode === 'custom') { assert.equal(result.value.flow_state, 'needs_planning'); assert.equal(h.latest().approvedAt, undefined); assert.equal(h.guard('write').block, true); }
    else {
      assert.equal(h.latest().status, 'archived');
      if (mode === 'false') assert.match(h.dialogs.at(-1)[3].grill.body, /inactive/);
    }
  }
  const h = await harness(); h.selections.push(first, (_t, opts) => opts[1], action('confirm'));
  await h.clarify({ query: 'AND', reason: '两个条件', stages: [stage('s')], requirements_complete: true,
    questions: [staged('a', 's'), staged('b', 's'), staged('c', 's', { when: [
      { question_id: 'a', op: 'eq', values: ['全部'] }, { question_id: 'b', op: 'eq', values: ['全部'] }] })] });
  assert.equal(state.branchStates(h.latest()).c, 'inactive');
});

test('whole dynamic batches reject future-stage references, cycles and malformed conditions atomically', async () => {
  const h = await harness(); const id = await h.begin(); const before = structuredClone(h.branch);
  const cases = [
    [staged('a1', 'a', { prerequisites: ['b1'] }), staged('b1', 'b')],
    [staged('a1', 'a', { prerequisites: ['a2'] }), staged('a2', 'a', { prerequisites: ['a1'] })],
    [staged('a1', 'a'), staged('a2', 'a', { when: [{ question_id: 'a1', op: 'eq', values: ['不存在'] }] })],
    [staged('a1', 'a'), staged('a2', 'a', { when: [{ question_id: 'a1', op: 'eq', values: ['全部', '部分'] }] })],
    [staged('a1', 'a'), staged('a2', 'a', { when: [{ question_id: 'a1', op: 'eq', values: ['全部', '全部'] }] })],
    [staged('a1', 'a'), staged('a2', 'a', { when: [{ question_id: 'a1', op: 'oneOf', values: [] }] })],
    [question('unassigned')],
  ];
  for (const questions of cases) { await assert.rejects(h.clarify({ session_id: id, stages: [stage('a'), stage('b')], questions, requirements_complete: true })); assert.deepEqual(h.branch, before); }
  await assert.rejects(h.clarify({ session_id: id, stages: Array.from({ length: 33 }, (_, i) => stage(String(i))) }));
  // Later declarations in the same stage are valid; ordering is resolved by the graph, not by array position.
  h.selections.push(first, first, action('confirm'));
  await h.clarify({ session_id: id, stages: [stage('a')], requirements_complete: true,
    questions: [staged('child', 'a', { prerequisites: ['root'] }), staged('root', 'a')] });
  assert.equal(h.latest().status, 'archived');
});

test('question back and stage item edits invalidate transitive answers and review while preserving independent answers', async () => {
  const h = await harness();
  h.selections.push(first, first, first, action('edit', 'leaf'), (_t, options) => options[1], action('next'), first, action('confirm'));
  await h.clarify({ query: '阶段编辑', reason: '依赖修改', stages: [stage('a'), stage('b')], requirements_complete: true,
    questions: [staged('root', 'a'), staged('independent', 'a'), staged('leaf', 'a', { prerequisites: ['root'] }), staged('future', 'b')] });
  assert.equal(h.latest().questions.find(q => q.id === 'independent').answer, '全部');
  assert.equal(h.latest().questions.find(q => q.id === 'leaf').answer, '部分');
  // An edit conservatively requires complete boundary confirmation instead of reusing scope approval.
  assert.equal(h.latest().status, 'open'); assert.equal(h.latest().confirmation, 'required');
  h.selections.push(action('confirm')); await h.confirm(h.latest().id, '完整修改边界'); assert.equal(h.latest().status, 'archived');
  const reopened = state.reopen(h.latest());
  const edited = state.editAnswer(reopened, 'root');
  for (const id of ['root', 'leaf']) {
    const q = edited.questions.find(q => q.id === id); assert.equal(q.answer, undefined); assert.equal(q.answerKind, undefined); assert.equal(q.answeredAt, undefined);
  }
  assert.equal(edited.questions.find(q => q.id === 'independent').answer, '全部');
  assert.equal(edited.questions.find(q => q.id === 'future').answer, '全部');
  assert.equal(edited.stages[0].reviewed, false);
  for (const key of ['approvedAt', 'boundary', 'boundaryHash', 'approvalKind', 'decisionHash']) assert.equal(edited[key], undefined);
  const back = await harness();
  back.selections.push(first, action('edit', 'a'), first, first);
  const result = await back.clarify({ query: '返回', reason: '人工返改', questions: [question('a'), question('b')] });
  assert.equal(result.value.status, 'open'); assert.equal(back.latest().questions[0].answer, '全部');
  assert.equal(back.dialogs.filter(d => d[3]?.grill?.questionId === 'a').length, 2);
});

test('final scope and complete-boundary review allow item edits; old approval is cleared before any replacement answer', async () => {
  const h = await harness(); h.selections.push(first, action('edit', 'a'), (_t, options) => {
    assert.equal(h.latest().approvedAt, undefined); assert.equal(h.latest().questions[0].answer, undefined); return options[0];
  });
  const result = await h.clarify({ query: '终审返改', reason: '选择', questions: [question('a')] });
  assert.equal(result.value.status, 'open');
  h.selections.push(action('edit', 'a'), first, action('confirm'));
  await h.confirm(h.latest().id, '完整且不截断的边界');
  assert.equal(h.latest().status, 'archived');
  const finals = h.dialogs.filter(d => d[3]?.grill?.screen === 'final-review');
  for (const d of finals) { assert.match(d[3].grill.body, /当前需求：[\s\S]*累计问答：/); assert.equal(d[3].grill.body.split('累计问答：').length - 1, 1); }
  assert.ok(finals.slice(-2).every(d => d[3].grill.body.includes('完整且不截断的边界')));
});

test('legacy hash and boundary stay byte-compatible; legacy load is read only and v2 hash binds planning and sources', async () => {
  const h = await harness(); h.selections.push(first, first);
  await h.clarify({ query: '旧需求', reason: '歧义', questions: [question()] });
  const old = h.latest(); delete old.questions[0].answerKind;
  const expected = state.boundaryHash(JSON.stringify([old.query, old.questions.map(q => [q.id, q.question, q.options, q.recommendation, q.recommendationReason ?? null, q.prerequisites, q.answer ?? null])]));
  assert.equal(state.decisionHash(old), expected); assert.equal(state.validateSnapshot(old).approvedAt, old.approvedAt);
  h.branch.at(-1).data = old; const before = structuredClone(h.branch); await h.status(); assert.deepEqual(h.branch, before);
  const v2 = { ...state.reopen(old), flowVersion: 2, stages: [{ id: 's', title: '阶段', questionsComplete: true, reviewed: true }], requirementsComplete: true,
    questions: old.questions.map(q => ({ ...q, stageId: 's' })), scopeChanges: ['增加本地范围'] };
  const hash = state.decisionHash(v2);
  for (const change of [s => { s.questions[0].answerKind = 'option'; }, s => { s.stages[0].reviewed = false; }, s => { s.requirementsComplete = false; }, s => { s.scopeChanges.push('其他'); },
    s => { s.stages[0].title = '另一阶段'; }]) { const next = structuredClone(v2); change(next); assert.notEqual(state.decisionHash(next), hash); }
  const pending = structuredClone(v2); pending.questions.push({ ...pending.questions[0], id: 'child', answer: undefined, answeredAt: undefined,
    prerequisites: ['scope'], when: [{ questionId: 'scope', op: 'eq', values: ['全部'] }] });
  assert.equal(state.branchStates(pending).child, 'pending');
});

test('scope text persists cumulatively and final body includes complete query, answers, scope and boundary without truncation', async () => {
  const h = await harness(); const id = await h.begin('需'.repeat(8000)); h.selections.push(action('custom')); h.inputs.push('答'.repeat(4000));
  await h.clarify({ session_id: id, questions: [question()], scope_change: '第一次完整原文' });
  await h.clarify({ session_id: id, scope_change: '第二次完整原文' });
  assert.deepEqual(h.latest().scopeChanges, ['第一次完整原文', '第二次完整原文']);
  h.selections.push(action('confirm')); await h.confirm(id, '边'.repeat(12000));
  const body = h.dialogs.at(-1)[3].grill.body;
  for (const full of ['需'.repeat(8000), '答'.repeat(4000), '第一次完整原文', '第二次完整原文', '边'.repeat(12000)]) assert.ok(body.includes(full));
  assert.equal(h.latest().status, 'archived'); h.reload(); assert.deepEqual((await h.status()).value.scope_changes, ['第一次完整原文', '第二次完整原文']);
});

test('forged select strings or approval objects are rejected and bare archived grill-me restores the execution gate before review', async () => {
  for (const value of ['not an option', '{"approved":true}', { approved: true }]) {
    const h = await harness(); h.selections.push(value);
    await assert.rejects(h.clarify({ query: '不可伪造', reason: '选项', questions: [question()] }), /未知选项/);
    assert.equal(h.latest().questions[0].answer, undefined); assert.equal(h.latest().approvedAt, undefined); assert.equal(h.guard('write').block, true);
  }
  const h = await harness(); h.selections.push(first, first); await h.clarify({ query: '复查', reason: '范围', questions: [question()] });
  const old = h.latest(); await h.command('grill-me');
  assert.equal(h.latest().id, old.id); assert.equal(h.latest().status, 'open'); assert.equal(h.latest().approvedAt, undefined);
  assert.equal(h.latest().boundary, undefined); assert.equal(h.guard('write').block, true); assert.ok(!h.messages.at(-1).includes(old.id));
  const before = h.dialogs.length; const result = await h.clarify({ session_id: old.id });
  assert.equal(result.value.status, 'open'); assert.equal(h.dialogs.length, before); assert.equal(h.latest().confirmation, 'required');
});

test('skipping a staged question conservatively pauses even when its stage is not yet closed', async () => {
  const h = await harness(); h.selections.push(action('skip'));
  const result = await h.clarify({ query: '跳过阶段题', reason: '决策', stages: [stage('s', false)], questions: [staged('q', 's')] });
  assert.equal(result.terminate, true); assert.equal(h.latest().status, 'paused'); assert.equal(h.latest().approvedAt, undefined);
  assert.equal(h.guard('write').block, true); const count = h.dialogs.length;
  await h.clarify({ session_id: h.latest().id }); assert.equal(h.dialogs.length, count);
});

test('prototype-named question IDs remain answerable through the real clarify flow', async () => {
  for (const id of ['constructor', '__proto__', 'toString']) {
    const h = await harness(); h.selections.push(first, action('confirm'));
    const result = await h.clarify({ query: `原型名称 ${id}`, reason: '合法ID', questions: [question(id)] });
    assert.equal(result.value.status, 'archived', id);
    assert.equal(h.latest().questions[0].answer, '全部', id);
    assert.equal(state.branchStates(h.latest())[id], 'active', id);
    assert.equal(h.dialogs[0][3].grill.questionId, id);
    assert.equal(h.guard('write'), undefined);
  }
});

test('human back cursor revisits its exact target without retrying other skipped questions', async () => {
  const h = await harness();
  h.selections.push(action('skip'), first, action('edit', 'b'), first, first);
  const result = await h.clarify({ query: '返回保留跳过', reason: '独立问题', questions: [question('a'), question('b'), question('c')] });
  assert.deepEqual(h.dialogs.filter(d => d[3]?.grill?.screen === 'question').map(d => d[3].grill.questionId), ['a', 'b', 'c', 'b', 'c']);
  assert.deepEqual(h.latest().questions.map(q => q.answer), [undefined, '全部', '全部']);
  assert.equal(result.terminate, true); assert.equal(h.latest().status, 'paused'); assert.equal(h.guard('write').block, true);
});

test('successive final review edits immediately show the selected question across stages, never an unrelated review', async () => {
  const h = await harness(); h.selections.push(first, action('next'), first);
  const initial = await h.clarify({ query: '跨阶段逐项修改', reason: '阶段决策', stages: [stage('A'), stage('B')],
    requirements_complete: true, scope_change: '完整边界必须确认', questions: [staged('a', 'A'), staged('b', 'B')] });
  assert.equal(initial.value.status, 'open'); assert.equal(state.readyForFinal(h.latest()), true);
  const start = h.dialogs.length;
  h.selections.push(action('edit', 'a'), first, action('edit', 'b'), first, action('confirm'));
  const done = await h.confirm(initial.value.session_id, '保留独立答案并确认完整边界');
  assert.equal(done.value.status, 'archived');
  assert.deepEqual(h.dialogs.slice(start).map(d => [d[3].grill.screen, d[3].grill.questionId]), [
    ['final-review', undefined], ['question', 'a'], ['final-review', undefined], ['question', 'b'], ['final-review', undefined],
  ]);
  assert.deepEqual(h.latest().questions.map(q => q.answer), ['全部', '全部']);
});

test('ordinary model question_id cannot cross the current stage even when the question has no dependencies', async () => {
  const h = await harness(); h.selections.push(first);
  const initial = await h.clarify({ query: '阶段门禁', reason: '尚未闭合', stages: [stage('A', false), stage('B')],
    questions: [staged('a', 'A'), staged('b', 'B')] });
  assert.equal(initial.value.flow_state, 'needs_planning'); const before = structuredClone(h.branch); const count = h.dialogs.length;
  await assert.rejects(h.clarify({ session_id: initial.value.session_id, question_id: 'b' }), /前置问题未答/);
  assert.deepEqual(h.branch, before); assert.equal(h.dialogs.length, count); assert.equal(h.guard('write').block, true);
});

test('commit rejects same-revision branch-tail changes during status publication without disk writes', async () => {
  const h = await harness(); const append = h.pi.appendEntry;
  let appendedToken; let appendedRevision;
  h.pi.appendEntry = (...args) => {
    append(...args);
    const appended = state.readView(h.ctx); appendedToken = appended.token; appendedRevision = appended.snapshot.revision;
    h.ctx.ui.setStatus = () => { h.branch.push({ id: 'simulated-other-branch-tail', type: 'message', message: { role: 'user', content: 'branch tail' } }); };
  };
  await assert.rejects(h.begin('确定性分支变化模拟'), /保存期间会话或分支变化/);
  const after = state.readView(h.ctx);
  assert.equal(after.snapshot.revision, appendedRevision); assert.notEqual(after.token, appendedToken);
  assert.equal(after.snapshot.status, 'open'); assert.equal(h.guard('write').block, true); assert.deepEqual(h.messages, []);
  assert.deepEqual(await readdir(h.ctx.cwd), []);
});

test('new questions revoke completion and stage review; unchanged batches preserve completion and declared order', async () => {
  const h = await harness(); h.selections.push(first, action('next'));
  const initial = await h.clarify({ query: '增题', reason: '动态规划', stages: [stage('a')], questions: [staged('a1', 'a')] });
  const id = initial.value.session_id;
  await h.clarify({ session_id: id, stages: [stage('b', false)], requirements_complete: true });
  assert.equal(h.latest().requirementsComplete, true);
  await h.clarify({ session_id: id }); assert.equal(h.latest().requirementsComplete, true);
  h.selections.push(first, action('next'));
  await h.clarify({ session_id: id, questions: [staged('a2', 'a')] });
  assert.equal(h.latest().requirementsComplete, false); assert.equal(h.latest().stages[0].reviewed, true);
  assert.equal(h.dialogs.filter(d => d[3]?.grill?.screen === 'stage-review').length, 2);
  assert.deepEqual(h.latest().stages.map(s => s.id), ['a', 'b']);
  assert.equal(h.latest().approvedAt, undefined); assert.equal(h.guard('write').block, true);
});

const inline = (intent, fields = {}) => (_title, _choices, { grill }) => 'pi-grill-response:' + JSON.stringify({
  version: 1, sessionId: grill.sessionId, revision: grill.revision, screen: grill.screen,
  ...(grill.questionId ? { questionId: grill.questionId } : {}), intent, ...fields,
});

test('paused discussions and read-only queries cannot advance or terminate discussion', async () => {
  const h = await harness(); const id = await h.begin(); await h.seed(); await h.command('grill-pause');
  const before = h.latest(); const dialogs = h.dialogs.length;
  for (const text of ['讨论其它方案', '继续', '请继续解释']) assert.deepEqual(await h.hook('input', { source: 'rpc', text }), { action: 'continue' });
  assert.equal(h.guard('read'), undefined); assert.equal(h.guard('bash').block, true); assert.equal(h.guard('bash').terminate, undefined);
  assert.equal((await h.clarify({ session_id: id, questions: [question('extra')] })).terminate, undefined);
  assert.equal((await h.confirm(id)).terminate, undefined);
  assert.deepEqual(h.latest(), before); assert.equal(h.dialogs.length, dialogs);
});

test('checkpoint restores exact question and rejects stale or duplicate resume', async () => {
  const h = await harness(); h.selections.push(first, inline('pause'));
  await h.clarify({ query: '保留位置', reason: '选择', questions: [question('a'), question('b')] });
  const paused = h.latest(); assert.equal(paused.checkpoint.questionId, 'b'); const dialogs = h.dialogs.length;
  await h.command('grill-resume', paused.id + ' ' + randomUUID()); await h.command('grill-resume', paused.id);
  assert.equal(h.dialogs.length, dialogs); assert.equal(h.latest().status, 'paused');
  h.selections.push((_title, choices, { grill }) => { assert.equal(grill.questionId, 'b'); return choices[0]; }, first);
  await h.command('grill-resume', paused.id + ' ' + paused.revision);
  assert.equal(h.latest().status, 'archived'); assert.deepEqual(h.latest().questions.map(q => q.answer), ['全部', '全部']);
  const terminal = h.latest(); await h.command('grill-resume', paused.id + ' ' + paused.revision); await h.command('grill-resume');
  assert.deepEqual(h.latest(), terminal); assert.ok(h.messages.every(m => !m.includes(paused.id)));
});

test('checkpoint directly restores stage review and exact full final boundary', async () => {
  const h = await harness(); h.selections.push(first, inline('pause'));
  await h.clarify({ query: '阶段恢复', reason: '分阶段', stages: [stage('a'), stage('b')], requirements_complete: true,
    questions: [staged('a1', 'a'), staged('b1', 'b')] });
  assert.equal(h.latest().checkpoint.screen, 'stage-review');
  h.selections.push((_t, choices, { grill }) => { assert.equal(grill.screen, 'stage-review'); return choices[0]; }, first, first);
  await h.command('grill-resume'); assert.equal(h.latest().status, 'archived');
  await h.clarify({ session_id: h.latest().id, scope_change: '增加交付' });
  h.confirms.push(false); await h.confirm(h.latest().id, '完整边界：只交付本地工具');
  const paused = h.latest(); assert.equal(paused.checkpoint.screen, 'final-review');
  h.confirms.push((_title, _choices, { grill }) => { assert.equal(grill.heading, '确认方案'); assert.match(grill.body, /完整边界：只交付本地工具/); return true; });
  await h.command('grill-resume', paused.id + ' ' + paused.revision);
  assert.equal(h.latest().boundary, '完整边界：只交付本地工具'); assert.equal(h.latest().status, 'archived');
});

test('only explicit independent genuine input resumes, not injected messages or generic continue', async () => {
  for (const phrase of ['继续刚才的任务', '继续任务', '恢复任务', '继续刚才的需求']) {
    const h = await harness(); await h.begin(); await h.command('grill-pause'); const before = h.latest();
    for (const source of ['extension', 'assistant', 'toolResult', undefined]) assert.deepEqual(await h.hook('input', { source, text: phrase }), { action: 'continue' });
    for (const text of ['继续', '如果说继续任务会怎样', '解释后继续任务', '继续任务并实施']) assert.deepEqual(await h.hook('input', { source: 'interactive', text }), { action: 'continue' });
    assert.deepEqual(h.latest(), before);
    assert.deepEqual(await h.hook('input', { source: 'rpc', text: phrase }), { action: 'handled' });
    assert.equal(h.latest().status, 'open'); assert.equal(h.latest().approvedAt, undefined);
  }
});

test('inline text and option supplements preserve provenance and enforce combined length', async () => {
  for (const [fields, answer, kind] of [[{ text: '另行决定' }, '另行决定', 'custom'],
    [{ option: '1. 全部（推荐）' }, '全部', 'option'], [{ option: '1. 全部（推荐）', text: '但不发布' }, '全部\n但不发布', 'custom']]) {
    const h = await harness(); h.selections.push(inline('answer', fields), first);
    await h.clarify({ query: '行内输入', reason: '决策', questions: [question()] });
    assert.equal(h.latest().questions[0].answer, answer); assert.equal(h.latest().questions[0].answerKind, kind);
    assert.equal(h.dialogs.some(d => d[0] === 'input'), false);
  }
  const h = await harness(); h.selections.push(inline('answer', { option: '1. 全部（推荐）', text: '字'.repeat(4000) }));
  await assert.rejects(h.clarify({ query: '长度检查', reason: '决策', questions: [question()] }), /4000/);
  assert.equal(h.latest().questions[0].answer, undefined);
});

test('review feedback is durable and revokes old approval without overwriting unrelated answers', async () => {
  const h = await harness(); h.selections.push(first, first, first);
  await h.clarify({ query: '反馈任务', reason: '范围', questions: [question('a'), question('b')] });
  const archived = h.latest(); h.selections.push(inline('feedback', { text: '核实导出，仅修改交付格式' }));
  const result = await h.confirm(archived.id, '新边界');
  assert.equal(result.value.status, 'open'); assert.match(result.value.instruction, /先核对反馈及事实/);
  assert.equal(h.latest().approvedAt, undefined); assert.equal(h.latest().decisionHash, undefined);
  assert.deepEqual(h.latest().questions, archived.questions); assert.equal(h.latest().feedback[0].text, '核实导出，仅修改交付格式');
  h.reload(); assert.equal((await h.status()).value.feedback.length, 1);
  h.confirms.push(true); await h.confirm(archived.id, '核实后的交付格式'); assert.equal(h.latest().status, 'archived');
});

test('inline end cancels, close pauses and status updates follow lifecycle with stale cancel rejected', async () => {
  const h = await harness(); const statuses = []; h.ctx.ui.setStatus = (key, value) => statuses.push([key, value && JSON.parse(value)]);
  h.selections.push(inline('pause')); await h.clarify({ query: '结束暂停', reason: '选择', questions: [question()] });
  const paused = h.latest(); assert.equal(statuses.at(-1)[1].status, 'paused');
  h.hook('session_start'); assert.equal(statuses.at(-1)[1].revision, paused.revision);
  await h.command('grill-cancel', paused.id + ' ' + randomUUID()); assert.equal(h.latest().status, 'paused');
  h.selections.push(inline('cancel')); await h.command('grill-resume', paused.id + ' ' + paused.revision);
  assert.equal(h.latest().status, 'cancelled'); assert.equal(statuses.at(-1)[1], undefined); assert.equal(h.guard('write'), undefined);
  const count = h.messages.length; await h.command('grill-resume'); assert.equal(h.messages.length, count);
  h.hook('session_tree'); assert.equal(statuses.at(-1)[0], 'pi-grill-me/task'); assert.equal(statuses.at(-1)[1], undefined);
});

test('strict checkpoint validation rejects unknown keys and mismatched target or stage', async () => {
  const h = await harness(); h.selections.push(inline('pause'));
  await h.clarify({ query: '校验位置', reason: '选择', questions: [question()] }); const paused = h.latest();
  for (const patch of [{ unknown: true }, { questionId: 'missing' }, { stageId: 'missing' }, { boundary: '伪造' }, { editTarget: 'other' }])
    assert.throws(() => state.validateSnapshot({ ...paused, checkpoint: { ...paused.checkpoint, ...patch } }), /恢复/);
});

test('inline envelopes cannot cross session, revision, screen or question binding', async () => {
  for (const patch of [{ sessionId: randomUUID() }, { revision: randomUUID() }, { screen: 'final-review' }, { questionId: 'other' }]) {
    const h = await harness(); h.selections.push((_t, _choices, { grill }) => 'pi-grill-response:' + JSON.stringify({
      version: 1, sessionId: grill.sessionId, revision: grill.revision, screen: grill.screen, questionId: grill.questionId,
      intent: 'answer', text: '拒绝采用', ...patch,
    }));
    await assert.rejects(h.clarify({ query: '绑定检查', reason: '选择', questions: [question()] }), /未知选项/);
    assert.equal(h.latest().questions[0].answer, undefined); assert.equal(h.latest().approvedAt, undefined);
  }
});

test('stage feedback returns to model verification without advancing review or losing answers', async () => {
  const h = await harness(); h.selections.push(first, inline('feedback', { text: '先核实本阶段设备能力' }));
  const result = await h.clarify({ query: '阶段反馈', reason: '分阶段', stages: [stage('a'), stage('b')], requirements_complete: true,
    questions: [staged('a1', 'a'), staged('b1', 'b')] });
  assert.match(result.value.instruction, /核对反馈/); assert.equal(h.latest().feedback[0].stageId, 'a');
  assert.equal(h.latest().questions[0].answer, '全部'); assert.equal(h.latest().questions[1].answer, undefined);
  assert.notEqual(h.latest().stages[0].reviewed, true); assert.equal(h.latest().confirmation, 'required');
});

test('changed final answer invalidates the old execution boundary before a new manual approval', async () => {
  const h = await harness(); h.selections.push(first);
  const initial = await h.clarify({ query: '修改最终答案', reason: '确认范围', requirements_complete: true,
    scope_change: '需要明确执行范围', questions: [question()] });
  h.selections.push(action('edit', 'scope'), (_title, options) => options[1]);
  const edited = await h.confirm(initial.value.session_id, '处理全部内容');
  assert.equal(edited.value.status, 'open'); assert.match(edited.value.instruction, /更新执行方案/);
  assert.equal(h.latest().questions[0].answer, '部分'); assert.equal(h.latest().approvedAt, undefined);
  assert.equal(h.guard('write').block, true);
  h.selections.push(action('confirm'));
  await h.confirm(initial.value.session_id, '只处理选定的部分内容');
  assert.equal(h.latest().status, 'archived'); assert.equal(h.guard('write'), undefined);
});

test('submitted feedback remains in the approved record and is bound against later tampering', async () => {
  const h = await harness(); h.selections.push(first);
  const initial = await h.clarify({ query: '保留反馈', reason: '确认交付', requirements_complete: true,
    scope_change: '需要完整确认', questions: [question()] });
  h.selections.push(inline('feedback', { text: '同时交付清单' }));
  await h.confirm(initial.value.session_id, '只处理本地资料');
  h.selections.push(action('confirm'));
  await h.confirm(initial.value.session_id, '处理本地资料，同时交付清单');
  const approved = h.latest();
  assert.equal(approved.status, 'archived'); assert.equal(approved.feedback[0].text, '同时交付清单');
  assert.equal(state.validateSnapshot(approved).status, 'archived');
  approved.feedback[0].text = '伪造的新要求';
  assert.throws(() => state.validateSnapshot(approved), /批准问答内容已变化/);
});

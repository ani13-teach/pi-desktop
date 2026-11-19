import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { validateToolArguments } from '@earendil-works/pi-ai';
import { ExtensionRunner } from '../../../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/runner.js';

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
const first = (_title, choices) => choices[0];
const nonNull = definition => definition.anyOf?.find(variant => variant.type !== 'null') ?? definition;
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
    const tool = h.tools.get(name);
    const args = validateToolArguments(tool, { name, arguments: tool.prepareArguments(params) });
    const result = await tool.execute('test-call', args, signal, undefined, h.ctx);
    return { ...result, value: JSON.parse(result.content[0].text) };
  };
  h.command = (name, args = '') => h.commands.get(name).handler(args, h.ctx);
  h.hook = (name, event = {}) => h.hooks.get(name)?.(event, h.ctx);
  h.project = (messages = []) => ({ messages });
  h.sdkProject = messages => ExtensionRunner.prototype.emitContext.call({
    extensions: [{ path: 'grill-me', handlers: new Map() }],
    createContext: () => h.ctx, emitError: error => { throw new Error(error.error); },
  }, messages);
  h.latest = () => structuredClone([...h.branch].reverse().find(e => e.customType === state.ENTRY)?.data);
  h.begin = async (query = '选择交付范围') => { await h.command('grill-me', query); return h.latest().id; };
  h.clarify = (params = {}, signal) => h.call('grill_clarify', params, signal);
  h.status = async () => {
    await h.command('grill-status');
    return { value: JSON.parse(h.notices.at(-1)[0]) };
  };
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


const wireBundle = join(sandbox, 'wire.mjs');
await build({ entryPoints: [join(directory, '..', 'src', 'ui-wire.ts')], bundle: true, platform: 'node', format: 'esm', outfile: wireBundle, logLevel: 'silent' });
const { encodeGrillResponse } = await import(pathToFileURL(wireBundle).href);
const action = kind => (_title, _options, metadata) => metadata.grill.actions.find(a => a.kind === kind).option;
const inline = response => (_title, _options, metadata) => encodeGrillResponse(metadata.grill, response);
const noApproval = s => {
  for (const key of ['approvedAt', 'approvalKind', 'boundary', 'boundaryHash', 'decisionHash']) assert.equal(s[key], undefined);
};

test('registers one sequential clarification tool, no permission gates or request-time state hooks', async () => {
  const h = await harness();
  assert.deepEqual([...h.tools.keys()], ['grill_clarify']); assert.equal(h.commands.size, 5);
  const tool = h.tools.get('grill_clarify');
  assert.equal(tool.exposure, 'model-only'); assert.equal(tool.executionMode, 'sequential');
  assert.equal(tool.parameters.additionalProperties, false);
  for (const name of ['context', 'tool_call', 'user_bash', 'turn_end']) assert.equal(h.hooks.has(name), false);
  for (const name of ['write', 'bash', 'Agent', 'codemode']) assert.equal(h.guard(name), undefined);
  const event = { systemPromptOptions: { sections: { existing: 'keep' } } };
  h.hook('before_agent_start', event);
  assert.equal(event.systemPromptOptions.sections.existing, 'keep');
  assert.equal(event.systemPromptOptions.sections.grill_rules, `当推进任务遇到以下情况时，必须主动调用 \`grill_clarify\` 向真实用户提问，严禁自行盲目猜测：
1. 【需求模糊】：用户初始指令存在歧义、缺失关键参数，或有多种截然不同的实现路径需用户决策。
2. 【执行受阻】：执行中遇到无法自行解决的障碍（如：缺少权限/凭证、外部依赖报错且无法绕过、发现架构冲突等）。
3. 【高风险确认】：即将执行不可逆或高成本操作（如：删除核心数据、大面积重构）前。

执行规范：
- 提问质量：提问需简明扼要。若遇阻碍，需先说明已尝试的排查动作；若需决策，请提供推荐方案（如 A/B 选项）供用户快速选择。
- 暂停边界（重要）：调用后仅暂停强依赖于该答案的后续步骤（或仅挂起当前问答交互），不限制其他非受阻操作。你应当继续推进其他模块的探索、信息收集或独立任务。`);
  assert.doesNotMatch(tool.description + event.systemPromptOptions.sections.grill_rules, /grill_confirm|门禁|先单独.*status/);
  assert.deepEqual(h.branch, []);
});

test('clarification schema omits uniqueItems while retaining supported constraints', async () => {
  const h = await harness();
  const tool = h.tools.get('grill_clarify');
  assert.match(tool.description, /当前分支自动关联问答/);
  assert.match(tool.description, /新建时传 query 和 questions，继续时只传 questions/);
  assert.match(tool.description, /可选参数不用时省略或填 null/);
  assert.ok(tool.description.includes('/grill-status'));
  assert.equal(Object.hasOwn(tool.parameters.properties, 'session_id'), false);
  assert.equal(Object.hasOwn(tool.parameters.properties, 'mode'), false);
  const questions = nonNull(tool.parameters.properties.questions);
  const fields = questions.items.properties;
  assert.equal(fields.options.description, '选项正文，不加编号或推荐标记。');
  assert.equal(fields.recommendation.description, '与某个选项文字完全一致。');
  assert.equal(fields.recommendation_reason.description, '推荐理由。');
  assert.equal(questions.maxItems, 64);
  assert.equal(fields.options.minItems, 2);
  assert.equal(fields.options.maxItems, 8);
  assert.equal(Object.hasOwn(fields.options, 'uniqueItems'), false);
  assert.equal(Object.hasOwn(nonNull(fields.prerequisites), 'uniqueItems'), false);
  assert.doesNotMatch(JSON.stringify(tool.parameters), /"uniqueItems"\s*:/);
  assert.equal(fields.options.items.minLength, 1);
  assert.equal(fields.options.items.maxLength, 500);
  assert.equal(fields.recommendation.minLength, 1);
  assert.equal(fields.recommendation.maxLength, 500);
  assert.equal(nonNull(fields.recommendation_reason).minLength, 1);
  assert.equal(nonNull(fields.recommendation_reason).maxLength, 1000);
  assert.deepEqual(questions.items.required, ['question_id', 'question', 'options', 'recommendation']);
});

test('obsolete ids and status calls give recovery instructions without changing either branch', async () => {
  for (const existing of [false, true]) {
    const h = await harness();
    if (existing) {
      h.selections.push(first);
      await h.clarify({ query: '已有需求', questions: [question('a')] });
    }
    const before = structuredClone(h.branch), dialogs = h.dialogs.length;
    const tool = h.tools.get('grill_clarify');
    for (const params of [
      ...['current', 'new', 'default', randomUUID(), h.latest()?.id].filter(Boolean).map(session_id =>
        ({ session_id, mode: 'status', query: '新需求', questions: [question('b')] })),
      { mode: 'status' }, { mode: 'status', questions: [question('b')] },
      { session_id: null }, { mode: null },
    ]) {
      assert.throws(() => tool.prepareArguments(params), /请删除这两个参数.*当前分支.*\/grill-status/);
      await assert.rejects(tool.execute('legacy', params, undefined, undefined, h.ctx), /请删除这两个参数/);
      await assert.rejects(h.clarify(params), /请删除这两个参数/);
      assert.deepEqual(h.branch, before); assert.equal(h.dialogs.length, dialogs);
    }
    h.selections.push(first);
    const recovered = await h.clarify({ ...(existing ? {} : { query: '新需求' }), questions: [question('b')] });
    assert.equal(recovered.value.status, 'completed');
    if (existing) {
      assert.equal(recovered.value.session_id, before.at(-1).data.id);
      assert.deepEqual(recovered.value.questions.map(q => q.answer), ['全部', '全部']);
    }
  }
});

test('status command reads an empty, paused or completed branch without creating questions', async () => {
  const h = await harness();
  assert.deepEqual((await h.status()).value, { status: 'none' }); assert.deepEqual(h.branch, []);
  h.selections.push(undefined); await h.clarify({ questions: [question()] });
  for (const status of ['paused', 'completed']) {
    const before = structuredClone(h.branch), dialogs = h.dialogs.length;
    assert.equal((await h.status()).value.status, status);
    assert.deepEqual(h.branch, before); assert.equal(h.dialogs.length, dialogs);
    if (status === 'paused') { h.selections.push(first); await h.command('grill-resume'); }
  }
});

test('optional nulls at every input level act as omitted fields without mutating the call', async () => {
  const h = await harness(); h.selections.push(first, first);
  const params = { query: '需求', reason: null, question_id: null, input_only: false, scope_change: null,
    requirements_complete: null,
    stages: [{ stage_id: 'scope', title: '范围', questions_complete: null }],
    questions: [question('a', { stage_id: 'scope', recommendation_reason: null, prerequisites: null, when: null })] };
  const before = structuredClone(params);
  const done = await h.clarify(params);
  assert.deepEqual(params, before); assert.equal(done.value.status, 'completed');
  const continued = await h.clarify({ query: null, reason: null, stages: null, input_only: null,
    question_id: null, scope_change: null, requirements_complete: null,
    questions: [question('b', { stage_id: 'scope', recommendation_reason: null, prerequisites: null, when: null })] });
  assert.equal(continued.value.session_id, done.value.session_id);
  assert.deepEqual(continued.value.questions.map(q => q.answer), ['全部', '全部']);
  assert.equal((await h.clarify({ questions: null })).value.status, 'completed');
  const simple = await harness(); simple.selections.push(first);
  assert.equal((await simple.clarify({ input_only: false, questions: [question('a', { stage_id: null })] })).value.status, 'completed');
});

test('nullable input schemas retain required fields and reject null question, stage and condition data', async () => {
  for (const params of [
    { questions: [null] }, { questions: [question('a', { question_id: null })] },
    { questions: [question('a', { question: null })] }, { questions: [question('a', { options: null })] },
    { questions: [question('a', { recommendation: null })] },
    { stages: [null] }, { stages: [{ stage_id: null, title: '范围' }] },
    { questions: [question('a'), question('b', { when: [{ question_id: null, op: 'eq', values: ['全部'] }] })] },
    { input_only: true, questions: [question()] },
  ]) {
    const h = await harness();
    await assert.rejects(h.clarify(params)); assert.deepEqual(h.branch, []); assert.deepEqual(h.dialogs, []);
  }
});

test('manual start passes the actual requirement to the model without hidden state injection', async () => {
  const h = await harness();
  await h.command('grill-me', '制作本地记账工具');
  assert.equal(h.latest().query, '制作本地记账工具');
  assert.match(h.messages.at(-1), /制作本地记账工具/);
  const before = structuredClone(h.branch);
  await h.command('grill-me');
  assert.deepEqual(h.branch, before);
  assert.match(h.messages.at(-1), /制作本地记账工具/);
  assert.equal(h.hooks.has('context'), false);
});

test('one call answers all known questions without reason, stages, status or approval round trips', async () => {
  const h = await harness(); h.selections.push(first, first);
  const result = await h.clarify({ query: '批量需求', questions: [question('a'), question('b')] });
  assert.equal(result.value.status, 'completed'); assert.equal(result.value.remaining, 0);
  assert.deepEqual(result.value.questions.map(q => q.answer), ['全部', '全部']);
  assert.deepEqual(h.dialogs.map(d => d[3].grill.screen), ['question', 'question']);
  assert.equal(h.confirms.length, 0); assert.deepEqual(h.messages, []); noApproval(h.latest());
  assert.equal(h.branch.every(e => e.type === 'custom' && e.customType === state.ENTRY), true);
  const before = structuredClone(h.branch); await h.clarify(); assert.deepEqual(h.branch, before);
});

test('optional legacy planning flags never introduce review dialogs or block completion', async () => {
  const h = await harness(); h.selections.push(first, first);
  const done = await h.clarify({ questions: [question('a', { stage_id: 'a' }), question('b', { stage_id: 'b' })],
    stages: [{ stage_id: 'a', title: '第一阶段' }, { stage_id: 'b', title: '第二阶段', questions_complete: false }],
    requirements_complete: false, scope_change: '只记录范围说明' });
  assert.equal(done.value.status, 'completed'); assert.equal(h.dialogs.length, 2); noApproval(h.latest());
  assert.deepEqual(done.value.scope_changes, ['只记录范围说明']);
});

test('continue without session id preserves answers and only asks newly supplied questions', async () => {
  const h = await harness(); h.selections.push(first); await h.clarify({ query: '同一需求', questions: [question('a')] });
  const id = h.latest().id; h.selections.push(first);
  await h.clarify({ questions: [question('b', { prerequisites: ['a'] })] });
  assert.equal(h.latest().id, id); assert.deepEqual(h.latest().questions.map(q => q.answer), ['全部', '全部']);
  assert.deepEqual(h.dialogs.map(d => d[3].grill.questionId), ['a', 'b']);
});

test('recommendations preserve option order and do not force a recommended choice', async () => {
  for (const recommended of [1, 2]) {
    const h = await harness(), options = ['服务', '本地', '命令行'];
    h.selections.push((_title, labels, metadata) => {
      assert.deepEqual(labels.slice(0, 3), options.map((o, i) => `${i + 1}. ${o}${i === recommended ? '（推荐）' : ''}`));
      assert.equal(metadata.grill.interaction, 'inline-v1'); return labels[0];
    });
    await h.clarify({ questions: [question('a', { options, recommendation: options[recommended], recommendation_reason: '真实推荐理由' })] });
    assert.deepEqual(h.latest().questions[0].options, options); assert.equal(h.latest().questions[0].answer, options[0]);
  }
});

test('inline option plus free text and custom-only input return actual human text', async () => {
  const h = await harness();
  h.selections.push(inline({ intent: 'answer', option: '2. 部分', text: '额外说明' }), inline({ intent: 'answer', text: '自由回答' }));
  const result = await h.clarify({ questions: [question('a'), question('b')] });
  assert.deepEqual(result.value.questions.map(q => q.answer), ['部分\n额外说明', '自由回答']);
  assert.deepEqual(result.value.questions.map(q => q.answer_kind), ['custom', 'custom']);
  const legacy = await harness(); legacy.selections.push(action('custom')); legacy.inputs.push('原生输入答案');
  assert.equal((await legacy.clarify({ questions: [question()] })).value.questions[0].answer, '原生输入答案');
});

test('forward-declared dependencies are asked in valid order within the same batch', async () => {
  const h = await harness(); h.selections.push(first, first);
  await h.clarify({ questions: [question('b', { prerequisites: ['a'] }), question('a')] });
  assert.deepEqual(h.dialogs.map(d => d[3].grill.questionId), ['a', 'b']);
});

test('conditional true and false branches, inactive dependencies and AND conditions remain correct', async () => {
  for (const choice of [0, 1]) {
    const h = await harness(); h.selections.push((_t, choices) => choices[choice], first, first);
    const done = await h.clarify({ questions: [question('a'),
      question('b', { when: [{ question_id: 'a', op: 'eq', values: ['全部'] }] }),
      question('c', { prerequisites: ['b'], when: [{ question_id: 'a', op: 'oneOf', values: ['全部'] }] })] });
    assert.equal(done.value.status, 'completed');
    assert.deepEqual(h.dialogs.map(d => d[3].grill.questionId), choice === 0 ? ['a', 'b', 'c'] : ['a']);
    assert.equal(done.value.branch_states.b, choice === 0 ? 'active' : 'inactive');
    assert.equal(done.value.branch_states.c, choice === 0 ? 'active' : 'inactive');
  }
});

test('custom upstream answers leave unmatched conditions pending without inventing a decision', async () => {
  const h = await harness(); h.selections.push(inline({ intent: 'answer', text: '尚不确定' }));
  const result = await h.clarify({ questions: [question('a'), question('b', { when: [{ question_id: 'a', op: 'eq', values: ['全部'] }] })] });
  assert.equal(result.value.status, 'open'); assert.equal(result.value.branch_states.b, 'pending');
  assert.equal(result.value.questions[1].answer, undefined); assert.equal(h.dialogs.length, 1);
  assert.equal(h.guard('bash'), undefined);
});

test('pause ends only the current questioning turn; later writes and discussions remain unrestricted', async () => {
  const h = await harness(); h.selections.push(first, action('pause'));
  const result = await h.clarify({ questions: [question('a'), question('b')] });
  assert.equal(result.value.status, 'paused'); assert.equal(result.terminate, true);
  const before = structuredClone(h.branch);
  for (const params of [{}, { query: result.value.query },
    { questions: [question('c')], scope_change: '补充需求' }]) {
    const repeated = await h.clarify(params);
    assert.equal(repeated.value.status, 'paused'); assert.equal(repeated.terminate, true);
    assert.deepEqual(h.branch, before);
  }
  const status = await h.status(); assert.equal(status.terminate, undefined); assert.deepEqual(h.branch, before);
  for (const name of ['write', 'bash', 'Agent']) assert.equal(h.guard(name), undefined);
  assert.deepEqual(await h.hook('input', { source: 'rpc', text: '先讨论别的事' }), { action: 'continue' });
  h.reload(); h.selections.push(first); await h.command('grill-resume');
  assert.equal(h.latest().status, 'completed'); noApproval(h.latest());
  assert.deepEqual(h.dialogs.map(d => d[3].grill.questionId), ['a', 'b', 'b']);
  assert.match(h.messages.at(-1), /澄清结果/); assert.match(h.messages.at(-1), /全部/);
});

test('skip preserves the question for explicit resume without duplicating answered questions', async () => {
  const h = await harness(); h.selections.push(action('skip'), first);
  await h.clarify({ questions: [question('a'), question('b')] });
  assert.equal(h.latest().status, 'paused'); assert.equal(h.latest().questions[1].answer, '全部');
  h.selections.push(first); await h.command('grill-resume');
  assert.equal(h.latest().status, 'completed');
  assert.deepEqual(h.dialogs.map(d => d[3].grill.questionId), ['a', 'b', 'a']);
});

test('explicit resume input accepts only interactive exact intent', async () => {
  const h = await harness(); h.selections.push(undefined); await h.clarify({ questions: [question()] });
  for (const event of [{ source: 'extension', text: '恢复任务' }, { source: 'rpc', text: '继续' }, { source: 'rpc', text: '恢复任务', images: [{}] }])
    assert.deepEqual(await h.hook('input', event), { action: 'continue' });
  h.selections.push(first); assert.deepEqual(await h.hook('input', { source: 'rpc', text: '恢复任务' }), { action: 'handled' });
  assert.equal(h.latest().status, 'completed');
});

test('cancel is distinct from pause and cannot be revived by ordinary continuation', async () => {
  const h = await harness(); h.selections.push(inline({ intent: 'cancel' }));
  const ended = await h.clarify({ query: '需求', questions: [question()] });
  assert.equal(ended.value.status, 'cancelled'); assert.equal(ended.terminate, true);
  await h.clarify(); assert.equal(h.latest().status, 'cancelled');
  h.selections.push(first); await h.clarify({ query: '需求', questions: [question()] });
  assert.notEqual(h.latest().id, ended.value.session_id); assert.equal(h.latest().status, 'completed');
  await h.command('grill-me', '新需求'); h.confirms.push(false); await h.command('grill-cancel'); assert.equal(h.latest().status, 'open');
  h.confirms.push(true); await h.command('grill-cancel'); assert.equal(h.latest().status, 'cancelled');
});

test('stale task command never consumes a new revision', async () => {
  const h = await harness(); h.selections.push(undefined); await h.clarify({ questions: [question()] });
  const before = structuredClone(h.branch); await h.command('grill-resume', h.latest().id + ' stale');
  assert.deepEqual(h.branch, before); assert.match(h.notices.at(-1)[0], /已变化/);
});

test('stale branch or revision change during a real human dialog rejects the answer', async () => {
  for (const change of ['branch', 'revision']) {
    const h = await harness();
    h.selections.push(async (_t, labels) => {
      if (change === 'branch') h.branch = [];
      else await state.commit(h.pi, h.ctx, state.readView(h.ctx), h.latest());
      return labels[0];
    });
    await assert.rejects(h.clarify({ questions: [question()] }), /版本变化/);
    assert.equal(h.latest()?.questions[0].answer, undefined);
  }
});

test('unknown or stale inline responses cannot answer a different question', async () => {
  for (const value of ['伪造选项', (_t, _labels, metadata) => encodeGrillResponse({ ...metadata.grill, revision: 'stale' }, { intent: 'answer', text: '伪造' })]) {
    const h = await harness(); h.selections.push(value);
    await assert.rejects(h.clarify({ questions: [question()] }), /未知选项/);
    assert.equal(h.latest().questions[0].answer, undefined);
  }
});

test('aborted and empty free input pause without saving an answer', async () => {
  for (const mode of ['abort', 'empty', 'throw']) {
    const h = await harness(), controller = new AbortController();
    h.selections.push(mode === 'empty' ? action('custom') : () => {
      controller.abort(); if (mode === 'throw') throw new DOMException('stop', 'AbortError'); return '1. 全部（推荐）';
    });
    h.inputs.push(' ');
    const result = await h.clarify({ questions: [question()] }, controller.signal);
    assert.equal(result.value.status, 'paused'); assert.equal(result.terminate, true); assert.equal(h.latest().questions[0].answer, undefined);
  }
});

test('model-supplied answers, approvals and invalid batch graphs are rejected atomically', async () => {
  for (const params of [
    { answer: '全部' }, { approved: true },
    { questions: [question('a'), question('a')] },
    { questions: [question('a', { recommendation: '不存在' })] },
    { questions: [question('a', { prerequisites: ['unknown'] })] },
    { questions: [question('a', { prerequisites: ['b'] }), question('b', { prerequisites: ['a'] })] },
    { questions: [question('a', { when: [{ question_id: 'a', op: 'eq', values: ['全部'] }] })] },
  ]) {
    const h = await harness(); await assert.rejects(h.clarify(params)); assert.deepEqual(h.branch, []); assert.deepEqual(h.dialogs, []);
  }
});

test('duplicate options and prerequisites are rejected locally before changing task state', async () => {
  for (const [questions, error] of [
    [[question('a', { options: ['全部', '全部'] })], /选项不能重复/],
    [[question('a', { options: ['全部', ' 全部 '] })], /选项不能重复/],
    [[question('a'), question('b', { prerequisites: ['a', 'a'] })], /前置问题不能重复/],
    [[question('a'), question('b', { prerequisites: ['a', ' a '] })], /前置问题不能重复/],
  ]) {
    const h = await harness();
    await h.begin();
    const before = structuredClone(h.branch);
    await assert.rejects(h.clarify({ query: '新需求', questions }), error);
    assert.deepEqual(h.branch, before);
    assert.deepEqual(h.dialogs, []);
  }
});

test('batch validation precedes replacing an existing branch task', async () => {
  const h = await harness(); await h.begin(); const before = structuredClone(h.branch);
  await assert.rejects(h.clarify({ query: '新需求', questions: [question('a', { recommendation: 'invalid' })] }));
  assert.deepEqual(h.branch, before);
  await assert.rejects(h.clarify({ session_id: h.latest().id, query: '另一需求' }), /请删除这两个参数/);
  assert.deepEqual(h.branch, before);
});

test('return-to-previous invalidates dependent answers and retains unrelated answers', async () => {
  const h = await harness(); let visits = 0;
  h.selections.push(first, (_t, _labels, meta) => { visits++; return meta.grill.actions.find(a => a.kind === 'edit').option; }, first, first);
  const done = await h.clarify({ questions: [question('a'), question('b', { prerequisites: ['a'] })] });
  assert.equal(visits, 1); assert.equal(done.value.status, 'completed');
  assert.deepEqual(h.dialogs.map(d => d[3].grill.questionId), ['a', 'b', 'a', 'b']);
  assert.deepEqual(done.value.questions.map(q => q.answer), ['全部', '全部']);
});

test('fork, reload and branch switching preserve answers without model state messages', async () => {
  const h = await harness(); h.selections.push(first, undefined);
  await h.clarify({ questions: [question('a'), question('b')] });
  const paused = structuredClone(h.branch), originalOwner = h.latest().owner.sessionId;
  h.sessionId = randomUUID(); h.reload(); h.selections.push(first); await h.command('grill-resume');
  assert.equal(h.latest().owner.sessionId, h.sessionId); assert.notEqual(h.latest().owner.sessionId, originalOwner);
  assert.equal(h.latest().status, 'completed');
  h.branch = paused; h.reload(); assert.equal((await h.status()).value.status, 'paused');
  h.branch = []; assert.equal((await h.status()).value.status, 'none');
  const history = [{ role: 'user', content: '正常历史', timestamp: 1 }];
  assert.deepEqual(await h.sdkProject(history), history);
});

test('legacy approved records remain readable, explicit continuation converts without fabricating new approvals', async () => {
  for (const status of ['settled', 'archived']) {
    const h = await harness(); await h.begin(); await h.seed([], { status: 'open' });
    const s = h.latest(), boundary = state.decisionBoundary(s);
    await state.commit(h.pi, h.ctx, state.readView(h.ctx), { ...s, status, boundary, boundaryHash: state.boundaryHash(boundary), approvedAt: 1 });
    const before = structuredClone(h.branch);
    assert.equal((await h.status()).value.status, status); assert.deepEqual(h.branch, before);
    await h.clarify(); assert.equal(h.latest().status, 'completed'); noApproval(h.latest()); assert.deepEqual(h.dialogs, []);
  }
});

test('old final review checkpoint resumes by completing known answers without asking for approval', async () => {
  const h = await harness(); await h.begin();
  const s = { ...h.latest(), confirmation: 'required' };
  await state.commit(h.pi, h.ctx, state.readView(h.ctx), { ...s, status: 'paused', checkpoint: { screen: 'final-review', boundary: '旧终审', confirmation: 'required' } });
  await h.command('grill-resume');
  assert.equal(h.latest().status, 'completed'); noApproval(h.latest()); assert.deepEqual(h.dialogs, []);
});

test('old stage review resumes at unanswered questions without reviewing stages', async () => {
  const h = await harness(); h.selections.push(first, undefined);
  await h.clarify({ stages: [{ stage_id: 'a', title: '第一阶段', questions_complete: true }, { stage_id: 'b', title: '第二阶段' }],
    questions: [question('a', { stage_id: 'a' }), question('b', { stage_id: 'b' })] });
  await state.commit(h.pi, h.ctx, state.readView(h.ctx), { ...h.latest(), checkpoint: { screen: 'stage-review', stageId: 'a' } });
  h.selections.push(first); await h.command('grill-resume');
  assert.equal(h.latest().status, 'completed'); noApproval(h.latest());
  assert.deepEqual(h.dialogs.map(d => d[3].grill.screen), ['question', 'question', 'question']);
  assert.deepEqual(h.dialogs.map(d => d[3].grill.questionId), ['a', 'b', 'b']);
});

test('resumed custom answer returns pending conditions to the model without another question or approval', async () => {
  const h = await harness(); h.selections.push(undefined);
  await h.clarify({ questions: [question('a'), question('b', { when: [{ question_id: 'a', op: 'eq', values: ['全部'] }] })] });
  h.selections.push(inline({ intent: 'answer', text: '还需要商量' })); await h.command('grill-resume');
  assert.equal(h.latest().status, 'open'); assert.equal(h.latest().questions[1].answer, undefined);
  assert.equal(h.messages.length, 1); assert.match(h.messages[0], /还需要商量/);
  assert.match(h.messages[0], /pending/);
});

test('corrupt and forged completion records fail validation without granting or blocking unrelated tools', async () => {
  const h = await harness(); h.selections.push(first); await h.clarify({ questions: [question()] });
  assert.throws(() => state.validateSnapshot({ ...h.latest(), approvedAt: 1 }), /完成记录无效/);
  assert.throws(() => state.validateSnapshot({ ...h.latest(), questions: [{ ...h.latest().questions[0], answer: undefined }] }));
  h.branch.at(-1).data.status = 'forged'; await assert.rejects(h.status(), /格式无效/);
  assert.equal(h.guard('write'), undefined);
});

test('no UI cannot produce a human answer, and status is read-only', async () => {
  const h = await harness(); h.ctx.hasUI = false;
  await assert.rejects(h.clarify({ questions: [question()] }), /没有人工对话框/);
  assert.equal(h.latest().questions[0].answer, undefined);
  const before = structuredClone(h.branch); await h.status(); assert.deepEqual(h.branch, before);
  await assert.rejects(h.clarify({ mode: 'status', questions: [] }), /查询状态请用户使用/);
  assert.deepEqual(h.branch, before);
});

test('legacy mirror directory and outside files are never touched', async () => {
  const h = await harness(); const outside = await mkdtemp(join(sandbox, 'outside-')); await writeFile(join(outside, 'sentinel'), 'keep');
  await symlink(outside, join(h.ctx.cwd, '.grill-me'), process.platform === 'win32' ? 'junction' : 'dir');
  h.selections.push(first); await h.clarify({ questions: [question()] }); h.reload();
  assert.equal((await h.status()).value.status, 'completed');
  assert.deepEqual(await readdir(outside), ['sentinel']); assert.equal(await readFile(join(outside, 'sentinel'), 'utf8'), 'keep');
  assert.deepEqual(await readdir(h.ctx.cwd), ['.grill-me']);
});

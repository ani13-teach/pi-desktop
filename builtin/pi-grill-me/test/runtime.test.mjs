import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const directory = dirname(fileURLToPath(import.meta.url));
const agentDir = await mkdtemp(join(tmpdir(), 'pi-grill-runtime-'));
const bundleDir = await mkdtemp(join(directory, '.grill-runtime-'));
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  await Promise.all([
    rm(agentDir, { recursive: true, force: true }),
    rm(bundleDir, { recursive: true, force: true }),
  ]);
});

const { createAgentSession, AgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager } =
  await import('@earendil-works/pi-coding-agent');
const { ExtensionRunner } = await import('../../../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/runner.js');
const { AssistantMessageEventStream } = await import('../../../node_modules/@earendil-works/pi-ai/dist/utils/event-stream.js');
const { stream: streamAnthropic } = await import('../../../node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js');
const { stream: streamResponses } = await import('../../../node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js');
const bundle = join(bundleDir, 'extension.mjs');
await build({ entryPoints: [join(directory, '..', 'extension.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: bundle, logLevel: 'silent' });
const { default: register } = await import(pathToFileURL(bundle).href);

const latest = manager => [...manager.getBranch()].reverse().find(entry => entry.type === 'custom' && entry.customType === 'grill-me/state')?.data;
const call = (id, args) => ({ type: 'toolCall', id, name: 'grill_clarify', arguments: args });

async function fixture(t, responses, select, options = {}) {
  const cwd = options.cwd ?? await mkdtemp(join(agentDir, 'workspace-'));
  const manager = options.manager ?? SessionManager.create(cwd, join(cwd, 'sessions'));
  const provider = options.api === 'openai-responses' ? 'openai' : 'anthropic';
  const settings = SettingsManager.inMemory({ compaction: { enabled: false, reserveTokens: 256, keepRecentTokens: 1 }, retry: { enabled: false } });
  const models = await ModelRuntime.create({ authPath: join(cwd, 'auth.json'), modelsPath: null,
    modelsStorePath: join(cwd, 'models-cache.json'), allowModelNetwork: false, refreshOnCreate: false });
  await models.setRuntimeApiKey(provider, 'offline-runtime-fixture');
  const model = { id: 'grill-runtime-fixture', name: 'Offline runtime fixture', provider, api: options.api ?? 'anthropic-messages',
    baseUrl: 'https://unused.invalid', reasoning: provider === 'openai', input: ['text'], contextWindow: options.compact ? 6000 : 200000, maxTokens: 128,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, noExtensions: true,
    noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true, extensionFactories: [register, pi => { if (options.compact) pi.on('session_before_compact', event => {
      settings.setCompactionEnabled(false);
      return { compaction: { summary: 'OFFLINE_COMPACTION: prior discussion summarized.', firstKeptEntryId: event.preparation.firstKeptEntryId, tokensBefore: event.preparation.tokensBefore } };
    }); }] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const { session } = await createAgentSession({ cwd, agentDir, modelRuntime: models, model, thinkingLevel: provider === 'openai' ? 'high' : 'off',
    sessionManager: manager, settingsManager: settings, resourceLoader: loader, tools: ['grill_clarify'] });
  t.after(() => session.dispose());
  assert.ok(session instanceof AgentSession);
  assert.ok(session.extensionRunner instanceof ExtensionRunner);
  assert.ok(session.getActiveToolNames().includes('grill_clarify'));
  const errors = [], events = [], dialogs = [], requests = [], notices = [];
  session.subscribe(event => events.push(structuredClone(event)));
  await session.bindExtensions({ mode: 'rpc', onError: error => errors.push(error), uiContext: {
    setStatus() {}, notify: message => notices.push(message),
    select: async (title, options, optionsMetadata) => {
      const grill = optionsMetadata?.grill;
      assert.ok(grill, 'The real plugin must provide the human dialog metadata');
      assert.equal(grill.revision, latest(manager).revision);
      assert.deepEqual(grill.actions.map(action => action.option), options);
      dialogs.push(structuredClone(grill));
      return select(grill, latest(manager));
    },
    confirm: async () => { throw new Error('Unexpected confirm dialog'); },
    input: async () => { throw new Error('Unexpected free-text dialog'); },
  } });
  let networkCalls = 0;
  // Replace only the model transport. prompt, context transformation, tools, UI and persistence remain SDK-owned.
  session.agent.streamFunction = async (requestModel, context) => {
    const index = requests.length;
    assert.ok(index < responses.length, 'Unexpected extra model request');
    const request = { messages: structuredClone(context.messages), snapshot: structuredClone(latest(manager)) };
    requests.push(request);
    const capture = requestModel.api === 'openai-responses' ? streamResponses : streamAnthropic;
    const captured = await capture(requestModel, context, {
      apiKey: 'offline-runtime-fixture', maxRetries: 0, reasoningEffort: 'high',
      onPayload(payload) { request.payload = structuredClone(payload); throw new Error('OFFLINE_PAYLOAD_CAPTURED'); },
      fetch() { networkCalls++; throw new Error('NETWORK_FORBIDDEN'); },
    }).result();
    assert.ok(request.payload, captured.errorMessage);
    const wireTool = request.payload.tools.find(tool => (tool.name ?? tool.function?.name) === 'grill_clarify');
    assert.ok(wireTool);
    const wireSchema = wireTool.input_schema ?? wireTool.parameters ?? wireTool.function?.parameters;
    assert.equal(Object.hasOwn(wireSchema.properties, 'session_id'), false);
    assert.equal(Object.hasOwn(wireSchema.properties, 'mode'), false);
    const checkOptionalNulls = definition => {
      if (definition.properties) for (const [key, property] of Object.entries(definition.properties)) {
        if (!(definition.required ?? []).includes(key)) assert.ok(property.anyOf?.some(variant => variant.type === 'null'), key);
        checkOptionalNulls(property);
      }
      if (definition.items) checkOptionalNulls(definition.items);
      for (const variant of definition.anyOf ?? []) checkOptionalNulls(variant);
    };
    checkOptionalNulls(wireSchema);
    assert.doesNotMatch(JSON.stringify(request.payload.tools), /"uniqueItems"\s*:/);
    assert.equal(captured.stopReason, 'error');
    assert.match(captured.errorMessage, /OFFLINE_PAYLOAD_CAPTURED/);
    const content = responses[index](request);
    if (options.compact && index === 0) settings.setCompactionEnabled(true);
    const stopReason = content.some(part => part.type === 'toolCall') ? 'toolUse' : 'stop';
    const message = { role: 'assistant', api: requestModel.api, provider: requestModel.provider, model: requestModel.id,
      content, stopReason, timestamp: Date.now(), usage: { input: options.compact && index === 0 ? 15000 : 1, output: 1, cacheRead: 0, cacheWrite: 0,
        totalTokens: options.compact && index === 0 ? 15001 : 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const stream = new AssistantMessageEventStream();
    stream.push({ type: 'start', partial: message });
    stream.push({ type: 'done', reason: stopReason, message });
    stream.end();
    return stream;
  };
  return { session, manager, requests, dialogs, events, errors, notices, cwd,
    assertOffline: () => assert.equal(networkCalls, 0) };
}


const question = (id, extra = {}) => ({ question_id: id, question: '选择 ' + id, options: ['全部', '部分'], recommendation: '全部', ...extra });
const choose = grill => {
  assert.equal(grill.screen, 'question'); assert.equal(grill.interaction, 'inline-v1');
  return grill.actions.find(a => a.kind === 'answer').option;
};
const noStateMessages = messages => {
  assert.equal(messages.some(m => m.role === 'custom' && m.customType?.startsWith('grill-me/')), false);
  assert.doesNotMatch(JSON.stringify(messages), /后台流程状态|当前分支：/);
};
function assertPair(messages, id) {
  const assistant = messages.findIndex(m => m.role === 'assistant' && m.content.some(p => p.type === 'toolCall' && p.id === id));
  const results = messages.filter(m => m.role === 'toolResult' && m.toolCallId === id);
  assert.ok(assistant >= 0); assert.equal(results.length, 1); assert.equal(results[0].isError, false);
  assert.ok(messages.indexOf(results[0]) > assistant);
}
const withoutBreakpoints = value => JSON.parse(JSON.stringify(value, (key, item) => key === 'cache_control' ? undefined : item));
const persisted = async manager => (await readFile(manager.getSessionFile(), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
const assertNoNotices = manager => assert.equal(manager.getEntries().some(e => e.type === 'custom_message' && e.customType?.startsWith('grill-me/')), false);
const reasoning = { type: 'reasoning', id: 'rs_offline_fixture', summary: [{ type: 'summary_text', text: 'offline reasoning' }], encrypted_content: 'offline-encrypted-signature' };

for (const api of ['anthropic-messages', 'openai-responses']) {
  test(api + ': obsolete arguments fail before state changes and a corrected nullable call recovers', { timeout: 30000 }, async t => {
    const h = await fixture(t, [
      () => [call('obsolete_id', { session_id: 'new', mode: 'status', query: '需求', questions: [question('a')] })],
      request => {
        assert.equal(request.snapshot, undefined);
        const error = request.messages.find(m => m.role === 'toolResult' && m.toolCallId === 'obsolete_id');
        assert.equal(error.isError, true); assert.match(error.content[0].text, /请删除这两个参数/);
        return [call('obsolete_status', { mode: 'status', questions: [question('a')] })];
      },
      request => {
        assert.equal(request.snapshot, undefined);
        const error = request.messages.find(m => m.role === 'toolResult' && m.toolCallId === 'obsolete_status');
        assert.equal(error.isError, true); assert.match(error.content[0].text, /\/grill-status/);
        return [call('corrected_call', { query: '需求', reason: null, input_only: false, question_id: null,
          stages: null, requirements_complete: null, scope_change: null,
          questions: [question('a', { recommendation_reason: null, prerequisites: null, stage_id: null, when: null })] })];
      },
      request => {
        assert.equal(request.snapshot.status, 'completed');
        assertPair(request.messages, 'corrected_call');
        return [{ type: 'text', text: '继续处理需求。' }];
      },
    ], choose, { api });
    await h.session.prompt('确认需求。');
    assert.equal(h.requests.length, 4); assert.equal(h.dialogs.length, 1);
    assert.equal(latest(h.manager).questions[0].answer, '全部');
    const records = await persisted(h.manager);
    const saved = SessionManager.open(h.manager.getSessionFile());
    assert.equal(latest(saved).id, latest(h.manager).id);
    assert.equal(latest(saved).questions[0].answer, '全部');
    assert.ok(records.some(e => e.customType === 'grill-me/state'));
    assert.deepEqual(h.errors, []); h.assertOffline();
  });

  test(api + ': real SDK consecutive tool rounds preserve the complete history prefix without added user or state messages', { timeout: 30000 }, async t => {
    const h = await fixture(t, [
      () => [...(api === 'openai-responses' ? [{ type: 'thinking', thinking: 'offline reasoning', thinkingSignature: JSON.stringify(reasoning) }] : []),
        call('call_a|fc_a', { query: '需求', questions: [question('a'), question('b', { prerequisites: ['a'] })] })],
      request => {
        const result = request.messages.find(m => m.role === 'toolResult');
        assert.equal(result.details.status, 'completed');
        assert.deepEqual(result.details.questions.map(q => q.answer), ['全部', '全部']);
        return [call('call_b|fc_b', { questions: [question('c')] })];
      },
      () => [{ type: 'text', text: '完成问答后直接继续。' }],
      () => [{ type: 'text', text: '普通后续回复。' }],
    ], choose, { api });
    await h.session.prompt('把所有已知问题一次问完。');
    assert.equal(h.requests.length, 3); assert.equal(h.session.getLastAssistantText(), '完成问答后直接继续。');
    assert.deepEqual(h.dialogs.map(d => d.screen), ['question', 'question', 'question']);
    const firstPrefix = h.requests[0].messages;
    assert.deepEqual(h.requests[1].messages.slice(0, firstPrefix.length), firstPrefix);
    assert.deepEqual(h.requests[2].messages.slice(0, h.requests[1].messages.length), h.requests[1].messages);
    for (const request of h.requests) {
      noStateMessages(request.messages);
      assert.equal(request.messages.filter(m => m.role === 'user').length, 1, 'No invented user between tool turns');
    }
    assertPair(h.requests[1].messages, 'call_a|fc_a'); assertPair(h.requests[2].messages, 'call_a|fc_a'); assertPair(h.requests[2].messages, 'call_b|fc_b');
    const payloadHistory = r => withoutBreakpoints(api === 'openai-responses' ? r.payload.input : r.payload.messages);
    for (let i = 1; i < 3; i++) {
      const previous = payloadHistory(h.requests[i - 1]);
      assert.deepEqual(payloadHistory(h.requests[i]).slice(0, previous.length), previous, 'Full provider history, including its last item, remains a prefix');
    }
    if (api === 'openai-responses') {
      assert.equal(h.requests[2].payload.reasoning.effort, 'high');
      assert.deepEqual(h.requests[2].payload.input.find(item => item.type === 'reasoning'), reasoning);
      assert.equal(h.requests[2].payload.input.filter(item => item.type === 'function_call_output').length, 2);
    } else {
      const blocks = h.requests[2].payload.messages.flatMap(m => m.content ?? []);
      assert.equal(blocks.filter(b => b.type === 'tool_use').length, 2);
      assert.equal(blocks.filter(b => b.type === 'tool_result').length, 2);
    }
    const count = h.manager.getEntries().filter(e => e.customType === 'grill-me/state').length;
    await h.session.prompt('普通讨论。');
    assert.equal(h.requests.length, 4); assert.equal(h.manager.getEntries().filter(e => e.customType === 'grill-me/state').length, count);
    assert.equal(latest(h.manager).status, 'completed'); assert.equal(latest(h.manager).approvedAt, undefined);
    assertNoNotices(h.manager); assert.ok((await persisted(h.manager)).some(e => e.customType === 'grill-me/state'));
    assert.deepEqual(h.errors, []); h.assertOffline();
  });
}

test('ordinary SDK prompt has one model request and no workflow snapshots or messages', { timeout: 30000 }, async t => {
  const h = await fixture(t, [() => [{ type: 'text', text: '普通回复。' }]], () => { throw new Error('No dialog'); });
  await h.session.prompt('你好。'); assert.equal(h.requests.length, 1); assert.equal(latest(h.manager), undefined);
  noStateMessages(h.requests[0].messages); assertNoNotices(h.manager); assert.deepEqual(h.dialogs, []); h.assertOffline();
});

test('real SDK pause, reload, fork and tree navigation restore branch-local answers without approval or notices', { timeout: 30000 }, async t => {
  const h = await fixture(t, [() => [call('pause_call', { questions: [question('a'), question('b')] })]], grill =>
    grill.questionId === 'a' ? choose(grill) : undefined);
  await h.session.prompt('先问答。'); assert.equal(h.requests.length, 1); assert.equal(latest(h.manager).status, 'paused');
  assert.equal(latest(h.manager).questions[0].answer, '全部'); assert.equal(latest(h.manager).questions[1].answer, undefined);
  const file = h.manager.getSessionFile();
  const reloaded = await fixture(t, [
    () => [{ type: 'text', text: '暂停时正常讨论。' }],
    () => [{ type: 'text', text: '空分支讨论。' }],
  ], choose, { cwd: h.cwd, manager: SessionManager.open(file) });
  const count = reloaded.manager.getEntries().filter(e => e.customType === 'grill-me/state').length;
  await reloaded.session.prompt('/grill-status');
  assert.equal(reloaded.requests.length, 0); assert.equal(JSON.parse(reloaded.notices.at(-1)).status, 'paused');
  assert.equal(reloaded.manager.getEntries().filter(e => e.customType === 'grill-me/state').length, count);
  await reloaded.session.prompt('讨论其他问题。');
  assert.equal(reloaded.requests.length, 1); assert.equal(latest(reloaded.manager).status, 'paused');
  noStateMessages(reloaded.requests[0].messages); assertPair(reloaded.requests[0].messages, 'pause_call');
  const forkManager = SessionManager.forkFrom(reloaded.manager.getSessionFile(), h.cwd, join(h.cwd, 'forks'));
  const fork = await fixture(t, [() => [{ type: 'text', text: 'fork讨论。' }]], choose, { cwd: h.cwd, manager: forkManager });
  assert.notEqual(fork.manager.getSessionId(), h.manager.getSessionId());
  await fork.session.prompt('普通 fork 讨论。'); assert.equal(latest(fork.manager).status, 'paused');
  assert.equal(latest(fork.manager).approvedAt, undefined); noStateMessages(fork.requests[0].messages);
  const root = reloaded.manager.getEntries().find(e => e.type === 'message' && e.message.role === 'system');
  assert.ok(root); assert.equal((await reloaded.session.navigateTree(root.id, { summarize: false })).cancelled, false);
  await reloaded.session.prompt('另一条普通分支。'); assert.equal(latest(reloaded.manager), undefined);
  for (const f of [h, reloaded, fork]) { assertNoNotices(f.manager); assert.deepEqual(f.errors, []); f.assertOffline(); }
});

for (const api of ['anthropic-messages', 'openai-responses']) {
  for (const timing of ['after_pause', 'queued_steering']) {
    test(api + ': paused re-entry settles without another request (' + timing + ')', { timeout: 30000 }, async t => {
      let pausing = true, h;
      h = await fixture(t, [
        () => [call('initial_pause', { query: '核验购物车价格', questions: [question('a'), question('b')] })],
        () => [call('paused_reentry', {
          scope_change: '以购物车优惠价为准', questions: [question('b', { question: '补充后的问题' })] })],
        () => [{ type: 'text', text: '恢复原问题后继续。' }],
      ], async grill => {
        if (grill.questionId === 'a' || !pausing) return choose(grill);
        if (timing === 'queued_steering') assert.equal(await h.session.steer('应该以购物车优惠价为准。'), 'queued');
        return undefined;
      }, { api });
      await h.session.prompt('先确认核验方式。');
      const paused = structuredClone(latest(h.manager));
      if (timing === 'after_pause') {
        assert.equal(h.requests.length, 1); assert.equal(h.session.isIdle, true);
        await h.session.prompt('应该以购物车优惠价为准。');
      }
      assert.equal(h.requests.length, 2, 'Re-entering a paused question must not start an automatic model follow-up');
      assert.equal(h.session.isIdle, true); assert.equal(h.session.isStreaming, false);
      assert.deepEqual(latest(h.manager), paused);
      assert.deepEqual(h.dialogs.map(d => d.questionId), ['a', 'b']);
      assert.ok(h.events.some(e => e.type === 'agent_settled'));
      const results = h.session.messages.filter(m => m.role === 'toolResult');
      assert.deepEqual(results.map(m => [m.toolCallId, m.details.status, m.isError]),
        [['initial_pause', 'paused', false], ['paused_reentry', 'paused', false]]);
      pausing = false;
      await h.session.prompt('/grill-resume ' + paused.id + ' ' + paused.revision);
      await h.session.waitForIdle();
      assert.equal(latest(h.manager).status, 'completed');
      assert.deepEqual(latest(h.manager).questions.map(q => q.answer), ['全部', '全部']);
      assert.deepEqual(h.dialogs.map(d => d.questionId), ['a', 'b', 'b']);
      assert.equal(h.requests.length, 3); assert.equal(h.session.isIdle, true);
      assert.equal(h.session.getLastAssistantText(), '恢复原问题后继续。');
      assert.deepEqual(h.errors, []); h.assertOffline();
    });
  }
}

test('real automatic compaction between tool rounds adds no plugin state projections or extra model requests', { timeout: 30000 }, async t => {
  const h = await fixture(t, [
    () => [call('before_compact', { query: '压缩问答', questions: [question('a')] })],
    () => [call('after_compact', { questions: [question('b')] })],
    () => [{ type: 'text', text: '压缩后继续完成。' }],
  ], choose, { compact: true });
  // The first model request is long enough to cross the local threshold; the fixture
  // enables compaction only after that response, then supplies an offline summary.
  await h.session.prompt('历史讨论。'.repeat(10000));
  assert.equal(h.requests.length, 3);
  assert.equal(h.events.filter(e => e.type === 'compaction_start').length, 1);
  assert.ok(h.manager.getEntries().some(e => e.type === 'compaction'));
  assert.ok(h.requests[1].messages.some(m => JSON.stringify(m.content).includes('OFFLINE_COMPACTION')), 'The first post-compaction provider request contains the actual offline summary');
  assertPair(h.requests[1].messages, 'before_compact');
  for (const request of h.requests) noStateMessages(request.messages);
  assertPair(h.requests[2].messages, 'before_compact'); assertPair(h.requests[2].messages, 'after_compact');
  assert.equal(latest(h.manager).status, 'completed'); assert.equal(latest(h.manager).approvedAt, undefined);
  assert.deepEqual(h.dialogs.map(d => d.questionId), ['a', 'b']);
  assertNoNotices(h.manager); assert.deepEqual(h.errors, []); h.assertOffline();
});

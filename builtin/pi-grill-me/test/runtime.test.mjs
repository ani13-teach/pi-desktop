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
const bundle = join(bundleDir, 'extension.mjs');
await build({ entryPoints: [join(directory, '..', 'extension.ts')], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: bundle, logLevel: 'silent' });
const { default: register } = await import(pathToFileURL(bundle).href);

const marker = '当前分支：';
const textOf = message => typeof message.content === 'string' ? message.content :
  (message.content ?? []).filter(part => part.type === 'text').map(part => part.text).join('\n');
const stateOf = messages => {
  const blocks = messages.flatMap(message => typeof message.content === 'string' ? [message.content] :
    (message.content ?? []).filter(part => part.type === 'text').map(part => part.text)).filter(value => value.includes(marker));
  assert.ok(blocks.length <= 1, 'Each model request must contain at most one current-state block');
  return blocks.length ? JSON.parse(blocks[0].split(marker)[1]) : undefined;
};
const latest = manager => [...manager.getBranch()].reverse().find(entry => entry.type === 'custom' && entry.customType === 'grill-me/state')?.data;
const call = (id, args) => ({ type: 'toolCall', id, name: 'grill_clarify', arguments: args });

async function fixture(t, responses, select) {
  const cwd = await mkdtemp(join(agentDir, 'workspace-'));
  const manager = SessionManager.create(cwd, join(cwd, 'sessions'));
  const settings = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const models = await ModelRuntime.create({ authPath: join(cwd, 'auth.json'), modelsPath: null,
    modelsStorePath: join(cwd, 'models-cache.json'), allowModelNetwork: false, refreshOnCreate: false });
  await models.setRuntimeApiKey('anthropic', 'offline-runtime-fixture');
  const model = { id: 'grill-runtime-fixture', name: 'Offline runtime fixture', provider: 'anthropic', api: 'anthropic-messages',
    baseUrl: 'https://unused.invalid', reasoning: false, input: ['text'], contextWindow: 200000, maxTokens: 128,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, noExtensions: true,
    noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true, extensionFactories: [register] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const { session } = await createAgentSession({ cwd, agentDir, modelRuntime: models, model, thinkingLevel: 'off',
    sessionManager: manager, settingsManager: settings, resourceLoader: loader, tools: ['grill_clarify', 'grill_confirm'] });
  t.after(() => session.dispose());
  assert.ok(session instanceof AgentSession);
  assert.ok(session.extensionRunner instanceof ExtensionRunner);
  assert.ok(session.getActiveToolNames().includes('grill_clarify'));
  const errors = [], events = [], dialogs = [], requests = [];
  session.subscribe(event => events.push(structuredClone(event)));
  await session.bindExtensions({ mode: 'rpc', onError: error => errors.push(error), uiContext: {
    setStatus() {}, notify() {},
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
    const captured = await streamAnthropic(requestModel, context, {
      apiKey: 'offline-runtime-fixture', maxRetries: 0,
      onPayload(payload) { request.payload = structuredClone(payload); throw new Error('OFFLINE_PAYLOAD_CAPTURED'); },
      fetch() { networkCalls++; throw new Error('NETWORK_FORBIDDEN'); },
    }).result();
    assert.ok(request.payload, captured.errorMessage);
    assert.equal(captured.stopReason, 'error');
    assert.match(captured.errorMessage, /OFFLINE_PAYLOAD_CAPTURED/);
    const content = responses[index](request);
    const stopReason = content.some(part => part.type === 'toolCall') ? 'toolUse' : 'stop';
    const message = { role: 'assistant', api: requestModel.api, provider: requestModel.provider, model: requestModel.id,
      content, stopReason, timestamp: Date.now(), usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0,
        totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const stream = new AssistantMessageEventStream();
    stream.push({ type: 'start', partial: message });
    stream.push({ type: 'done', reason: stopReason, message });
    stream.end();
    return stream;
  };
  return { session, manager, requests, dialogs, events, errors,
    assertOffline: () => assert.equal(networkCalls, 0) };
}

function assertNoPersistedContext(manager, entries) {
  assert.ok(entries.some(entry => entry.type === 'message' && entry.message.role === 'assistant'));
  assert.equal(entries.some(entry => entry.customType === 'grill-me/context' || entry.message?.customType === 'grill-me/context'), false);
  assert.doesNotMatch(JSON.stringify(entries), /后台流程状态（数据/);
  assert.equal(manager.getEntries().some(entry => entry.customType === 'grill-me/context' || entry.message?.customType === 'grill-me/context'), false);
}

function assertPair(messages, id) {
  const assistant = messages.findIndex(message => message.role === 'assistant' && message.content.some(part => part.type === 'toolCall' && part.id === id));
  const results = messages.filter(message => message.role === 'toolResult' && message.toolCallId === id);
  assert.ok(assistant >= 0, 'Model-issued tool call must remain in context');
  assert.equal(results.length, 1);
  assert.equal(results[0].toolName, 'grill_clarify');
  assert.equal(results[0].isError, false);
  assert.ok(messages.indexOf(results[0]) > assistant);
}

test('real SDK prompt refreshes grill revision between model turns after real tool/UI commits without persisting projected context', { timeout: 30000 }, async t => {
  const query = '原始需求只出现在真实工具历史';
  const answer = '人工选择的独有答案';
  const question = '原始问题不能复制到动态状态';
  const h = await fixture(t, [
    () => [call('clarify-plan', { query, reason: '需要人工决定交付范围',
      stages: [{ stage_id: 'scope', title: '交付范围', questions_complete: false }], requirements_complete: false,
      questions: [{ question_id: 'delivery', stage_id: 'scope', question, options: [answer, '另一个选择'], recommendation: answer }] })],
    request => [call('clarify-complete', { session_id: stateOf(request.messages).session_id,
      stages: [{ stage_id: 'scope', title: '交付范围', questions_complete: true }], requirements_complete: true })],
    () => [{ type: 'text', text: '已完成人工确认。' }],
    () => [{ type: 'text', text: '已切回未批准分支。' }],
    () => [{ type: 'text', text: '新分支普通回复。' }],
  ], grill => {
    const kind = grill.screen === 'question' ? 'answer' : 'confirm';
    const action = grill.actions.find(item => item.kind === kind);
    assert.ok(action, `Expected human fixture action ${kind}`);
    return action.option;
  });
  await h.session.prompt('请澄清交付范围，再给出最终答复。');
  assert.equal(h.requests.length, 3, 'One prompt must run tool → model → tool → final model');
  assert.equal(h.session.getLastAssistantText(), '已完成人工确认。');
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.dialogs.map(dialog => dialog.screen), ['question', 'final-review']);
  const projected = h.requests.map(request => stateOf(request.messages));
  assert.equal(projected[0], undefined);
  assert.equal(projected[1].status, 'open');
  assert.equal(projected[2].status, 'archived');
  assert.notEqual(projected[1].revision, projected[2].revision);
  assert.equal(projected[1].session_id, projected[2].session_id);
  for (const [index, request] of h.requests.entries()) {
    assert.deepEqual(stateOf(request.payload.messages), projected[index], 'Actual provider payload must contain the latest state');
    assert.equal(projected[index]?.revision, request.snapshot?.revision);
    const dynamicBlocks = request.messages.filter(message => textOf(message).includes(marker));
    for (const block of dynamicBlocks) {
      for (const original of [query, question, answer]) assert.ok(!textOf(block).includes(original));
      assert.doesNotMatch(textOf(block), /"(?:query|questions|answer|answers|boundary)"/);
    }
    for (const message of request.payload.messages) {
      for (const part of message.content ?? []) {
        if (part.type === 'text' && part.text.includes(marker)) {
          for (const original of [query, question, answer]) assert.ok(!part.text.includes(original));
        }
      }
    }
    assert.doesNotMatch(JSON.stringify(request.payload.system), /当前分支：|grill_state/);
  }
  assertPair(h.requests[1].messages, 'clarify-plan');
  assertPair(h.requests[2].messages, 'clarify-plan');
  assertPair(h.requests[2].messages, 'clarify-complete');
  const finalPayload = h.requests[2].payload.messages;
  for (const id of ['clarify-plan', 'clarify-complete']) {
    assert.equal(finalPayload.flatMap(message => message.content ?? []).filter(part => part.type === 'tool_use' && part.id === id).length, 1);
    assert.equal(finalPayload.flatMap(message => message.content ?? []).filter(part => part.type === 'tool_result' && part.tool_use_id === id).length, 1);
  }
  assert.equal(latest(h.manager).questions[0].answer, answer);
  assert.ok(latest(h.manager).approvedAt);
  assert.ok(h.events.some(event => event.type === 'tool_execution_start' && event.toolName === 'grill_clarify'));
  assert.equal(h.events.filter(event => event.type === 'tool_execution_end').length, 2);
  const persisted = (await readFile(h.manager.getSessionFile(), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assertNoPersistedContext(h.manager, persisted);
  assert.doesNotMatch(JSON.stringify(h.session.messages), /grill-me\/context|后台流程状态（数据/);
  assert.ok(persisted.some(entry => entry.type === 'custom' && entry.customType === 'grill-me/state' && entry.data.revision === projected[2].revision));

  const openEntry = h.manager.getEntries().find(entry => entry.type === 'custom' && entry.data?.revision === projected[1].revision);
  assert.ok(openEntry);
  assert.equal((await h.session.navigateTree(openEntry.id, { summarize: false })).cancelled, false);
  await h.session.prompt('只讨论当前分支，不要推进问答。');
  assert.equal(h.requests.length, 4);
  assert.deepEqual(stateOf(h.requests[3].messages), projected[1], 'Returning to the old branch must restore its open revision, not the abandoned approval');
  assert.deepEqual(stateOf(h.requests[3].payload.messages), projected[1]);
  assert.ok(!JSON.stringify(h.requests[3].payload).includes(projected[2].revision));

  const rootSystem = h.manager.getEntries().find(entry => entry.type === 'message' && entry.message.role === 'system');
  assert.ok(rootSystem);
  assert.equal((await h.session.navigateTree(rootSystem.id, { summarize: false })).cancelled, false);
  await h.session.prompt('这是新分支的普通讨论。');
  assert.equal(h.requests.length, 5);
  assert.equal(stateOf(h.requests[4].messages), undefined);
  assert.equal(stateOf(h.requests[4].payload.messages), undefined);
  assert.equal(h.session.getLastAssistantText(), '新分支普通回复。');
  assert.equal(latest(h.manager), undefined);
  assert.deepEqual(h.errors, []);
  assertNoPersistedContext(h.manager, (await readFile(h.manager.getSessionFile(), 'utf8')).trim().split('\n').map(line => JSON.parse(line)));
  h.assertOffline();
});

test('ordinary new SDK prompt has no grill context or workflow state', { timeout: 30000 }, async t => {
  const h = await fixture(t, [() => [{ type: 'text', text: '普通回复。' }]], () => { throw new Error('Ordinary prompt must not open a dialog'); });
  await h.session.prompt('你好，请直接回复。');
  assert.equal(h.requests.length, 1);
  assert.equal(h.session.getLastAssistantText(), '普通回复。');
  assert.equal(stateOf(h.requests[0].messages), undefined);
  assert.equal(stateOf(h.requests[0].payload.messages), undefined);
  assert.equal(latest(h.manager), undefined);
  assert.deepEqual(h.dialogs, []);
  assert.deepEqual(h.errors, []);
  assert.doesNotMatch(JSON.stringify(h.session.messages), /grill-me\/context|后台流程状态（数据/);
  assertNoPersistedContext(h.manager, (await readFile(h.manager.getSessionFile(), 'utf8')).trim().split('\n').map(line => JSON.parse(line)));
  h.assertOffline();
});

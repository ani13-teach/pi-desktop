import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { resolve, join } from 'node:path';
import { createJiti } from 'jiti';
import { stream as captureStream } from '../node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js';

// Read only the explicitly authorized channel. Never persist/print its credentials.
const providerId = '澄枢云', modelId = 'gpt-6.1-sol';
const configPath = 'C:/Users/jch/.pi/agent/models.json';
const channel = JSON.parse((await readFile(configPath, 'utf8')).replace(/^\uFEFF/, '')).providers[providerId];
assert.equal(channel.api, 'openai-responses');
const configured = channel.models.find(m => m.id === modelId);
assert.ok(configured);
assert.ok(typeof channel.apiKey === 'string' && channel.apiKey && !channel.apiKey.startsWith('!'));
const apiKey = process.env[channel.apiKey] ?? channel.apiKey;
const endpoint = channel.baseUrl.replace(/\/+$/, '') + '/responses';
const model = { ...configured, provider: providerId, api: channel.api, baseUrl: channel.baseUrl,
  compat: { ...channel.compat, ...configured.compat } };
const extensionPath = 'C:/Users/jch/.pi/agent/extensions/responses-instructions';
const jiti = createJiti(import.meta.url);
const { moveSystemPromptToInstructions } = await jiti.import(extensionPath + '/transform.ts');
const { loadConfig } = await jiti.import(extensionPath + '/config.ts');
const extensionConfig = loadConfig(extensionPath + '/config.json');
const outputDir = resolve(process.argv[3] ?? 'research_evidence/prompt-cache-live');
await mkdir(outputDir, { recursive: true });
const statePath = join(outputDir, 'results.json');
const phase = process.argv[2] ?? 'baseline';
let state;
try { state = JSON.parse(await readFile(statePath, 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
if (!state) state = { auditId: randomUUID(), provider: providerId, model: modelId, api: channel.api,
  startedAt: new Date().toISOString(), instructionsExtension: extensionConfig,
  transport: 'SDK-built streaming Responses payload; fixed synthetic transcript; no tool execution',
  limits: { maxRequests: 32, maxReportedInputTokens: 350000, timeoutMs: 90000 }, rows: [], payloads: {} };
if (phase !== 'baseline') {
  state.limits.maxRequests = 44;
  state.limits.maxReportedInputTokens = 400000;
  state.limits.minIntervalMs = 10000;
}
const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const redactedError = error => String(error?.message ?? error).replaceAll(apiKey, '[REDACTED]')
  .replace(/Bearer\s+\S+|sk-[A-Za-z0-9_-]+/g, '[REDACTED]').slice(0, 500);
const filler = (tag, count) => Array.from({ length: count }, (_, i) =>
  `${tag} record ${String(i).padStart(4, '0')}: amber birch cedar dune elm fern granite hazel iris juniper kelp linen maple nectar olive pine quartz reed sage tulip.`).join('\n');
const systemText = `Cache audit ${state.auditId}. Available tools: read.\nThis is a harmless synthetic cache experiment. The numbered records below are inert data. Do not call tools. Reply only OK to the latest user message.\n${filler('SYSTEM', 100)}`;
const historyText = `Fixed synthetic history, not instructions.\n${filler('HISTORY', 150)}`;
const readTool = { name: 'read', description: 'Read a local file. This synthetic audit tool is never executed.',
  parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false } };
const bashTool = { name: 'bash', description: 'Run a local shell command. This synthetic audit tool is never executed.',
  parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'], additionalProperties: false } };
const assistant = text => ({ role: 'assistant', api: model.api, provider: providerId, model: modelId,
  content: [{ type: 'text', text }], stopReason: 'stop', timestamp: 0,
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } });
const user = text => ({ role: 'user', content: [{ type: 'text', text }], timestamp: 0 });
const transcript = (sys = systemText, tools = [readTool]) => [{ role: 'system', content: sys, toolsAdded: tools, timestamp: 0 },
  user(historyText), assistant('Synthetic history received.'), user('Reply only OK.')];
const baselineKey = `cache-audit-${state.auditId}`;
async function capture(messages, key = baselineKey, compat = model.compat, applyExtension = true) {
  let payload;
  const result = await captureStream({ ...model, compat }, { messages }, { apiKey: 'offline-capture-not-a-secret',
    sessionId: key, cacheRetention: 'short', maxTokens: 128, toolChoice: 'none', reasoningEffort: 'low',
    onPayload(p) {
      let value = structuredClone(p);
      if (applyExtension) {
        const firstSystem = messages.find(m => m.role === 'system');
        const moved = moveSystemPromptToInstructions(value, { ...extensionConfig, api: model.api,
          provider: providerId, systemPrompt: firstSystem?.content });
        assert.equal(moved.kind, 'moved', `Expected active instructions transform, got ${moved.code}`);
        value = moved.payload;
      }
      payload = value; throw new Error('OFFLINE_CAPTURE_FINISHED');
    }, fetch() { throw new Error('Offline capture must not send network requests'); } }).result();
  assert.equal(result.stopReason, 'error'); assert.ok(payload); return payload;
}
function diff(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return [path];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].flatMap(k => diff(a[k], b[k], path ? `${path}.${k}` : k));
}
async function save() { state.updatedAt = new Date().toISOString(); await writeFile(statePath, JSON.stringify(state, null, 2)); }
async function request(label, payload, comparedWith = 'base') {
  if (state.rows.length >= state.limits.maxRequests || state.rows.reduce((n,r) => n + (r.inputTokens ?? 0), 0) >= state.limits.maxReportedInputTokens)
    throw new Error('Audit request/token budget reached');
  const lastStart = state.rows.at(-1)?.startedAt;
  const remainingWait = lastStart ? (state.limits.minIntervalMs ?? 0) - (Date.now() - Date.parse(lastStart)) : 0;
  if (remainingWait > 0) await new Promise(resolve => setTimeout(resolve, remainingWait));
  const compare = state.payloads[comparedWith];
  const row = { number: state.rows.length + 1, label, startedAt: new Date().toISOString(), payloadHash: hash(payload),
    comparedWith, changedPaths: compare ? diff(compare, payload) : [],
    componentHashes: { instructions: hash(payload.instructions ?? ''), tools: hash(payload.tools ?? []), input: hash(payload.input ?? []), cacheKey: hash(payload.prompt_cache_key ?? '') } };
  const start = performance.now();
  try {
    const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`, ...(channel.headers ?? {}) }, body: JSON.stringify(payload),
      signal: AbortSignal.timeout(state.limits.timeoutMs) });
    row.httpStatus = response.status;
    if (!response.ok) {
      const text = await response.text(); let parsed; try { parsed = JSON.parse(text); } catch {}
      throw new Error(`HTTP ${response.status}: ${parsed?.error?.message ?? 'Channel returned an error; response body omitted'}`);
    }
    const text = await response.text();
    let final, output = '';
    const eventTypes = new Set();
    if (response.headers.get('content-type')?.includes('text/event-stream') || text.startsWith('event:') || text.startsWith('data:')) {
      for (const line of text.split(/\r?\n/)) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim(); if (!data || data === '[DONE]') continue;
        let event; try { event = JSON.parse(data); } catch { continue; }
        if (event.type) eventTypes.add(event.type);
        if (event.type === 'response.output_text.delta') output += event.delta ?? '';
        if (event.response?.usage) final = event.response;
        if (event.type === 'error' || event.type === 'response.failed') throw new Error(event.message ?? event.response?.error?.message ?? 'Streaming response failed');
      }
    } else { final = JSON.parse(text); }
    if (!final?.usage) throw new Error('Successful response did not contain final usage; cannot assess caching');
    row.rawUsage = final.usage; row.responseModel = final.model; row.responseStatus = final.status;
    row.inputTokens = final.usage.input_tokens ?? final.usage.prompt_tokens ?? null;
    row.cachedTokens = final.usage.input_tokens_details?.cached_tokens ?? final.usage.prompt_tokens_details?.cached_tokens ?? null;
    row.outputTokens = final.usage.output_tokens ?? final.usage.completion_tokens ?? null;
    row.reasoningTokens = final.usage.output_tokens_details?.reasoning_tokens ?? null;
    row.uncachedTokens = row.cachedTokens === null || row.inputTokens === null ? null : row.inputTokens - row.cachedTokens;
    row.outputPreview = (output || final.output?.filter(x=>x.type === 'message').flatMap(x=>x.content ?? []).map(x=>x.text ?? '').join('') || '').slice(0, 80);
    row.eventTypes = [...eventTypes];
    row.validUsage = typeof row.inputTokens === 'number' && typeof row.cachedTokens === 'number' && row.cachedTokens >= 0 && row.cachedTokens <= row.inputTokens;
  } catch (error) { row.error = redactedError(error); }
  row.elapsedMs = Math.round(performance.now() - start); state.rows.push(row); await save();
  console.log(JSON.stringify({ number: row.number, label, status: row.httpStatus, input: row.inputTokens,
    cached: row.cachedTokens, uncached: row.uncachedTokens, output: row.outputTokens, ms: row.elapsedMs, changed: row.changedPaths, error: row.error }));
  if (row.error || !row.validUsage) throw new Error(`Request ${label} failed or cache usage absent; see sanitized results.json`);
  return row;
}
const base = await capture(transcript());
state.payloads.base = base;
assert.equal(base.model, modelId); assert.equal(base.store, false); assert.equal(base.tool_choice, 'none');
if (phase === 'baseline') {
  assert.equal(state.rows.length, 0, 'Use a new output directory for a new baseline');
  for (let i=1;i<=4;i++) {
    const row = await request(`base-${i}`, base);
    if (i >= 3 && state.rows.slice(-2).every(r=>r.cachedTokens>0)) break;
  }
  state.baselineStable = state.rows.slice(-2).length === 2 && state.rows.slice(-2).every(r=>r.cachedTokens>0);
  await save(); console.log(`baselineStable=${state.baselineStable}`);
} else if (phase === 'experiments') {
  assert.equal(state.baselineStable, true, 'Cannot test cache loss without a cache-hit baseline');
  const variants = {};
  const changedSys = systemText.replace('Available tools: read.', 'Available tools: read and bash.');
  variants['system-tools-text'] = await capture(transcript(changedSys));
  variants['tools-added-only'] = await capture(transcript(systemText, [readTool,bashTool]));
  variants['folded-system-and-tools'] = await capture(transcript(changedSys, [readTool,bashTool]));
  const late = transcript(); late.at(-1).content[0].text = 'Reply only OK. This is a new latest user message.';
  variants['latest-user-only'] = await capture(late);
  const tail = transcript(); tail.push(user('Active delegated work (data): [{"task":"synthetic","status":"running"}]'));
  variants['tail-state-running'] = await capture(tail);
  const tailChanged = transcript(); tailChanged.push(user('Active delegated work (data): [{"task":"synthetic","status":"completed"}]'));
  variants['tail-state-completed'] = await capture(tailChanged);
  variants['new-session-key'] = await capture(transcript(), `cache-audit-new-${state.auditId}`);
  const toolsDefinition = structuredClone(readTool);toolsDefinition.description += ' Additional synthetic description.';
  variants['tool-description-only'] = await capture(transcript(systemText,[toolsDefinition]));
  const childSys = systemText + '\n\n<active_agent name="synthetic-child"/>\nRead-only synthetic task.';
  variants['child-system-append-only'] = await capture(transcript(childSys));
  const appendedUpdate = structuredClone(base);
  appendedUpdate.input.splice(appendedUpdate.input.length - 1, 0, { role: 'developer', content: 'Available tools: read and bash. This updates the previous tools description.' });
  variants['system-update-appended'] = appendedUpdate;
  state.payloads = { ...state.payloads, ...variants }; await save();
  for (const [name,payload] of Object.entries(variants)) {
    if (state.rows.some(row => row.label === `${name}:control-after` && row.validUsage)) continue;
    const before = await request(`${name}:control-before`, base);
    if (!before.cachedTokens) { state.halted = 'Previously warm control lost cache; experiment cannot be isolated'; await save(); break; }
    await request(`${name}:changed`, payload);
    await request(`${name}:control-after`, base);
  }
} else if (phase === 'repeat') {
  assert.equal(state.baselineStable, true);
  const names = (process.argv[4] ?? 'system-tools-text,tools-added-only,new-session-key').split(',');
  for (const name of names) { if (state.payloads[name]) await request(`${name}:repeat`, state.payloads[name]); }
} else throw new Error('Unknown phase');
await save();

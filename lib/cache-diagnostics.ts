import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import type { Api, AssistantMessage, Model, StreamOptions } from "@earendil-works/pi-ai";
import { getOpenAICodexWebSocketDebugStats } from "@earendil-works/pi-ai/api/openai-codex-responses";
import { describeFailure, type FailurePhase } from "./cache-diagnostics-error";
import { CacheSummary } from "./cache-diagnostics-summary";

type Json = Record<string, any>;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value) ?? "undefined").digest("hex");
const object = (value: unknown): Json => value && typeof value === "object" ? value as Json : {};
export const CACHE_LOG_MAX_BYTES = 100 * 1024 * 1024;
const FILE_BYTES = 10 * 1024 * 1024;
const FILE_COUNT = 11;
const QUEUE_BYTES = 4 * 1024 * 1024;
const ROUTE_HEADER = /^(x-(session-id|session-affinity|request-id|correlation-id|route[-\w]*|routing[-\w]*|cache[-\w]*|upstream[-\w]*|backend[-\w]*|served-by)|session[_-]id|conversation[_-]id|request-id|traceparent|cf-ray|anthropic-beta|openai-beta|x-stainless-retry-count|retry-after|age|via|server|cache-control)$/i;
const SECRET_HEADER = /authorization|cookie|api[-_]?key|token|secret|credential|password/i;
const CACHE_KEY_PATHS = new Set(["prompt_cache_key", "prompt_cache_retention", "cachedContent", "cacheId", "previous_response_id", "session_id", "sessionId", "cache_key", "config.cachedContent", "config.cacheId"]);
const STABLE_SECTIONS = new Set(["system", "instructions", "systemInstruction", "tools", "toolConfig", "config.systemInstruction", "config.tools", "config.toolConfig"]);

function redactor(secrets: unknown[]) {
  const values = secrets.filter((v): v is string => typeof v === "string" && v.length >= 4);
  return (value: unknown) => {
    let text = String(value ?? "");
    for (const secret of values) text = text.split(secret).join("[redacted]");
    return text.replace(/Bearer\s+[^\s,;]+|\bsk-[\w-]+/gi, "[redacted]");
  };
}

export function describeHeaders(headers: HeadersInit | Record<string, string | null> | undefined, clean = redactor([])) {
  const result: Json = {};
  const entries = headers instanceof Headers ? [...headers.entries()] : Array.isArray(headers) ? headers : Object.entries(headers ?? {});
  for (const [name, value] of entries) {
    const key = name.toLowerCase();
    result[key] = value === null ? { suppressed: true } : SECRET_HEADER.test(key) ? { redacted: true, present: true, sha256: hash(value) }
      : ROUTE_HEADER.test(key) ? { value: clean(value), sha256: hash(value) }
        : { sha256: hash(value), characters: String(value).length };
  }
  return result;
}

function endpoint(value: string, clean: (v: unknown) => string) {
  try { const url = new URL(value); return clean(url.origin + url.pathname); }
  catch { return null; }
}

export function describePayload(value: unknown, clean = redactor([])) {
  // Compare only fields that survive JSON serialization, without changing the SDK object.
  const payload = object(JSON.parse(JSON.stringify(value) ?? "null"));
  const markers: Json[] = [];
  const keys: Json[] = [];
  const visit = (node: unknown, path: string) => {
    if (!node || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node)) {
      const location = path ? `${path}.${key}` : key;
      if (child === undefined) continue;
      if (key === "cache_control" || key === "cachePoint") {
        const marker = object(child);
        markers.push({ path: location, type: marker.type ?? null, ttl: marker.ttl ?? null,
          effectiveTtl: marker.ttl ?? (marker.type === "ephemeral" ? "5m" : null), sha256: hash(child) });
      } else if (CACHE_KEY_PATHS.has(location) && (typeof child === "string" || typeof child === "number")) {
        keys.push({ path: location, value: clean(child), sha256: hash(child) });
      } else if (!["input_schema", "parameters", "properties", "$defs", "definitions"].includes(key)) visit(child, location);
    }
  };
  visit(payload, "");
  keys.sort((a, b) => a.path.localeCompare(b.path));
  const sections: Json = {};
  const sectionValues = Object.fromEntries([
    ...["instructions", "system", "tools", "toolConfig", "systemInstruction", "generationConfig", "messages", "input", "contents", "inferenceConfig"].map(key => [key, payload[key]]),
    ...["systemInstruction", "tools", "toolConfig", "generationConfig", "thinkingConfig"].map(key => [`config.${key}`, object(payload.config)[key]]),
  ]);
  for (const [key, value] of Object.entries(sectionValues)) {
    if (value === undefined) continue;
    const items = Array.isArray(value) ? value : [value];
    sections[key] = { sha256: hash(value), bytes: Buffer.byteLength(JSON.stringify(value)),
      items: items.map((item: unknown, index: number) => {
        const entry = object(item);
        const blocks = entry.content ?? entry.parts;
        return { index, role: entry.role ?? entry.type ?? null, sha256: hash(item), bytes: Buffer.byteLength(JSON.stringify(item)),
          ...(Array.isArray(blocks) ? { blocks: blocks.map((block, blockIndex) => ({ index: blockIndex, type: object(block).type ?? null, sha256: hash(block), bytes: Buffer.byteLength(JSON.stringify(block)) })) } : {}) };
      }) };
  }
  const excluded = new Set([...Object.keys(sections), "model", ...CACHE_KEY_PATHS, "config"]);
  const configParameters = Object.entries(object(payload.config)).filter(([key]) => !sections[`config.${key}`] && !CACHE_KEY_PATHS.has(`config.${key}`));
  const parameters = Object.fromEntries([
    ...Object.entries(payload).filter(([key]) => !excluded.has(key)),
    ...configParameters.map(([key, value]) => [`config.${key}`, value]),
  ].map(([key, v]) => [key, { sha256: hash(v) }]));
  return { sha256: hash(payload), bytes: Buffer.byteLength(JSON.stringify(payload)), sections, parameters, markers, keys };
}

function comparePayload(previous: Json | undefined, current: Json) {
  if (!previous) return { baseline: "unavailable", changedSections: [], firstChangedItems: {} };
  const changedSections: string[] = [], firstChangedItems: Json = {};
  for (const name of new Set([...Object.keys(previous.sections), ...Object.keys(current.sections)])) {
    const a = previous.sections[name], b = current.sections[name];
    if (a?.sha256 === b?.sha256) continue;
    changedSections.push(name);
    const oldItems = a?.items ?? [], newItems = b?.items ?? [];
    let prefix = 0;
    while (prefix < oldItems.length && prefix < newItems.length && oldItems[prefix].sha256 === newItems[prefix].sha256) prefix++;
    firstChangedItems[name] = { index: prefix, commonPrefixItems: prefix, previousItems: oldItems.length, currentItems: newItems.length,
      appendOnly: prefix === oldItems.length && newItems.length > oldItems.length };
  }
  return { baseline: "available", identical: previous.sha256 === current.sha256, changedSections, firstChangedItems,
    cacheKeysChanged: hash(previous.keys) !== hash(current.keys), breakpointsChanged: hash(previous.markers) !== hash(current.markers),
    parametersChanged: hash(previous.parameters) !== hash(current.parameters) };
}

// Keep numeric usage fields only; provider events can contain complete user and model text.
function numericTree(value: unknown, depth = 0): unknown {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (!value || typeof value !== "object" || depth > 8) return undefined;
  const entries = Object.entries(value).flatMap(([key, v]) => {
    const n = numericTree(v, depth + 1); return n === undefined ? [] : [[key, n]];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export class CacheDiagnostics {
  readonly runId = randomUUID();
  private sequence = 0;
  private tail: Promise<unknown> = Promise.resolve();
  private queuedBytes = 0;
  private droppedEvents = 0;
  private writeErrors = 0;
  private baselines = new Map<string, { id: string; time: number; payload: Json; bytes: number }>();
  private baselineBytes = 0;
  private active = new Set<string>();
  private sessions = new Map<string, { requestId: string; identity: string; time: number }>();
  readonly directory: string;
  constructor(agentDir: string, private fileBytes = FILE_BYTES, private fileCount = FILE_COUNT, private maxBytes = CACHE_LOG_MAX_BYTES) {
    this.directory = join(agentDir, "logs", "cache-diagnostics");
    this.record("recorder.start", { pid: process.pid, node: process.version });
  }
  record(type: string, data: Json) {
    try {
      const line = JSON.stringify({ time: new Date().toISOString(), runId: this.runId, sequence: ++this.sequence, type, ...data }) + "\n";
      const size = Buffer.byteLength(line);
      if (size > this.maxBytes || size + this.queuedBytes > QUEUE_BYTES) { this.droppedEvents++; return; }
      this.queuedBytes += size;
      this.tail = this.tail.then(async () => {
        await mkdir(this.directory, { recursive: true, mode: 0o700 });
        const path = join(this.directory, "cache.jsonl");
        const bytes = await stat(path).then(s => s.size, error => { if (error.code === "ENOENT") return 0; throw error; });
        if (bytes >= this.fileBytes) {
          await rm(join(this.directory, `cache.${this.fileCount - 1}.jsonl`), { force: true });
          for (let i = this.fileCount - 2; i >= 0; i--) {
            await rename(join(this.directory, i ? `cache.${i}.jsonl` : "cache.jsonl"), join(this.directory, `cache.${i + 1}.jsonl`))
              .catch(error => { if (error.code !== "ENOENT") throw error; });
          }
        }
        await this.prune(size);
        await appendFile(path, line, { encoding: "utf8", mode: 0o600 });
      }).catch(() => { this.writeErrors++; }).finally(() => { this.queuedBytes -= size; });
    } catch { this.droppedEvents++; }
  }
  private async prune(reserveBytes = 0) {
    const files = await Promise.all(Array.from({ length: this.fileCount }, async (_, i) => {
      const path = join(this.directory, i ? `cache.${i}.jsonl` : "cache.jsonl");
      const size = await stat(path).then(s => s.size, error => { if (error.code === "ENOENT") return 0; throw error; });
      return { path, size };
    }));
    let excess = files.reduce((sum, f) => sum + f.size, 0) + reserveBytes - this.maxBytes;
    for (const file of files.reverse()) {
      if (excess <= 0) break;
      if (!file.size) continue;
      if (file.size <= excess) { await rm(file.path, { force: true }); excess -= file.size; continue; }
      const bytes = await readFile(file.path);
      const newline = bytes.indexOf(10, excess - 1);
      const removed = newline < 0 ? bytes.length : newline + 1;
      await writeFile(file.path, bytes.subarray(removed), { mode: 0o600 });
      excess -= removed;
    }
  }
  private observe(id: string, scope: string, payload: unknown, source: string, clean: (v: unknown) => string,
    previous: { id: string; time: number; payload: Json } | undefined) {
    const snapshot = describePayload(payload, clean), now = Date.now();
    const comparison = comparePayload(previous?.payload, snapshot);
    this.record("request.payload", { requestId: id, source, ...snapshot, previousRequestId: previous?.id ?? null,
      sincePreviousMs: previous ? now - previous.time : null, comparison });
    const baselineKey = `${scope}:${source}`;
    this.baselineBytes -= this.baselines.get(baselineKey)?.bytes ?? 0;
    this.baselines.delete(baselineKey);
    const bytes = Buffer.byteLength(JSON.stringify(snapshot));
    this.baselines.set(baselineKey, { id, time: now, payload: snapshot, bytes });
    this.baselineBytes += bytes;
    while (this.baselines.size > 256 || this.baselineBytes > 16 * 1024 * 1024) {
      const key = this.baselines.keys().next().value!;
      this.baselineBytes -= this.baselines.get(key)!.bytes; this.baselines.delete(key);
    }
    return comparison;
  }
  begin<T extends StreamOptions>(model: Model<Api>, options?: T) {
    const id = randomUUID(), started = Date.now();
    const secretValues = [options?.apiKey, ...Object.entries({ ...model.headers, ...options?.headers }).filter(([key]) => SECRET_HEADER.test(key)).map(([, value]) => value)];
    const clean = redactor(secretValues);
    const base = endpoint(model.baseUrl, clean);
    const sessionKey = hash(options?.sessionId ?? id);
    const identity = hash([model.provider, model.id, model.api, base]);
    const scope = hash([sessionKey, identity]);
    const previousHook = this.baselines.get(`${scope}:provider-hook`), previousWire = this.baselines.get(`${scope}:http-wire`);
    const previousSession = this.sessions.get(sessionKey);
    const websocketBefore = model.api === "openai-codex-responses" && options?.sessionId ? getOpenAICodexWebSocketDebugStats(options.sessionId) : undefined;
    this.sessions.delete(sessionKey);
    this.sessions.set(sessionKey, { requestId: id, identity, time: started });
    if (this.sessions.size > 512) this.sessions.delete(this.sessions.keys().next().value!);
    let attempts = 0, rawUsageCount = 0, responseObserved = false, finished = false;
    let lastHttpStatus: number | undefined, transportFailure: ReturnType<typeof describeFailure> | undefined;
    let currentPhase: FailurePhase = "request-setup";
    const failurePhase = () => currentPhase;
    const requestIdentity = { purpose: options?.sessionId?.startsWith("pi-automode-") ? "automode" : "conversation",
      provider: clean(model.provider), model: clean(model.id), api: model.api };
    const observations = new Set<string>();
    let hookComparison: Json | undefined, wireComparison: Json | undefined;
    const usageParts: Json = {};
    this.active.add(id);
    this.record("request.start", { requestId: id, sessionId: options?.sessionId ? clean(options.sessionId) : null,
      ...requestIdentity, endpoint: base,
      previousSessionRequestId: previousSession?.requestId ?? null, identityChanged: previousSession ? previousSession.identity !== identity : null,
      sincePreviousSessionRequestMs: previousSession ? started - previousSession.time : null,
      cacheRetention: options?.cacheRetention ?? null, environmentRetention: options?.env?.PI_CACHE_RETENTION ?? process.env.PI_CACHE_RETENTION ?? null,
      transport: options?.transport ?? "default", compat: Object.fromEntries(Object.entries(model.compat ?? {}).map(([k, v]) => [k, typeof v === "boolean" || typeof v === "number" ? v : { sha256: hash(v), ...(typeof v === "string" && /^(sessionAffinityFormat)$/.test(k) ? { value: clean(v) } : {}) }])), compatSha256: hash(model.compat),
      configuredHeaders: describeHeaders({ ...model.headers, ...options?.headers }, clean) });
    const safe = (work: () => void) => { try { work(); } catch { this.droppedEvents++; } };
    const wrapped = { ...options,
      onPayload: async (payload: unknown, actual: Model<Api>) => {
        const transformed = await options?.onPayload?.(payload, actual);
        currentPhase = "waiting-response";
        safe(() => {
          const finalPayload = transformed === undefined ? payload : transformed;
          hookComparison = this.observe(id, scope, finalPayload, "provider-hook", clean, previousHook);
        });
        return transformed;
      },
      onResponse: async (response: { status: number; headers: Record<string, string> }, actual: Model<Api>) => {
        safe(() => { currentPhase = "reading-response"; responseObserved = true; lastHttpStatus = response.status; this.record("response.headers", { requestId: id, source: "provider-hook", status: response.status, headers: describeHeaders(response.headers, clean) }); });
        await options?.onResponse?.(response, actual);
      },
      onProviderStreamEvent: async (event: unknown, actual: Model<Api>) => {
        safe(() => {
          currentPhase = "reading-response";
          const e = object(event);
          if (e.error || e.type === "error" || e.type === "response.failed") {
            transportFailure = describeFailure(e.error ?? e.response?.error ?? e, { phase: failurePhase(), httpStatus: lastHttpStatus });
          }
          for (const [path, value] of [["usage", e.usage], ["message.usage", e.message?.usage], ["response.usage", e.response?.usage], ["usageMetadata", e.usageMetadata], ["metadata.usage", e.metadata?.usage]] as const) {
            if (!value) continue;
            const usage = numericTree(value);
            if (usage) { rawUsageCount++; Object.assign(usageParts, usage); this.record("response.usage", { requestId: id, eventType: clean(e.type ?? "chunk"), path, usage }); }
          }
        });
        await options?.onProviderStreamEvent?.(event, actual);
      },
    } as T;
    // These adapters explicitly reject a custom fetch, or use a different signed transport.
    if (["openai-responses", "openai-completions", "openai-codex-responses", "azure-openai-responses", "anthropic-messages", "pi-messages", "mistral-conversations"].includes(model.api)) {
      const send = options?.fetch ?? globalThis.fetch;
      wrapped.fetch = (async (input, init) => {
        const attempt = ++attempts;
        currentPhase = "waiting-response";
        lastHttpStatus = undefined;
        transportFailure = undefined;
        safe(() => {
          const headers = new Headers(input instanceof Request ? input.headers : undefined);
          new Headers(init?.headers).forEach((v, k) => headers.set(k, v));
          const url = input instanceof Request ? input.url : String(input);
          const affinity = ["x-session-id", "x-session-affinity", "session_id", "session-id", "conversation_id", "x-conversation-id"];
          const annotations = affinity.filter(name => headers.has(name)).map(name => ({ name,
            matchesSessionId: options?.sessionId ? headers.get(name) === options.sessionId : null }));
          if (annotations.some(a => a.matchesSessionId === false)) observations.add("route-session-header-mismatch");
          this.record("request.wire", { requestId: id, attempt, endpoint: endpoint(url, clean), method: init?.method ?? (input instanceof Request ? input.method : "GET"), headers: describeHeaders(headers, clean),
            routeAnnotations: { affinityHeaders: annotations, sessionIdProvided: !!options?.sessionId,
              affinityHeaderPresent: annotations.length > 0, conflictingSessionHeaders: annotations.filter(a => a.matchesSessionId === false).map(a => a.name) } });
          if (typeof init?.body === "string") {
            try { wireComparison = this.observe(id, scope, JSON.parse(init.body), "http-wire", clean, previousWire); }
            catch { this.record("request.body-unavailable", { requestId: id, attempt }); }
          }
        });
        try {
          const response = await send(input, init);
          safe(() => { currentPhase = "reading-response"; responseObserved = true; lastHttpStatus = response.status; this.record("response.headers", { requestId: id, attempt, source: "http-wire", status: response.status, headers: describeHeaders(response.headers, clean) }); });
          return response;
        } catch (error) {
          safe(() => {
            transportFailure = describeFailure(error, { phase: failurePhase(), httpStatus: lastHttpStatus,
              aborted: options?.signal?.aborted === true, abortReason: options?.signal?.reason });
            this.record("request.transport-error", { requestId: id, attempt, aborted: options?.signal?.aborted === true, error: transportFailure });
          });
          throw error;
        }
      }) as typeof fetch;
    }
    return { options: wrapped, finish: (message?: AssistantMessage, error?: unknown) => safe(() => {
      if (finished) return;
      finished = true;
      this.active.delete(id);
      const websocketAfter = model.api === "openai-codex-responses" && options?.sessionId ? getOpenAICodexWebSocketDebugStats(options.sessionId) : undefined;
      if (websocketAfter) {
        const counters = ["requests", "connectionsCreated", "connectionsReused", "cachedContextRequests", "fullContextRequests", "deltaRequests", "websocketFailures", "sseFallbacks"] as const;
        this.record("request.websocket", { requestId: id, source: "sdk-session-counters",
          counters: numericTree(websocketAfter), delta: Object.fromEntries(counters.map(k => [k, websocketAfter[k] - (websocketBefore?.[k] ?? 0)])),
          previousResponseId: websocketAfter.lastPreviousResponseId ? clean(websocketAfter.lastPreviousResponseId) : null,
          fallbackActive: websocketAfter.websocketFallbackActive ?? false, handshakeHeadersObserved: false,
          sessionCountersMayOverlap: this.active.size > 0 });
      }
      const raw = usageParts;
      const reportedRead = raw.cache_read_input_tokens ?? raw.input_tokens_details?.cached_tokens ?? raw.prompt_tokens_details?.cached_tokens ?? raw.cachedContentTokenCount ?? raw.cacheReadInputTokens;
      const reportedWrite = raw.cache_creation_input_tokens ?? raw.cacheWriteInputTokens;
      if (!rawUsageCount) observations.add("raw-usage-unavailable");
      if (!responseObserved) observations.add("response-headers-unavailable");
      if (!attempts) observations.add("http-wire-unobserved");
      if (typeof reportedRead === "number" && reportedRead < 0) observations.add("invalid-cache-read-count");
      if (typeof reportedWrite === "number" && reportedWrite < 0) observations.add("invalid-cache-write-count");
      const comparison = wireComparison ?? hookComparison;
      if (comparison?.changedSections.some((section: string) => STABLE_SECTIONS.has(section))) observations.add("stable-prefix-section-changed");
      if (comparison?.cacheKeysChanged) observations.add("cache-key-changed");
      if (comparison?.breakpointsChanged) observations.add("cache-breakpoints-changed");
      const stopReason = message?.stopReason ?? "exception";
      const failed = error !== undefined || ["error", "aborted", "exception"].includes(stopReason);
      let failure = failed ? describeFailure(error ?? message?.errorMessage, {
        phase: failurePhase(), httpStatus: lastHttpStatus, stopReason,
        aborted: options?.signal?.aborted === true, abortReason: options?.signal?.reason,
      }) : null;
      if (failure && failure.category === "unknown" && transportFailure) failure = transportFailure;
      this.record("request.end", { requestId: id, ...requestIdentity,
        comparisonSource: wireComparison ? "http-wire" : hookComparison ? "provider-hook" : null,
        observations: [...observations], durationMs: Date.now() - started, attempts, responseObserved, rawUsageCount,
        wireObserved: attempts > 0, stopReason, error: failure, normalizedUsage: numericTree(message?.usage),
        cacheRead: { state: typeof reportedRead !== "number" ? "not-reported" : reportedRead < 0 ? "invalid" : reportedRead > 0 ? "hit" : "zero", tokens: reportedRead ?? null },
        cacheWrite: { state: typeof reportedWrite !== "number" ? "not-reported" : reportedWrite < 0 ? "invalid" : reportedWrite > 0 ? "write" : "zero", tokens: reportedWrite ?? null } });
    }) };
  }
  async flush() { await this.tail; }
  async exportTo(filePath: string) {
    const pending = this.tail.then(async () => {
      const temporary = `${filePath}.${randomUUID()}.tmp`;
      const file = await open(temporary, "wx", 0o600);
      let events = 0, malformedLines = 0;
      const summary = new CacheSummary();
      try {
        await file.write(JSON.stringify({ type: "export.metadata", schemaVersion: 2, exportedAt: new Date().toISOString(),
          maxBytes: this.maxBytes, runId: this.runId, activeRequestIds: [...this.active],
          rules: { cacheRead: "positive=hit; zero=reported-zero; absent=not-reported",
            comparison: "same-source baselines; http-wire is authoritative when available",
            usage: "normalized input + cacheRead + cacheWrite; ratios are fractions from 0 to 1",
            outcomes: "stop/toolUse/length=success; aborted=cancelled; other endings=error; unmatched starts=unfinished",
            prefixChange: "SHA-256 comparison of serialized payload sections and ordered items",
            retention: "remove oldest complete JSONL records until total bytes <= maxBytes" } }) + "\n");
        for (let i = this.fileCount - 1; i >= 0; i--) {
          const path = join(this.directory, i ? `cache.${i}.jsonl` : "cache.jsonl");
          if (!await stat(path).then(() => true, error => { if (error.code === "ENOENT") return false; throw error; })) continue;
          const input = createReadStream(path, { encoding: "utf8" });
          try {
            for await (const line of createInterface({ input, crlfDelay: Infinity })) {
              if (!line) continue;
              let event;
              try { event = JSON.parse(line); } catch { malformedLines++; continue; }
              summary.add(event);
              await file.write(line + "\n"); events++;
            }
          } finally { input.destroy(); }
        }
        await file.write(JSON.stringify({ type: "export.summary", events, ...summary.finish(),
          droppedEvents: this.droppedEvents, writeErrors: this.writeErrors, malformedLines }) + "\n");
        await file.sync(); await file.close(); await rename(temporary, filePath);
        return { events, bytes: (await stat(filePath)).size };
      } catch (error) { await file.close().catch(() => {}); await rm(temporary, { force: true }); throw error; }
    });
    this.tail = pending.catch(() => undefined);
    return pending;
  }
  async snapshot() {
    // Serialize the read with writes so rotation cannot move a file mid-export.
    const pending = this.tail.then(async () => {
      const events: Json[] = [];
      let malformedLines = 0;
      for (let i = this.fileCount - 1; i >= 0; i--) {
        const path = join(this.directory, i ? `cache.${i}.jsonl` : "cache.jsonl");
        const content = await readFile(path, "utf8").catch(error => { if (error.code === "ENOENT") return ""; throw error; });
        for (const line of content.split("\n")) {
          if (!line) continue;
          try { events.push(JSON.parse(line)); } catch { malformedLines++; }
        }
      }
      const summary = new CacheSummary();
      for (const event of events) summary.add(event);
      return JSON.stringify({ schemaVersion: 2, exportedAt: new Date().toISOString(), runId: this.runId,
        retention: { maxBytes: this.maxBytes, files: this.fileCount, rotationTargetBytes: this.fileBytes, oldestEvent: events[0]?.time ?? null, newestEvent: events.at(-1)?.time ?? null },
        recorder: { droppedEvents: this.droppedEvents, writeErrors: this.writeErrors, malformedLines, activeRequestIds: [...this.active] },
        summary: summary.finish(), events }, null, 2);
    });
    this.tail = pending.catch(() => undefined);
    return pending;
  }
}

const recorders = new Map<string, CacheDiagnostics>();
export function getCacheDiagnostics(agentDir: string) {
  let recorder = recorders.get(agentDir);
  if (!recorder) { recorder = new CacheDiagnostics(agentDir); recorders.set(agentDir, recorder); }
  return recorder;
}

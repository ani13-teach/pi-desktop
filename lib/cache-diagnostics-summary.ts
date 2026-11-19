type Json = Record<string, any>;
type Identity = { purpose: string; provider: string | null; model: string | null; api: string | null };
const identity = (event: Json): Identity => ({
  purpose: event.purpose ?? (typeof event.sessionId === "string" && event.sessionId.startsWith("pi-automode-") ? "automode" : event.type === "request.start" ? "conversation" : "unknown"),
  provider: event.provider ?? null, model: event.model ?? null, api: event.api ?? null,
});
const counts = () => ({ requests: 0, completedRequests: 0, unfinishedRequests: 0, hits: 0, reportedZero: 0, notReported: 0, invalid: 0,
  notReportedWithRawUsage: 0, notReportedWithoutRawUsage: 0,
  outcomes: { success: 0, error: 0, cancelled: 0, unfinished: 0 },
  cacheByOutcome: {} as Record<string, Record<string, number>>,
  usage: { requestsWithUsage: 0, inputTokens: 0, cacheReadTokens: 0 } });
type Counts = ReturnType<typeof counts>;
const validTokens = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
function addEnd(target: Counts, event: Json) {
  target.requests++; target.completedRequests++;
  const state = event.cacheRead?.state ?? "not-reported";
  if (state === "hit") target.hits++;
  else if (state === "zero") target.reportedZero++;
  else if (state === "invalid") target.invalid++;
  else target.notReported++;
  if (state === "not-reported") {
    if (event.rawUsageCount > 0) target.notReportedWithRawUsage++;
    else target.notReportedWithoutRawUsage++;
  }
  const outcome = event.stopReason === "aborted" ? "cancelled" : ["stop", "toolUse", "length"].includes(event.stopReason) ? "success" : "error";
  target.outcomes[outcome]++;
  const cache = target.cacheByOutcome[outcome] ??= {};
  cache[state] = (cache[state] ?? 0) + 1;
  const usage = event.normalizedUsage;
  if (usage && validTokens(usage.input) && validTokens(usage.cacheRead) && validTokens(usage.cacheWrite ?? 0)) {
    target.usage.requestsWithUsage++;
    target.usage.inputTokens += usage.input + usage.cacheRead + (usage.cacheWrite ?? 0);
    target.usage.cacheReadTokens += usage.cacheRead;
  }
}
function result(value: Counts) {
  const reported = value.hits + value.reportedZero;
  return { ...value,
    completedRequestHitRatio: value.completedRequests ? value.hits / value.completedRequests : null,
    reportedCacheHitRatio: reported ? value.hits / reported : null,
    usage: { ...value.usage, cacheReadInputRatio: value.usage.inputTokens ? value.usage.cacheReadTokens / value.usage.inputTokens : null } };
}

// Store only request identities while streaming an export, never request bodies.
export class CacheSummary {
  private pending = new Map<string, Identity>();
  private total = counts();
  private groups = new Map<string, { identity: Identity; counts: Counts }>();
  add(event: Json) {
    if (event.type === "request.start") this.pending.set(event.requestId, identity(event));
    if (event.type !== "request.end") return;
    const meta = this.pending.get(event.requestId) ?? identity(event);
    this.pending.delete(event.requestId);
    addEnd(this.total, event);
    addEnd(this.group(meta).counts, event);
  }
  private group(meta: Identity) {
    const key = JSON.stringify(meta);
    let group = this.groups.get(key);
    if (!group) { group = { identity: meta, counts: counts() }; this.groups.set(key, group); }
    return group;
  }
  finish() {
    const total = structuredClone(this.total);
    const groups = new Map([...this.groups].map(([key, group]) => [key, { identity: group.identity, counts: structuredClone(group.counts) }]));
    for (const meta of this.pending.values()) {
      total.requests++; total.unfinishedRequests++; total.outcomes.unfinished++;
      const key = JSON.stringify(meta);
      let group = groups.get(key);
      if (!group) { group = { identity: meta, counts: counts() }; groups.set(key, group); }
      group.counts.requests++; group.counts.unfinishedRequests++; group.counts.outcomes.unfinished++;
    }
    return { ...result(total), groups: [...groups.values()].map(group => ({ ...group.identity, ...result(group.counts) })) };
  }
}

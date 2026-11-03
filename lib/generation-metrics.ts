import { IncrementalTokenRate, TOKEN_RATE_WARMUP_MS, TOKEN_RATE_WINDOW_MS, type TokenObservation } from "./incremental-token-rate";
import type { AssistantContentBlock, AssistantMessage } from "./types";
import { normalizeStreamingToolCalls } from "./normalize";

export const GENERATION_METRICS_ENTRY = "pi-desktop/generation-metrics";

export interface GenerationMetrics {
  estimatedTokens: number;
  firstTokenAtMs: number;
  lastTokenAtMs: number;
  observedAtMs: number;
  observations: TokenObservation[];
}

export type GenerationProgress = Omit<GenerationMetrics, "observations">;

export function mergeGenerationProgress(
  previous: GenerationMetrics | undefined,
  progress: GenerationProgress,
): GenerationMetrics {
  const observations = previous?.firstTokenAtMs === progress.firstTokenAtMs
    ? [...previous.observations] : [];
  const point = { tokens: progress.estimatedTokens, timeMs: progress.lastTokenAtMs };
  const last = observations[observations.length - 1];
  if (!last || point.timeMs > last.timeMs) observations.push(point);
  else if (point.timeMs === last.timeMs) observations[observations.length - 1] = point;
  while (observations.length > 2 && observations[1].timeMs <= progress.observedAtMs - TOKEN_RATE_WINDOW_MS) {
    observations.shift();
  }
  return { ...progress, observations };
}

export interface GenerationSummary {
  durationMs: number;
  outputTokens: number;
  estimated: boolean;
}

const CJK_PATTERN = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{2fa1f}\uac00-\ud7af]/u;

export function estimateTokens(text: string): number {
  let tokens = 0;
  for (const ch of text) tokens += CJK_PATTERN.test(ch) ? 1 : 0.25;
  return tokens;
}

export function getTokenEstimateText(block: AssistantContentBlock): string | null {
  if (block.type === "text") return block.text;
  if (block.type === "thinking") return block.thinking;
  if (block.type === "toolCall") return block.rawInput ?? JSON.stringify(block.input ?? {}) ?? "";
  return null;
}

export function averageTokenRate(summary: GenerationSummary | undefined): number | null {
  if (!summary || !Number.isFinite(summary.durationMs) || summary.durationMs < TOKEN_RATE_WARMUP_MS
    || !Number.isFinite(summary.outputTokens) || summary.outputTokens <= 0) return null;
  return summary.outputTokens * 1000 / summary.durationMs;
}

/** One model response only; tool execution and subsequent requests have separate clocks. */
export class GenerationMetricsTracker {
  private blocks = new Map<number, { text: string; tokens: number }>();
  private total = 0;
  private rate: IncrementalTokenRate | undefined;
  private firstTime = 0;
  private lastTime = 0;
  private observedAt = 0;

  observe(event: { type?: string; contentIndex?: number; delta?: string }, nowMs: number): void {
    if (!event || !["text_delta", "thinking_delta", "toolcall_delta"].includes(event.type ?? "")
      || typeof event.delta !== "string" || !event.delta.length
      || !Number.isInteger(event.contentIndex) || event.contentIndex! < 0) return;
    const index = event.contentIndex!;
    const previous = this.blocks.get(index) ?? { text: "", tokens: 0 };
    let suffix = event.delta;
    let tokens = previous.tokens;
    // A delta may finish a UTF-16 surrogate pair from the previous delta.
    const code = previous.text.charCodeAt(previous.text.length - 1);
    const next = suffix.charCodeAt(0);
    if (code >= 0xd800 && code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      tokens -= 0.25;
      suffix = previous.text.slice(-1) + suffix;
    }
    tokens += estimateTokens(suffix);
    this.blocks.set(index, { text: (previous.text + event.delta).slice(-1), tokens });
    this.total += tokens - previous.tokens;
    if (!this.rate) {
      this.firstTime = nowMs;
      this.rate = new IncrementalTokenRate(this.total, nowMs);
    } else this.rate.observe(this.total, nowMs);
    this.lastTime = this.observedAt = nowMs;
  }

  snapshot(nowMs = this.observedAt): GenerationMetrics | undefined {
    if (!this.rate) return undefined;
    return {
      estimatedTokens: this.total,
      firstTokenAtMs: this.firstTime,
      lastTokenAtMs: this.lastTime,
      observedAtMs: nowMs,
      observations: this.rate.points,
    };
  }

  finish(message: AssistantMessage): GenerationSummary | undefined {
    if (!this.rate || this.lastTime <= this.firstTime
      || message.stopReason === "error" || message.stopReason === "aborted") return undefined;
    const official = message.usage?.output;
    const estimated = !(typeof official === "number" && Number.isFinite(official) && official > 0);
    const content = (normalizeStreamingToolCalls(message) as AssistantMessage).content;
    const outputTokens = estimated
      ? content.reduce((sum, block) => sum + estimateTokens(getTokenEstimateText(block) ?? ""), 0)
      : official;
    return { durationMs: this.lastTime - this.firstTime, outputTokens, estimated };
  }
}

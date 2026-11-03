export const TOKEN_RATE_WINDOW_MS = 2500;
export const TOKEN_RATE_WARMUP_MS = 800;
export const TOKEN_RATE_STALL_MS = 1500;

export interface TokenObservation {
  tokens: number;
  timeMs: number;
}

/** Interpolate the cumulative count at the window boundary, not whole chunks. */
export function observedTokenRate(
  observations: readonly TokenObservation[],
  firstTokenAtMs: number,
  lastTokenAtMs: number,
  nowMs: number,
): number | null {
  if (!observations.length || nowMs - firstTokenAtMs < TOKEN_RATE_WARMUP_MS) return null;
  if (nowMs - lastTokenAtMs >= TOKEN_RATE_STALL_MS) return 0;
  const startMs = Math.max(firstTokenAtMs, nowMs - TOKEN_RATE_WINDOW_MS);
  let startTokens = observations[0].tokens;
  for (let i = 1; i < observations.length; i++) {
    const left = observations[i - 1];
    const right = observations[i];
    if (right.timeMs <= startMs) {
      startTokens = right.tokens;
    } else {
      if (left.timeMs < startMs) {
        startTokens = left.tokens + (right.tokens - left.tokens)
          * (startMs - left.timeMs) / (right.timeMs - left.timeMs);
      }
      break;
    }
  }
  const elapsedMs = nowMs - startMs;
  return elapsedMs > 0
    ? Math.max(0, observations[observations.length - 1].tokens - startTokens) * 1000 / elapsedMs
    : null;
}

export class IncrementalTokenRate {
  private observations: TokenObservation[];
  private firstTimeMs: number;
  private lastGrowthMs: number;

  constructor(tokens: number, nowMs: number) {
    this.observations = [{ tokens, timeMs: nowMs }];
    this.firstTimeMs = this.lastGrowthMs = nowMs;
  }

  observe(tokens: number, nowMs: number): void {
    const last = this.observations[this.observations.length - 1];
    if (tokens < last.tokens || nowMs < last.timeMs) {
      this.observations = [{ tokens, timeMs: nowMs }];
      this.firstTimeMs = this.lastGrowthMs = nowMs;
      return;
    }
    if (tokens > last.tokens) this.lastGrowthMs = nowMs;
    if (nowMs === last.timeMs) this.observations[this.observations.length - 1] = { tokens, timeMs: nowMs };
    else this.observations.push({ tokens, timeMs: nowMs });
    // Keep one point to the left of the boundary for interpolation.
    while (this.observations.length > 2 && this.observations[1].timeMs <= nowMs - TOKEN_RATE_WINDOW_MS) {
      this.observations.shift();
    }
  }

  get points(): TokenObservation[] {
    return this.observations.map(point => ({ ...point }));
  }

  rate(nowMs: number): number | null {
    return observedTokenRate(this.observations, this.firstTimeMs, this.lastGrowthMs, nowMs);
  }

  sample(tokens: number, nowMs: number): number | null {
    this.observe(tokens, nowMs);
    return this.rate(nowMs);
  }
}

/** Measures the average token growth since observation began. */
export class IncrementalTokenRate {
  private startTokens: number;
  private startTimeMs: number;
  private lastTokens: number;

  constructor(tokens: number, nowMs: number) {
    this.startTokens = tokens;
    this.lastTokens = tokens;
    this.startTimeMs = nowMs;
  }

  sample(tokens: number, nowMs: number): number | null {
    // Replaced content or a restarted stream needs a new observation baseline.
    if (tokens < this.lastTokens || nowMs < this.startTimeMs) {
      this.startTokens = tokens;
      this.startTimeMs = nowMs;
    }
    this.lastTokens = tokens;

    const elapsedMs = nowMs - this.startTimeMs;
    const addedTokens = tokens - this.startTokens;
    if (elapsedMs <= 500 || addedTokens <= 0) return null;
    return addedTokens * 1000 / elapsedMs;
  }
}

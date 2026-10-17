import { abort } from "./platform.ts";

export const DEFAULT_CHECK_CONCURRENCY = 10;
export function checkConcurrency(value = DEFAULT_CHECK_CONCURRENCY): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > 32) throw new Error("Check concurrency must be 1..32");
  return value;
}

/** Keep result order and drain in-flight reads before propagating cancellation or failure. */
export async function mapChecks<T, R>(items: readonly T[], limit: number, run: (item: T, index: number) => Promise<R>, signal?: AbortSignal): Promise<R[]> {
  checkConcurrency(limit);
  abort(signal);
  const results = new Array<R>(items.length);
  let next = 0, failed = false, failure: unknown;
  const worker = async () => {
    while (!failed && next < items.length) {
      const index = next++;
      try {
        abort(signal);
        results[index] = await run(items[index], index);
        abort(signal);
      } catch (error) {
        if (!failed) { failed = true; failure = error; }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failed) throw failure;
  abort(signal);
  return results;
}

export interface UsageBucketDisplay {
  label: string; groupLabel?: string; modelName?: string;
  used?: number; remaining?: number; limit?: number;
  unit: "percent" | "currency" | "count"; currency?: string;
  resetsAt?: number; period?: string;
}
export interface UsageMetricDisplay { label: string; value: number | string; unit?: string; currency?: string }
export function formatBucket(bucket: UsageBucketDisplay, availableLabel: string, locale?: string): string {
  if (bucket.unit === "percent" && bucket.remaining !== undefined) {
    const reset = bucket.resetsAt ? ` / ${formatReset(bucket.resetsAt, locale)}` : "";
    return `${Math.round(bucket.remaining)}%${reset}`;
  }
  if (bucket.unit === "currency") return `${bucket.currency === "CNY" ? "CNY " : "$"}${formatAmount(bucket.remaining ?? bucket.limit)}`;
  if (bucket.remaining !== undefined && bucket.limit !== undefined) return `${formatAmount(bucket.remaining)} / ${formatAmount(bucket.limit)}`;
  return bucket.period ?? availableLabel;
}
export function formatMetric(metric: UsageMetricDisplay): string {
  if (metric.unit === "currency") return `${metric.currency === "CNY" ? "CNY " : "$"}${metric.value}`;
  return String(metric.value);
}
export function formatAmount(value: number | undefined): string {
  return value === undefined ? "-" : Number.isInteger(value) ? String(value) : value.toFixed(2);
}
export function formatReset(seconds: number, locale?: string): string {
  return new Date(seconds * 1_000).toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function formatUpdated(timestamp: number, locale?: string): string {
  return new Date(timestamp).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

import { isProviderUsageId } from "../lib/provider-usage-ids";
import { formatBucket, formatMetric, formatUpdated, type UsageBucketDisplay, type UsageMetricDisplay } from "../lib/provider-usage-display";
export function formatNativeProviderUsage(params: unknown) {
  const value = params as { providerId?: unknown; locale?: unknown; availableLabel?: unknown; snapshot?: unknown };
  if (typeof value?.providerId !== "string" || !isProviderUsageId(value.providerId)) throw new Error("Unsupported provider");
  if (typeof value.locale !== "string" || value.locale.length > 85 || !value.locale.length) throw new Error("Invalid usage locale");
  new Intl.DateTimeFormat(value.locale);
  const snapshot = value.snapshot as { status?: unknown; report?: { capturedAt?: unknown; buckets?: unknown; metrics?: unknown } };
  if (snapshot?.status !== "ready" || !snapshot.report || !Array.isArray(snapshot.report.buckets) || !Array.isArray(snapshot.report.metrics) || snapshot.report.buckets.length > 2000 || snapshot.report.metrics.length > 2000 || typeof snapshot.report.capturedAt !== "number" || !Number.isFinite(snapshot.report.capturedAt)) throw new Error("Invalid usage report");
  const providerId=value.providerId;
  const buckets=snapshot.report.buckets.map((raw: UsageBucketDisplay) => {
    if (!raw || typeof raw.label !== "string") throw new Error("Invalid usage bucket");
    const model=raw.modelName ?? ((providerId === "minimax" || providerId === "minimax-cn") && raw.groupLabel && !/^Quota \d+$/.test(raw.groupLabel) ? raw.groupLabel : undefined);
    const group=model ?? raw.groupLabel;
    return { label:group ? `${group} / ${raw.label}` : raw.label, value:formatBucket(raw,typeof value.availableLabel === "string" ? value.availableLabel : "",value.locale as string) };
  });
  const metrics=snapshot.report.metrics.map((raw: UsageMetricDisplay) => {if (!raw || typeof raw.label !== "string") throw new Error("Invalid usage metric");return {label:raw.label,value:formatMetric(raw)};});
  return {updated:formatUpdated(snapshot.report.capturedAt,value.locale),rows:[...buckets,...metrics]};
}

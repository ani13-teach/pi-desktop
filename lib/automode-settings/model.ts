export function normalizeModelSpec(spec: string): string {
  return spec.trim().replace(/^desktop-v1:/, "");
}

export function parseModelSpec(spec: string): { provider: string; id: string; identityVersion?: 1 } | undefined {
  const confirmed = spec.startsWith("desktop-v1:");
  if (confirmed) spec = spec.slice("desktop-v1:".length);
  const slash = spec.indexOf("/");
  if (slash <= 0 || slash >= spec.length - 1) return undefined;
  return { provider: spec.slice(0, slash), id: spec.slice(slash + 1), ...(confirmed ? { identityVersion: 1 as const } : {}) };
}

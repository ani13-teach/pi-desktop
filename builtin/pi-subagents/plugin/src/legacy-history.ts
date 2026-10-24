/** Persisted legacy entries are displayed as data only. */
export const WORKFLOW_ENTRY_TYPE = "subagents:workflow";

export function renderLegacyHistory(data: unknown): string {
  if (typeof data === "string") return data;
  return JSON.stringify(data, null, 2) ?? "";
}

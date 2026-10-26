export interface GrillDraftIdentity {
  scope: string;
  taskId: string;
  screen: string;
  questionId?: string;
  content: string;
}
export interface GrillDraft { option?: string; text: string }
interface StoredDraft extends GrillDraft { identity: string; stamp: string }
const memory = new Map<string, StoredDraft | null>();
const prefix = "pi-grill-draft:v1:";

/** Revision is deliberately excluded: paused tasks may resume at a new revision. */
export function grillDraftKey(identity: GrillDraftIdentity): string {
  return prefix + JSON.stringify([identity.scope, identity.taskId, identity.screen, identity.questionId ?? "", identity.content]);
}
function read(key: string): StoredDraft | undefined {
  if (memory.has(key)) return memory.get(key) ?? undefined;
  try {
    const raw: unknown = JSON.parse(globalThis.localStorage.getItem(key) ?? "null");
    if (!raw || typeof raw !== "object") return;
    const value = raw as Partial<StoredDraft>;
    if (value.identity !== key || typeof value.text !== "string" || value.text.length > 4000 || typeof value.stamp !== "string"
      || (value.option !== undefined && typeof value.option !== "string")) return;
    return value as StoredDraft;
  } catch { return; }
}
export function readGrillDraft(key: string): GrillDraft {
  const value = read(key);
  return value ? { ...(value.option !== undefined ? { option: value.option } : {}), text: value.text } : { text: "" };
}
export function writeGrillDraft(key: string, draft: GrillDraft): string {
  const value: StoredDraft = { identity: key, ...draft, stamp: `${Date.now()}:${Math.random()}` };
  memory.set(key, value);
  try { globalThis.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Keep the in-memory draft when storage is unavailable. */ }
  return value.stamp;
}
export function grillDraftStamp(key: string): string | undefined { return read(key)?.stamp; }

/** Compare-and-delete prevents a late response from clearing a newer edit. */
export function clearGrillDraft(key: string, expectedStamp: string | undefined): void {
  if (read(key)?.stamp !== expectedStamp) return;
  memory.set(key, null);
  try { globalThis.localStorage.removeItem(key); } catch { /* The memory tombstone prevents stale storage from reviving the draft. */ }
}

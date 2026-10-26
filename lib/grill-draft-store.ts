import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { GrillUiMetadata } from "./grill-ui";
import type { GrillDraft, GrillDraftCommand, GrillDraftResult } from "./grill-draft-contract";

export const GRILL_DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const GRILL_DRAFT_MAX_ENTRIES = 500;
export const GRILL_DRAFT_MAX_OPTION_LENGTH = 1024;
export interface DraftTarget { scope: string; taskId: string; screen: string; stageId?: string; questionId?: string; fingerprint: string }
interface Row { target: DraftTarget; draft: GrillDraft; stamp: string; updated: number; clientId: string; editSeq: number }
export function draftTarget(scope: string, title: string, grill: GrillUiMetadata): DraftTarget {
  return { scope, taskId: grill.sessionId, screen: grill.screen, stageId: grill.stageId, questionId: grill.questionId,
    fingerprint: createHash("sha256").update(JSON.stringify([grill.heading ?? title, grill.body, grill.sections,
      grill.actions.filter(a => a.kind === "answer").map(a => [a.option, a.label])])).digest("hex") };
}
const key = (t: DraftTarget) => JSON.stringify([t.scope, t.taskId, t.screen, t.stageId ?? "", t.questionId ?? ""]);
const empty = (): GrillDraftResult => ({ current: { text: "" }, stamp: null, conflict: false });
export class GrillDraftStore {
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private file: string, private now = Date.now) {}
  private queue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work); this.tail = result.catch(() => {}); return result;
  }
  private async load(): Promise<Row[]> {
    let value: unknown;
    try { value = JSON.parse(await readFile(this.file, "utf8")); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    if (!Array.isArray(value)) throw new Error("Invalid draft store");
    const rows = (value as Row[]).filter(r => r && r.target && typeof r.target.scope === "string" && typeof r.target.fingerprint === "string"
      && typeof r.stamp === "string" && r.draft && typeof r.draft.text === "string" && r.draft.text.length <= 4000
      && (r.draft.option === undefined || (typeof r.draft.option === "string" && r.draft.option.length <= GRILL_DRAFT_MAX_OPTION_LENGTH))
      && typeof r.updated === "number" && this.now() - r.updated < GRILL_DRAFT_TTL_MS)
      .sort((a,b) => b.updated - a.updated).slice(0, GRILL_DRAFT_MAX_ENTRIES);
    if (rows.length !== value.length) await this.save(rows);
    return rows;
  }
  private async save(rows: Row[]): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const temp = this.file + "." + randomUUID() + ".tmp";
    try { await writeFile(temp, JSON.stringify(rows.sort((a,b) => b.updated-a.updated).slice(0, GRILL_DRAFT_MAX_ENTRIES)), { mode: 0o600 }); await rename(temp, this.file); }
    finally { await unlink(temp).catch(error => { if (error.code !== "ENOENT") throw error; }); }
  }
  /** Resolver is executed inside the same queue as CAS and lifecycle mutations. */
  execute(command: GrillDraftCommand, resolve: () => DraftTarget | undefined): Promise<GrillDraftResult> {
    return this.queue(async () => {
      const target = resolve(); if (!target) return { ...empty(), conflict: true };
      const rows = await this.load();
      // I/O yielded: reject an obsolete request before any mutation.
      const currentTarget = resolve(); if (!currentTarget || JSON.stringify(currentTarget) !== JSON.stringify(target)) return { ...empty(), conflict: true };
      const row = rows.find(r => key(r.target) === key(target) && r.target.fingerprint === target.fingerprint);
      const result = (): GrillDraftResult => row ? { current: row.draft, stamp: row.stamp, conflict: false } : empty();
      if (command.action === "read") return result();
      if ((row?.stamp ?? null) !== command.expectedStamp || (row?.clientId === command.clientId && command.editSeq <= row.editSeq)) return { ...result(), conflict: true };
      if (command.action === "clear") {
        // An accepted old request must never erase a different content version.
        if (row) await this.save(rows.filter(r => r !== row));
        return empty();
      }
      const next = rows.filter(r => key(r.target) !== key(target));
      const draft = command.draft;
      if (!draft || typeof draft.text !== "string" || draft.text.length > 4000 || (draft.option !== undefined && (typeof draft.option !== "string" || draft.option.length > GRILL_DRAFT_MAX_OPTION_LENGTH))) throw new Error("Invalid draft");
      const stamp = randomUUID();
      next.unshift({ target, draft: { text: draft.text, ...(draft.option !== undefined ? { option: draft.option } : {}) }, stamp, updated: this.now(), clientId: command.clientId, editSeq: command.editSeq });
      await this.save(next); return { current: draft, stamp, conflict: false };
    });
  }
  observe(target: DraftTarget): Promise<void> {
    return this.queue(async () => { const rows = await this.load(); const next = rows.filter(r => key(r.target) !== key(target) || r.target.fingerprint === target.fingerprint); if (next.length !== rows.length) await this.save(next); });
  }
  clearScope(scope: string, taskId?: string): Promise<void> {
    return this.queue(async () => { const rows = await this.load(); const next = rows.filter(r => r.target.scope !== scope || (taskId !== undefined && r.target.taskId !== taskId)); if (next.length !== rows.length) await this.save(next); });
  }
}
// One backend module instance owns the file for every renderer window.
export const grillDraftStore = new GrillDraftStore(join(getAgentDir(), "grill-drafts-v2.json"));

import { sendAgentCommand } from "./agent-client";
import type { GrillDraft, GrillDraftCommand, GrillDraftResult } from "./grill-draft-contract";
export type { GrillDraft } from "./grill-draft-contract";
type Transport = (command: GrillDraftCommand) => Promise<GrillDraftResult>;
export const GRILL_DRAFT_SAVE_DELAY_MS = 200;
export class GrillDraftClient {
  private tail: Promise<unknown> = Promise.resolve();
  private stamp: string | null = null;
  private seq = 0;
  private failed = false;
  private conflict = false;
  private loaded = false;
  private disposed = false;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: GrillDraft | undefined;
  private waiters: { resolve: () => void; reject: (error: unknown) => void }[] = [];
  private clientId = globalThis.crypto.randomUUID();
  private local: GrillDraft = { text: "" };
  constructor(private requestId: string, private revision: string, private transport: Transport) {}
  private command(action: GrillDraftCommand["action"], draft?: GrillDraft): Promise<GrillDraftResult> {
    return this.transport({ type: "grill_draft", action, requestId: this.requestId, revision: this.revision,
      clientId: this.clientId, editSeq: ++this.seq, expectedStamp: this.stamp, ...(draft ? { draft } : {}) });
  }
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work); this.tail = result.catch(() => {}); return result;
  }
  load(): Promise<GrillDraft> {
    this.dispose(); this.disposed = false;
    return this.enqueue(async () => {
      const result = await this.command("read");
      if (result.conflict) throw new Error("conflict");
      this.stamp = result.stamp; this.local = result.current; this.loaded = true; this.failed = false; this.conflict = false;
      return result.current;
    });
  }
  save(draft: GrillDraft): Promise<void> {
    this.local = draft;
    if (this.disposed) return Promise.reject(new Error("disposed"));
    this.pending = draft;
    const saved = new Promise<void>((resolve, reject) => this.waiters.push({ resolve, reject }));
    // A fixed window bounds latency even while typing continuously.
    this.timer ??= setTimeout(() => { void this.drain().catch(() => {}); }, GRILL_DRAFT_SAVE_DELAY_MS);
    return saved;
  }
  private drain(): Promise<void> {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    const generation = this.generation;
    return this.enqueue(async () => {
      if (this.disposed || generation !== this.generation) return;
      const draft = this.pending;
      if (!draft) return;
      const waiters = this.waiters;
      this.pending = undefined; this.waiters = [];
      try {
        if (this.conflict) throw new Error("conflict");
        if (this.failed || !this.loaded) throw new Error("unavailable");
        const result = await this.command("write", draft);
        if (result.conflict) { this.conflict = true; throw new Error("conflict"); }
        this.stamp = result.stamp;
        waiters.forEach(w => w.resolve());
      } catch (error) { this.failed = true; waiters.forEach(w => w.reject(error)); throw error; }
    });
  }
  async retry(): Promise<void> {
    const local = this.local;
    if (this.conflict) throw new Error("conflict");
    await this.enqueue(async () => {
      const result = await this.command("read");
      if (result.conflict || (result.stamp !== this.stamp && JSON.stringify(result.current) !== JSON.stringify(local))) {
        this.conflict = true; throw new Error("conflict");
      }
      this.stamp = result.stamp; this.loaded = true; this.failed = false;
    });
    const saved = this.save(local);
    await Promise.all([saved, this.flush()]);
  }
  async flush(): Promise<string | null> {
    do { await this.drain(); } while (this.pending);
    if (this.failed || !this.loaded || this.conflict || this.disposed) throw new Error(this.conflict ? "conflict" : "unavailable");
    return this.stamp;
  }
  dispose(): void {
    this.disposed = true; this.generation++;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined; this.pending = undefined;
    this.waiters.forEach(w => w.reject(new Error("disposed"))); this.waiters = [];
  }
  clear(expectedStamp: string | null): Promise<void> {
    return this.enqueue(async () => {
      // Never replace the stamp captured before submission with a newer remote stamp.
      const result = await this.transport({ type: "grill_draft", action: "clear", requestId: this.requestId, revision: this.revision,
        clientId: this.clientId, editSeq: ++this.seq, expectedStamp });
      if (result.conflict) throw new Error("conflict");
      this.stamp = null;
    });
  }
}
export function createGrillDraftClient(scope: string, requestId: string, revision: string): GrillDraftClient {
  return new GrillDraftClient(requestId, revision, command => sendAgentCommand<GrillDraftResult>(scope, { ...command }));
}

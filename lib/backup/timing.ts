import { AsyncLocalStorage } from "node:async_hooks";
import { performance } from "node:perf_hooks";

export type BackupTimingPhase =
  | "backend.wait" | "backend.resources" | "backend.stop" | "backend.start"
  | "export.scan" | "export.archive" | "export.identities"
  | "restore.archive" | "restore.apply" | "restore.cleanup" | "runtime.activate"
  | "restore.scan" | "restore.prepare" | "restore.verify" | "restore.transaction"
  | "checkpoint.capture" | "checkpoint.archive"
  | "archive.self-check" | "journal.save" | "file.copy"
  | "windows.acl.get" | "windows.acl.protect" | "windows.acl.verify" | "windows.acl.restore"
  | "windows.move" | "windows.journal";
type PhaseTiming = { count: number; elapsedMs: number; failures: number };
export type BackupTimingReport = { elapsedMs: number; status: "ok" | "failed"; phases: Partial<Record<BackupTimingPhase, PhaseTiming>> };
type Context = { phases: Partial<Record<BackupTimingPhase, PhaseTiming>> };
const context = new AsyncLocalStorage<Context>();
const rounded = (value: number) => Math.round(value * 100) / 100;

/** Aggregate inclusive stage durations; never record paths, passwords, keys or file contents. */
export async function withBackupTiming<T>(work: () => Promise<T>, report: (value: BackupTimingReport) => void): Promise<T> {
  const state: Context = { phases: {} }, start = performance.now();
  let status: BackupTimingReport["status"] = "failed";
  return context.run(state, async () => {
    try { const value = await work(); status = "ok"; return value; }
    finally {
      const phases = Object.fromEntries(Object.entries(state.phases).map(([key, value]) => [key, { ...value, elapsedMs: rounded(value!.elapsedMs) }]));
      try { report({ elapsedMs: rounded(performance.now() - start), status, phases }); }
      catch { /* Diagnostics cannot change a backup's commit/failure outcome. */ }
    }
  });
}

export async function timeBackupPhase<T>(phase: BackupTimingPhase, work: () => Promise<T>): Promise<T> {
  const state = context.getStore();
  if (!state) return work();
  const start = performance.now();
  let failed = true;
  try { const value = await work(); failed = false; return value; }
  finally {
    const item = state.phases[phase] ??= { count: 0, elapsedMs: 0, failures: 0 };
    item.count++; item.elapsedMs += performance.now() - start;
    if (failed) item.failures++;
  }
}

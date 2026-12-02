/** Tracks work through transport cancellation and process shutdown. */
export class BackendTaskBarrier {
  private sealed = false;
  private readonly tasks = new Set<Promise<unknown>>();
  private readonly blocking = new Set<Promise<unknown>>();

  get busy(): boolean { return this.blocking.size > 0; }

  assertOpen(): void {
    if (this.sealed) throw new Error("Backend is shutting down.");
  }

  seal(): void { this.sealed = true; }

  track<T>(operation: () => Promise<T>, mode: "blocking" | "passive" = "blocking"): Promise<T> {
    const task = operation();
    this.tasks.add(task);
    if (mode === "blocking") this.blocking.add(task);
    const release = () => { this.tasks.delete(task); this.blocking.delete(task); };
    void task.then(release, release);
    return task;
  }

  async waitUntilSettled(): Promise<void> {
    while (this.tasks.size) await Promise.allSettled([...this.tasks]);
  }
}

export function isPassiveEventRead(entry: { eventStream?: boolean; mutating: boolean; url?: string } | undefined): boolean {
  if (entry?.eventStream !== true || entry.mutating || !entry.url) return false;
  try {
    const url = new URL(entry.url, "http://pi.internal");
    return /^\/api\/(agent|terminal)\/[^/]+\/events$/.test(url.pathname)
      || (url.pathname.startsWith("/api/files/") && url.searchParams.get("type") === "watch");
  } catch { return false; }
}

export function runtimeResourcesBusy(sessions: Iterable<{
  isRunning(): boolean;
  isBackgroundActive(): boolean;
  getMcpSessionView(): { busy: boolean };
}>, terminalCount: number, startingCount = 0): boolean {
  return terminalCount > 0 || startingCount > 0 || [...sessions].some(session =>
    session.isRunning() || session.isBackgroundActive() || session.getMcpSessionView().busy);
}

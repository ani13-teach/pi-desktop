/** Tracks work through transport cancellation and process shutdown. */
export class BackendTaskBarrier {
  private sealed = false;
  private readonly tasks = new Set<Promise<unknown>>();

  get busy(): boolean { return this.tasks.size > 0; }

  assertOpen(): void {
    if (this.sealed) throw new Error("Backend is shutting down.");
  }

  seal(): void { this.sealed = true; }

  track<T>(operation: () => Promise<T>): Promise<T> {
    const task = operation();
    this.tasks.add(task);
    void task.then(() => this.tasks.delete(task), () => this.tasks.delete(task));
    return task;
  }

  async waitUntilSettled(): Promise<void> {
    while (this.tasks.size) await Promise.allSettled([...this.tasks]);
  }
}

export function runtimeResourcesBusy(sessions: Iterable<{
  isRunning(): boolean;
  isBackgroundActive(): boolean;
  getMcpSessionView(): { busy: boolean };
}>, terminalCount: number, startingCount = 0): boolean {
  return terminalCount > 0 || startingCount > 0 || [...sessions].some(session =>
    session.isRunning() || session.isBackgroundActive() || session.getMcpSessionView().busy);
}

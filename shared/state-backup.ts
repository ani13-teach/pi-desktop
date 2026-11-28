export type StateBackupSettings = { repository: string; primary: boolean; automatic: boolean; passwordSaved: boolean; lastSyncedAt?: string; lastCommit?: string; lastError?: string };
export type StateBackupPreview = { token: string; entries: number; bindings: { id: string; label: string }[]; packages: {name: string; version?: string}[]; requirements: string[] };
export interface StateBackupBridge {
  backupStateExport(options: { password: string; confirmPassword: string; operationId: string }): Promise<{ cancelled?: boolean; entries?: number }>;
  backupStateStatus(): Promise<StateBackupSettings>;
  backupStateConfigure(options: { repository: string; primary: boolean; automatic: boolean; rememberPassword: boolean; password?: string; confirmPassword?: string; operationId: string }): Promise<StateBackupSettings>;
  backupStateSync(options: { password?: string; operationId: string }): Promise<{ changed: boolean; commit: string }>;
  backupStateInspect(options: { source?: "git" | "file"; password?: string; operationId: string; paths?: Record<string, string> }): Promise<StateBackupPreview | {cancelled: true}>;
  backupStateRestore(options: { token: string; password?: string; paths: Record<string, string>; operationId: string; allowInstall: boolean }): Promise<import("./backup").BackupResult>;
}

import type { BackupExtension } from "./backup-extension-rules.ts";
import type { StateBackupBridge } from "./state-backup";
/** JSON-only backup contract shared by Electron, renderer and archive modules. */
export type BackupRoot = { id: string; kind: "agent" | "home" | "project" | "external" | "ui"; label: string; originalPath: string };
export type BackupResource = {
  id: string; rootId: string; relativePath: string; label: string; kind: string;
  executable: boolean; sensitive: boolean; securityPolicy?: boolean;
  availability: "offlineReady" | "requiresReinstall" | "unresolved";
  extension?: BackupExtension;
  source?: string; version?: string; requiredRootIds?: string[]; stableId?: string;
};
export type BackupEntry = { path: string; rootId: string; resourceId: string; relativePath: string; size: number; sha256: string; kind: string };
export type BackupManifest = {
  formatVersion: 2 | 3; archiveId: string; appVersion: string; sdkVersion: string; createdAt: string;
  snapshot?: { ruleVersion: 1 | 2; complete: true; categories: string[]; counts?: Record<string, number>; platform?: { os: string; arch: string } };
  roots: BackupRoot[]; resources: BackupResource[]; entries: BackupEntry[]; warnings: string[];
  uiState?: Record<string, string>;
  checkpoint?: {
    version: 1;
    absent: { rootId: string; relativePath: string }[];
    directories?: { rootId: string; relativePath: string }[];
    removedDirectories?: { rootId: string; relativePath: string; mode: number; uid: number; gid: number; acl?: string }[];
    permissions: { rootId: string; relativePath: string; mode: number; uid: number; gid: number; acl?: string }[];
  };
};
export type BackupScanPreview = {
  entries: number; bytes: number; kinds: Record<string, number>; warnings: string[]; blockers: string[];
  roots: BackupRoot[]; resources: BackupResource[]; fingerprint: string;
};
export type BackupInspection = { manifest: BackupManifest; archiveHash: string; legacy: boolean; warnings: string[] };
export type BackupRestoreResource = BackupResource & {
  entries: number; existing: number; extraFiles: string[]; mapped: boolean; blocked: boolean; warnings: string[];
};
export type BackupSummary = { createdAt: string; kinds: Record<string, number>; total: number; complete: boolean };
export type BackupRestoreMode = "full" | "merge";
export type BackupCheckpoint = { id: string; createdAt: string };
export type BackupRestorePreview = {
  resources: BackupRestoreResource[]; roots: BackupRoot[]; warnings: string[]; fingerprint: string;
  summary?: BackupSummary;
};
export type BackupDecision = { resourceId: string; conflict: "keep" | "replace"; activation: "defer" | "enable" };
export type BackupProgress = { operationId: string; phase: "scan" | "export" | "verify" | "plan" | "checkpoint" | "stage" | "commit" | "reload" | "rollback" | "install" | "done"; completed: number; total: number; resource?: string; checked?: number };
export type BackupUiState = Record<string, string>;
export type BackupExtensionResult = { id: string; name: string; status: "skipped" | "installed" | "failed" | "unresolved"; message?: string; retryable?: boolean };
export type BackupStateVerification = { credentials: true; memoryExpected: number; memoryVerified: number; mcp: boolean };
export type BackupResult = { stateVerification?: BackupStateVerification; extensions?: BackupExtensionResult[]; extensionTaskId?: string; restored: number; skipped: number; deferred: number; warnings: string[]; uiState?: BackupUiState; committed?: boolean; deleted?: number; rollbackId?: string; runtimeVerified?: boolean; unavailable?: number; loginRequired?: boolean; restartRequired?: boolean };
export interface BackupBridge extends StateBackupBridge {
  backupRetryExtensions(options: {taskId: string; extensionIds: string[]; operationId: string}): Promise<BackupResult>;
  backupCreate(options: { password: string; confirmPassword: string; operationId: string }): Promise<{ cancelled?: boolean; entries?: number; bytes?: number; warnings?: string[] }>;
  backupListCheckpoints(): Promise<{ checkpoints: BackupCheckpoint[] }>;
  backupRollback(options: { id: string; operationId: string }): Promise<BackupResult>;
  backupSelectProjects(): Promise<{ cancelled?: boolean; projects: { token: string; label: string }[] }>;
  backupScan(options: { projectTokens: string[]; operationId: string; uiState: BackupUiState }): Promise<{ token: string; preview: BackupScanPreview }>;
  backupExport(options: { token: string; password: string; confirmPassword: string; operationId: string; acknowledgeWarnings: boolean }): Promise<{ cancelled?: boolean; entries?: number; bytes?: number; warnings?: string[] }>;
  backupInspect(options: { kind: "select" } | { kind: "unlock"; token: string; password: string; operationId: string }): Promise<{ cancelled?: boolean; token?: string; name?: string; preview?: BackupRestorePreview; legacy?: boolean }>;
  backupSelectMappingTarget(options: { token: string; rootId: string }): Promise<{ cancelled?: boolean; preview?: BackupRestorePreview }>;
  backupRestore(options: { token: string; mode?: BackupRestoreMode; operationId: string; planFingerprint: string }): Promise<BackupResult>;
  backupCancel(options: { operationId?: string; token?: string }): Promise<void>;
  onBackupProgress(listener: (progress: BackupProgress) => void): () => void;
}

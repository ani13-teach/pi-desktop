"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { BackupCheckpoint, BackupProgress, BackupRestoreMode, BackupRestorePreview, BackupResult } from "@/shared/backup";
import type { DesktopBridge } from "@/shared/contract";
import { BACKUP_RESTORED_EVENT } from "@/shared/backup-preferences";
import { ConfigButton } from "./SettingsUi";
import { StateBackupSettings } from "./StateBackupSettings";

type Inspection = { token: string; name: string; preview?: BackupRestorePreview };
type Busy = "create" | "select" | "unlock" | "restore" | "rollback" | "retryExtensions";
type Operation = { id: string; kind: Busy; invalidated: boolean; cancelRequested: boolean };
type Result = { message: string; values: Record<string, string | number>; warnings: string[]; details?: BackupResult };

function validPassword(password: string) {
  return password.length >= 8 && password.length <= 1024;
}

function validResult(result: BackupResult) {
  return [result.restored, result.skipped, result.deferred].every((count) => Number.isInteger(count) && count >= 0)
    && Array.isArray(result.warnings)
    && (result.extensionTaskId === undefined || typeof result.extensionTaskId === "string" && result.extensionTaskId.length > 0 && result.extensionTaskId.length <= 128)
    && (result.extensions === undefined || Array.isArray(result.extensions)
      && new Set(result.extensions.map(item => item?.id)).size === result.extensions.length
      && result.extensions.every(item => item && typeof item.id === "string" && item.id.length > 0
        && typeof item.name === "string" && item.name.length > 0
        && ["skipped", "installed", "failed", "unresolved"].includes(item.status)
        && (item.message === undefined || typeof item.message === "string")
        && (item.retryable === undefined || typeof item.retryable === "boolean")));
}

function mergeExtensionResults(previous: BackupResult, update: BackupResult): BackupResult {
  const items = new Map((previous.extensions ?? []).map(item => [item.id, item]));
  for (const item of update.extensions ?? []) items.set(item.id, item);
  return { ...previous, extensions: [...items.values()],
    extensionTaskId: update.extensionTaskId ?? previous.extensionTaskId,
    warnings: [...new Set([...previous.warnings, ...update.warnings])],
    runtimeVerified: update.runtimeVerified ?? previous.runtimeVerified };
}

function BackupIcon({ restore = false }: { restore?: boolean }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {restore ? <><path d="M3 10a9 9 0 1 1 1 7M3 4v6h6" /><path d="M12 7v5l3 2" /></> : <><path d="M4 8h16v12H4zM3 4h18v4H3zM9 12h6" /></>}
  </svg>;
}

export function BackupSettings() {
  const bridge = typeof window === "undefined" ? undefined : window.piDesktop;
  return bridge?.backupStateStatus ? <StateBackupSettings bridge={bridge} /> : <LegacyBackupSettings />;
}

function LegacyBackupSettings() {
  const { t, locale, userMessage } = useI18n();
  const bridge: DesktopBridge | undefined = typeof window === "undefined" ? undefined : window.piDesktop;
  const [exportPassword, setExportPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [importPassword, setImportPassword] = useState("");
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [checkpoints, setCheckpoints] = useState<BackupCheckpoint[]>([]);
  const [checkpointId, setCheckpointId] = useState("");
  const [checkpointsLoading, setCheckpointsLoading] = useState(Boolean(bridge));
  const [checkpointError, setCheckpointError] = useState(false);
  const checkpointRequest = useRef(0);
  const mounted = useRef(false);
  const ownedTokens = useRef(new Set<string>());
  const ownedOperation = useRef<Operation | null>(null);
  const progressRef = useRef<BackupProgress | null>(null);

  const clearPasswords = () => { setExportPassword(""); setConfirmPassword(""); setImportPassword(""); };
  const formatDate = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString(locale);
  };
  const loadCheckpoints = async (active = () => mounted.current) => {
    if (!bridge) return;
    const request = ++checkpointRequest.current;
    const isLatest = () => active() && checkpointRequest.current === request;
    try {
      const response = await bridge.backupListCheckpoints();
      if (!isLatest()) return;
      setCheckpoints(response.checkpoints);
      setCheckpointId((current) => response.checkpoints.some((item) => item.id === current) ? current : response.checkpoints[0]?.id ?? "");
      setCheckpointError(false);
    } catch {
      if (isLatest()) setCheckpointError(true);
    } finally {
      if (isLatest()) setCheckpointsLoading(false);
    }
  };

  useEffect(() => {
    mounted.current = true;
    let active = true;
    void loadCheckpoints(() => active && mounted.current);
    const unsubscribe = bridge?.onBackupProgress((update) => {
      const operation = ownedOperation.current;
      if (mounted.current && operation?.id === update.operationId && !operation.invalidated) {
        progressRef.current = update;
        setProgress(update);
      }
    });
    return () => {
      active = false;
      mounted.current = false;
      unsubscribe?.();
      // Cancel only this component's operations and short-lived archive tokens.
      const operation = ownedOperation.current;
      ownedOperation.current = null;
      if (operation) void bridge?.backupCancel({ operationId: operation.id }).catch(() => {});
      const tokens = [...ownedTokens.current];
      ownedTokens.current.clear();
      for (const token of tokens) void bridge?.backupCancel({ token }).catch(() => {});
    };
  }, [bridge]);

  const releaseToken = async (token: string) => {
    await bridge!.backupCancel({ token });
    ownedTokens.current.delete(token);
  };
  const isCurrent = (operation: Operation) => mounted.current && ownedOperation.current === operation && !operation.invalidated;
  const adoptToken = async (token: string, operation: Operation) => {
    if (!isCurrent(operation)) { await bridge!.backupCancel({ token }); return false; }
    ownedTokens.current.add(token);
    return true;
  };
  const begin = (kind: Busy): Operation | null => {
    if (!bridge || !mounted.current || ownedOperation.current) return null;
    const operation = { id: globalThis.crypto.randomUUID(), kind, invalidated: false, cancelRequested: false };
    ownedOperation.current = operation;
    progressRef.current = null;
    setBusy(kind); setCancelling(false); setError(""); setNotice("");
    if (kind !== "retryExtensions") setResult(null);
    setProgress(null);
    return operation;
  };
  const finish = (operation: Operation) => {
    if (ownedOperation.current !== operation) return;
    ownedOperation.current = null;
    progressRef.current = null;
    if (mounted.current) { setBusy(null); setCancelling(false); setProgress(null); }
  };
  const fail = (operation: Operation, key: string, cause: unknown) => {
    if (!isCurrent(operation)) return;
    let detail = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
    for (const secret of [exportPassword, confirmPassword, importPassword])
      if (secret) detail = detail.split(secret).join("[redacted]");
    if (key === "backup.exportFailed" && detail.includes("EXPORT_MANIFEST_INVALID")) { setError(t("backup.exportManifestInvalid")); return; }
    if (key === "backup.exportFailed" && detail.includes("EXPORT_SELF_CHECK_FAILED")) { setError(t("backup.exportSelfCheckFailed")); return; }
    setError(userMessage(cause, key));
  };

  const createBackup = async () => {
    if (!validPassword(exportPassword) || exportPassword !== confirmPassword) return;
    const operation = begin("create"); if (!operation) return;
    try {
      const response = await bridge!.backupCreate({ password: exportPassword, confirmPassword, operationId: operation.id });
      if (!isCurrent(operation)) return;
      if (response.cancelled) { setNotice(t("backup.cancelled")); return; }
      if (!Number.isInteger(response.entries) || response.entries! < 0 || typeof response.bytes !== "number" || response.bytes < 0)
        throw new Error(t("backup.invalidResponse"));
      setResult({ message: "backup.exportResult", values: { count: response.entries!, bytes: response.bytes }, warnings: response.warnings ?? [] });
    } catch (cause) { fail(operation, "backup.exportFailed", cause); }
    finally { if (mounted.current) { setExportPassword(""); setConfirmPassword(""); } finish(operation); }
  };
  const selectArchive = async () => {
    const operation = begin("select"); if (!operation) return;
    setImportPassword("");
    try {
      if (inspection) { setInspection(null); await releaseToken(inspection.token); }
      if (!isCurrent(operation)) return;
      const response = await bridge!.backupInspect({ kind: "select" });
      if (response.cancelled) { if (isCurrent(operation)) setNotice(t("backup.cancelled")); return; }
      if (response.token && !await adoptToken(response.token, operation)) return;
      if (!response.token || !response.name) throw new Error(t("backup.invalidResponse"));
      if (isCurrent(operation)) setInspection({ token: response.token, name: response.name });
    } catch (cause) { fail(operation, "backup.inspectFailed", cause); }
    finally { finish(operation); }
  };
  const unlockArchive = async () => {
    if (!inspection || !importPassword || importPassword.length > 1024) return;
    const operation = begin("unlock"); if (!operation) return;
    try {
      const response = await bridge!.backupInspect({ kind: "unlock", token: inspection.token, password: importPassword, operationId: operation.id });
      if (!isCurrent(operation)) return;
      if (response.cancelled) { setNotice(t("backup.cancelled")); return; }
      if (!response.preview) throw new Error(t("backup.invalidResponse"));
      setInspection({ ...inspection, preview: response.preview });
    } catch (cause) { fail(operation, "backup.inspectFailed", cause); }
    finally { if (mounted.current) setImportPassword(""); finish(operation); }
  };
  const restoreBackup = async (mode: BackupRestoreMode) => {
    if (!inspection?.preview || (mode === "full" && inspection.preview.summary?.complete !== true)) return;
    const operation = begin("restore"); if (!operation) return;
    try {
      const response = await bridge!.backupRestore({ token: inspection.token, mode, operationId: operation.id, planFingerprint: inspection.preview.fingerprint });
      if (!isCurrent(operation)) return;
      if (!validResult(response)) throw new Error(t("backup.invalidResponse"));
      if (response.committed === false) throw new Error(t("backup.notCommitted"));
      setInspection(null);
      setResult({ message: "backup.restoreResult", values: { restored: response.restored, skipped: response.skipped, deferred: response.deferred }, warnings: response.warnings, details: response });
      window.dispatchEvent(new Event(BACKUP_RESTORED_EVENT));
      // Cleanup and checkpoint refresh do not extend the completed write's cancellation window.
      void releaseToken(inspection.token).catch(() => { if (mounted.current) setError(t("backup.cleanupFailed")); });
      void loadCheckpoints();
    } catch (cause) { fail(operation, "backup.restoreFailed", cause); }
    finally { finish(operation); }
  };
  const retryExtension = async (id: string) => {
    const previous = result;
    if (!previous?.details?.extensionTaskId || !previous.details.extensions?.some(item => item.id === id && item.retryable && ["failed", "unresolved"].includes(item.status))) return;
    const operation = begin("retryExtensions"); if (!operation) return;
    try {
      const response = await bridge!.backupRetryExtensions({ taskId: previous.details.extensionTaskId, extensionIds: [id], operationId: operation.id });
      if (!isCurrent(operation)) return;
      if (!validResult(response)) throw new Error(t("backup.invalidResponse"));
      const details = mergeExtensionResults(previous.details, response);
      setResult({ ...previous, warnings: details.warnings, details });
      void loadCheckpoints();
    } catch (cause) { fail(operation, "backup.extensionRetryFailed", cause); }
    finally { finish(operation); }
  };
  const rollbackBackup = async (id: string) => {
    if (!id) return;
    const operation = begin("rollback"); if (!operation) return;
    try {
      const response = await bridge!.backupRollback({ id, operationId: operation.id });
      if (!isCurrent(operation)) return;
      if (!validResult(response)) throw new Error(t("backup.invalidResponse"));
      if (response.committed === false) throw new Error(t("backup.notCommitted"));
      setResult({ message: "backup.rollbackResult", values: { restored: response.restored, skipped: response.skipped, deferred: response.deferred }, warnings: response.warnings, details: response });
      window.dispatchEvent(new Event(BACKUP_RESTORED_EVENT));
      if (inspection) {
        setInspection(null); setImportPassword("");
        void releaseToken(inspection.token).catch(() => { if (mounted.current) setError(t("backup.cleanupFailed")); });
      }
      void loadCheckpoints();
    } catch (cause) { fail(operation, "backup.rollbackFailed", cause); }
    finally { finish(operation); }
  };
  const cancel = async () => {
    const operation = ownedOperation.current;
    if (!operation || operation.cancelRequested || ["commit", "reload", "done"].includes(progressRef.current?.phase ?? "")) return;
    operation.cancelRequested = true;
    setCancelling(true); clearPasswords();
    // Read-only flows may discard late replies; writes must await their authoritative result.
    const readOnly = operation.kind === "select" || operation.kind === "unlock";
    const tokens = readOnly ? [...ownedTokens.current] : [];
    if (readOnly) { operation.invalidated = true; setInspection(null); }
    try {
      await bridge!.backupCancel({ operationId: operation.id });
      if (readOnly) {
        await Promise.all(tokens.map(releaseToken));
        if (mounted.current && ownedOperation.current === operation) setNotice(t("backup.cancelled"));
      }
    } catch {
      if (mounted.current && ownedOperation.current === operation) setError(t("backup.cancelFailed"));
    }
  };

  const preview = inspection?.preview;
  const summary = preview?.summary;
  const details = result?.details;
  const committing = ["commit", "reload", "done"].includes(progress?.phase ?? "");
  const phaseKey = progress?.phase === "done" ? "backup.finishing" : progress ? `backup.phase.${progress.phase}` : "backup.working";

  return <div className="settings-general backup-settings">
    <div className="backup-content">
      <h2 className="settings-general-title">{t("backup.title")}</h2>
      {!bridge ? <p role="status" className="settings-general-description">{t("backup.desktopOnly")}</p> : <>
        <p className="settings-general-description backup-intro">{t("backup.exportHint")}</p>
        <section className="backup-section" aria-labelledby="backup-create-heading">
          <header className="backup-card-heading"><span className="backup-card-icon"><BackupIcon /></span><div>
            <h3 id="backup-create-heading">{t("backup.export")}</h3><p>{t("backup.createScope")}</p>
          </div></header>
          <form onSubmit={(event) => { event.preventDefault(); void createBackup(); }}>
            <div className="backup-passwords">
              <label className="config-field"><span className="config-field-label">{t("backup.password")}</span>
                <input className="backup-input" type="password" autoComplete="new-password" minLength={8} maxLength={1024} placeholder={t("backup.passwordPlaceholder")} value={exportPassword} disabled={busy !== null} onChange={(event) => setExportPassword(event.target.value)} /></label>
              <label className="config-field"><span className="config-field-label">{t("backup.confirmPassword")}</span>
                <input className="backup-input" type="password" autoComplete="new-password" minLength={8} maxLength={1024} value={confirmPassword} disabled={busy !== null} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
            </div>
            {exportPassword && !validPassword(exportPassword) && <p className="settings-general-error" role="alert">{t("backup.passwordLength")}</p>}
            {confirmPassword && exportPassword !== confirmPassword && <p className="settings-general-error" role="alert">{t("backup.passwordMismatch")}</p>}
            <div className="backup-toolbar backup-submit"><ConfigButton type="submit" variant="primary" disabled={busy !== null || !validPassword(exportPassword) || exportPassword !== confirmPassword}>{t(busy === "create" ? "backup.exporting" : "backup.export")}</ConfigButton></div>
          </form>
        </section>
        <section className="backup-section" aria-labelledby="backup-restore-heading">
          <header className="backup-card-heading"><span className="backup-card-icon"><BackupIcon restore /></span><div>
            <h3 id="backup-restore-heading">{t("backup.import")}</h3><p>{t("backup.importHint")}</p>
          </div></header>
          <div className={`backup-file-picker${inspection ? " has-file" : ""}`}>
            {!inspection && <BackupIcon restore />}
            {inspection && <p className="backup-filename" title={inspection.name}>{inspection.name}</p>}
            <ConfigButton disabled={busy !== null} onClick={() => void selectArchive()}>{t(inspection ? "backup.chooseAgain" : "backup.chooseFile")}</ConfigButton>
          </div>
          {inspection && !preview && <form className="backup-unlock" onSubmit={(event) => { event.preventDefault(); void unlockArchive(); }}>
            <label className="config-field"><span className="config-field-label">{t("backup.password")}</span>
              <input className="backup-input" type="password" autoComplete="off" minLength={1} maxLength={1024} value={importPassword} disabled={busy !== null} onChange={(event) => setImportPassword(event.target.value)} /></label>
            <ConfigButton type="submit" disabled={busy !== null || !importPassword || importPassword.length > 1024}>{t(busy === "unlock" ? "backup.inspecting" : "backup.unlock")}</ConfigButton>
          </form>}
          {preview && <div className="backup-preview">
            {summary && <><p className="backup-summary-date">{t("backup.createdAt", { date: formatDate(summary.createdAt) })}</p>
              <p className="backup-summary-count">{t("backup.summaryTotal", { count: summary.total })}</p>
              <p className="backup-kind-summary">{Object.entries(summary.kinds).map(([kind, count]) => {
                const key = `backup.kind.${kind}`;
                return `${t(key) === key ? kind : t(key)} ${count}`;
              }).join(" · ")}</p></>}
            {summary?.complete !== true && <p className="backup-help backup-legacy" role="status">{t("backup.mergeOnly")}</p>}
            <div className="backup-toolbar backup-restore-actions">
              <ConfigButton variant="primary" disabled={busy !== null || summary?.complete !== true} onClick={() => void restoreBackup("full")}>{t("backup.restore")}</ConfigButton>
              <ConfigButton disabled={busy !== null} onClick={() => void restoreBackup("merge")}>{t("backup.merge")}</ConfigButton>
            </div>
          </div>}
        </section>
        {notice && <p className="backup-feedback" role="status">{notice}</p>}
        {error && <p role="alert" className="settings-general-error backup-feedback">{userMessage(error)}</p>}
        {result && <div className="backup-feedback backup-result" role="status"><p>{t(result.message, result.values)}</p>
          {details?.runtimeVerified === true && <p>{t("backup.runtimeVerified")}</p>}
          {details?.runtimeVerified === false && <p>{t("backup.runtimeUnverified")}</p>}
          {details?.deleted ? <p>{t("backup.deleted", { count: details.deleted })}</p> : null}
          {details?.unavailable ? <p>{t("backup.unavailable", { count: details.unavailable })}</p> : null}
          {details?.loginRequired && <p>{t("backup.loginRequired")}</p>}
          {details?.restartRequired && <p>{t("backup.restartRequired")}</p>}
          {details?.extensions && details.extensions.length > 0 && <details className="backup-extension-results" open={details.extensions.some(item => item.status === "failed" || item.status === "unresolved")}>
            <summary>{t("backup.extensionResults", { count: details.extensions.length })}</summary>
            <ul>{details.extensions.map(item => <li key={item.id}>
              <div className="backup-extension-info"><span className="backup-extension-name">{item.name}</span>
                {item.message && <small className="backup-extension-message">{userMessage(item.message, "message.warning")}</small>}</div>
              <span className={`backup-extension-status is-${item.status}`}>{t(`backup.extension.status.${item.status}`)}</span>
              {item.retryable && details.extensionTaskId && ["failed", "unresolved"].includes(item.status)
                && <ConfigButton disabled={busy !== null} aria-label={t("backup.extensionRetryName", { name: item.name })} onClick={() => void retryExtension(item.id)}>{t("backup.extensionRetry")}</ConfigButton>}
            </li>)}</ul>
          </details>}
          {result.warnings.length > 0 && <details className="backup-result-details"><summary>{t("backup.resultDetails", { count: result.warnings.length })}</summary><pre>{result.warnings.map(warning => userMessage(warning, "message.warning")).join("\n")}</pre></details>}
          {details?.rollbackId && <ConfigButton disabled={busy !== null} onClick={() => void rollbackBackup(details.rollbackId!)}>{t("backup.undoRestore")}</ConfigButton>}
        </div>}
        {(checkpoints.length > 0 || checkpointError) && <section className="backup-checkpoints" aria-labelledby="backup-checkpoints-heading">
          <h3 id="backup-checkpoints-heading">{t("backup.checkpoints")}</h3>
          {checkpointError && <p role="alert" className="settings-general-error">{t("backup.checkpointsFailed")}</p>}
          {checkpoints.length > 0 && <div className="backup-toolbar">
            <select className="backup-input" aria-label={t("backup.checkpoints")} value={checkpointId} disabled={busy !== null || checkpointsLoading} onChange={(event) => setCheckpointId(event.target.value)}>
              {checkpoints.map((checkpoint) => <option key={checkpoint.id} value={checkpoint.id}>{formatDate(checkpoint.createdAt)}</option>)}
            </select>
            <ConfigButton disabled={busy !== null || checkpointsLoading || !checkpointId} onClick={() => void rollbackBackup(checkpointId)}>{t("backup.rollback")}</ConfigButton>
          </div>}
        </section>}
      </>}
    </div>
    {bridge && busy && <footer className="backup-action-bar"><div className="backup-progress" role="status">
      <p>{t(cancelling && !committing ? "backup.cancelling" : phaseKey)}
        {progress?.resource && <small className="backup-progress-detail" title={progress.resource}><span className="backup-progress-resource">{progress.resource}</span>{progress.checked !== undefined && <span> · {t("backup.checked", { count: progress.checked })}</span>}</small>}
      </p>
      <progress max={Math.max(1, progress?.total ?? 0)} value={progress && progress.total > 0 ? Math.max(0, Math.min(progress.completed, progress.total)) : undefined} aria-label={t("backup.progress")} />
      {progress && progress.total > 0 && <span>{progress.completed} / {progress.total}</span>}
      <ConfigButton disabled={cancelling || committing} onClick={() => void cancel()}>{t("backup.cancel")}</ConfigButton>
    </div></footer>}
  </div>;
}

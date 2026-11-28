"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { backupCancellation } from "@/lib/i18n/user-message";
import type { DesktopBridge } from "@/shared/contract";
import type { BackupCheckpoint, BackupProgress, BackupResult } from "@/shared/backup";
import type { StateBackupPreview, StateBackupSettings } from "@/shared/state-backup";
import { BACKUP_RESTORED_EVENT } from "@/shared/backup-preferences";
import { ConfigButton } from "./SettingsUi";

export function StateBackupSettings({ bridge }: { bridge: DesktopBridge }) {
  const { t, locale, userMessage } = useI18n();
  const [settings, setSettings] = useState<StateBackupSettings | null>(null);
  const [repository, setRepository] = useState("");
  const [primary, setPrimary] = useState(true), [remember, setRemember] = useState(true), [automatic, setAutomatic] = useState(false);
  const [password, setPassword] = useState(""), [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null), [progress, setProgress] = useState<BackupProgress | null>(null);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<StateBackupPreview | null>(null), [paths, setPaths] = useState<Record<string, string>>({}), [allowInstall, setAllowInstall] = useState(false);
  const [result, setResult] = useState<BackupResult | null>(null);
  const [checkpoints, setCheckpoints] = useState<BackupCheckpoint[]>([]), [checkpointId, setCheckpointId] = useState("");
  const alive = useRef(false), operation = useRef<string | null>(null), selected = useRef<string | null>(null);
  const operationKind = useRef<string | null>(null);
  const feedback = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (error) feedback.current?.scrollIntoView({ block: "nearest" }); }, [error]);
  const isCurrent = (id: string) => alive.current && operation.current === id;
  const canReplace = !busy || ["sync", "export"].includes(busy);
  const passwordInvalid = !!password && (password.length < 12 || password.length > 1024);
  const passwordMismatch = !!password && password !== confirmPassword;
  const dirty = settings && (repository.trim() !== settings.repository || primary !== settings.primary || automatic !== settings.automatic || remember !== settings.passwordSaved);
  const formatDate = (value: string) => new Date(value).toLocaleString(locale === "zh-CN" ? "zh-CN" : locale === "zh-TW" ? "zh-TW" : "en-US");
  const refresh = async (form = false, expectedId?: string) => {
    const [value, history] = await Promise.all([bridge.backupStateStatus(), bridge.backupListCheckpoints()]);
    if (!alive.current || expectedId && operation.current !== expectedId) return;
    setSettings(value); setCheckpoints(history.checkpoints); setCheckpointId(previous => history.checkpoints.some(c => c.id === previous) ? previous : history.checkpoints[0]?.id ?? "");
    if (form) { setRepository(value.repository); setPrimary(value.repository ? value.primary : true); setRemember(value.repository ? value.passwordSaved : true); setAutomatic(value.automatic); }
  };
  useEffect(() => {
    alive.current = true;
    void refresh(true).catch(() => { if (alive.current) setError(t("backup.state.failure")); });
    const unsubscribe = bridge.onBackupProgress(value => { if (alive.current && value.operationId === operation.current) setProgress(value); });
    return () => { alive.current = false; unsubscribe(); if (operation.current) void bridge.backupCancel({ operationId: operation.current }).catch(() => {}); if (selected.current) void bridge.backupCancel({ token: selected.current }).catch(() => {}); };
  }, [bridge]);
  const clearPreview = async () => {
    const token = selected.current; selected.current = null; setPreview(null); setPaths({}); setAllowInstall(false);
    if (token) await bridge.backupCancel({ token });
  };
  const validationError = (kind: string): string | null => {
    if (!["save", "sync", "export", "inspect-git", "inspect-file", "restore"].includes(kind)) return null;
    if (!settings) return "backup.state.notReady";
    if (passwordInvalid) return "backup.state.passwordRange";
    if (!password && !settings.passwordSaved) return "backup.state.passwordRequired";
    if (["save", "sync", "export"].includes(kind) && (password || confirmPassword) && password !== confirmPassword) return confirmPassword ? "backup.passwordMismatch" : "backup.state.confirmRequired";
    if (kind === "save" && (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(repository.trim()) || [".", ".."].includes(repository.trim().split("/")[1]))) return "backup.state.repositoryInvalid";
    if (["sync", "inspect-git"].includes(kind) && (!settings.repository || dirty)) return "backup.state.saveFirst";
    if (kind === "sync" && !settings.primary) return "backup.state.primaryRequired";
    if (kind === "restore" && (!preview || preview.bindings.some(binding => !paths[binding.id]?.trim()))) return "backup.state.pathsRequired";
    return null;
  };
  const run = async (kind: string, work: (id: string) => Promise<void>, keepPassword = false) => {
    if (operation.current && !(["sync", "export"].includes(kind) && ["sync", "export"].includes(operationKind.current ?? ""))) return;
    const invalid = validationError(kind);
    if (invalid) { setError(t(invalid)); setNotice(""); return; }
    const id = crypto.randomUUID(); operation.current = id; operationKind.current = kind; setBusy(kind); setProgress(null); setError(""); setNotice("");
    try { await work(id); if (isCurrent(id)) await refresh(false, id); }
    catch (cause) {
      if (isCurrent(id)) {
        const cancellation = backupCancellation(cause);
        if (cancellation) setNotice(t(cancellation === "superseded" ? "message.backupSuperseded" : "backup.cancelled"));
        else setError(userMessage(cause, "backup.state.failure"));
      }
    } finally {
      if (operation.current === id) {
        operation.current = null; operationKind.current = null;
        if (alive.current) { setBusy(null); setProgress(null); if (!keepPassword) { setPassword(""); setConfirmPassword(""); } }
      }
    }
  };
  const acceptResult = (value: BackupResult) => {
    if (!value.committed || ![value.restored, value.skipped, value.deferred].every(n => Number.isSafeInteger(n) && n >= 0) || !Array.isArray(value.warnings)) throw new Error(t("backup.invalidResponse"));
    if (!alive.current) return; setResult(value); window.dispatchEvent(new Event(BACKUP_RESTORED_EVENT));
  };
  const save = () => run("save", async id => {
    const value = await bridge.backupStateConfigure({ repository: repository.trim(), primary, automatic, rememberPassword: remember, password: password || undefined, confirmPassword: confirmPassword || undefined, operationId: id });
    if (alive.current) { setSettings(value); setRepository(value.repository); setNotice(t("backup.state.saved")); }
  });
  const sync = () => run("sync", async id => {
    setResult(null); const response = await bridge.backupStateSync({ password: password || undefined, operationId: id });
    if (!response.commit || typeof response.changed !== "boolean") throw new Error(t("backup.invalidResponse"));
    if (isCurrent(id)) setNotice(t(response.changed ? "backup.state.synced" : "backup.state.unchanged"));
  });
  const exportFile = () => run("export", async id => {
    const response = await bridge.backupStateExport({ password, confirmPassword, operationId: id });
    if (!isCurrent(id)) return;
    if (response.cancelled) setNotice(t("backup.cancelled")); else if (Number.isSafeInteger(response.entries)) setNotice(t("backup.state.exported", { count: response.entries! })); else throw new Error(t("backup.invalidResponse"));
  });
  const inspect = (source: "git" | "file") => run("inspect-" + source, async id => {
    await clearPreview(); setResult(null);
    const response = await bridge.backupStateInspect({ source, password: password || undefined, operationId: id });
    if ("cancelled" in response) { if (alive.current) setNotice(t("backup.cancelled")); return; }
    if (!response.token || !Number.isSafeInteger(response.entries) || !Array.isArray(response.bindings) || !Array.isArray(response.packages) || !Array.isArray(response.requirements)) throw new Error(t("backup.invalidResponse"));
    if (!alive.current) { await bridge.backupCancel({ token: response.token }); return; }
    selected.current = response.token; setPreview(response);
  }, true);
  const restore = () => run("restore", async id => {
    if (!preview) return; const response = await bridge.backupStateRestore({ token: preview.token, password: password || undefined, paths, allowInstall, operationId: id });
    acceptResult(response); if (alive.current) await clearPreview();
  });
  const rollback = (id: string) => run("rollback", async operationId => acceptResult(await bridge.backupRollback({ id, operationId })));
  const retry = (id: string) => run("retry", async operationId => { if (result?.extensionTaskId) acceptResult(await bridge.backupRetryExtensions({ taskId: result.extensionTaskId, extensionIds: [id], operationId })); });
  const committing = ["commit", "reload", "done"].includes(progress?.phase ?? "");

  return <div className="settings-general backup-settings state-backup-settings">
    <div className="backup-content">
      <h2 className="settings-general-title">{t("backup.title")}</h2>
      <p className="settings-general-description backup-intro">{t("backup.state.scope")}</p>
      {(notice || error || settings?.lastError && !busy) && <div className="backup-feedback" ref={feedback}>{notice && <p role="status">{userMessage(notice)}</p>}{(error || settings?.lastError && !busy) && <p role="alert" className="settings-general-error">{userMessage(error || settings?.lastError, "backup.state.failure")}</p>}</div>}
      <section className="backup-section" aria-labelledby="state-github-heading">
        <header className="state-heading"><h3 id="state-github-heading">{t("backup.state.github")}</h3><span className="state-badge">{settings?.lastSyncedAt ? t("backup.state.lastSync") + " " + formatDate(settings.lastSyncedAt) : t("backup.state.never")}</span></header>
        <form onSubmit={event => { event.preventDefault(); void save(); }}>
          <div className="state-form-grid">
            <label className="config-field"><span className="config-field-label">{t("backup.state.repository")}</span><input className="backup-input" name="repository" placeholder="owner/name" autoComplete="off" spellCheck={false} maxLength={140} value={repository} onChange={event => setRepository(event.target.value)} disabled={!!busy || !settings} /></label>
            <label className="config-field"><span className="config-field-label">{t("backup.state.role")}</span><select className="backup-input" name="role" value={primary ? "primary" : "reader"} onChange={event => { setPrimary(event.target.value === "primary"); if (event.target.value !== "primary") setAutomatic(false); }} disabled={!!busy || !settings}><option value="primary">{t("backup.state.primary")}</option><option value="reader">{t("backup.state.reader")}</option></select></label>
            <label className="config-field"><span className="config-field-label">{t("backup.password")}</span><input className="backup-input" name="password" type="password" autoComplete="off" maxLength={1024} placeholder={t(settings?.passwordSaved ? "backup.state.savedPassword" : "backup.state.password")} value={password} onChange={event => setPassword(event.target.value)} disabled={!!busy} aria-invalid={passwordInvalid} aria-describedby="state-password-help" /><span id="state-password-help" className={passwordInvalid ? "state-field-help settings-general-error" : "state-field-help"}>{t(settings?.passwordSaved && !password ? "backup.state.savedPassword" : "backup.state.passwordRange")}</span></label>
            <label className="config-field"><span className="config-field-label">{t("backup.confirmPassword")}</span><input className="backup-input" name="confirm-password" type="password" autoComplete="off" maxLength={1024} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} disabled={!!busy} aria-invalid={passwordMismatch && !!confirmPassword} aria-describedby={passwordMismatch ? "state-confirm-password-help" : undefined} />{passwordMismatch && <span id="state-confirm-password-help" className={confirmPassword ? "state-field-help settings-general-error" : "state-field-help"} aria-live="polite">{t(confirmPassword ? "backup.passwordMismatch" : "backup.state.confirmRequired")}</span>}</label>
          </div>
          <div className="state-options">
            <label><input type="checkbox" checked={remember} onChange={event => { setRemember(event.target.checked); if (!event.target.checked) setAutomatic(false); }} disabled={!!busy} />{t("backup.state.remember")}</label>
            <label><input type="checkbox" checked={automatic} onChange={event => setAutomatic(event.target.checked)} disabled={!!busy || !primary || !remember} />{t("backup.state.automatic")}</label>
          </div>
          <div className="backup-toolbar state-actions">
            <ConfigButton variant="primary" disabled={!canReplace} onClick={() => void sync()}>{t("backup.state.sync")}</ConfigButton>
            <ConfigButton type="submit" disabled={!!busy}>{t("backup.state.save")}</ConfigButton>
            <ConfigButton disabled={!canReplace} onClick={() => void exportFile()}>{t("backup.state.export")}</ConfigButton>
          </div>
          {settings && (!settings.repository || dirty) && <p className="backup-help">{t("backup.state.saveFirst")}</p>}
        </form>
      </section>
      <section className="backup-section" aria-labelledby="state-restore-heading">
        <header className="state-heading"><h3 id="state-restore-heading">{t("backup.state.restore")}</h3></header>
        <p className="settings-general-description">{t("backup.state.restoreHint")}</p>
        <div className="backup-toolbar"><ConfigButton disabled={!!busy} onClick={() => void inspect("git")}>{t("backup.state.pull")}</ConfigButton><ConfigButton disabled={!!busy} onClick={() => void inspect("file")}>{t("backup.state.file")}</ConfigButton></div>
        {preview && <div className="state-preview">
          <p className="state-preview-count">{t("backup.state.preview", { count: preview.entries })}</p>
          {preview.bindings.length > 0 && <fieldset className="state-bindings"><legend>{t("backup.state.paths")}</legend>{preview.bindings.map(binding => <label className="config-field" key={binding.id}><span className="config-field-label">{binding.label}</span><input className="backup-input" value={paths[binding.id] ?? ""} disabled={!!busy} onChange={event => setPaths(previous => ({ ...previous, [binding.id]: event.target.value }))} /></label>)}</fieldset>}
          {preview.requirements.length > 0 && <details className="state-package-list" open><summary>{t("backup.state.environment")} · {preview.requirements.length}</summary><ul>{preview.requirements.map((name, index) => <li key={name + index}>{name}</li>)}</ul></details>}
          {preview.packages.length > 0 && <details className="state-package-list"><summary>{t("backup.state.plugins")} · {preview.packages.length}</summary><ul>{preview.packages.map((p, i) => <li key={p.name + i}>{p.name} <code>{p.version ?? "—"}</code></li>)}</ul></details>}
          {preview.packages.length > 0 && <label className="state-checkbox"><input type="checkbox" checked={allowInstall} disabled={!!busy} onChange={event => setAllowInstall(event.target.checked)} />{t("backup.state.install")}</label>}
          <p className="backup-help">{t("backup.state.replace")}</p>
          <div className="backup-toolbar state-actions"><ConfigButton variant="primary" disabled={!!busy} onClick={() => void restore()}>{t("backup.restore")}</ConfigButton><ConfigButton disabled={!!busy} onClick={() => void clearPreview().catch(() => setError(t("backup.cleanupFailed")))}>{t("backup.cancel")}</ConfigButton></div>
        </div>}
      </section>
      {result && <section className="state-result backup-feedback" role="status">
        <h3>{t("backup.state.restored", { count: result.restored })}</h3>
        <ul><li>{t(result.runtimeVerified ? "backup.state.core" : "backup.state.corePending")}</li>{(result.deferred + (result.unavailable ?? 0)) > 0 && <li>{t("backup.state.pending", { count: result.deferred + (result.unavailable ?? 0) })}</li>}{result.loginRequired && <li>{t("backup.loginRequired")}</li>}{result.restartRequired && <li>{t("backup.restartRequired")}</li>}</ul>
        {result.stateVerification && <ul className="state-verification">
          <li>{t("backup.state.credentialsChecked")}</li>
          <li>{t("backup.state.memoryChecked", { verified: result.stateVerification.memoryVerified, expected: result.stateVerification.memoryExpected })}</li>
          <li>{t(result.deferred || result.unavailable || result.extensions?.some(item => ["failed", "unresolved"].includes(item.status)) ? "backup.state.dependenciesPending" : "backup.state.dependenciesChecked")}</li>
          <li>{t(result.stateVerification.mcp ? "backup.state.mcpChecked" : "backup.state.mcpPending")}</li>
          <li>{t("backup.state.modelNotRun")}</li>
        </ul>}
        {result.extensions && <ul className="state-extension-results">{result.extensions.map(item => <li key={item.id}><span>{item.name} · {t("backup.extension.status." + item.status)}{item.message && <small className="backup-extension-message">{userMessage(item.message, "message.warning")}</small>}</span>{item.retryable && result.extensionTaskId && <ConfigButton disabled={!!busy} onClick={() => void retry(item.id)}>{t("backup.extensionRetry")}</ConfigButton>}</li>)}</ul>}
        {result.warnings.length > 0 && <details className="backup-result-details" open><summary>{t("backup.resultDetails", { count: result.warnings.length })}</summary><pre>{result.warnings.map(warning => userMessage(warning, "message.warning")).join("\n")}</pre></details>}
        {result.rollbackId && <ConfigButton disabled={!!busy} onClick={() => void rollback(result.rollbackId!)}>{t("backup.undoRestore")}</ConfigButton>}
      </section>}
      <details className="state-rollback"><summary>{t("backup.state.rollback")}</summary>{checkpoints.length ? <div className="backup-toolbar"><select className="backup-input" aria-label={t("backup.checkpoints")} value={checkpointId} disabled={!!busy} onChange={event => setCheckpointId(event.target.value)}>{checkpoints.map(c => <option key={c.id} value={c.id}>{formatDate(c.createdAt)}</option>)}</select><ConfigButton disabled={!!busy || !checkpointId} onClick={() => void rollback(checkpointId)}>{t("backup.rollback")}</ConfigButton></div> : <p className="settings-general-description">{t("backup.state.noCheckpoints")}</p>}</details>
    </div>
    {busy && <footer className="backup-action-bar"><div className="backup-progress" role="status"><p>{t(progress ? progress.phase === "done" ? "backup.finishing" : "backup.phase." + progress.phase : "backup.state.working")}{progress?.resource && <small className="backup-progress-resource">{progress.resource}</small>}</p><progress max={progress?.total || 1} value={progress?.total ? progress.completed : undefined} aria-label={t("backup.progress")} /><ConfigButton disabled={committing} onClick={() => { if (operation.current) void bridge.backupCancel({ operationId: operation.current }).catch(() => setError(t("backup.cancelFailed"))); }}>{t("backup.cancel")}</ConfigButton></div></footer>}
  </div>;
}

"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useTheme } from "@/hooks/useTheme";
import { THEME_OPTIONS, type ThemePreference } from "@/lib/theme";
import { ThemeIcon } from "./ThemeIcon";
import {
  CHAT_CONTENT_WIDTH_DEFAULT, CHAT_CONTENT_WIDTH_MAX, CHAT_CONTENT_WIDTH_MIN,
  CHAT_CONTENT_FONT_SIZE_DEFAULT, CHAT_CONTENT_FONT_SIZE_MAX, CHAT_CONTENT_FONT_SIZE_MIN,
  useChatAppearance,
} from "@/hooks/useChatAppearance";
import { sendAgentCommand } from "@/lib/agent-client";
import type { ShellToolSettingsResponse } from "@/lib/api-types";
import type { Locale } from "@/lib/i18n/types";
import { isThinkingExpandedByDefault, setThinkingExpandedByDefault } from "@/lib/thinking-expansion-preference";
import { setupPushSubscription } from "@/lib/push-client";
import { ConfigButton, ConfigFooter, ConfigSwitch } from "./SettingsUi";

interface Props {
  cwd: string | null;
  sessionId: string | null;
  onSessionReloaded: () => void;
  quoteSelectionEnabled: boolean;
  onQuoteSelectionChange: (enabled: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
  onSavingChange: (saving: boolean) => void;
}

interface GeneralDraft {
  theme: ThemePreference;
  width: number;
  fontSize: number;
  thinking: boolean;
  quote: boolean;
  locale: Locale;
  code: boolean | null;
  shell: boolean | null;
  cleanup: boolean | null;
}

type IconKind = "appearance" | "chat" | "quick" | "code" | "shell" | "push" | "language" | "info" | "logs";

export function GeneralSettingsIcon({ kind }: { kind: IconKind }) {
  const paths: Record<IconKind, ReactNode> = {
    appearance: <><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.4-3.4 1.5 1.5 0 0 1 1.1-2.6H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8Z" /><path d="M7 10h.01M10 6.5h.01M15 7h.01M17 10.5h.01" strokeWidth="3" /></>,
    chat: <><path d="M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5Z" /><path d="M8 11h.01M12 11h.01M16 11h.01" strokeWidth="3" /></>,
    quick: <path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z" />,
    code: <path d="m7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16" />,
    shell: <><path d="m4 6 6 6-6 6M13 18h7" /></>,
    push: <><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M11 18h2" /></>,
    language: <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" /></>,
    logs: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6M8 12h8M8 16h5" /></>,
  };
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[kind]}</svg>;
}

function Section({ icon, title, hint, children }: { icon: IconKind; title: string; hint?: string; children: ReactNode }) {
  return <section className="settings-general-section general-card">
    <header className="general-card-heading"><GeneralSettingsIcon kind={icon} /><div><h3 className="settings-general-heading">{title}</h3>{hint && <p className="settings-general-description">{hint}</p>}</div></header>
    {children}
  </section>;
}

function Row({ label, hint, children, className = "" }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return <div className={`general-setting-row ${className}`}><div className="general-setting-copy"><span>{label}</span>{hint && <p>{hint}</p>}</div><div className="general-setting-control">{children}</div></div>;
}

export function GeneralSettings({ cwd, sessionId, onSessionReloaded, quoteSelectionEnabled, onQuoteSelectionChange, onDirtyChange, onSavingChange }: Props) {
  const { locale, setLocale, supportedLocales, t, userMessage } = useI18n();
  const { preference, setThemePreference } = useTheme();
  const { width: chatContentWidth, setWidth: setChatContentWidth, fontSize, setFontSize } = useChatAppearance();
  const initial: GeneralDraft = { theme: preference, width: chatContentWidth, fontSize, thinking: isThinkingExpandedByDefault(), quote: quoteSelectionEnabled, locale, code: null, shell: null, cleanup: null };
  const [draft, setDraft] = useState<GeneralDraft>(initial);
  const [baseline, setBaseline] = useState<GeneralDraft>(initial);
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const [shellSettings, setShellSettings] = useState<ShellToolSettingsResponse | null>(null);
  const [loadErrors, setLoadErrors] = useState<Record<string, string>>({});
  const [loadVersion, setLoadVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const mounted = useRef(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [reloadNeeded, setReloadNeeded] = useState(false);
  const [pushRegistering, setPushRegistering] = useState(false);
  const [pushStatus, setPushStatus] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  const [webAuthEnabled, setWebAuthEnabled] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [exportingLog, setExportingLog] = useState(false);
  const exportingLogRef = useRef(false);
  const [logStatus, setLogStatus] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  const [cleanupLoaded, setCleanupLoaded] = useState(false);
  const localCleanupRef = useRef(false);
  const [localCleanupWorking, setLocalCleanupWorking] = useState(false);
  const [localCleanupStatus, setLocalCleanupStatus] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { onSavingChange(saving || localCleanupWorking); }, [saving, localCleanupWorking, onSavingChange]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Locale hydration can complete after the settings dialog mounts.
  useEffect(() => {
    const previous = baselineRef.current.locale;
    setDraft((current) => current.locale === previous ? { ...current, locale } : current);
    setBaseline((current) => ({ ...current, locale }));
  }, [locale]);

  useEffect(() => {
    let cancelled = false;
    const load = async (key: "code" | "shell", endpoint: string) => {
      try {
        const response = await fetch(endpoint);
        const body = await response.json();
        if (!response.ok || body.error) throw new Error(body.error ?? `HTTP ${response.status}`);
        if (key === "code" && typeof body.enabled !== "boolean" || key === "shell" && (typeof body.isWindows !== "boolean" || typeof body.powerShellEnabled !== "boolean")) throw new Error("Invalid settings response");
        if (cancelled) return;
        const value: boolean | null = key === "code" ? body.enabled : body.isWindows ? body.powerShellEnabled : null;
        const previous = baselineRef.current[key];
        setDraft((current) => current[key] === previous ? { ...current, [key]: value } : current);
        setBaseline((current) => ({ ...current, [key]: value }));
        if (key === "shell") setShellSettings(body);
        setLoadErrors((current) => { const next = { ...current }; delete next[key]; return next; });
      } catch (cause) {
        if (!cancelled) setLoadErrors((current) => ({ ...current, [key]: cause instanceof Error ? cause.message : String(cause) }));
      }
    };
    void load("code", "/api/tools/codemode");
    void load("shell", "/api/tools/settings");
    return () => { cancelled = true; };
  }, [loadVersion]);

  useEffect(() => {
    let cancelled = false;
    if (!window.piDesktop?.getLocalCleanupEnabled) return;
    void window.piDesktop.getLocalCleanupEnabled().then(enabled => {
      if (cancelled) return;
      setDraft(current => ({ ...current, cleanup: enabled }));
      setBaseline(current => ({ ...current, cleanup: enabled }));
      setCleanupLoaded(true);
    }).catch(cause => { if (!cancelled) setLocalCleanupStatus({ kind: "error", message: String(cause) }); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/web-auth").then(response => response.ok ? response.json() : null)
      .then((body: { enabled?: boolean } | null) => { if (!cancelled) setWebAuthEnabled(body?.enabled === true); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const update = <K extends keyof GeneralDraft>(key: K, value: GeneralDraft[K]) => {
    setDraft(current => ({ ...current, [key]: value })); setSaved(false); setError("");
  };
  const reload = async () => {
    if (!sessionId) return;
    await sendAgentCommand(sessionId, { type: "reload" });
    if (mounted.current) { setReloadNeeded(false); onSessionReloaded(); }
  };
  const save = async () => {
    if (savingRef.current || !dirty) return;
    if (localCleanupRef.current) return;
    savingRef.current = true; setSaving(true); setError(""); setSaved(false);
    let shouldReload = reloadNeeded;
    try {
      for (const key of ["code", "shell"] as const) {
        if (draft[key] === null || draft[key] === baselineRef.current[key]) continue;
        const response = await fetch(key === "code" ? "/api/tools/codemode" : "/api/tools/settings", {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: draft[key] }),
        });
        const body = await response.json();
        if (!response.ok || body.error) throw new Error(body.error ?? `HTTP ${response.status}`);
        const value = key === "code" ? body.enabled : body.powerShellEnabled;
        if (typeof value !== "boolean" || value !== draft[key]) throw new Error("Settings change was not applied");
        // Remember successful writes even if a later setting fails, so retries are safe.
        const next = { ...baselineRef.current, [key]: value };
        baselineRef.current = next;
        if (mounted.current) { setBaseline(next); if (sessionId) setReloadNeeded(true); }
        shouldReload = true;
      }
      if (draft.cleanup !== null && draft.cleanup !== baselineRef.current.cleanup) {
        if (!window.piDesktop?.setLocalCleanupEnabled) throw new Error(t("settingsUi.cleanupUnavailable"));
        const value = await window.piDesktop.setLocalCleanupEnabled(draft.cleanup);
        if (value !== draft.cleanup) throw new Error(t("settingsUi.cleanupFailed"));
        baselineRef.current = { ...baselineRef.current, cleanup: value };
        if (mounted.current) setBaseline(baselineRef.current);
        window.dispatchEvent(new Event("pi-local-cleanup-changed"));
      }
      if (!mounted.current) return;
      setThemePreference(draft.theme);
      setChatContentWidth(draft.width); setFontSize(draft.fontSize);
      setThinkingExpandedByDefault(draft.thinking); onQuoteSelectionChange(draft.quote); setLocale(draft.locale);
      const local = { theme: draft.theme, width: draft.width, fontSize: draft.fontSize, thinking: draft.thinking, quote: draft.quote, locale: draft.locale };
      baselineRef.current = { ...baselineRef.current, ...local };
      setBaseline(current => ({ ...current, ...local })); setSaved(true);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (shouldReload && sessionId) {
        try { await reload(); } catch { if (mounted.current) { setReloadNeeded(true); setError(current => current || t("settingsUi.reloadFailed")); } }
      }
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  const reset = () => {
    setDraft(current => ({ ...current, theme: "auto", width: CHAT_CONTENT_WIDTH_DEFAULT, fontSize: CHAT_CONTENT_FONT_SIZE_DEFAULT, thinking: false, quote: true, code: current.code === null ? null : false, shell: current.shell === null ? null : false, cleanup: current.cleanup === null ? null : false }));
    setSaved(false); setError("");
  };
  const registerPush = async () => {
    if (pushRegistering) return;
    setPushRegistering(true); setPushStatus(null);
    try {
      if (!("Notification" in window)) throw new Error("unsupported or not permitted");
      const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
      if (permission !== "granted" || !await setupPushSubscription(locale)) throw new Error("unsupported or not permitted");
      if (mounted.current) setPushStatus({ kind: "ok", message: t("settings.pushRegistered") });
    } catch (cause) {
      if (mounted.current) setPushStatus({ kind: "error", message: `${t("settings.pushRegisterFailed")} ${cause instanceof Error ? cause.message : String(cause)}` });
    } finally { if (mounted.current) setPushRegistering(false); }
  };
  const cleanNow = async () => {
    if (!cwd || localCleanupRef.current || savingRef.current) return;
    localCleanupRef.current = true;
    setLocalCleanupWorking(true);
    setLocalCleanupStatus(null);
    try {
      if (!window.piDesktop?.cleanLocalArtifacts) throw new Error(t("settingsUi.cleanupUnavailable"));
      const result = await window.piDesktop.cleanLocalArtifacts(cwd);
      if (mounted.current) setLocalCleanupStatus({ kind: "ok", message: t("settingsUi.cleanupComplete", { count: result.removed, size: formatBytes(result.bytes), skipped: result.skipped }) });
    } catch (cause) {
      if (mounted.current) setLocalCleanupStatus({ kind: "error", message: `${t("settingsUi.cleanupFailed")} ${cause instanceof Error ? cause.message : String(cause)}` });
    } finally {
      localCleanupRef.current = false;
      if (mounted.current) setLocalCleanupWorking(false);
    }
  };
  const formatBytes = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`;
  const exportCacheLog = async () => {
    if (exportingLogRef.current) return;
    exportingLogRef.current = true; setExportingLog(true); setLogStatus(null);
    try {
      if (!window.piDesktop?.exportCacheLog) throw new Error(t("settingsUi.cacheLogUnavailable"));
      const result = await window.piDesktop.exportCacheLog();
      if (!result.cancelled && mounted.current) setLogStatus({ kind: "ok", message: t("settingsUi.cacheLogExported", { path: result.filePath ?? "" }) });
    } catch (cause) {
      if (mounted.current) setLogStatus({ kind: "error", message: `${t("settingsUi.cacheLogFailed")} ${cause instanceof Error ? cause.message : String(cause)}` });
    } finally {
      exportingLogRef.current = false;
      if (mounted.current) setExportingLog(false);
    }
  };
  const logOut = async () => {
    if (dirty && !window.confirm(t("settingsUi.discardConfirm"))) return;
    setLoggingOut(true); setError("");
    try {
      const response = await fetch("/api/web-auth", { method: "DELETE" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      window.location.replace("/login");
    } catch { if (mounted.current) setError(t("auth.logoutFailed")); }
    finally { if (mounted.current) setLoggingOut(false); }
  };
  const themeOrder = ["light", "dark", "auto", "pine", "mist", "rose"];
  const themeOptions = [...THEME_OPTIONS].sort((a, b) => themeOrder.indexOf(a.id) - themeOrder.indexOf(b.id));
  const rangeStyle = (value: number, min: number, max: number) => ({ "--range-progress": `${(value - min) / (max - min) * 100}%` } as CSSProperties);

  return <div className="settings-general general-settings-page">
    <div className="general-settings-scroll"><div className="general-settings-content">
      <fieldset className="general-settings-fields" disabled={saving}>
        <Section icon="appearance" title={t("settings.appearance")} hint={t("settings.appearanceDescription")}>
          <div role="radiogroup" aria-label={t("settings.appearance")} className="settings-theme-options">
            {themeOptions.map((option) => <label key={option.id} className="settings-theme-option">
              <input className="sr-only" type="radio" name="theme" value={option.id} checked={draft.theme === option.id} onChange={() => update("theme", option.id)} />
              <ThemeIcon preference={option.id} /><span className="general-theme-copy"><span className="settings-theme-option-label">{t(option.label)}</span><span className="general-theme-hint">{t(`settingsUi.theme.${option.id}`)}</span></span>
              {draft.theme === option.id && <span className="general-theme-check" aria-hidden="true">✓</span>}
            </label>)}
          </div>
        </Section>
        <Section icon="chat" title={t("settings.chat")} hint={t("settingsUi.chatHint")}>
          <div className="settings-chat-options">
            <Row label={t("settings.thinkingExpandedDefault")} hint={t("settingsUi.thinkingHint")}><ConfigSwitch checked={draft.thinking} label={t("settings.thinkingExpandedDefault")} onChange={value => update("thinking", value)} /></Row>
            <Row label={t("settings.chatContentWidth")} hint={t("settings.chatContentWidthDescription")} className="general-range-row"><input id="settings-chat-content-width" aria-label={t("settings.chatContentWidth")} type="range" min={CHAT_CONTENT_WIDTH_MIN} max={CHAT_CONTENT_WIDTH_MAX} step={10} value={draft.width} style={rangeStyle(draft.width, CHAT_CONTENT_WIDTH_MIN, CHAT_CONTENT_WIDTH_MAX)} onChange={event => update("width", Number(event.target.value))} /><output htmlFor="settings-chat-content-width">{draft.width}px</output></Row>
            <Row label={t("settings.chatContentFontSize")} hint={t("settingsUi.fontHint")} className="general-range-row"><input id="settings-chat-content-font-size" aria-label={t("settings.chatContentFontSize")} type="range" min={CHAT_CONTENT_FONT_SIZE_MIN} max={CHAT_CONTENT_FONT_SIZE_MAX} step={1} value={draft.fontSize} style={rangeStyle(draft.fontSize, CHAT_CONTENT_FONT_SIZE_MIN, CHAT_CONTENT_FONT_SIZE_MAX)} onChange={event => update("fontSize", Number(event.target.value))} /><output htmlFor="settings-chat-content-font-size">{draft.fontSize}px</output></Row>
          </div>
        </Section>
        <Section icon="quick" title={t("settingsUi.quickActions")}><Row label={t("settings.quoteSelection")} hint={t("settingsUi.quoteHint")}><ConfigSwitch checked={draft.quote} label={t("settings.quoteSelection")} onChange={value => update("quote", value)} /></Row></Section>
        <Section icon="code" title="Code Mode" hint={t("settingsUi.codeHint")}><Row label={t("settings.enableCodemode")} hint={t("settingsUi.codeReload")}><ConfigSwitch checked={draft.code === true} disabled={draft.code === null} label={t("settings.enableCodemode")} onChange={value => update("code", value)} /></Row>
          {loadErrors.code && <p role="alert" className="settings-general-error">{userMessage(loadErrors.code)} <ConfigButton size="small" onClick={() => setLoadVersion(value => value + 1)}>{t("settingsUi.retry")}</ConfigButton></p>}
        </Section>
        {(shellSettings?.isWindows || loadErrors.shell) && <Section icon="shell" title={t("settings.shellTool")}><Row label={t("settings.usePowerShell")} hint={t("settingsUi.shellHint")}><ConfigSwitch checked={draft.shell === true} disabled={draft.shell === null} label={t("settings.usePowerShell")} onChange={value => update("shell", value)} /></Row>
          {loadErrors.shell && <p role="alert" className="settings-general-error">{userMessage(loadErrors.shell)} <ConfigButton size="small" onClick={() => setLoadVersion(value => value + 1)}>{t("settingsUi.retry")}</ConfigButton></p>}
        </Section>}
      </fieldset>
      <section className="settings-general-section general-card local-cleanup-settings">
        <header className="general-card-heading"><GeneralSettingsIcon kind="logs" /><div><h3 className="settings-general-heading">{t("settingsUi.cleanupTitle")}</h3><p className="settings-general-description">{t("settingsUi.cleanupHint")}</p></div></header>
        <Row label={t("settingsUi.cleanupEnabled")}><ConfigSwitch checked={draft.cleanup === true} label={t("settingsUi.cleanupEnabled")} disabled={!cleanupLoaded || saving || localCleanupWorking} onChange={value => update("cleanup", value)} /></Row>
        <Row label={t("settingsUi.cleanupNow")}><ConfigButton data-local-cleanup disabled={!cwd || !cleanupLoaded || saving || localCleanupWorking} onClick={() => void cleanNow()}>{localCleanupWorking ? t("settingsUi.cleanupWorking") : t("settingsUi.cleanupNow")}</ConfigButton></Row>
        {localCleanupStatus && <p role={localCleanupStatus.kind === "error" ? "alert" : "status"} className={`general-feedback ${localCleanupStatus.kind === "error" ? "is-error" : ""}`}>{localCleanupStatus.kind === "error" ? userMessage(localCleanupStatus.message, "settingsUi.cleanupFailed") : userMessage(localCleanupStatus.message)}</p>}
      </section>
      <Section icon="logs" title={t("settingsUi.cacheLogTitle")} hint={t("settingsUi.cacheLogHint")}>
        <Row label={t("settingsUi.cacheLogExport")}><ConfigButton data-cache-log-export disabled={exportingLog || saving} onClick={() => void exportCacheLog()}>{exportingLog ? t("settingsUi.cacheLogExporting") : t("settingsUi.cacheLogExport")}</ConfigButton></Row>
        {logStatus && <p role={logStatus.kind === "error" ? "alert" : "status"} className={`general-feedback cache-log-feedback ${logStatus.kind === "error" ? "is-error" : ""}`}>{logStatus.kind === "error" ? userMessage(logStatus.message, "settingsUi.cacheLogFailed") : userMessage(logStatus.message)}</p>}
      </Section>
      <Section icon="push" title={t("settings.pushPermission")} hint={t("settingsUi.pushHint")}><Row label={t("settings.pushPermission")}><ConfigButton disabled={pushRegistering || saving} onClick={() => void registerPush()}>{pushRegistering ? t("settings.pushRegisterLoading") : t("settings.pushRegister")}</ConfigButton></Row>{pushStatus && <p role={pushStatus.kind === "error" ? "alert" : "status"} className={`general-feedback ${pushStatus.kind === "error" ? "is-error" : ""}`}>{pushStatus.kind === "error" ? userMessage(pushStatus.message, "settings.pushRegisterFailed") : userMessage(pushStatus.message)}</p>}</Section>
      <Section icon="language" title={t("common.language")} hint={t("settings.languageDescription")}>
        <div role="radiogroup" aria-label={t("common.language")} className="settings-language-options">{supportedLocales.map(plugin => <button key={plugin.id} type="button" role="radio" aria-checked={draft.locale === plugin.id} disabled={saving} onClick={() => update("locale", plugin.id as Locale)} className="settings-language-option"><span className="settings-language-radio">{draft.locale === plugin.id && <span className="settings-language-radio-dot" />}</span><span className="settings-language-label">{plugin.label}</span><span className="settings-language-code">{plugin.id}</span></button>)}</div>
      </Section>
      {webAuthEnabled && <section className="general-card"><ConfigButton disabled={loggingOut || saving} onClick={() => void logOut()}>{loggingOut ? t("auth.loggingOut") : t("auth.logOut")}</ConfigButton></section>}
    </div></div>
    <ConfigFooter status={<div className="general-footer-status"><GeneralSettingsIcon kind="info" /><span role={error ? "alert" : "status"} className={error ? "is-error" : ""}>{error ? userMessage(error) : (saved && !dirty ? t("settingsUi.saved") : dirty ? t("settingsUi.unsaved") : t("settingsUi.saveHint"))}</span></div>}>
      {reloadNeeded && <ConfigButton disabled={saving} onClick={() => { if (savingRef.current) return; savingRef.current = true; setSaving(true); void reload().catch(() => setError(t("settingsUi.reloadFailed"))).finally(() => { savingRef.current = false; if (mounted.current) setSaving(false); }); }}>{t("settingsUi.reload")}</ConfigButton>}
      <ConfigButton disabled={saving} onClick={reset}>{t("settingsUi.reset")}</ConfigButton><ConfigButton variant="primary" disabled={saving || !dirty} onClick={() => void save()}>{saving ? t("i18n.saving") : t("settingsUi.save")}</ConfigButton>
    </ConfigFooter>
  </div>;
}

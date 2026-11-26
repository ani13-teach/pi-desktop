"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { BACKUP_RESTORED_EVENT } from "@/shared/backup-preferences";
import { setLastSettingsSection, type SettingsSection } from "@/lib/settings-navigation";
import { ModelsConfig } from "./ModelsConfig";
import { SkillsConfig } from "./SkillsConfig";
import { AgentsConfig } from "./AgentsConfig";
import { PluginsConfig } from "./PluginsConfig";
import { AutomodeConfig } from "./AutomodeConfig";
import { GeneralSettings } from "./GeneralSettings";
import { BackupSettings } from "./BackupSettings";
import { McpConfig } from "./McpConfig";

interface Props {
  cwd: string | null;
  sessionId: string | null;
  initialSection: SettingsSection;
  onClose: () => void;
  onSessionReloaded: () => void;
  quoteSelectionEnabled: boolean;
  onQuoteSelectionChange: (enabled: boolean) => void;
}

export function SettingsSectionIcon({ section, size = 16, strokeWidth = 1.8 }: { section: SettingsSection; size?: number; strokeWidth?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: "settings-section-icon",
  };

  if (section === "general") return <svg {...common}><path d="M20 7h-9M14 17H5" /><circle cx="7" cy="7" r="3" /><circle cx="17" cy="17" r="3" /></svg>;
  if (section === "models") return <svg {...common}><rect x="4" y="4" width="16" height="16" rx="2" /><rect x="9" y="9" width="6" height="6" /><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 15h3M1 9h3M1 15h3" /></svg>;
  if (section === "skills") return <svg {...common}><path d="m12 2-10 5 10 5 10-5-10-5Z" /><path d="m2 12 10 5 10-5M2 17l10 5 10-5" /></svg>;
  if (section === "agents") return <svg {...common} className="settings-section-icon is-agent"><rect x="5" y="7" width="14" height="11" rx="2" /><path d="M9 11h.01M15 11h.01M9 15h6M12 7V4M10 4h4" /></svg>;
  if (section === "automode") return <svg {...common}><path d="M12 3l8 4v5c0 4.4-3.1 7.8-8 9-4.9-1.2-8-4.6-8-9V7l8-4Z" /><path d="m9 12 2 2 4-4" /></svg>;
  if (section === "backup") return <svg {...common}><path d="M4 8V4h16v4M4 8h16v12H4V8Z" /><path d="M10 12h4M12 12v5" /></svg>;
  return <svg {...common}><path d="M9 7V2M15 7V2M6 13V8a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v5a6 6 0 0 1-12 0ZM12 19v3" /></svg>;
}

export function SettingsPanel({ cwd, sessionId, initialSection, onClose, onSessionReloaded, quoteSelectionEnabled, onQuoteSelectionChange }: Props) {
  const { t } = useI18n();
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [generalDirty, setGeneralDirty] = useState(false);
  const [generalSaving, setGeneralSaving] = useState(false);
  const [automodeDirty, setAutomodeDirty] = useState(false);
  const [automodeSaving, setAutomodeSaving] = useState(false);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const closeSettings = useCallback(() => {
    if (generalSaving || automodeSaving) return;
    if ((generalDirty || automodeDirty) && !window.confirm(t("settingsUi.discardConfirm"))) return;
    onClose();
  }, [generalDirty, generalSaving, automodeDirty, automodeSaving, onClose, t]);
  const [mountedSections, setMountedSections] = useState<ReadonlySet<SettingsSection>>(
    () => new Set([section]),
  );
  const sections: { id: SettingsSection; label: string; requiresProject: boolean }[] = [
    { id: "general", label: t("settings.general"), requiresProject: false },
    { id: "models", label: t("common.models"), requiresProject: false },
    { id: "skills", label: t("common.skills"), requiresProject: true },
    { id: "agents", label: t("common.agents"), requiresProject: true },
    { id: "plugins", label: t("common.plugins"), requiresProject: true },
    { id: "mcp", label: t("mcp.title"), requiresProject: false },
    { id: "automode", label: t("common.autoMode"), requiresProject: false },
    { id: "backup", label: t("backup.title"), requiresProject: false },
  ];

  useEffect(() => setLastSettingsSection(initialSection), [initialSection]);

  useEffect(() => {
    const invalidateDrafts = () => {
      // Keep the backup host key stable so results and rollback remain available.
      setMountedSections(new Set(["backup"]));
      setSection("backup");
      setGeneralDirty(false);
      setGeneralSaving(false);
      setAutomodeDirty(false);
      setAutomodeSaving(false);
    };
    window.addEventListener(BACKUP_RESTORED_EVENT, invalidateDrafts);
    return () => window.removeEventListener(BACKUP_RESTORED_EVENT, invalidateDrafts);
  }, []);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => {
      const surface = surfaceRef.current;
      const target = surface?.querySelector<HTMLElement>('[aria-current="page"]');
      if (target?.getClientRects().length) target.focus();
      else surface?.querySelector<HTMLElement>("select")?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeSettings();
        return;
      }
      const surface = surfaceRef.current;
      if (event.key !== "Tab" || !surface || !surface.contains(event.target as Node)) return;
      const controls = [...surface.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]')]
        .filter(element => element.getClientRects().length > 0 && !element.closest("[hidden], [inert]"));
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [closeSettings]);

  useEffect(() => {
    if (cwd || (section !== "skills" && section !== "agents" && section !== "plugins")) return;
    setSection("general");
    setMountedSections((current) => new Set(current).add("general"));
    setLastSettingsSection("general");
  }, [cwd, section]);

  const activateSection = (nextSection: SettingsSection) => {
    setMountedSections((current) => new Set(current).add(nextSection));
    setSection(nextSection);
    setLastSettingsSection(nextSection);
  };

  const sectionHost = (id: SettingsSection, content: ReactNode) => mountedSections.has(id) ? (
    <div
      key={id}
      hidden={section !== id}
      role="tabpanel"
      id={`${panelId}-${id}-panel`}
      aria-labelledby={`${panelId}-${id}-tab`}
      className="settings-section-host"
    >
      {content}
    </div>
  ) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("settings.title")}
      onClick={(event) => { if (event.target === event.currentTarget) closeSettings(); }}
      className="settings-dialog-backdrop"
    >
      <div ref={surfaceRef} className={`settings-dialog-surface${section === "mcp" ? " is-mcp" : ""}`}>
        <div className="settings-dialog-header">
          <strong className="settings-dialog-title">{t("settings.title")}</strong>
          <select
            aria-label={t("settings.title")}
            value={section}
            onChange={(event) => activateSection(event.target.value as SettingsSection)}
            className="settings-mobile-section-picker"
          >
            {sections.map((item) => (
              <option key={item.id} value={item.id} disabled={item.requiresProject && !cwd}>
                {item.label}
              </option>
            ))}
          </select>
          <nav role="tablist" aria-label={t("settings.title")} className="settings-section-tabs" onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
            const current = tabs.indexOf(event.target as HTMLButtonElement);
            if (current < 0) return;
            event.preventDefault();
            const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
            tabs[next]?.focus(); tabs[next]?.click();
          }}>
            {sections.map((item) => {
              const selected = section === item.id;
              const disabled = item.requiresProject && !cwd;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="settings-section-tab"
                  role="tab"
                  id={`${panelId}-${item.id}-tab`}
                  aria-selected={selected}
                  aria-controls={`${panelId}-${item.id}-panel`}
                  tabIndex={selected ? 0 : -1}
                  disabled={disabled}
                  title={disabled ? t("settings.projectRequired") : item.label}
                  aria-current={selected ? "page" : undefined}
                  onClick={() => activateSection(item.id)}
                >
                  <SettingsSectionIcon section={item.id} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <button type="button" onClick={closeSettings} disabled={generalSaving || automodeSaving} title={t("i18n.close")} aria-label={t("i18n.close")} className="config-close-button settings-dialog-close">×</button>
        </div>

        <main className="settings-dialog-main">
          {sectionHost("general", <GeneralSettings cwd={cwd} sessionId={sessionId} onSessionReloaded={onSessionReloaded} quoteSelectionEnabled={quoteSelectionEnabled} onQuoteSelectionChange={onQuoteSelectionChange} onDirtyChange={setGeneralDirty} onSavingChange={setGeneralSaving} />)}
          {sectionHost("models", <ModelsConfig embedded onClose={closeSettings} />)}
          {cwd && sectionHost("skills", <SkillsConfig embedded key={cwd} cwd={cwd} onClose={closeSettings} />)}
          {cwd && sectionHost("agents", <AgentsConfig embedded key={cwd} cwd={cwd} sessionId={sessionId} onClose={closeSettings} onReloaded={onSessionReloaded} />)}
          {cwd && sectionHost("plugins", <PluginsConfig embedded key={cwd} cwd={cwd} sessionId={sessionId} onClose={closeSettings} onReloaded={onSessionReloaded} onOpenSettings={(page) => {
            const target = page === "subagents" ? "agents" : page === "tools" || page === "todo" ? "general" : page;
            if (sections.some(item => item.id === target && (!item.requiresProject || cwd))) activateSection(target as SettingsSection);
          }} />)}
          {sectionHost("mcp", <McpConfig cwd={cwd} sessionId={sessionId} onReloaded={onSessionReloaded} active={section === "mcp"} />)}
          {sectionHost("automode", <AutomodeConfig cwd={cwd} sessionId={sessionId} onReloaded={onSessionReloaded} onDirtyChange={setAutomodeDirty} onSavingChange={setAutomodeSaving} active={section === "automode"} />)}
          {sectionHost("backup", <BackupSettings />)}
        </main>
      </div>
    </div>
  );
}

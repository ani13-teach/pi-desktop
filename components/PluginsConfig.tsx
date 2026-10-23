"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { sendAgentCommand } from "@/lib/agent-client";
import type { PluginPackageInfo, PluginStandaloneExtensionInfo, PluginUpdateResult, PluginsResponse } from "@/lib/api-types";
import { useI18n } from "@/hooks/useI18n";
import type { LocalPluginInfo, LocalPluginsResponse } from "@/lib/local-plugin-types";
import { CatalogIcon, CatalogPath } from "./SkillsConfig";
import {
  getLastSettingsSelection,
  setLastSettingsSelection,
} from "@/lib/settings-navigation";
import {
  ConfigButton,
  ConfigDetail,
  ConfigDetailActions,
  ConfigDetailHeader,
  ConfigDetailHeaderInfo,
  ConfigDetailStack,
  ConfigDetailTitle,
  ConfigEmptyState,
  ConfigField,
  ConfigFooter,
  ConfigListAction,
  ConfigPanelShell,
  ConfigSidebar,
  ConfigSidebarGroupLabel,
  ConfigSidebarItem,
  ConfigSidebarList,
  ConfigSidebarText,
  ConfigSectionTitle,
  ConfigSplitView,
  ConfigStatusDot,
  ConfigSwitch,
} from "./SettingsUi";

type PluginScope = PluginPackageInfo["scope"];
type PluginAction = "install" | "remove" | "update" | "disable" | "enable";

function shortenPath(path: string): string {
  return path.replace(/^\/(?:Users|home)\/[^/]+/, "~").replace(/^[A-Za-z]:[/\\]Users[/\\][^/\\]+/i, "~");
}

function normalizePluginSourceInput(value: string): string {
  const match = value.trim().match(/^\$?\s*pi\s+install\s+(\S+)\s*$/);
  return match?.[1] ?? value;
}

function packageKey(pkg: Pick<PluginPackageInfo, "source" | "scope">): string {
  return `${pkg.scope}\0${pkg.source}`;
}

function extensionKey(extension: PluginStandaloneExtensionInfo): string {
  return `extension\0${extension.path}`;
}

function localKey(plugin: LocalPluginInfo): string { return "local:" + plugin.path; }

type PluginOptions = { excludedProviders: string[] };

function LocalPluginOptions({ cwd, plugin, entry, busy, onSave }: {
  cwd: string;
  plugin: LocalPluginInfo;
  entry: LocalEntry;
  busy: boolean;
  onSave: (options: PluginOptions) => Promise<PluginOptions | null>;
}) {
  const { t } = useI18n();
  const [options, setOptions] = useState<PluginOptions | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setOptions(null);
    setError(null);
    const query = new URLSearchParams({ cwd, path: plugin.path, entryPath: entry.path });
    void fetch("/api/plugins/options?" + query).then(async res => {
      const next = await res.json() as { options: PluginOptions; error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? "HTTP " + res.status);
      if (active) { setOptions(next.options); setDraft(next.options.excludedProviders.join("\n")); }
    }).catch(err => { if (active) setError(err instanceof Error ? err.message : String(err)); });
    return () => { active = false; };
  }, [cwd, plugin.path, entry.path]);
  const providers = options?.excludedProviders.join("\n") ?? "";
  return <section className="catalog-section">
    {error && <div role="alert" className="catalog-error">{error}</div>}
    <ConfigField label={<label htmlFor="plugin-excluded-providers">{t("plugins.excludedProviders")}</label>}>
      <textarea id="plugin-excluded-providers" className="catalog-input" rows={4}
        style={{ width: "100%", height: "auto", minHeight: 110, padding: "10px 12px", lineHeight: 1.5, boxSizing: "border-box", resize: "vertical" }}
        value={draft} disabled={busy || !options} onChange={event => setDraft(event.target.value)} />
    </ConfigField>
    <ConfigDetailActions>
      <ConfigButton variant="primary" disabled={busy || !options || draft === providers} onClick={async () => {
        const saved = await onSave({ excludedProviders: [...new Set(draft.split(/[\n,，]/).map(value => value.trim()).filter(Boolean))] });
        if (saved) { setOptions(saved); setDraft(saved.excludedProviders.join("\n")); }
      }}>{busy ? t("i18n.saving") : t("i18n.save")}</ConfigButton>
    </ConfigDetailActions>
  </section>;
}

function normalizedPath(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[A-Za-z]:\//.test(normalized) ? normalized.toLocaleLowerCase() : normalized;
}

export function isLocalPluginPath(path: string | undefined, plugins: LocalPluginInfo[]): boolean {
  if (!path) return false;
  const value = normalizedPath(path);
  return plugins.some((plugin) => {
    const root = normalizedPath(plugin.path);
    return value === root || value.startsWith(root + "/");
  });
}

export function isNpmPluginPath(path: string | undefined, npmRoots: string[]): boolean {
  if (!path) return false;
  const value = normalizedPath(path);
  return npmRoots.some(root => value.startsWith(normalizedPath(root) + "/"));
}

interface ExtensionRuntime {
  loaded: Array<{ path: string; resolvedPath?: string }>;
  errors: Array<{ path: string; error: string }>;
}

export function localEntryRuntime(path: string, runtime: ExtensionRuntime | null): { status: "runtimeUnknown" | "loaded" | "loadFailed" | "notLoaded"; error?: string } {
  if (!runtime) return { status: "runtimeUnknown" };
  const matches = (candidate: string) => normalizedPath(candidate) === normalizedPath(path);
  const failure = runtime.errors.find(entry => matches(entry.path));
  if (failure) return { status: "loadFailed", error: failure.error };
  return { status: runtime.loaded.some(entry => matches(entry.path) || (entry.resolvedPath && matches(entry.resolvedPath))) ? "loaded" : "notLoaded" };
}

type LocalTranslate = ReturnType<typeof useI18n>["t"];
type LocalRuntimeStatus = ReturnType<typeof localEntryRuntime>;
type LocalEntry = LocalPluginInfo["extensions"][number];

const LOCAL_ENTRY_KEY_PREFIX = "localentry:";
const LOCAL_RUNTIME_SEVERITY: Record<LocalRuntimeStatus["status"], number> = { loadFailed: 3, notLoaded: 2, loaded: 1, runtimeUnknown: 0 };
const LOCAL_ENTRY_LABELS: Record<string, string> = {
  "responses-instructions": "plugins.entry.responses-instructions",
  "codemode-preference": "plugins.entry.codemode-preference",
  "model-thinking-memory": "plugins.entry.model-thinking-memory",
  "pi-subagents": "plugins.entry.subagents",
};

function localEntryKey(path: string): string { return LOCAL_ENTRY_KEY_PREFIX + path; }
function isLocalEntryKey(value: string | null): value is string { return Boolean(value?.startsWith(LOCAL_ENTRY_KEY_PREFIX)); }

function localEntryLabel(entry: LocalEntry): string | undefined {
  return LOCAL_ENTRY_LABELS[entry.id ?? ""] ?? LOCAL_ENTRY_LABELS[entry.name];
}

function localEntryTitle(entry: LocalEntry, t: LocalTranslate): string {
  const key = localEntryLabel(entry);
  return key ? t(key) : entry.name;
}

function localEntryDescription(entry: LocalEntry, t: LocalTranslate): string | undefined {
  const key = localEntryLabel(entry);
  return key ? t(key + ".description") : undefined;
}

function localStatus(enabled: boolean, actual: LocalRuntimeStatus, t: LocalTranslate): { label: string; tone: "enabled" | "muted" | "error" } {
  if (!enabled) return { label: t("plugins.local.disabled"), tone: "muted" };
  if (actual.status === "loadFailed") return { label: t("plugins.local.failed"), tone: "error" };
  if (actual.status === "notLoaded") return { label: t("plugins.local.pendingReload"), tone: "enabled" };
  return { label: t("plugins.local.enabled"), tone: "enabled" };
}

function localWorstRuntime(paths: string[], runtime: ExtensionRuntime | null): LocalRuntimeStatus {
  const states = paths.map(path => localEntryRuntime(path, runtime));
  if (states.length === 0) return { status: "runtimeUnknown" };
  return [...states].sort((a, b) => LOCAL_RUNTIME_SEVERITY[b.status] - LOCAL_RUNTIME_SEVERITY[a.status])[0];
}

function LocalStatusLine({ enabled, actual, t }: { enabled: boolean; actual: LocalRuntimeStatus; t: LocalTranslate }) {
  const status = localStatus(enabled, actual, t);
  return (
    <div className="catalog-local-status">
      <span className={`catalog-state${status.tone === "enabled" ? " is-enabled" : ""}${status.tone === "error" ? " catalog-error" : ""}`} role="status">
        <ConfigStatusDot active={enabled} color={status.tone === "error" ? "#ef4444" : undefined} />
        {status.label}
      </span>
      {status.tone === "error" && actual.error ? <div className="catalog-error">{actual.error}</div> : null}
    </div>
  );
}

function LocalFacts({ rows }: { rows: Array<{ label: string; value: ReactNode; wide?: boolean }> }) {
  const { t } = useI18n();
  return (
    <details className="catalog-facts">
      <summary>{t("plugins.local.details")}</summary>
      <dl className="catalog-info-grid">
        {rows.map((row) => (
          <div key={row.label} className={row.wide ? "catalog-info-wide" : undefined}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function LocalPackageActions({ plugin, busy, unavailable, onAction, sessionId, onReloadSession }: {
  sessionId: string | null;
  onReloadSession: () => void;
  plugin: LocalPluginInfo;
  busy: boolean;
  unavailable: boolean;
  onAction: (action: "check" | "update" | "remove") => void;
}) {
  const { t } = useI18n();
  return <ConfigDetailActions className="catalog-primary-actions">
    <ConfigButton disabled={busy} onClick={() => onAction("check")}>{t("i18n.check")}</ConfigButton>
    <ConfigButton disabled={busy || unavailable} onClick={() => onAction("update")}>{t("i18n.update")}</ConfigButton>
    <ConfigButton disabled={!sessionId || busy} onClick={onReloadSession}>{t("i18n.reloadSession")}</ConfigButton>
    <ConfigButton variant="danger" disabled={busy || (plugin.origin === "project" && unavailable)} onClick={() => onAction("remove")}>{t("i18n.remove")}</ConfigButton>
  </ConfigDetailActions>;
}

function LocalEntryDetail({ cwd, plugin, entry, busy, unavailable, runtime, onToggle, onAction, onSaveOptions, onOpenSettings, sessionId, onReloadSession }: {
  cwd: string;
  sessionId: string | null;
  onReloadSession: () => void;
  plugin: LocalPluginInfo;
  entry: LocalEntry;
  busy: boolean;
  unavailable: boolean;
  runtime: ExtensionRuntime | null;
  onToggle: (enabled: boolean) => void;
  onAction: (action: "check" | "update" | "remove") => void;
  onSaveOptions: (options: PluginOptions) => Promise<PluginOptions | null>;
  onOpenSettings?: (page: string) => void;
}) {
  const { t } = useI18n();
  const actual = localEntryRuntime(entry.path, runtime);
  const title = localEntryTitle(entry, t);
  const description = localEntryDescription(entry, t);
  return (
    <ConfigDetailStack className="catalog-detail-stack">
      <div className="catalog-heading">
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo className="catalog-identity">
            <CatalogIcon kind="plugin" />
            <div className="catalog-heading-copy">
              <ConfigDetailTitle>{title}</ConfigDetailTitle>
              {description && <p className="catalog-description">{description}</p>}
            </div>
          </ConfigDetailHeaderInfo>
          <ConfigDetailActions>
            <ConfigSwitch checked={entry.enabled} loading={busy} disabled={unavailable}
              label={t("plugins.local.entryToggle", { name: title })} onChange={onToggle} />
            {entry.settingsPage && entry.settingsPage !== "responses-instructions" && onOpenSettings &&
              <ConfigButton disabled={busy} onClick={() => onOpenSettings(entry.settingsPage!)}>{t("plugins.local.settings")}</ConfigButton>}
          </ConfigDetailActions>
        </ConfigDetailHeader>
        <LocalStatusLine enabled={entry.enabled} actual={actual} t={t} />
        {plugin.errors.map((message, index) => <div role="alert" className="catalog-error" key={index}>{message}</div>)}
        <LocalPackageActions sessionId={sessionId} onReloadSession={onReloadSession} plugin={plugin} busy={busy} unavailable={unavailable} onAction={onAction} />
      </div>
      {entry.settingsPage === "responses-instructions" && <LocalPluginOptions cwd={cwd} plugin={plugin} entry={entry} busy={busy || unavailable} onSave={onSaveOptions} />}
      <LocalFacts rows={[
        { label: t("plugins.local.package"), value: plugin.name },
        { label: t("plugins.local.version"), value: plugin.version ?? t("i18n.unknown") },
        { label: t("plugins.local.location"), value: <CatalogPath path={plugin.path} display={shortenPath(plugin.path)} />, wide: true },
        { label: t("plugins.local.entryPath"), value: <CatalogPath path={entry.path} display={shortenPath(entry.path)} />, wide: true },
      ]} />
    </ConfigDetailStack>
  );
}

function LocalPluginDetail({ cwd, plugin, busy, projectResourcesLoaded, runtime, onToggle, onAction, onSelectEntry, onSaveOptions, onOpenSettings, sessionId, onReloadSession }: {
  cwd: string;
  sessionId: string | null;
  onReloadSession: () => void;
  plugin: LocalPluginInfo;
  busy: boolean;
  projectResourcesLoaded: boolean;
  runtime: ExtensionRuntime | null;
  onToggle: (enabled: boolean, entryPath?: string) => void;
  onAction: (action: "check" | "update" | "remove") => void;
  onSelectEntry: (entry: LocalEntry) => void;
  onSaveOptions: (entry: LocalEntry, options: PluginOptions) => Promise<PluginOptions | null>;
  onOpenSettings?: (page: string) => void;
}) {
  const { t } = useI18n();
  const entries = plugin.extensions;
  const unavailable = plugin.errors.length > 0 || (plugin.origin === "project" && !projectResourcesLoaded);
  const actual = localWorstRuntime(entries.map(entry => entry.path), runtime);
  const description = plugin.description ?? (entries.length > 0 ? t("plugins.local.entryCount", { count: entries.length }) : undefined);
  return (
    <ConfigDetailStack className="catalog-detail-stack">
      <div className="catalog-heading">
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo className="catalog-identity">
            <CatalogIcon kind="plugin" />
            <div className="catalog-heading-copy">
              <ConfigDetailTitle>{plugin.name}</ConfigDetailTitle>
              {description && <p className="catalog-description">{description}</p>}
            </div>
          </ConfigDetailHeaderInfo>
          <ConfigDetailActions>
            <ConfigSwitch checked={plugin.enabled} loading={busy} disabled={unavailable}
              label={t("plugins.local.packageToggle", { name: plugin.name })} onChange={enabled => onToggle(enabled)} />
            {plugin.settingsPage && onOpenSettings && <ConfigButton disabled={busy} onClick={() => onOpenSettings(plugin.settingsPage!)}>{t("plugins.local.settings")}</ConfigButton>}
          </ConfigDetailActions>
        </ConfigDetailHeader>
        <LocalStatusLine enabled={plugin.enabled} actual={actual} t={t} />
        {plugin.errors.map((message, index) => <div role="alert" className="catalog-error" key={index}>{message}</div>)}
        <LocalPackageActions sessionId={sessionId} onReloadSession={onReloadSession} plugin={plugin} busy={busy} unavailable={unavailable} onAction={onAction} />
      </div>
      {entries.length > 0 && <div className="catalog-flow">
        {entries.map(entry => {
          const title = localEntryTitle(entry, t);
          const entryStatus = localStatus(entry.enabled, localEntryRuntime(entry.path, runtime), t);
          return <div className="catalog-flow-row" key={entry.path}>
            <ConfigStatusDot active={entry.enabled} color={entryStatus.tone === "error" ? "#ef4444" : undefined} />
            <button type="button" className="catalog-link catalog-flow-title" title={entry.path} onClick={() => onSelectEntry(entry)}>{title}</button>
            {entry.settingsPage && entry.settingsPage !== "responses-instructions" && onOpenSettings &&
              <ConfigButton disabled={busy} onClick={() => onOpenSettings(entry.settingsPage!)}>{t("plugins.local.settings")}</ConfigButton>}
            <ConfigSwitch checked={entry.enabled} loading={busy} disabled={unavailable}
              label={t("plugins.local.entryToggle", { name: title })} onChange={enabled => onToggle(enabled, entry.path)} />
          </div>;
        })}
      </div>}
      {entries.length === 1 && entries[0].settingsPage === "responses-instructions" &&
        <LocalPluginOptions cwd={cwd} plugin={plugin} entry={entries[0]} busy={busy || unavailable} onSave={options => onSaveOptions(entries[0], options)} />}
      {!!plugin.resources?.length && <div className="catalog-flow">
        {plugin.resources.map(resource => <div className="catalog-flow-row" key={resource.kind + ":" + resource.path}>
          <ConfigStatusDot active={resource.enabled} />
          <span className="catalog-flow-title" title={resource.path}>{t("i18n." + resource.kind)}</span>
        </div>)}
      </div>}
      <LocalFacts rows={[
        { label: t("plugins.local.package"), value: plugin.name },
        { label: t("plugins.local.version"), value: plugin.version ?? t("i18n.unknown") },
        { label: t("plugins.local.location"), value: <CatalogPath path={plugin.path} display={shortenPath(plugin.path)} />, wide: true },
      ]} />
    </ConfigDetailStack>
  );
}

function StandaloneExtensionItem({ extension, active, onSelect }: {
  extension: PluginStandaloneExtensionInfo;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <ConfigSidebarItem active={active} title={extension.path} onClick={onSelect}>
      <ConfigStatusDot active={extension.enabled} />
      <ConfigSidebarText className={`is-grow${extension.enabled ? "" : " is-muted"}`}>{extension.name}</ConfigSidebarText>
    </ConfigSidebarItem>
  );
}

function PluginPackageItem({ pkg, active, updateState, onSelect }: {
  pkg: PluginPackageInfo;
  active: boolean;
  updateState?: string;
  onSelect: () => void;
}) {
  const { t } = useI18n();
  return (
    <ConfigSidebarItem active={active} title={pkg.source} onClick={onSelect}>
      <ConfigStatusDot active={!pkg.disabled} color={statusColor(pkg.status)} />
      <ConfigSidebarText className={`is-grow${pkg.disabled ? " is-muted" : ""}`}>{pkg.packageName ?? pkg.source}</ConfigSidebarText>
      <ScopeTag scope={pkg.scope} />
      {updateState === "update-available" && <span title={t("i18n.updateAvailable")} className="skill-update-indicator">↑</span>}
    </ConfigSidebarItem>
  );
}

function resourceSummary(pkg: PluginPackageInfo, t: ReturnType<typeof useI18n>["t"]): string {
  if (pkg.disabled) return t("i18n.disabled");
  const parts = [
    pkg.counts.extensions ? t("i18n.resourceCount", { count: pkg.counts.extensions, label: t("i18n.extensionShort") }) : "",
    pkg.counts.skills ? t("i18n.resourceCount", { count: pkg.counts.skills, label: t("i18n.skillShort") }) : "",
    pkg.counts.prompts ? t("i18n.resourceCount", { count: pkg.counts.prompts, label: t("i18n.promptShort") }) : "",
    pkg.counts.themes ? t("i18n.resourceCount", { count: pkg.counts.themes, label: t("i18n.themeShort") }) : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : t("i18n.noResources");
}

function versionSummary(pkg: PluginPackageInfo, t: ReturnType<typeof useI18n>["t"]): string {
  const parts = [];
  if (pkg.version) parts.push(t("i18n.installedVersion", { version: pkg.version }));
  if (pkg.configuredVersion) parts.push(t("i18n.configuredVersion", { version: pkg.configuredVersion }));
  return parts.length ? parts.join(" · ") : t("i18n.unknown");
}

function installLocation(scope: PluginScope, cwd: string): string {
  return scope === "project"
    ? `${shortenPath(cwd)}/.pi/agent/{npm,git}`
    : "~/.pi/agent/{npm,git}";
}

function findInstalledPackage(
  packages: PluginPackageInfo[],
  source: string,
  scope: PluginScope,
): PluginPackageInfo | undefined {
  const trimmed = source.trim();
  const withoutNpmPrefix = trimmed.startsWith("npm:") ? trimmed.slice(4) : trimmed;
  return packages.find((pkg) => pkg.scope === scope && pkg.source === trimmed)
    ?? packages.find((pkg) => pkg.scope === scope && pkg.source === `npm:${withoutNpmPrefix}`)
    ?? packages.find((pkg) => pkg.scope === scope && pkg.source.endsWith(trimmed));
}

function statusColor(status: PluginPackageInfo["status"]): string {
  if (status === "loaded") return "var(--accent)";
  if (status === "installed") return "#f59e0b";
  if (status === "disabled") return "var(--text-dim)";
  return "#ef4444";
}

export function pluginSourceKind(source: string): string {
  if (source.startsWith("npm:")) return "npm";
  if (source.startsWith("git:") || /^(https?|ssh|git):\/\//i.test(source) || /^git@[^:]+:/.test(source)) return "git";
  return "path";
}

export function filterPluginPackages(packages: PluginPackageInfo[], query: string): PluginPackageInfo[] {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return packages;
  return packages.filter((pkg) => [pkg.packageName, pkg.source, pkg.installedPath]
    .some((value) => value?.toLocaleLowerCase().includes(search)));
}

function ResourceList({ pkg }: { pkg: PluginPackageInfo }) {
  const { t } = useI18n();
  const groups = ([
    ["extension", t("i18n.extensions")],
    ["skill", t("i18n.skills")],
    ["prompt", t("i18n.prompts")],
    ["theme", t("i18n.themes")],
  ] as const)
    .map(([kind, label]) => ({ kind, label, resources: pkg.resources.filter((resource) => resource.kind === kind) }))
    .filter((group) => group.resources.length > 0);

  if (groups.length === 0) {
    return <p className="catalog-muted">{pkg.disabled ? t("i18n.packageDisabled") : t("i18n.noResolvedResources")}</p>;
  }
  return (
    <div className="catalog-resource-groups">
      {groups.map((group) => (
        <div key={group.kind} className="catalog-resource-group">
          <div className="catalog-resource-label">{group.label}<span>{group.resources.length}</span></div>
          <div className="catalog-resources">
            {group.resources.map((resource) => (
              <div key={`${resource.kind}:${resource.path}`} className="catalog-resource">
                <strong title={resource.name}>{resource.name}</strong>
                <CatalogPath path={resource.path} display={resource.relativePath} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ScopeTag({ scope }: { scope: PluginScope }) {
  const { t } = useI18n();
  return <span className={`config-scope-tag${scope === "project" ? " is-project" : ""}`}>{t(`skills.scope.${scope}`)}</span>;
}

function SegmentedScope({ value, projectResourcesLoaded, disabled = false, onChange }: {
  value: PluginScope;
  projectResourcesLoaded: boolean;
  disabled?: boolean;
  onChange: (scope: PluginScope) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="catalog-segmented">
      {(["global", "project"] as PluginScope[]).map((scope) => {
        const unavailable = scope === "project" && !projectResourcesLoaded;
        return (
          <button key={scope} type="button" aria-pressed={value === scope}
            onClick={() => { if (!unavailable) onChange(scope); }}
            disabled={disabled || unavailable} title={unavailable ? t("trust.projectScopeUnavailable") : undefined}>
            {t(`skills.scope.${scope}`)}
          </button>
        );
      })}
    </div>
  );
}

function AddPluginPanel({
  cwd,
  source,
  scope,
  projectResourcesLoaded,
  busy,
  onSourceChange,
  onScopeChange,
  onInstall,
}: {
  cwd: string;
  source: string;
  scope: PluginScope;
  projectResourcesLoaded: boolean;
  busy: boolean;
  onSourceChange: (value: string) => void;
  onScopeChange: (scope: PluginScope) => void;
  onInstall: () => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const examples = ["npm:@scope/pi-plugin", "git:https://github.com/user/repo", "/absolute/path/to/plugin"];

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <ConfigDetailStack className="catalog-detail-stack catalog-add-panel">
      <div className="catalog-add-heading">
        <ConfigDetailTitle>{t("i18n.addPlugin")}</ConfigDetailTitle>
        <a className="catalog-link" href="https://pi.dev/packages" target="_blank" rel="noopener noreferrer">pi.dev/packages ↗</a>
      </div>
      <div className="catalog-muted catalog-truncate" title={installLocation(scope, cwd)}>{installLocation(scope, cwd)}</div>
      <ConfigField label={t("automode.effectiveSource")}>
        <input id="plugin-source" ref={inputRef} className="catalog-input catalog-mono"
          value={source} disabled={busy}
          onChange={(event) => onSourceChange(event.target.value)}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            const normalized = normalizePluginSourceInput(pasted);
            if (normalized === pasted) return;
            event.preventDefault();
            onSourceChange(normalized);
          }}
          onBlur={(event) => onSourceChange(normalizePluginSourceInput(event.currentTarget.value))}
          placeholder="npm:@scope/package" aria-label={t("automode.effectiveSource")}
          onKeyDown={(event) => { if (event.key === "Enter" && source.trim() && !busy) onInstall(); }}
        />
      </ConfigField>
      <div className="catalog-install-actions">
        <SegmentedScope value={scope} projectResourcesLoaded={projectResourcesLoaded} disabled={busy} onChange={onScopeChange} />
        <ConfigButton variant="primary" onClick={onInstall} disabled={busy || !source.trim()} className="is-pushed-right">
          {busy ? t("i18n.installing") : t("i18n.install")}
        </ConfigButton>
      </div>
      <div className="catalog-examples">
        {examples.map((example) => (
          <button key={example} type="button" className="catalog-example" disabled={busy} onClick={() => onSourceChange(example)}>{example}</button>
        ))}
      </div>
    </ConfigDetailStack>
  );
}

export function PackageDetail({
  pkg, cwd, busyKey, sessionId, updateStatus, checkingUpdate, onAction, onCheckUpdate, onReloadSession,
}: {
  pkg: PluginPackageInfo;
  cwd: string;
  busyKey: string | null;
  sessionId: string | null;
  updateStatus?: PluginUpdateResult;
  checkingUpdate: boolean;
  onAction: (action: PluginAction, pkg: PluginPackageInfo) => void;
  onCheckUpdate: () => void;
  onReloadSession: () => void;
}) {
  const { t } = useI18n();
  const key = packageKey(pkg);
  const busy = busyKey !== null;
  const reloadBusy = busyKey === "reload";
  const enabled = !pkg.disabled;
  const canCheckForUpdates = pkg.canCheckForUpdates;
  const updateAvailable = updateStatus?.state === "update-available";
  const sourceKind = pluginSourceKind(pkg.source);

  return (
    <ConfigDetailStack className="catalog-detail-stack">
      <div className="catalog-heading">
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo className="catalog-identity">
            <CatalogIcon kind="plugin" />
            <div className="catalog-heading-copy">
              <ConfigDetailTitle>{pkg.packageName ?? pkg.source}</ConfigDetailTitle>
              <div className="catalog-tags">
                <ScopeTag scope={pkg.scope} />
                <span className="catalog-badge">{sourceKind === "path" ? t("skills.scope.path") : sourceKind}</span>
                <span className={`catalog-state catalog-package-state is-${pkg.status}`}><ConfigStatusDot active={enabled} />{pkg.status === "disabled" ? t("i18n.disabled") : pkg.status === "missing" ? t("i18n.notFound") : pkg.status === "installed" ? t("i18n.installed") : t("i18n.configured")}</span>
                {pkg.filtered && <span className="catalog-badge">{t("i18n.filtered")}</span>}
              </div>
            </div>
          </ConfigDetailHeaderInfo>
          <ConfigDetailActions>
            <ConfigSwitch checked={enabled} loading={busy} disabled={checkingUpdate}
              onChange={() => onAction(pkg.disabled ? "enable" : "disable", pkg)}
              label={pkg.disabled ? t("i18n.enablePackage") : t("i18n.disablePackage")} />
          </ConfigDetailActions>
        </ConfigDetailHeader>
        {!pkg.disabled && <p className="catalog-description catalog-muted">{resourceSummary(pkg, t)}</p>}
        <ConfigDetailActions className="catalog-primary-actions">
          <ConfigButton variant={updateAvailable ? "primary" : "secondary"}
            onClick={updateAvailable || !canCheckForUpdates ? () => onAction("update", pkg) : onCheckUpdate}
            disabled={busy || checkingUpdate} title={updateAvailable ? t("i18n.updateAvailable") : undefined}>
            {busyKey === `update:${key}` ? t("i18n.updating") : checkingUpdate ? t("i18n.checking") : updateAvailable || !canCheckForUpdates ? t("i18n.update") : t("i18n.check")}
          </ConfigButton>
          <ConfigButton onClick={onReloadSession} disabled={!sessionId || busy || checkingUpdate} title={sessionId ? t("i18n.reloadSession") : t("i18n.openSessionToReload")}>
            {reloadBusy ? t("i18n.reloading") : t("i18n.reloadSession")}
          </ConfigButton>
          <ConfigButton variant="danger" onClick={() => onAction("remove", pkg)} disabled={busy || checkingUpdate}>
            {busyKey === `remove:${key}` ? t("i18n.removing") : t("i18n.remove")}
          </ConfigButton>
        </ConfigDetailActions>
      </div>

      <section className="catalog-section">
        <ConfigSectionTitle>{t("mcp.basicInfo")}</ConfigSectionTitle>
        <dl className="catalog-info-grid">
          <div><dt>{t("i18n.package")}</dt><dd>{pkg.packageName ?? t("i18n.unknown")}</dd></div>
          <div><dt>{t("mcp.scope")}</dt><dd>{t(`skills.scope.${pkg.scope}`)}</dd></div>
          <div className="catalog-info-wide"><dt>{t("automode.effectiveSource")}</dt><dd><CatalogPath path={pkg.source} /></dd></div>
          <div><dt>{t("i18n.version")}</dt><dd>
            <div className="skill-version-row">
              <span>{versionSummary(pkg, t)}</span>
              {updateAvailable && <span className="skill-version-value is-update" title={updateStatus.displayName}>{t("i18n.updateAvailable")}</span>}
              {canCheckForUpdates && (checkingUpdate || (updateStatus && !updateAvailable)) && (
                <span className={`skill-update-status ${checkingUpdate ? "is-checking" : updateStatus?.state === "up-to-date" ? "is-success" : updateStatus?.state === "error" ? "is-error" : "is-muted"}`}>
                  {checkingUpdate ? t("i18n.checking") : updateStatus?.state === "up-to-date" ? t("i18n.upToDate") : updateStatus?.state === "unsupported" ? t("i18n.automaticChecksUnavailable") : updateStatus?.message || t("i18n.checkFailed")}
                </span>
              )}
            </div>
          </dd></div>
          <div><dt>{t("i18n.resources")}</dt><dd>{resourceSummary(pkg, t)}</dd></div>
        </dl>
      </section>
      <section className="catalog-section">
        <ConfigSectionTitle>{t("i18n.installedPath")}</ConfigSectionTitle>
        {pkg.installedPath ? <CatalogPath path={pkg.installedPath} display={shortenPath(pkg.installedPath)} /> : <span className="catalog-error">{t("i18n.notFound")}</span>}
      </section>
      <section className="catalog-section">
        <ConfigSectionTitle>{t("i18n.cwd")}</ConfigSectionTitle>
        <CatalogPath path={cwd} display={shortenPath(cwd)} />
      </section>
      <section className="catalog-section">
        <ConfigSectionTitle>{t("i18n.resolvedResources")}</ConfigSectionTitle>
        <ResourceList pkg={pkg} />
      </section>
    </ConfigDetailStack>
  );
}

export function StandaloneExtensionDetail({ extension }: { extension: PluginStandaloneExtensionInfo }) {
  const { t } = useI18n();
  return (
    <ConfigDetailStack className="catalog-detail-stack">
      <ConfigDetailHeader>
        <ConfigDetailHeaderInfo className="catalog-identity">
          <CatalogIcon kind="plugin" />
          <div className="catalog-heading-copy">
            <ConfigDetailTitle>{extension.name}</ConfigDetailTitle>
            <div className="catalog-tags"><ScopeTag scope={extension.scope} /><span className="catalog-badge">{t("i18n.extensions")}</span></div>
          </div>
        </ConfigDetailHeaderInfo>
      </ConfigDetailHeader>
      <section className="catalog-section">
        <ConfigSectionTitle>{t("mcp.basicInfo")}</ConfigSectionTitle>
        <dl className="catalog-info-grid">
          <div><dt>{t("i18n.status")}</dt><dd>{extension.enabled ? t("i18n.configured") : t("i18n.disabled")}</dd></div>
          <div><dt>{t("mcp.scope")}</dt><dd>{t(`skills.scope.${extension.scope}`)}</dd></div>
        </dl>
      </section>
      <section className="catalog-section">
        <ConfigSectionTitle>{t("i18n.installedPath")}</ConfigSectionTitle>
        <CatalogPath path={extension.path} display={shortenPath(extension.path)} />
      </section>
    </ConfigDetailStack>
  );
}

export function PluginsConfig({
  cwd,
  sessionId,
  onClose,
  onReloaded,
  onOpenSettings,
  embedded = false,
}: {
  cwd: string;
  sessionId: string | null;
  onClose: () => void;
  onReloaded?: () => void;
  onOpenSettings?: (page: string) => void;
  embedded?: boolean;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<PluginsResponse | null>(null);
  const [localData, setLocalData] = useState<LocalPluginsResponse>({ plugins: [], diagnostics: [] });
  const [localError, setLocalError] = useState<string | null>(null);
  const [runtimeState, setRuntimeState] = useState<{ key: string; snapshot: ExtensionRuntime | null } | null>(null);
  const runtimeKey = JSON.stringify([cwd, sessionId]);
  const currentRuntimeKey = useRef(runtimeKey);
  currentRuntimeKey.current = runtimeKey;
  const runtimeRequest = useRef(0);
  const runtime = runtimeState?.key === runtimeKey ? runtimeState.snapshot : null;
  const fetchRuntime = useCallback(async () => {
    const request = ++runtimeRequest.current;
    setRuntimeState({ key: runtimeKey, snapshot: null });
    if (!sessionId) return;
    try {
      const state = await sendAgentCommand<{ extensionRuntime?: ExtensionRuntime }>(sessionId, { type: "get_state" });
      if (request !== runtimeRequest.current || currentRuntimeKey.current !== runtimeKey) return;
      const snapshot = state?.extensionRuntime;
      setRuntimeState({ key: runtimeKey, snapshot: snapshot && Array.isArray(snapshot.loaded) && Array.isArray(snapshot.errors) ? snapshot : null });
    } catch {
      // An unavailable or sleeping session has no current loader snapshot.
      if (request === runtimeRequest.current && currentRuntimeKey.current === runtimeKey) setRuntimeState({ key: runtimeKey, snapshot: null });
    }
  }, [runtimeKey, sessionId]);
  const [reloadPending, setReloadPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(() => getLastSettingsSelection("plugins", cwd));
  const [addMode, setAddMode] = useState(false);
  const [listQuery, setListQuery] = useState("");
  const [installSource, setInstallSource] = useState("");
  const [installScope, setInstallScope] = useState<PluginScope>("global");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [updateStatuses, setUpdateStatuses] = useState<Record<string, PluginUpdateResult>>({});
  const [checkingUpdates, setCheckingUpdates] = useState<Set<string>>(new Set());
  const [checkingAll, setCheckingAll] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updatingAll, setUpdatingAll] = useState(false);

  const localPlugins = localData.plugins;
  const packages = useMemo(() => (data?.packages ?? []).filter(pkg => !isLocalPluginPath(pkg.installedPath, localData.plugins) && !isLocalPluginPath(pkg.source, localData.plugins)), [data?.packages, localData.plugins]);
  const standaloneExtensions = useMemo(() => (data?.standaloneExtensions ?? []).filter(extension => !isLocalPluginPath(extension.path, localData.plugins)), [data?.standaloneExtensions, localData.plugins]);
  const selectedLocal = localPlugins.find(plugin => localKey(plugin) === selected) ?? null;
  const selectedEntryPath = isLocalEntryKey(selected) ? selected.slice(LOCAL_ENTRY_KEY_PREFIX.length) : null;
  const selectedLocalEntry = selectedEntryPath
    ? localPlugins.flatMap(plugin => plugin.extensions.map(entry => ({ plugin, entry }))).find(item => item.entry.path === selectedEntryPath) ?? null
    : null;
  const filteredLocals = localPlugins.filter(plugin => [plugin.name, plugin.path, ...plugin.extensions.flatMap(entry => [entry.name, localEntryTitle(entry, t)])].some(value => value.toLocaleLowerCase().includes(listQuery.trim().toLocaleLowerCase())));
  const selectedPackage = packages.find((pkg) => packageKey(pkg) === selected) ?? null;
  const selectedExtension = standaloneExtensions.find((extension) => extensionKey(extension) === selected) ?? null;
  const projectResourcesLoaded = data?.projectResourcesLoaded ?? true;

  const filteredPackages = useMemo(() => filterPluginPackages(packages, listQuery), [packages, listQuery]);
  const filteredExtensions = useMemo(() => {
    const search = listQuery.trim().toLocaleLowerCase();
    return standaloneExtensions.filter((extension) => [extension.name, extension.path].some((value) => value.toLocaleLowerCase().includes(search)));
  }, [standaloneExtensions, listQuery]);
  const npmRoots = data?.npmRoots ?? [];
  const npmPackages = filteredPackages.filter(pkg => isNpmPluginPath(pkg.installedPath, npmRoots));
  const localPackages = filteredPackages.filter(pkg => !isNpmPluginPath(pkg.installedPath, npmRoots));
  const npmExtensions = filteredExtensions.filter(extension => isNpmPluginPath(extension.path, npmRoots));
  const localExtensions = filteredExtensions.filter(extension => !isNpmPluginPath(extension.path, npmRoots));

  const loadPlugins = useCallback(async () => {
    void fetchRuntime();
    setLoading(true);
    setError(null);
    setLocalError(null);
    try {
      const localRequest = fetch(`/api/plugins/local?cwd=${encodeURIComponent(cwd)}`).then(async res => {
        const next = await res.json() as LocalPluginsResponse & { error?: string };
        if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
        return next;
      }).catch(err => { setLocalError(err instanceof Error ? err.message : String(err)); return null; });
      const [res, localNext] = await Promise.all([
        fetch("/api/plugins?cwd=" + encodeURIComponent(cwd)), localRequest,
      ]);
      const next = (await res.json()) as PluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? "HTTP " + res.status);
      setData(next);
      const discovered = localNext?.plugins ?? [];
      setLocalData(localNext ?? { plugins: [], diagnostics: [] });
      const legacyPackages = next.packages.filter(pkg => !isLocalPluginPath(pkg.installedPath, discovered) && !isLocalPluginPath(pkg.source, discovered));
      const legacyExtensions = next.standaloneExtensions.filter(entry => !isLocalPluginPath(entry.path, discovered));
      setSelected((current) => {
        if (current && (
          discovered.some(plugin => localKey(plugin) === current)
          || discovered.some(plugin => plugin.extensions.some(entry => localEntryKey(entry.path) === current))
          || legacyPackages.some((pkg) => packageKey(pkg) === current)
          || legacyExtensions.some((extension) => extensionKey(extension) === current)
        )) return current;
        return discovered[0] ? localKey(discovered[0]) : legacyPackages[0]
          ? packageKey(legacyPackages[0])
          : legacyExtensions[0]
            ? extensionKey(legacyExtensions[0])
            : null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [cwd, fetchRuntime]);

  useEffect(() => {
    setUpdateStatuses({});
    setUpdateError(null);
    void loadPlugins();
    return () => { ++runtimeRequest.current; };
  }, [loadPlugins]);

  useEffect(() => {
    if (selected) setLastSettingsSelection("plugins", selected, cwd);
  }, [cwd, selected]);

  const checkForUpdates = useCallback(async (pkg?: PluginPackageInfo) => {
    const targets = pkg ? [pkg] : packages.filter((item) => item.canCheckForUpdates);
    const keys = targets.map(packageKey);
    if (keys.length === 0) return;

    setUpdateError(null);
    setActionError(null);
    setActionMessage(null);
    setCheckingUpdates((current) => new Set([...current, ...keys]));
    if (!pkg) setCheckingAll(true);
    try {
      const res = await fetch("/api/plugins/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd,
          source: pkg?.source,
          scope: pkg?.scope,
        }),
      });
      const data = (await res.json()) as {
        updates?: PluginUpdateResult[];
        error?: string;
      };
      if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
      setUpdateStatuses((current) => {
        const next = { ...current };
        for (const update of data.updates ?? []) {
          next[packageKey(update)] = update;
        }
        return next;
      });
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingUpdates((current) => {
        const next = new Set(current);
        for (const key of keys) next.delete(key);
        return next;
      });
      if (!pkg) setCheckingAll(false);
    }
  }, [cwd, packages]);

  const updateAllPluginsAction = useCallback(async () => {
    setUpdatingAll(true);
    setActionError(null);
    setActionMessage(null);
    setUpdateError(null);
    try {
      const scopes = new Set(packages.map(pkg => pkg.scope));
      for (const scope of scopes) {
        const res = await fetch("/api/plugins", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "update", cwd, scope }),
        });
        const next = (await res.json()) as PluginsResponse & { error?: string };
        if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
        setData(next);
      }
      setReloadPending(true);
      setUpdateStatuses({});
      setActionMessage(t("i18n.packagesUpdated"));
      if (sessionId) {
        setActionMessage(`${t("i18n.packagesUpdated")} ${t("agents.reloadRequired")}`);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setUpdatingAll(false);
    }
  }, [cwd, packages, sessionId, t]);

  const runAction = useCallback(async (action: PluginAction, pkg: PluginPackageInfo) => {
    if (busyKey !== null || updatingAll) return;
    if (action === "remove" && !window.confirm(`${t("i18n.remove")} ${pkg.packageName ?? pkg.source}?`)) return;
    const key = packageKey(pkg);
    setBusyKey(`${action}:${key}`);
    setActionError(null);
    setActionMessage(null);
    setUpdateError(null);
    try {
      const res = await fetch("/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, source: pkg.source, scope: pkg.scope, cwd }),
      });
      const next = (await res.json()) as PluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      setData(next);
      setReloadPending(true);
      if (action === "remove") {
        setSelected(next.packages[0]
          ? packageKey(next.packages[0])
          : next.standaloneExtensions[0]
            ? extensionKey(next.standaloneExtensions[0])
            : null);
        if (next.packages.length === 0 && next.standaloneExtensions.length === 0 && localPlugins.length === 0) setAddMode(true);
        setActionMessage(t("i18n.packageRemoved"));
        setUpdateStatuses((current) => {
          const nextStatuses = { ...current };
          delete nextStatuses[key];
          return nextStatuses;
        });
      } else {
        const messages: Record<Exclude<PluginAction, "remove">, string> = {
          install: t("i18n.packageInstalled"),
          update: t("i18n.packageUpdated"),
          disable: t("i18n.packageDisabled"),
          enable: t("i18n.packageEnabled"),
        };
        setActionMessage(messages[action]);
        if (action === "update") {
          setUpdateStatuses((current) => {
            const nextStatuses = { ...current };
            delete nextStatuses[key];
            return nextStatuses;
          });
        }
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [localPlugins.length, busyKey, cwd, t, updatingAll]);

  const installPlugin = useCallback(async () => {
    const source = normalizePluginSourceInput(installSource).trim();
    if (!source || busyKey !== null || updatingAll || (installScope === "project" && !projectResourcesLoaded)) return;
    setInstallSource(source);
    const key = `${installScope}\0${source}`;
    setBusyKey(`install:${key}`);
    setActionError(null);
    setActionMessage(null);
    setUpdateError(null);
    try {
      const res = await fetch("/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "install", source, scope: installScope, cwd }),
      });
      const next = (await res.json()) as PluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      setData(next);
      setReloadPending(true);
      await loadPlugins();
      const installed = findInstalledPackage(next.packages, source, installScope);
      setSelected(installed ? packageKey(installed) : key);
      setAddMode(false);
      setInstallSource("");
      setActionMessage(t("i18n.packageInstalled"));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [busyKey, cwd, installScope, installSource, loadPlugins, projectResourcesLoaded, t, updatingAll]);

  const reloadSession = useCallback(async () => {
    if (!sessionId) return;
    setBusyKey("reload");
    setActionError(null);
    setActionMessage(null);
    setUpdateError(null);
    try {
      await sendAgentCommand(sessionId, { type: "reload" });
      onReloaded?.();
      await loadPlugins();
      setReloadPending(false);
      setActionMessage(t("i18n.sessionReloaded"));
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusyKey(null);
    }
  }, [loadPlugins, onReloaded, sessionId, t]);

  const saveLocalOptions = useCallback(async (plugin: LocalPluginInfo, entry: LocalEntry, options: PluginOptions): Promise<PluginOptions | null> => {
    if (busyKey !== null || updatingAll) return null;
    setBusyKey(localKey(plugin));
    setActionError(null); setActionMessage(null); setUpdateError(null);
    try {
      const res = await fetch("/api/plugins/options", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd, path: plugin.path, entryPath: entry.path, options }),
      });
      const next = await res.json() as { options: PluginOptions; error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? "HTTP " + res.status);
      setReloadPending(true);
      setActionMessage(t("i18n.saved"));
      return next.options;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      return null;
    } finally { setBusyKey(null); }
  }, [busyKey, cwd, t, updatingAll]);

  const manageLocal = useCallback(async (plugin: LocalPluginInfo, action: "check" | "update" | "remove") => {
    if (busyKey !== null || updatingAll) return;
    if (action === "remove" && !window.confirm(t("i18n.remove") + " " + plugin.name + "?")) return;
    setBusyKey(action + ":" + localKey(plugin));
    setActionError(null); setActionMessage(null); setUpdateError(null);
    try {
      if (action === "check") { await loadPlugins(); return; }
      const res = await fetch("/api/plugins/local", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd, path: plugin.path, action }),
      });
      const next = await res.json() as LocalPluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? "HTTP " + res.status);
      setLocalData(next);
      setReloadPending(true);
      await loadPlugins();
      setActionMessage(t(action === "remove" ? "i18n.packageRemoved" : "i18n.packageUpdated"));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally { setBusyKey(null); }
  }, [busyKey, cwd, loadPlugins, t, updatingAll]);

  const saveLocal = useCallback(async (plugin: LocalPluginInfo, enabled: boolean, entryPath?: string) => {
    if (busyKey !== null || updatingAll) return;
    setBusyKey(localKey(plugin));
    setActionError(null); setActionMessage(null); setUpdateError(null);
    try {
      const res = await fetch("/api/plugins/local", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd, path: plugin.path, enabled, ...(entryPath ? { entryPath } : {}) }),
      });
      const next = await res.json() as LocalPluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? "HTTP " + res.status);
      setLocalData(next);
      setReloadPending(true);
      setActionMessage(t("i18n.saved"));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally { setBusyKey(null); }
  }, [busyKey, cwd, t, updatingAll]);

  const addBusy = busyKey?.startsWith("install:") ?? false;
  const availableUpdateCount = Object.values(updateStatuses).filter(
    (status) => status.state === "update-available",
  ).length;
  const hasCheckablePackages = packages.some((pkg) => pkg.canCheckForUpdates);
  const footerBusy = loading || busyKey !== null || checkingUpdates.size > 0 || updatingAll;

  return (
    <ConfigPanelShell embedded={embedded} title={t("common.plugins")} subtitle={shortenPath(cwd)} closeLabel={t("i18n.close")} onClose={onClose}>

        {!projectResourcesLoaded && (
          <div role="status" className="config-trust-notice">
            {t("trust.pluginsNotLoaded")}
          </div>
        )}

        <div className="catalog-layout">
        <ConfigSplitView>
          <ConfigSidebar>
            <div className="catalog-sidebar-search">
              <input className="catalog-input" type="search" value={listQuery} onChange={(event) => setListQuery(event.target.value)} placeholder={t("i18n.search")} aria-label={`${t("i18n.search")} ${t("common.plugins")}`} />
            </div>
            <ConfigSidebarList>
              {loading ? (
                <div className="config-sidebar-message">
                  {t("i18n.loading")}
                </div>
              ) : error ? (
                <div className="config-sidebar-message is-error">
                  {error}
                </div>
              ) : filteredPackages.length === 0 && filteredExtensions.length === 0 && filteredLocals.length === 0 ? (
                <div className="config-sidebar-message is-empty">
                  {listQuery.trim() ? t("i18n.noResults") : t("i18n.noPlugins")}
                </div>
              ) : (
                <>
                  {(["user", "project"] as const).map(origin => {
                    const plugins = filteredLocals.filter(plugin => plugin.origin === origin);
                    const extensions = localExtensions.filter(extension => extension.scope === (origin === "project" ? "project" : "global"));
                    const pkgs = localPackages.filter(pkg => pkg.scope === (origin === "project" ? "project" : "global"));
                    if (!plugins.length && !extensions.length && !pkgs.length) return null;
                    return <div className="config-sidebar-group" key={origin}>
                      <ConfigSidebarGroupLabel>{t("plugins.local." + origin)}</ConfigSidebarGroupLabel>
                      {plugins.map(plugin => <ConfigSidebarItem key={plugin.path} active={!addMode && (selected === localKey(plugin) || selectedLocalEntry?.plugin.path === plugin.path)} title={plugin.path}
                        onClick={() => { setSelected(localKey(plugin)); setAddMode(false); setActionError(null); setActionMessage(null); }}>
                        <ConfigStatusDot active={plugin.enabled} />
                        <ConfigSidebarText className={"is-grow" + (plugin.enabled ? "" : " is-muted")}>{plugin.name}</ConfigSidebarText>
                      </ConfigSidebarItem>)}
                      {extensions.map(extension => <StandaloneExtensionItem key={extensionKey(extension)} extension={extension}
                        active={!addMode && selected === extensionKey(extension)}
                        onSelect={() => { setSelected(extensionKey(extension)); setAddMode(false); setActionError(null); setActionMessage(null); }} />)}
                      {pkgs.map(pkg => <PluginPackageItem key={packageKey(pkg)} pkg={pkg} active={!addMode && selected === packageKey(pkg)}
                        updateState={updateStatuses[packageKey(pkg)]?.state}
                        onSelect={() => { setSelected(packageKey(pkg)); setAddMode(false); setActionError(null); setActionMessage(null); }} />)}
                    </div>;
                  })}
                  {npmPackages.length > 0 || npmExtensions.length > 0 ? (
                    <div className="config-sidebar-group">
                      <ConfigSidebarGroupLabel>{t("plugins.local.npm")}</ConfigSidebarGroupLabel>
                      {npmPackages.map(pkg => <PluginPackageItem key={packageKey(pkg)} pkg={pkg} active={!addMode && selected === packageKey(pkg)}
                        updateState={updateStatuses[packageKey(pkg)]?.state}
                        onSelect={() => { setSelected(packageKey(pkg)); setAddMode(false); setActionError(null); setActionMessage(null); }} />)}
                      {npmExtensions.map(extension => <StandaloneExtensionItem key={extensionKey(extension)} extension={extension}
                        active={!addMode && selected === extensionKey(extension)}
                        onSelect={() => { setSelected(extensionKey(extension)); setAddMode(false); setActionError(null); setActionMessage(null); }} />)}
                    </div>
                  ) : null}
                </>
              )}
            </ConfigSidebarList>
            <ConfigListAction
                active={addMode}
                onClick={() => {
                  setAddMode(true);
                  setActionError(null);
                  setActionMessage(null);
                }}
              >
                 {t("i18n.addPlugin")}
            </ConfigListAction>
          </ConfigSidebar>

          <ConfigDetail>
            <ConfigDetailStack className="is-fill">
              {addMode ? (
              <AddPluginPanel
                cwd={cwd}
                source={installSource}
                scope={installScope}
                projectResourcesLoaded={projectResourcesLoaded}
                busy={addBusy || updatingAll || busyKey !== null}
                onSourceChange={setInstallSource}
                onScopeChange={setInstallScope}
                onInstall={installPlugin}
              />
            ) : loading ? null : selectedLocalEntry ? (
              <LocalEntryDetail sessionId={sessionId} onReloadSession={() => void reloadSession()} key={selectedLocalEntry.entry.path} cwd={cwd} plugin={selectedLocalEntry.plugin} entry={selectedLocalEntry.entry}
                busy={busyKey !== null || updatingAll}
                unavailable={selectedLocalEntry.plugin.errors.length > 0 || (selectedLocalEntry.plugin.origin === "project" && !projectResourcesLoaded)}
                runtime={runtime}
                onToggle={enabled => void saveLocal(selectedLocalEntry.plugin, enabled, selectedLocalEntry.entry.path)}
                onAction={action => void manageLocal(selectedLocalEntry.plugin, action)}
                onSaveOptions={options => saveLocalOptions(selectedLocalEntry.plugin, selectedLocalEntry.entry, options)}
                onOpenSettings={onOpenSettings} />
            ) : selectedLocal ? (
              <LocalPluginDetail sessionId={sessionId} onReloadSession={() => void reloadSession()} key={selectedLocal.path} cwd={cwd} plugin={selectedLocal}
                busy={busyKey !== null || updatingAll} projectResourcesLoaded={projectResourcesLoaded} runtime={runtime}
                onToggle={(enabled, entryPath) => void saveLocal(selectedLocal, enabled, entryPath)}
                onSelectEntry={entry => { setSelected(localEntryKey(entry.path)); setActionError(null); setActionMessage(null); }}
                onAction={action => void manageLocal(selectedLocal, action)}
                onSaveOptions={(entry, options) => saveLocalOptions(selectedLocal, entry, options)}
                onOpenSettings={onOpenSettings} />
            ) : selectedExtension ? (
              <StandaloneExtensionDetail extension={selectedExtension} />
            ) : selectedPackage ? (
              <PackageDetail
                key={packageKey(selectedPackage)}
                pkg={selectedPackage}
                cwd={cwd}
                busyKey={updatingAll ? "update-all" : busyKey}
                sessionId={sessionId}
                updateStatus={updateStatuses[packageKey(selectedPackage)]}
                checkingUpdate={checkingUpdates.has(packageKey(selectedPackage))}
                onAction={runAction}
                onCheckUpdate={() => void checkForUpdates(selectedPackage)}
                onReloadSession={reloadSession}
              />
              ) : (
                <ConfigEmptyState>{t("i18n.selectPackage")}</ConfigEmptyState>
              )}
            </ConfigDetailStack>
          </ConfigDetail>
        </ConfigSplitView>
        </div>

        {localData.diagnostics.length > 0 && <div className="config-sidebar-message is-error" role="status">
          {localData.diagnostics.map((diagnostic, index) => <div key={index}><CatalogPath path={diagnostic.path} />{diagnostic.message}</div>)}
        </div>}
        <ConfigFooter status={
            actionError || updateError || error || localError ? (
              <span className="catalog-error" role="alert">{actionError || updateError || error || localError}</span>
            ) : busyKey || updatingAll || checkingUpdates.size > 0 || loading ? (
              <span className="catalog-muted" role="status">{updatingAll || busyKey?.startsWith("update:") ? t("i18n.updating") : busyKey === "reload" ? t("i18n.reloading") : busyKey?.startsWith("install:") ? t("i18n.installing") : busyKey?.startsWith("remove:") ? t("i18n.removing") : checkingUpdates.size > 0 ? t("i18n.checking") : loading ? t("i18n.loading") : t("i18n.saving")}</span>
            ) : actionMessage ? (
              <span className="catalog-success" role="status">{actionMessage}</span>
            ) : availableUpdateCount > 0 ? (
              <span className="catalog-success">
                {availableUpdateCount}{" "}
                {availableUpdateCount === 1 ? t("i18n.update") : t("i18n.updates")}
              </span>
            ) : data?.diagnostics.length ? (
              <span
                title={data.diagnostics.map((d) => `${d.type}: ${d.source ? `${d.source}: ` : ""}${d.message}`).join("\n")}
                className={data.diagnostics.some((d) => d.type === "error") ? "catalog-error" : "catalog-warning"}
              >
                {data.diagnostics.length} diagnostic{data.diagnostics.length === 1 ? "" : "s"}
              </span>
            ) : (
              <span>
                {data ? `${data.totals.extensions} ext · ${data.totals.skills} skills · ${data.totals.prompts} prompts · ${data.totals.themes} themes` : ""}
              </span>
            )}
        >
          {!embedded && <ConfigButton onClick={onClose}>{t("i18n.close")}</ConfigButton>}
          {reloadPending && sessionId && (
            <ConfigButton onClick={() => void reloadSession()} disabled={footerBusy}>
              {t("i18n.reloadSession")}
            </ConfigButton>
          )}
          {hasCheckablePackages && (
            <ConfigButton
              variant={availableUpdateCount > 0 ? "primary" : "secondary"}
              onClick={() => void (availableUpdateCount > 0 ? updateAllPluginsAction() : checkForUpdates())}
              disabled={footerBusy}
              title={availableUpdateCount > 0 ? t("i18n.updateAllPluginsHint") : undefined}
            >
              {updatingAll
                ? t("i18n.updating")
                : checkingAll
                  ? t("i18n.checking")
                  : availableUpdateCount > 0
                    ? `${t("i18n.updateAllPlugins")} (${availableUpdateCount})`
                    : t("i18n.checkUpdates")}
            </ConfigButton>
          )}
          <ConfigButton variant="secondary" onClick={() => void loadPlugins()} disabled={footerBusy}>
             {t("i18n.refresh")}
          </ConfigButton>
        </ConfigFooter>
    </ConfigPanelShell>
  );
}

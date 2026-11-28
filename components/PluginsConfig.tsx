"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sendAgentCommand } from "@/lib/agent-client";
import type { PluginPackageInfo, PluginStandaloneExtensionInfo, PluginUpdateResult, PluginsResponse } from "@/lib/api-types";
import { useI18n } from "@/hooks/useI18n";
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
type PluginAction = "install" | "remove" | "update" | "disable" | "enable" | "remove-extension" | "dismiss-migration";

function pluginName(pkg: PluginPackageInfo): string { return pkg.displayName ?? pkg.packageName ?? pkg.source; }
function kindLabel(kind: PluginPackageInfo["kind"], t: ReturnType<typeof useI18n>["t"]): string {
  return t(`plugins.kind.${kind}`);
}

export function packageRuntime(pkg: PluginPackageInfo, runtime: ExtensionRuntime | null): "loaded" | "error" | "pending" | "unknown" {
  if (!runtime) return "unknown";
  const paths = pkg.resources.filter(resource => resource.kind === "extension").map(resource => resource.path);
  const key = (value: string) => value.replaceAll("\\", "/").replace(/\/$/, "").toLowerCase();
  if (runtime.errors.some(entry => paths.some(path => [entry.path].map(key).includes(key(path))))) return "error";
  if (paths.length && paths.every(path => runtime.loaded.some(entry => [entry.path, entry.resolvedPath].some(value => value && key(value) === key(path))))) return "loaded";
  return "pending";
}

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

interface ExtensionRuntime {
  loaded: Array<{ path: string; resolvedPath?: string }>;
  errors: Array<{ path: string; error: string }>;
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
      <ConfigSidebarText className={`is-grow${pkg.disabled ? " is-muted" : ""}`}>{pluginName(pkg)}</ConfigSidebarText>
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
    ? `${shortenPath(cwd)}/.pi/npm`
    : "~/.pi/agent/npm";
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
  return packages.filter((pkg) => [pkg.displayName, pkg.packageName, pkg.source, pkg.installedPath]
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
  pkg, cwd, busyKey, sessionId, updateStatus, checkingUpdate, onAction, onCheckUpdate, onReloadSession, runtime = null,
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
  runtime?: ExtensionRuntime | null;
}) {
  const { t } = useI18n();
  const key = packageKey(pkg);
  const busy = busyKey !== null;
  const reloadBusy = busyKey === "reload";
  const enabled = !pkg.disabled;
  const canCheckForUpdates = pkg.kind === "npm" && pkg.canCheckForUpdates;
  const updateAvailable = pkg.kind === "npm" && updateStatus?.state === "update-available";
  const loadState = packageRuntime(pkg, runtime);

  return (
    <ConfigDetailStack className="catalog-detail-stack">
      <div className="catalog-heading">
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo className="catalog-identity">
            <CatalogIcon kind="plugin" />
            <div className="catalog-heading-copy">
              <ConfigDetailTitle>{pluginName(pkg)}</ConfigDetailTitle>
              <div className="catalog-tags">
                <ScopeTag scope={pkg.scope} />
                <span className="catalog-badge">{kindLabel(pkg.kind, t)}</span>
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
          {pkg.kind === "npm" && <ConfigButton variant={updateAvailable ? "primary" : "secondary"}
            onClick={updateAvailable || !canCheckForUpdates ? () => onAction("update", pkg) : onCheckUpdate}
            disabled={busy || checkingUpdate} title={updateAvailable ? t("i18n.updateAvailable") : undefined}>
            {busyKey === `update:${key}` ? t("i18n.updating") : checkingUpdate ? t("i18n.checking") : updateAvailable || !canCheckForUpdates ? t("i18n.update") : t("i18n.check")}
          </ConfigButton>}
          <ConfigButton onClick={onReloadSession} disabled={!sessionId || busy || checkingUpdate} title={sessionId ? t("i18n.reloadSession") : t("i18n.openSessionToReload")}>
            {reloadBusy ? t("i18n.reloading") : t("i18n.reloadSession")}
          </ConfigButton>
          {pkg.kind !== "official" && <ConfigButton variant="danger" onClick={() => onAction("remove", pkg)} disabled={busy || checkingUpdate}>
            {busyKey === `remove:${key}` ? t("i18n.removing") : t("i18n.remove")}
          </ConfigButton>}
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
        <ConfigSectionTitle>{t("plugins.runtime.title")}</ConfigSectionTitle>
        <dl className="catalog-info-grid">
          <div><dt>{t("plugins.runtime.enabled")}</dt><dd>{enabled ? t("plugins.local.enabled") : t("i18n.disabled")}</dd></div>
          <div><dt>{t("plugins.runtime.session")}</dt><dd role="status">{t(`plugins.runtime.${loadState}`)}</dd></div>
        </dl>
      </section>
      <section className="catalog-section">
        <ConfigSectionTitle>{t("i18n.resolvedResources")}</ConfigSectionTitle>
        <ResourceList pkg={pkg} />
      </section>
    </ConfigDetailStack>
  );
}

export function StandaloneExtensionDetail({ extension, busy = false, onRemove }: { extension: PluginStandaloneExtensionInfo; busy?: boolean; onRemove?: () => void }) {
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
      <ConfigDetailActions>
        <ConfigButton variant="danger" onClick={onRemove} disabled={busy || !onRemove}>{t("i18n.remove")}</ConfigButton>
      </ConfigDetailActions>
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
  embedded = false,
}: {
  cwd: string;
  sessionId: string | null;
  onClose: () => void;
  onReloaded?: () => void;
  onOpenSettings?: (page: string) => void;
  embedded?: boolean;
}) {
  const { t, userMessage } = useI18n();
  const [data, setData] = useState<PluginsResponse | null>(null);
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

  const packages = useMemo(() => data?.packages ?? [], [data?.packages]);
  const standaloneExtensions = useMemo(() => data?.standaloneExtensions ?? [], [data?.standaloneExtensions]);
  const selectedPackage = packages.find((pkg) => packageKey(pkg) === selected) ?? null;
  const selectedExtension = standaloneExtensions.find((extension) => extensionKey(extension) === selected) ?? null;
  const projectResourcesLoaded = data?.projectResourcesLoaded ?? true;

  const filteredPackages = useMemo(() => filterPluginPackages(packages, listQuery), [packages, listQuery]);
  const filteredExtensions = useMemo(() => {
    const search = listQuery.trim().toLocaleLowerCase();
    return standaloneExtensions.filter((extension) => [extension.name, extension.path].some((value) => value.toLocaleLowerCase().includes(search)));
  }, [standaloneExtensions, listQuery]);
  const loadPlugins = useCallback(async () => {
    void fetchRuntime();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/plugins?cwd=" + encodeURIComponent(cwd));
      const next = (await res.json()) as PluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? "HTTP " + res.status);
      setData(next);
      setSelected((current) => {
        if (current && (
          next.packages.some((pkg) => packageKey(pkg) === current)
          || next.standaloneExtensions.some((extension) => extensionKey(extension) === current)
        )) return current;
        return next.packages[0]
          ? packageKey(next.packages[0])
          : next.standaloneExtensions[0]
            ? extensionKey(next.standaloneExtensions[0])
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
    const targets = (pkg ? [pkg] : packages).filter((item) => item.kind === "npm" && item.canCheckForUpdates);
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
      const scopes = new Set(packages.filter(pkg => pkg.kind === "npm").map(pkg => pkg.scope));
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
    if ((action === "remove" && pkg.kind === "official") || (action === "update" && pkg.kind !== "npm")) return;
    if ((action === "remove" || action === "remove-extension") && !window.confirm(`${t("i18n.remove")} ${pluginName(pkg)}?\n${t(pkg.kind === "npm" ? "plugins.remove.npm" : "plugins.remove.local")}`)) return;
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
      if (action === "remove" || action === "remove-extension") {
        setSelected(next.packages[0]
          ? packageKey(next.packages[0])
          : next.standaloneExtensions[0]
            ? extensionKey(next.standaloneExtensions[0])
            : null);
        if (next.packages.length === 0 && next.standaloneExtensions.length === 0) setAddMode(true);
        setActionMessage(t("i18n.packageRemoved"));
        setUpdateStatuses((current) => {
          const nextStatuses = { ...current };
          delete nextStatuses[key];
          return nextStatuses;
        });
      } else {
        const messages: Partial<Record<PluginAction, string>> = {
          install: t("i18n.packageInstalled"),
          update: t("i18n.packageUpdated"),
          disable: t("i18n.packageDisabled"),
          enable: t("i18n.packageEnabled"),
        };
        setActionMessage(messages[action] ?? null);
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
  }, [busyKey, cwd, t, updatingAll]);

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

  const addBusy = busyKey?.startsWith("install:") ?? false;
  const availableUpdateCount = Object.values(updateStatuses).filter(
    (status) => status.state === "update-available",
  ).length;
  const hasCheckablePackages = packages.some((pkg) => pkg.kind === "npm" && pkg.canCheckForUpdates);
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
                  {userMessage(error)}
                </div>
              ) : filteredPackages.length === 0 && filteredExtensions.length === 0 ? (
                <div className="config-sidebar-message is-empty">
                  {listQuery.trim() ? t("i18n.noResults") : t("i18n.noPlugins")}
                </div>
              ) : (
                <>
                  {(["official", "local", "npm"] as const).map(kind => {
                    const group = filteredPackages.filter(pkg => pkg.kind === kind);
                    const extensions = kind === "local" ? filteredExtensions : [];
                    if (!group.length && !extensions.length) return null;
                    return <div className="config-sidebar-group" key={kind} data-plugin-kind={kind}>
                      <ConfigSidebarGroupLabel>{kindLabel(kind, t)} ({group.length + extensions.length})</ConfigSidebarGroupLabel>
                      {group.map(pkg => <PluginPackageItem key={packageKey(pkg)} pkg={pkg} active={!addMode && selected === packageKey(pkg)}
                        updateState={kind === "npm" ? updateStatuses[packageKey(pkg)]?.state : undefined}
                        onSelect={() => { setSelected(packageKey(pkg)); setAddMode(false); setActionError(null); setActionMessage(null); }} />)}
                      {extensions.map(extension => <StandaloneExtensionItem key={extensionKey(extension)} extension={extension}
                        active={!addMode && selected === extensionKey(extension)}
                        onSelect={() => { setSelected(extensionKey(extension)); setAddMode(false); setActionError(null); setActionMessage(null); }} />)}
                    </div>;
                  })}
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
            ) : loading ? null : selectedExtension ? (
              <StandaloneExtensionDetail extension={selectedExtension} busy={busyKey !== null} onRemove={() => void runAction("remove-extension", {
                kind: "local", source: selectedExtension.path, scope: selectedExtension.scope, displayName: selectedExtension.name,
                canCheckForUpdates: false, filtered: false, disabled: !selectedExtension.enabled,
                counts: { extensions: 1, skills: 0, prompts: 0, themes: 0 }, resources: [selectedExtension], status: selectedExtension.enabled ? "loaded" : "disabled",
              })} />
            ) : selectedPackage ? (
              <PackageDetail
                key={packageKey(selectedPackage)}
                pkg={selectedPackage}
                cwd={cwd}
                busyKey={updatingAll ? "update-all" : busyKey}
                sessionId={sessionId}
                updateStatus={updateStatuses[packageKey(selectedPackage)]}
                checkingUpdate={checkingUpdates.has(packageKey(selectedPackage))}
                runtime={runtime}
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

        {data?.migrationNotice && <div className="config-trust-notice" role="status">
          <span>{t("plugins.migration")}</span>
          <ConfigButton disabled={footerBusy} onClick={() => void runAction("dismiss-migration", { kind: "local", source: "", scope: "global", canCheckForUpdates: false, filtered: false, disabled: false, counts: { extensions: 0, skills: 0, prompts: 0, themes: 0 }, resources: [], status: "installed" })}>{t("common.ok")}</ConfigButton>
        </div>}
        {!!runtime?.errors.length && <div className="config-sidebar-message is-error" role="alert">
          {runtime.errors.map((failure, index) => <div key={index}><CatalogPath path={failure.path} />{failure.error}</div>)}
        </div>}
        <ConfigFooter status={
            actionError || updateError || error ? (
              <span className="catalog-error" role="alert">{userMessage(actionError || updateError || error)}</span>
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
                title={data.diagnostics.map((d) => `${d.type}: ${d.source ? `${d.source}: ` : ""}${userMessage(d.message, "message.warning")}`).join("\n")}
                className={data.diagnostics.some((d) => d.type === "error") ? "catalog-error" : "catalog-warning"}
              >
                {t("message.diagnostics", { count: data.diagnostics.length })}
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
          {hasCheckablePackages && selectedPackage?.kind === "npm" && (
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

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sendAgentCommand } from "@/lib/agent-client";
import type { PluginPackageInfo, PluginStandaloneExtensionInfo, PluginUpdateResult, PluginsResponse } from "@/lib/api-types";
import { useI18n } from "@/hooks/useI18n";
import type { DesktopBuiltinSetting, DesktopBuiltinUpdate } from "@/lib/desktop-builtin-settings";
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

export function isDesktopBuiltinCopy(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  return /(?:^|\/)(?:responses-instructions|codemode-preference|model-thinking-memory)(?:\.(?:ts|js)|\/index\.(?:ts|js))$/.test(normalized)
    || /^builtin:(?:responses-instructions|codemode-preference|model-thinking-memory)$/.test(normalized);
}

function builtinKey(builtin: DesktopBuiltinSetting): string {
  return `builtin:${builtin.id}`;
}

function BuiltinExtensionDetail({ builtin, busy, onSave }: {
  builtin: DesktopBuiltinSetting;
  busy: boolean;
  onSave: (update: DesktopBuiltinUpdate) => Promise<void>;
}) {
  const { t } = useI18n();
  const providers = builtin.options?.excludedProviders.join("\n") ?? "";
  const [draft, setDraft] = useState(providers);
  useEffect(() => setDraft(providers), [providers]);
  return (
    <ConfigDetailStack className="catalog-detail-stack">
      <div className="catalog-heading">
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo className="catalog-identity">
            <CatalogIcon kind="plugin" />
            <div className="catalog-heading-copy">
              <ConfigDetailTitle>{t(`plugins.builtin.${builtin.id}`)}</ConfigDetailTitle>
              <div className="catalog-tags">
                <span className="catalog-badge">{t("plugins.builtins")}</span>
                <span className="catalog-state"><ConfigStatusDot active={builtin.enabled} />{builtin.enabled ? t("agents.runtime.enabled") : t("i18n.disabled")}</span>
              </div>
            </div>
          </ConfigDetailHeaderInfo>
          <ConfigDetailActions>
            <ConfigSwitch checked={builtin.enabled} loading={busy} label={t(`plugins.builtin.${builtin.id}`)}
              onChange={(enabled) => void onSave({ id: builtin.id, enabled })} />
          </ConfigDetailActions>
        </ConfigDetailHeader>
        <p className="catalog-description catalog-muted">{t(`plugins.builtin.${builtin.id}.description`)}</p>
      </div>
      {builtin.error && <div className="config-sidebar-message is-error">{builtin.error}</div>}
      {builtin.id === "responses-instructions" && (
        <section className="catalog-section">
          <ConfigField label={<label htmlFor="builtin-excluded-providers">{t("plugins.excludedProviders")}</label>}>
            <textarea id="builtin-excluded-providers" className="catalog-input" rows={4}
              style={{ width: "100%", height: "auto", minHeight: 110, padding: "10px 12px", lineHeight: 1.5, boxSizing: "border-box", resize: "vertical" }}
              value={draft} disabled={busy} onChange={(event) => setDraft(event.target.value)} />
          </ConfigField>
          <ConfigDetailActions>
            <ConfigButton variant="primary" disabled={busy || draft === providers}
              onClick={() => void onSave({ id: builtin.id, options: {
                excludedProviders: [...new Set(draft.split(/[\n,，]/).map((value) => value.trim()).filter(Boolean))],
              } })}>
              {busy ? t("i18n.saving") : t("i18n.save")}
            </ConfigButton>
          </ConfigDetailActions>
        </section>
      )}
    </ConfigDetailStack>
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
  embedded = false,
}: {
  cwd: string;
  sessionId: string | null;
  onClose: () => void;
  onReloaded?: () => void;
  embedded?: boolean;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<PluginsResponse | null>(null);
  const [builtins, setBuiltins] = useState<DesktopBuiltinSetting[]>([]);
  const [builtinReloadPending, setBuiltinReloadPending] = useState(false);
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
  const standaloneExtensions = useMemo(() => (data?.standaloneExtensions ?? []).filter((extension) => !isDesktopBuiltinCopy(extension.path)), [data?.standaloneExtensions]);
  const selectedBuiltin = builtins.find((builtin) => builtinKey(builtin) === selected) ?? null;
  const filteredBuiltins = builtins.filter((builtin) => [builtin.id, t(`plugins.builtin.${builtin.id}`)].some((value) => value.toLocaleLowerCase().includes(listQuery.trim().toLocaleLowerCase())));
  const selectedPackage = packages.find((pkg) => packageKey(pkg) === selected) ?? null;
  const selectedExtension = standaloneExtensions.find((extension) => extensionKey(extension) === selected) ?? null;
  const projectResourcesLoaded = data?.projectResourcesLoaded ?? true;

  const filteredPackages = useMemo(() => filterPluginPackages(packages, listQuery), [packages, listQuery]);
  const filteredExtensions = useMemo(() => {
    const search = listQuery.trim().toLocaleLowerCase();
    return standaloneExtensions.filter((extension) => [extension.name, extension.path].some((value) => value.toLocaleLowerCase().includes(search)));
  }, [standaloneExtensions, listQuery]);
  const groupedPackages = useMemo(() => {
    return (["project", "global"] as PluginScope[]).flatMap((scope) =>
      ["npm", "git", "path"].map((kind) => ({ scope, kind, packages: filteredPackages.filter((pkg) => pkg.scope === scope && pluginSourceKind(pkg.source) === kind) })),
    ).filter((group) => group.packages.length > 0);
  }, [filteredPackages]);

  const loadPlugins = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, builtinRes] = await Promise.all([
        fetch(`/api/plugins?cwd=${encodeURIComponent(cwd)}`), fetch("/api/plugins/builtins"),
      ]);
      const next = (await res.json()) as PluginsResponse & { error?: string };
      const builtinData = (await builtinRes.json()) as { builtins: DesktopBuiltinSetting[]; error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      if (!builtinRes.ok || builtinData.error) throw new Error(builtinData.error ?? `HTTP ${builtinRes.status}`);
      next.standaloneExtensions = next.standaloneExtensions.filter((extension) => !isDesktopBuiltinCopy(extension.path));
      setData(next);
      setBuiltins(builtinData.builtins);
      setSelected((current) => {
        if (current && (
          builtinData.builtins.some((builtin) => builtinKey(builtin) === current)
          || next.packages.some((pkg) => packageKey(pkg) === current)
          || next.standaloneExtensions.some((extension) => extensionKey(extension) === current)
        )) return current;
        return builtinData.builtins[0]
          ? builtinKey(builtinData.builtins[0])
          : next.packages[0]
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
  }, [cwd]);

  useEffect(() => {
    setUpdateStatuses({});
    setUpdateError(null);
    void loadPlugins();
  }, [cwd]); // eslint-disable-line react-hooks/exhaustive-deps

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
      const res = await fetch("/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update", cwd }),
      });
      const next = (await res.json()) as PluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      setData(next);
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
  }, [cwd, sessionId, t]);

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
      if (action === "remove") {
        setSelected(next.packages[0]
          ? packageKey(next.packages[0])
          : next.standaloneExtensions[0]
            ? extensionKey(next.standaloneExtensions[0])
            : null);
        if (next.packages.length === 0 && next.standaloneExtensions.length === 0 && builtins.length === 0) setAddMode(true);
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
  }, [builtins.length, busyKey, cwd, t, updatingAll]);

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
  }, [busyKey, cwd, installScope, installSource, projectResourcesLoaded, t, updatingAll]);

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
      setBuiltinReloadPending(false);
      setActionMessage(t("i18n.sessionReloaded"));
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusyKey(null);
    }
  }, [loadPlugins, onReloaded, sessionId, t]);

  const saveBuiltin = useCallback(async (update: DesktopBuiltinUpdate) => {
    if (busyKey !== null || updatingAll) return;
    setBusyKey(`builtin:${update.id}`);
    setActionError(null);
    setActionMessage(null);
    setUpdateError(null);
    try {
      const res = await fetch("/api/plugins/builtins", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update),
      });
      const next = (await res.json()) as { builtins: DesktopBuiltinSetting[]; error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      setBuiltins(next.builtins);
      if (sessionId) {
        setBuiltinReloadPending(true);
        if (!await reloadSession()) return;
      }
      setActionMessage(t("i18n.saved"));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [busyKey, reloadSession, sessionId, t, updatingAll]);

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
              ) : filteredPackages.length === 0 && filteredExtensions.length === 0 && filteredBuiltins.length === 0 ? (
                <div className="config-sidebar-message is-empty">
                  {listQuery.trim() ? t("i18n.noResults") : t("i18n.noPlugins")}
                </div>
              ) : (
                <>
                  {filteredBuiltins.length > 0 && (
                    <div className="config-sidebar-group">
                      <ConfigSidebarGroupLabel>{t("plugins.builtins")}</ConfigSidebarGroupLabel>
                      {filteredBuiltins.map((builtin) => (
                        <ConfigSidebarItem key={builtin.id} active={!addMode && selected === builtinKey(builtin)}
                          onClick={() => {
                            setSelected(builtinKey(builtin)); setAddMode(false);
                            setActionError(null); setActionMessage(null);
                          }}>
                          <ConfigStatusDot active={builtin.enabled} />
                          <ConfigSidebarText className={`is-grow${builtin.enabled ? "" : " is-muted"}`}>
                            {t(`plugins.builtin.${builtin.id}`)}
                          </ConfigSidebarText>
                        </ConfigSidebarItem>
                      ))}
                    </div>
                  )}
                  {filteredExtensions.length > 0 && (
                    <div className="config-sidebar-group">
                      <ConfigSidebarGroupLabel>{t("i18n.extensions")}</ConfigSidebarGroupLabel>
                      {filteredExtensions.map((extension) => {
                        const key = extensionKey(extension);
                        return (
                          <ConfigSidebarItem
                            key={key}
                            active={!addMode && selected === key}
                            title={extension.path}
                            onClick={() => {
                              setSelected(key);
                              setAddMode(false);
                              setActionError(null);
                              setActionMessage(null);
                            }}
                          >
                            <ConfigStatusDot active={extension.enabled} />
                            <ConfigSidebarText className={`is-grow${extension.enabled ? "" : " is-muted"}`}>
                              {extension.name}
                            </ConfigSidebarText>
                          </ConfigSidebarItem>
                        );
                      })}
                    </div>
                  )}
                  {groupedPackages.map((group) => (
                    <div key={`${group.scope}:${group.kind}`} className="config-sidebar-group">
                      <ConfigSidebarGroupLabel>
                        {t(`skills.scope.${group.scope}`)} / {group.kind === "path" ? t("skills.scope.path") : group.kind}
                      </ConfigSidebarGroupLabel>
                      {group.packages.map((pkg) => {
                        const key = packageKey(pkg);
                        const isSelected = !addMode && selected === key;
                        return (
                          <ConfigSidebarItem
                            key={key}
                            active={isSelected}
                            title={pkg.source}
                            onClick={() => {
                              setSelected(key);
                              setAddMode(false);
                              setActionError(null);
                              setActionMessage(null);
                            }}
                          >
                            <ConfigStatusDot active={!pkg.disabled} color={statusColor(pkg.status)} />
                            <ConfigSidebarText className={`is-grow${pkg.disabled ? " is-muted" : ""}`}>
                              {pkg.packageName ?? pkg.source}
                            </ConfigSidebarText>
                            {updateStatuses[packageKey(pkg)]?.state === "update-available" && (
                              <span title={t("i18n.updateAvailable")} className="skill-update-indicator">
                                ↑
                              </span>
                            )}
                          </ConfigSidebarItem>
                        );
                      })}
                    </div>
                  ))}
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
            ) : loading ? null : selectedBuiltin ? (
              <BuiltinExtensionDetail key={selectedBuiltin.id} builtin={selectedBuiltin}
                busy={busyKey !== null || updatingAll} onSave={saveBuiltin} />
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

        <ConfigFooter status={
            actionError || updateError || error ? (
              <span className="catalog-error" role="alert">{actionError || updateError || error}</span>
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
          {builtinReloadPending && sessionId && (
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

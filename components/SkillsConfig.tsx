"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useI18n } from "@/hooks/useI18n";
import type {
  SkillInfo as Skill,
  SkillInstallScope,
  SkillSearchResult,
  SkillsResponse,
  SkillUpdateResult,
} from "@/lib/api-types";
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

function shortenPath(p: string): string {
  return p.replace(/^\/(?:Users|home)\/[^/]+/, "~").replace(/^[A-Za-z]:[/\\]Users[/\\][^/\\]+/i, "~");
}

function sourceLabel(skill: Skill): "global" | "project" | "path" {
  const src = skill.sourceInfo?.source;
  const scope = skill.install?.scope ?? skill.sourceInfo?.scope;
  if (scope === "project") return "project";
  if (scope === "user" || scope === "global") return "global";
  if (src === "project") return "project";
  if (src === "user" || src === "global") return "global";
  return "path";
}

export function groupSkillsBySource(skills: Skill[]) {
  const groups = new Map<string, { scope: ReturnType<typeof sourceLabel>; source: string; skills: Skill[] }>();
  for (const scope of ["project", "global", "path"] as const) {
    for (const skill of skills.filter((item) => sourceLabel(item) === scope)) {
      const actualSource = skill.install?.skillsShUrl ? "skills.sh" : skill.install?.sourceType ?? skill.sourceInfo?.source ?? "";
      const source = ["user", "project", "global", "path"].includes(actualSource) ? "" : actualSource;
      const key = `${scope}\0${source}`;
      const group = groups.get(key) ?? { scope, source, skills: [] };
      group.skills.push(skill);
      groups.set(key, group);
    }
  }
  return [...groups.values()];
}

export function orderSkillsByDormancy<
  T extends Pick<Skill, "disableModelInvocation">,
>(skills: T[]): T[] {
  return [
    ...skills.filter((skill) => !skill.disableModelInvocation),
    ...skills.filter((skill) => skill.disableModelInvocation),
  ];
}

function updateKey(skill: Skill): string | null {
  return skill.install
    ? `${skill.install.scope}\0${skill.install.package}`
    : null;
}

function shortVersion(version?: string): string {
  return version ? version.slice(0, 8) : "unknown";
}

export function CatalogIcon({ kind }: { kind: "skill" | "plugin" }) {
  return (
    <span className="catalog-icon" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {kind === "skill" ? <><path d="m12 2-10 5 10 5 10-5-10-5Z" /><path d="m2 12 10 5 10-5M2 17l10 5 10-5" /></> : <path d="M9 7V2M15 7V2M6 13V8a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v5a6 6 0 0 1-12 0ZM12 19v3" />}
      </svg>
    </span>
  );
}

export function CatalogPath({ path, display = path }: { path: string; display?: string }) {
  const { t, userMessage } = useI18n();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  useEffect(() => {
    setCopied(false);
    setCopyError(null);
  }, [path]);
  return (
    <div className="catalog-path-group">
      <div className="catalog-path">
        <code title={path}>{display}</code>
        <ConfigButton
          variant="ghost"
          className="catalog-copy"
          title={copied ? t("i18n.copied") : t("i18n.copy")}
          aria-label={copied ? t("i18n.copied") : t("i18n.copy")}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(path);
              setCopied(true);
              setCopyError(null);
            } catch (error) {
              setCopyError(error instanceof Error ? error.message : String(error));
            }
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">{copied ? <path d="m5 12 4 4L19 6" /> : <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4" /></>}</svg>
        </ConfigButton>
      </div>
      {copied && <span className="catalog-copy-feedback" role="status">{t("i18n.copied")}</span>}
      {copyError && <span className="catalog-error" role="alert">{userMessage(copyError)}</span>}
    </div>
  );
}

export function filterSkills(skills: Skill[], query: string): Skill[] {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return skills;
  return skills.filter((skill) => [skill.name, skill.description, skill.filePath, skill.sourceInfo?.source, skill.install?.package]
    .some((value) => value?.toLocaleLowerCase().includes(search)));
}

export function SkillDetail({
  skill,
  cwd,
  onToggle,
  toggling,
  updateStatus,
  checkingUpdate,
  updating,
  onCheckUpdate,
  onUpdate,
}: {
  skill: Skill;
  cwd: string;
  onToggle: (skill: Skill) => void;
  toggling: boolean;
  updateStatus?: SkillUpdateResult;
  checkingUpdate: boolean;
  updating: boolean;
  onCheckUpdate: () => void;
  onUpdate: () => void;
}) {
  const { t } = useI18n();
  const label = sourceLabel(skill);
  const enabled = !skill.disableModelInvocation;

  function displayPath(p: string): string {
    if (label === "project" && (p === cwd || p.startsWith(`${cwd}/`) || p.startsWith(`${cwd}\\`))) {
      const rel = p.slice(cwd.length).replace(/^[/\\]/, "");
      return `./${rel}`;
    }
    return shortenPath(p);
  }

  return (
    <ConfigDetailStack className="catalog-detail-stack">
      <div className="catalog-heading">
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo className="catalog-identity">
            <CatalogIcon kind="skill" />
            <div className="catalog-heading-copy">
              <ConfigDetailTitle>{skill.name}</ConfigDetailTitle>
              <div className="catalog-tags">
                <span className={`config-scope-tag${label === "project" ? " is-project" : ""}`}>{t(`skills.scope.${label}`)}</span>
                <span className={`catalog-state${enabled ? " is-enabled" : ""}`}>
                  <ConfigStatusDot active={enabled} />
                  {enabled ? t("agents.runtime.enabled") : t("i18n.hiddenButInvocable")}
                </span>
              </div>
            </div>
          </ConfigDetailHeaderInfo>
          <ConfigDetailActions>
            <ConfigSwitch checked={enabled} loading={toggling} label={enabled ? t("i18n.visibleInPrompt") : t("i18n.hiddenFromPrompt")} onChange={() => onToggle(skill)} />
          </ConfigDetailActions>
        </ConfigDetailHeader>
        <CatalogPath path={skill.filePath} display={displayPath(skill.filePath)} />
      </div>

      <section className="catalog-section">
        <ConfigSectionTitle>{t("agents.description")}</ConfigSectionTitle>
        <p className="catalog-description">{skill.description || t("models.notProvided")}</p>
      </section>

      <section className="catalog-section">
        <ConfigSectionTitle>{t("automode.effectiveSource")}</ConfigSectionTitle>
        <dl className="catalog-info-grid">
          <div><dt>{t("mcp.scope")}</dt><dd>{t(`skills.scope.${label}`)}</dd></div>
          <div><dt>{t("automode.effectiveSource")}</dt><dd>{skill.install?.source || skill.sourceInfo?.source || t("models.notProvided")}</dd></div>
          {skill.install && <div><dt>{t("i18n.package")}</dt><dd>{skill.install.package}</dd></div>}
          {skill.install?.sourceType && <div><dt>{t("i18n.provider")}</dt><dd>{skill.install.sourceType}</dd></div>}
        </dl>
        {skill.install?.skillsShUrl && (
          <a href={skill.install.skillsShUrl} target="_blank" rel="noreferrer" title={skill.install.skillsShUrl} className="catalog-link catalog-truncate">{skill.install.skillsShUrl.replace(/^https?:\/\//, "")} ↗</a>
        )}
      </section>

      <section className="catalog-section">
        <ConfigSectionTitle>{t("mcp.basicInfo")}</ConfigSectionTitle>
        <dl className="catalog-info-grid">
          <div className="catalog-info-wide"><dt>{t("i18n.installedPath")}</dt><dd><CatalogPath path={skill.baseDir} display={displayPath(skill.baseDir)} /></dd></div>
          {skill.install?.ref && <div><dt>Ref</dt><dd>{skill.install.ref}</dd></div>}
          {skill.install?.skillPath && <div><dt>{t("skills.scope.path")}</dt><dd><CatalogPath path={skill.install.skillPath} /></dd></div>}
        </dl>
      </section>

      {skill.install && (
        <section className="catalog-section">
          <ConfigSectionTitle>{t("i18n.version")}</ConfigSectionTitle>
          <div className="skill-version-row">
            <span className="skill-version-value" title={updateStatus?.currentVersion ?? skill.install.versionHash}>
              {shortVersion(updateStatus?.currentVersion ?? skill.install.versionHash)}
            </span>
            {skill.install.canCheckForUpdates && (
              <ConfigButton
                size="small"
                onClick={onCheckUpdate}
                disabled={checkingUpdate || updating}
              >
                 {t("i18n.check")}
              </ConfigButton>
            )}
            {updateStatus?.state === "update-available" && (
              <span className="skill-version-value is-update" title={updateStatus.latestVersion}>
                {shortVersion(updateStatus.latestVersion)}
              </span>
            )}
            {(checkingUpdate ||
              (updateStatus && updateStatus.state !== "update-available")) && (
              <span
                className={`skill-update-status ${checkingUpdate
                  ? "is-checking"
                  : updateStatus?.state === "up-to-date"
                    ? "is-success"
                    : updateStatus?.state === "error"
                      ? "is-error"
                      : "is-muted"}`}
              >
                {checkingUpdate
                   ? t("i18n.checking")
                  : updateStatus?.state === "up-to-date"
                     ? t("i18n.upToDate")
                    : updateStatus?.state === "unsupported"
                         ? t("i18n.automaticChecksUnavailable")
                         : updateStatus?.message || t("i18n.checkFailed")}
              </span>
            )}
            {updateStatus?.state === "update-available" && (
              <ConfigButton
                variant="primary"
                size="small"
                onClick={onUpdate}
                disabled={updating || checkingUpdate}
              >
                 {updating ? t("i18n.updating") : t("i18n.update")}
              </ConfigButton>
            )}
          </div>
        </section>
      )}
    </ConfigDetailStack>
  );
}

type SkillInstallStatus = { state: "installing" | "installed" | "error"; message?: string };

function AddSkillPanel({
  cwd,
  installedPackages,
  projectResourcesLoaded,
  onInstalled,
  onInstallStatus,
}: {
  cwd: string;
  installedPackages: Record<SkillInstallScope, ReadonlySet<string>>;
  projectResourcesLoaded: boolean;
  onInstalled: () => void;
  onInstallStatus: (status: SkillInstallStatus) => void;
}) {
  const { t, userMessage } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SkillSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [installing, setInstalling] = useState<string | null>(null);
  const [newlyInstalledPkgs, setNewlyInstalledPkgs] = useState<Set<string>>(
    new Set(),
  );
  const [scope, setScope] = useState<"global" | "project">("global");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const search = useCallback(async (q: string) => {
    if (!q.trim() || searching) return;
    setSearching(true);
    setSearchError(null);
    setResults([]);
    try {
      const res = await fetch("/api/skills/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q.trim() }),
      });
      const d = (await res.json()) as {
        results?: SkillSearchResult[];
        error?: string;
      };
      if (!res.ok || d.error) {
        setSearchError(d.error ?? `HTTP ${res.status}`);
        return;
      }
      setResults(d.results ?? []);
      if ((d.results ?? []).length === 0) setSearchError(t("i18n.noSkills"));
    } catch (e) {
      setSearchError(String(e));
    } finally {
      setSearching(false);
    }
  }, [searching, t]);

  const install = useCallback(
    async (pkg: string) => {
      if (installing !== null || (scope === "project" && !projectResourcesLoaded)) return;
      setInstalling(pkg);
      onInstallStatus({ state: "installing" });
      try {
        const res = await fetch("/api/skills/install", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ package: pkg, scope, cwd }),
        });
        const d = (await res.json()) as { success?: boolean; error?: string };
        if (!res.ok || d.error) {
          onInstallStatus({ state: "error", message: d.error ?? `HTTP ${res.status}` });
          return;
        }
        setNewlyInstalledPkgs((prev) =>
          new Set(prev).add(`${scope}:${pkg}`),
        );
        onInstallStatus({ state: "installed" });
        onInstalled();
      } catch (e) {
        onInstallStatus({ state: "error", message: String(e) });
      } finally {
        setInstalling(null);
      }
    },
    [onInstalled, onInstallStatus, scope, cwd, installing, projectResourcesLoaded],
  );

  const installPath =
    scope === "global"
      ? "~/.pi/agent/skills/"
      : `${shortenPath(cwd)}/.pi/skills/`;

  return (
    <ConfigDetailStack className="catalog-detail-stack catalog-add-panel">
      <ConfigDetailTitle>{t("i18n.addSkill")}</ConfigDetailTitle>
      <div className="catalog-search-row">
        <input
          ref={inputRef}
          className="catalog-input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !searching) void search(query); }}
          placeholder={t("i18n.skillSearchPlaceholder")}
          aria-label={t("i18n.search")}
        />
        <ConfigButton variant="primary" onClick={() => void search(query)} disabled={searching || !query.trim()}>
          {searching ? t("i18n.searching") : t("i18n.search")}
        </ConfigButton>
      </div>
      <div className="catalog-section">
        <ConfigField label={t("mcp.scope")}>
          <div className="catalog-segmented">
            {(["global", "project"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={scope === value}
                onClick={() => { if (value === "global" || projectResourcesLoaded) setScope(value); }}
                disabled={installing !== null || (value === "project" && !projectResourcesLoaded)}
                title={value === "project" && !projectResourcesLoaded ? t("trust.projectScopeUnavailable") : undefined}
              >{t(`skills.scope.${value}`)}</button>
            ))}
          </div>
        </ConfigField>
        <div className="catalog-muted catalog-truncate" title={installPath}>{installPath}</div>
      </div>

      {searchError && <div className="catalog-error" role="alert">{userMessage(searchError)}</div>}
      {searching && <div className="catalog-muted" role="status">{t("i18n.searching")}</div>}

      {results.length > 0 ? (
        <div className="catalog-search-results">
          {results.map((result) => {
            const isInstalled = installedPackages[scope].has(result.package) || newlyInstalledPkgs.has(`${scope}:${result.package}`);
            const isInstalling = installing === result.package;
            const atIndex = result.package.indexOf("@");
            const repository = atIndex > -1 ? result.package.slice(0, atIndex) : result.package;
            const name = atIndex > -1 ? result.package.slice(atIndex + 1) : repository;
            return (
              <div key={result.package} className="catalog-result">
                <div className="catalog-result-copy">
                  <strong>{name}</strong>
                  <div className="catalog-result-meta">
                    <span title={repository}>{repository}</span>
                    <span>{result.installs}</span>
                    {result.url && <a className="catalog-link" href={result.url} target="_blank" rel="noreferrer">skills.sh ↗</a>}
                  </div>
                </div>
                <ConfigButton onClick={() => { if (!isInstalled && !isInstalling) void install(result.package); }} disabled={isInstalled || installing !== null}>
                  {isInstalled ? t("i18n.installed") : isInstalling ? t("i18n.installing") : t("i18n.install")}
                </ConfigButton>
              </div>
            );
          })}
        </div>
      ) : !searchError && !searching && (
        <a className="catalog-link" href="https://skills.sh" target="_blank" rel="noreferrer">skills.sh ↗</a>
      )}
    </ConfigDetailStack>
  );
}

export function SkillsConfig({
  cwd,
  onClose,
  embedded = false,
}: {
  cwd: string;
  onClose: () => void;
  embedded?: boolean;
}) {
  const { t, userMessage } = useI18n();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [listQuery, setListQuery] = useState("");
  const [installStatus, setInstallStatus] = useState<SkillInstallStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(() => getLastSettingsSelection("skills", cwd));
  const [toggling, setToggling] = useState<Set<string>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [addMode, setAddMode] = useState(false);
  const [updateStatuses, setUpdateStatuses] = useState<Record<string, SkillUpdateResult>>({});
  const [checkingUpdates, setCheckingUpdates] = useState<Set<string>>(new Set());
  const [checkingAll, setCheckingAll] = useState(false);
  const [updatingSkill, setUpdatingSkill] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [projectResourcesLoaded, setProjectResourcesLoaded] = useState(true);

  const loadSkills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/skills?cwd=${encodeURIComponent(cwd)}`);
      const d = (await res.json()) as Partial<SkillsResponse> & { error?: string };
      if (!res.ok || d.error) throw new Error(d.error ?? `HTTP ${res.status}`);
      const list = d.skills ?? [];
      setSkills(list);
      setProjectResourcesLoaded(d.projectResourcesLoaded ?? true);
      setSelected((current) => {
        if (current && list.some((skill) => skill.filePath === current)) return current;
        const initialSkill = list.find((skill) => !skill.disableModelInvocation) ?? list[0];
        return initialSkill?.filePath ?? null;
      });
      return list;
    } catch (e) {
      setError(String(e));
      return [];
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  useEffect(() => {
    setUpdateStatuses({});
    setUpdateError(null);
    setSaveError(null);
    setInstallStatus(null);
    void loadSkills();
  }, [cwd]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (selected) setLastSettingsSelection("skills", selected, cwd);
  }, [cwd, selected]);

  const checkForUpdates = useCallback(async (skill?: Skill) => {
    const targets = skill
      ? [skill]
      : skills.filter((item) => Boolean(item.install));
    const keys = targets
      .map(updateKey)
      .filter((key): key is string => Boolean(key));
    if (keys.length === 0) return;

    setUpdateError(null);
    setCheckingUpdates((current) => new Set([...current, ...keys]));
    if (!skill) setCheckingAll(true);
    try {
      const res = await fetch("/api/skills/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd,
          package: skill?.install?.package,
          scope: skill?.install?.scope,
        }),
      });
      const data = (await res.json()) as {
        updates?: SkillUpdateResult[];
        error?: string;
      };
      if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
      setUpdateStatuses((current) => {
        const next = { ...current };
        for (const update of data.updates ?? []) {
          next[`${update.scope}\0${update.package}`] = update;
        }
        return next;
      });
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : String(e));
    } finally {
      setCheckingUpdates((current) => {
        const next = new Set(current);
        for (const key of keys) next.delete(key);
        return next;
      });
      if (!skill) setCheckingAll(false);
    }
  }, [cwd, skills]);

  const updateInstalledSkill = useCallback(async (skill: Skill) => {
    if (!skill.install) return;
    const key = updateKey(skill)!;
    setUpdatingSkill(key);
    setUpdateError(null);
    try {
      const res = await fetch("/api/skills/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd,
          package: skill.install.package,
          scope: skill.install.scope,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        skill?: Skill;
        error?: string;
      };
      if (!res.ok || data.error || !data.success) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      await loadSkills();
      const versionHash = data.skill?.install?.versionHash;
      setUpdateStatuses((current) => ({
        ...current,
        [key]: {
          package: skill.install!.package,
          scope: skill.install!.scope,
          state: "up-to-date",
          currentVersion: versionHash,
          latestVersion: versionHash,
        },
      }));
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : String(e));
    } finally {
      setUpdatingSkill(null);
    }
  }, [cwd, loadSkills]);

  const toggle = useCallback(async (skill: Skill) => {
    const next = !skill.disableModelInvocation;
    setToggling((s) => new Set(s).add(skill.filePath));
    setSaveError(null);
    try {
      const res = await fetch("/api/skills", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filePath: skill.filePath,
          disableModelInvocation: next,
        }),
      });
      const d = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || d.error) {
        setSaveError(d.error ?? `HTTP ${res.status}`);
        return;
      }
      setSkills((prev) =>
        prev.map((s) =>
          s.filePath === skill.filePath
            ? { ...s, disableModelInvocation: next }
            : s,
        ),
      );
    } catch (e) {
      setSaveError(String(e));
    } finally {
      setToggling((s) => {
        const n = new Set(s);
        n.delete(skill.filePath);
        return n;
      });
    }
  }, []);

  const selectedSkill = skills.find((s) => s.filePath === selected) ?? null;
  const filteredSkills = filterSkills(skills, listQuery);
  const availableUpdateCount = Object.values(updateStatuses).filter((status) => status.state === "update-available").length;
  const footerError = saveError || updateError || error || (installStatus?.state === "error" ? installStatus.message : null);
  const footerStatus = toggling.size > 0 ? t("i18n.saving")
    : installStatus?.state === "installing" ? t("i18n.installing")
    : updatingSkill ? t("i18n.updating")
    : checkingUpdates.size > 0 ? t("i18n.checking")
    : loading ? t("i18n.loading")
    : installStatus?.state === "installed" ? t("i18n.installed")
    : availableUpdateCount > 0 ? `${availableUpdateCount} ${availableUpdateCount === 1 ? t("i18n.update") : t("i18n.updates")}`
    : `${skills.length} ${t("common.skills")}`;

  return (
    <ConfigPanelShell embedded={embedded} title={t("common.skills")} subtitle={shortenPath(cwd)} closeLabel={t("i18n.close")} onClose={onClose}>

        {!projectResourcesLoaded && (
          <div role="status" className="config-trust-notice">
            {t("trust.skillsNotLoaded")}
          </div>
        )}

        {/* Body */}
        <div className="catalog-layout">
        <ConfigSplitView>
          <ConfigSidebar>
            <div className="catalog-sidebar-search">
              <input className="catalog-input" type="search" value={listQuery} onChange={(event) => setListQuery(event.target.value)} placeholder={t("i18n.search")} aria-label={`${t("i18n.search")} ${t("common.skills")}`} />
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
              ) : filteredSkills.length === 0 ? (
                <div className="config-sidebar-message is-empty">
                   {listQuery.trim() ? t("i18n.noResults") : t("i18n.noSkills")}
                </div>
              ) : (
                (() => {
                  const groups = groupSkillsBySource(filteredSkills).map((group) => ({
                    label: `${t(`skills.scope.${group.scope}`)}${group.source ? ` / ${group.source}` : ""}`,
                    skills: group.skills,
                  }));
                  const renderSkillRow = (skill: Skill) => {
                    const isSelected =
                      !addMode && selected === skill.filePath;
                    const disabled = skill.disableModelInvocation;
                    return (
                      <ConfigSidebarItem
                        key={skill.filePath}
                        active={isSelected}
                        title={skill.filePath}
                        onClick={() => {
                          setSelected(skill.filePath);
                          setAddMode(false);
                          setInstallStatus((current) => current?.state === "installing" ? current : null);
                        }}
                      >
                        <ConfigStatusDot active={!disabled} />
                        <ConfigSidebarText className={`is-grow${disabled ? " is-muted" : ""}`}>
                          {skill.name}
                        </ConfigSidebarText>
                        {(() => {
                          const key = updateKey(skill);
                          const status = key ? updateStatuses[key] : undefined;
                          if (status?.state !== "update-available") return null;
                          return (
                            <span title={t("i18n.updateAvailable")} className="skill-update-indicator">
                              ↑
                            </span>
                          );
                        })()}
                      </ConfigSidebarItem>
                    );
                  };
                  return groups.map(
                    ({ label: grpLabel, skills: grpSkills }) => {
                      return (
                        <div key={grpLabel} className="config-sidebar-group">
                          <ConfigSidebarGroupLabel>
                            {grpLabel}
                          </ConfigSidebarGroupLabel>
                          {orderSkillsByDormancy(grpSkills).map(renderSkillRow)}
                        </div>
                      );
                    },
                  );
                })()
              )}
            </ConfigSidebarList>
            {/* Add skill button */}
            <ConfigListAction
                onClick={() => {
                  setAddMode(true);
                  setSaveError(null);
                  setUpdateError(null);
                  setInstallStatus((current) => current?.state === "installing" ? current : null);
                }}
                active={addMode}
              >
                 {t("i18n.addSkill")}
            </ConfigListAction>
          </ConfigSidebar>

          {/* Right: detail or add panel */}
          <ConfigDetail>
            <ConfigDetailStack className="is-fill">
              {addMode ? (
              <AddSkillPanel
                cwd={cwd}
                projectResourcesLoaded={projectResourcesLoaded}
                onInstallStatus={setInstallStatus}
                installedPackages={{
                  global: new Set(
                    skills
                      .filter((skill) => skill.install?.scope === "global")
                      .map((skill) => skill.install!.package),
                  ),
                  project: new Set(
                    skills
                      .filter((skill) => skill.install?.scope === "project")
                      .map((skill) => skill.install!.package),
                  ),
                }}
                onInstalled={() => {
                  void loadSkills();
                }}
              />
            ) : loading ? null : selectedSkill ? (
              <SkillDetail
                key={selectedSkill.filePath}
                skill={selectedSkill}
                cwd={cwd}
                onToggle={toggle}
                toggling={toggling.has(selectedSkill.filePath)}
                updateStatus={
                  updateKey(selectedSkill)
                    ? updateStatuses[updateKey(selectedSkill)!]
                    : undefined
                }
                checkingUpdate={
                  updateKey(selectedSkill)
                    ? checkingUpdates.has(updateKey(selectedSkill)!)
                    : false
                }
                updating={updatingSkill !== null}
                onCheckUpdate={() => void checkForUpdates(selectedSkill)}
                onUpdate={() => void updateInstalledSkill(selectedSkill)}
              />
              ) : (
                <ConfigEmptyState>{t("i18n.selectSkill")}</ConfigEmptyState>
              )}
            </ConfigDetailStack>
          </ConfigDetail>
        </ConfigSplitView>
        </div>

        <ConfigFooter status={
          <span role={footerError ? "alert" : "status"} className={footerError ? "catalog-error" : "catalog-muted"}>
            {footerError ? userMessage(footerError) : footerStatus}
          </span>}
        >
          {!embedded && <ConfigButton onClick={onClose}>{t("i18n.close")}</ConfigButton>}
          {skills.some((skill) => Boolean(skill.install)) && (
            <ConfigButton variant="secondary" onClick={() => void checkForUpdates()} disabled={loading || checkingUpdates.size > 0 || updatingSkill !== null}>
              {checkingAll ? t("i18n.checking") : t("i18n.checkUpdates")}
            </ConfigButton>
          )}
        </ConfigFooter>
    </ConfigPanelShell>
  );
}

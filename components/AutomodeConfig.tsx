"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { AgentCommandError, sendAgentCommand } from "@/lib/agent-client";
import { formatModelSpecLabel } from "@/lib/model-label";
import {
  buildPatch,
  changedKeys,
  draftFrom,
  numberErrors,
  modelListOf,
  withModelList,
  REASONING_LEVELS,
  type Draft,
  type EffectiveValues,
} from "./automode-draft";
import {
  collectModelOptions,
  modelSpecOf,
  splitModelSpec,
  type ModelOption,
} from "./automode-model-options";
import { ModelSelector } from "./ModelSelector";
import { ConfigButton, ConfigSwitch } from "./SettingsUi";
import { automodePluginStatus, type AutomodePlugin, type AutomodeRuntime } from "./automode-plugin-status";

/**
 * The auto-mode settings page.
 *
 * Empty fields inherit their value; only edited fields are saved.
 * Runtime diagnostics stay out of the settings form.
 */

interface AutomodeResponse {
  builtin: { version: string | null; basedOn: string | null };
  plugin: AutomodePlugin;
  trusted: boolean;
  global: { values: Record<string, unknown>; error: string | null };
  project: { values: Record<string, unknown>; error: string | null };
  globalEffective?: EffectiveValues;
  effective: EffectiveValues;
  defaults: Record<string, number | boolean | object>;
  diagnostics: string[];
}

type Scope = "global" | "project";
interface ModelRow { id: number; spec: string; revision: number; identityConfirmed?: boolean }
interface ModelResult { revision: number; ok: boolean; text: string }

interface Props {
  cwd: string | null;
  sessionId: string | null;
  onReloaded: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
  active?: boolean;
}

export function AutomodeConfig({ cwd, sessionId, onReloaded, onDirtyChange, onSavingChange, active = true }: Props) {
  const { t, userMessage } = useI18n();
  const [state, setState] = useState<AutomodeResponse | null>(null);
  const [plugin, setPlugin] = useState<AutomodePlugin | null>(null);
  const [runtime, setRuntime] = useState<AutomodeRuntime | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>("global");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [baseline, setBaseline] = useState<Draft | null>(null);
  const [modelOptions, setModelOptions] = useState<ModelOption[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [testing, setTesting] = useState<ModelRow | null>(null);
  const [results, setResults] = useState<Record<number, ModelResult>>({});
  const [modelRows, setModelRows] = useState<ModelRow[]>([]);
  const rowsRef = useRef<ModelRow[]>([]);
  const nextRowId = useRef(0);
  const generation = useRef(0);
  const contextRef = useRef(cwd);
  contextRef.current = cwd;
  const runtimeRequest = useRef(0);
  const runtimeContext = useRef({ cwd, sessionId, generation: 0 });
  if (runtimeContext.current.cwd !== cwd || runtimeContext.current.sessionId !== sessionId) {
    runtimeContext.current = { cwd, sessionId, generation: runtimeContext.current.generation + 1 };
  }
  const [loadedCwd, setLoadedCwd] = useState<string | null | undefined>(undefined);
  const savingRef = useRef(false);

  const resetRows = (next: Draft) => {
    const rows = modelListOf(next).map((spec) => ({ id: ++nextRowId.current, spec, revision: 0 }));
    rowsRef.current = rows;
    setModelRows(rows);
    setResults({});
    setTesting(null);
  };

  const load = useCallback(async () => {
    const requestGeneration = ++generation.current;
    const current = () => requestGeneration === generation.current && contextRef.current === cwd;
    setLoadError(null); setState(null); setPlugin(null); setDraft(null); setBaseline(null);
    rowsRef.current = []; setModelRows([]); setResults({}); setTesting(null);
    setSaved(false); setSaveError(null); setSaving(false); savingRef.current = false;
    try {
      const response = await fetch(`/api/automode?cwd=${encodeURIComponent(cwd ?? "")}`);
      const body = await response.json() as AutomodeResponse & { error?: string };
      if (!response.ok || body.error) throw new Error(body.error ?? `HTTP ${response.status}`);
      if (!current()) return null;
      setLoadedCwd(cwd); setState(body); setPlugin(body.plugin);
      return body;
    } catch (error) {
      if (current()) setLoadError(error instanceof Error ? error.message : String(error));
      return null;
    }
  }, [cwd]);

  useEffect(() => {
    void load();
    return () => { generation.current++; rowsRef.current = []; };
  }, [load]);

  const readRuntime = useCallback(async (signal?: AbortSignal) => {
    if (!sessionId) return;
    const requestGeneration = runtimeContext.current.generation;
    const requestId = ++runtimeRequest.current;
    const current = () => !signal?.aborted && requestGeneration === runtimeContext.current.generation && requestId === runtimeRequest.current;
    try {
      const next = await sendAgentCommand<AutomodeRuntime>(sessionId, { type: "get_state" }, { signal });
      if (current()) { setRuntime(next); setRuntimeError(null); }
    } catch (error) {
      if (!current()) return;
      if (error instanceof AgentCommandError && error.code === "session_dormant") {
        setRuntime({ runtimeActive: false }); setRuntimeError(null);
      } else {
        setRuntime(null); setRuntimeError(error instanceof Error ? error.message : String(error));
      }
    }
  }, [sessionId, cwd]);

  useEffect(() => {
    setRuntime(null); setRuntimeError(null); setReloading(false);
    return () => { runtimeContext.current.generation++; runtimeRequest.current++; };
  }, [readRuntime, cwd]);

  useEffect(() => {
    if (!active || !sessionId || reloading) return;
    const controller = new AbortController();
    let pending = false;
    const refresh = async () => {
      if (pending || controller.signal.aborted || document.visibilityState === "hidden") return;
      pending = true;
      try { await readRuntime(controller.signal); } finally { pending = false; }
    };
    void refresh();
    // Read-only status queries neither activate history nor extend its idle timeout.
    const timer = setInterval(() => void refresh(), 5000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active, sessionId, reloading, readRuntime]);

  useEffect(() => {
    let cancelled = false;
    setModelsLoading(true);
    void (async () => {
      // `models.json` holds the custom gateways, `/api/models` is where built-in
      // providers (openai-codex and friends) come from. Either one failing still
      // leaves a usable picker.
      const [modelsConfig, registry] = await Promise.all([
        getJson("/api/models-config"),
        getJson(`/api/models?cwd=${encodeURIComponent(cwd ?? "")}`),
      ]);
      if (cancelled) return;
      setModelOptions(collectModelOptions(modelsConfig, registry));
      setModelsLoading(false);
    })();
    return () => { cancelled = true; };
  }, [cwd]);

  useEffect(() => {
    if (!state || loadedCwd !== cwd) return;
    if (scope === "project" && (!cwd || !state.trusted)) {
      setScope("global");
      return;
    }
    const values = scope === "project" ? state.project.values : state.global.values;
    const inherited = scope === "global" ? state.globalEffective ?? state.effective : state.effective;
    const nextDraft = draftFrom(values, inherited);
    setDraft(nextDraft);
    setBaseline(nextDraft);
    resetRows(nextDraft);
    // Re-derive the editor whenever the scope or the loaded state changes.
  }, [scope, state, cwd, loadedCwd]);

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    if (savingRef.current || loadedCwd !== cwd) return;
    setDraft((current) => (current ? { ...current, [key]: value } : current));
    setSaveError(null);
    setSaved(false);
  };

  const dirty = draft && baseline ? changedKeys(draft, baseline) : [];
  useEffect(() => { onDirtyChange?.(dirty.length > 0); }, [dirty.length, onDirtyChange]);
  useEffect(() => { onSavingChange?.(saving || reloading); }, [saving, reloading, onSavingChange]);

  const changeScope = (next: Scope) => {
    if (savingRef.current || reloading || next === scope) return;
    if (dirty.length > 0 && !window.confirm(t("automode.discardConfirm"))) return;
    setScope(next); setSaved(false); setSaveError(null);
  };

  const save = async () => {
    if (savingRef.current || !state || loadedCwd !== cwd || scope === "project" && (!cwd || !state.trusted) || !draft || !baseline || dirty.length === 0) return;
    const errors = numberErrors(draft, t);
    if (errors.length > 0) {
      setAdvancedOpen(true);
      setSaveError(errors.join("；"));
      return;
    }
    const requestGeneration = generation.current;
    const current = () => requestGeneration === generation.current && contextRef.current === cwd;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const response = await fetch("/api/automode", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, cwd, patch: buildPatch(draft, baseline) }),
      });
      const body = await response.json() as {
        error?: string;
        global?: AutomodeResponse["global"];
        project?: AutomodeResponse["project"];
        effective?: EffectiveValues;
        globalEffective?: EffectiveValues;
        diagnostics?: string[];
      };
      if (!response.ok || body.error) throw new Error(body.error ?? `HTTP ${response.status}`);
      if (!current()) return;
      const next = state
        ? {
            ...state,
            global: body.global ?? state.global,
            project: body.project ?? state.project,
            effective: body.effective ?? state.effective,
            globalEffective: body.globalEffective ?? state.globalEffective,
            diagnostics: body.diagnostics ?? state.diagnostics,
          }
        : null;
      if (next) setState(next);
      setSaved(true);
    } catch (error) {
      if (current()) setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      if (current()) { savingRef.current = false; setSaving(false); }
    }
  };

  const reloadSession = async () => {
    if (!sessionId || reloading || savingRef.current || !plugin?.installed || !plugin.enabled || plugin.error) return;
    const requestGeneration = runtimeContext.current.generation;
    const current = () => requestGeneration === runtimeContext.current.generation;
    setReloading(true);
    try {
      await sendAgentCommand(sessionId, { type: "reload" });
      if (!current()) return;
      await readRuntime();
      if (!current()) return;
      const response = await fetch(`/api/automode?cwd=${encodeURIComponent(cwd ?? "")}`);
      const body = await response.json() as AutomodeResponse & { error?: string };
      if (!current()) return;
      if (!response.ok || body.error) throw new Error(body.error ?? `HTTP ${response.status}`);
      setPlugin(body.plugin);
      onReloaded();
    } catch (error) {
      if (current()) setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      if (current()) setReloading(false);
    }
  };

  const runTest = async (row: ModelRow) => {
    const model = row.spec.trim();
    if (!model || !plugin?.installed || !plugin.enabled || plugin.error || pluginStatus.kind === "error") return;
    setTesting(row);
    setResults((current) => {
      const next = { ...current };
      delete next[row.id];
      return next;
    });
    const record = (result: { ok: boolean; text: string }) => {
      // A request belongs to one row revision, not its current list position.
      if (!rowsRef.current.some((item) => item.id === row.id && item.revision === row.revision)) return;
      setResults((current) => ({ ...current, [row.id]: { ...result, revision: row.revision } }));
    };
    try {
      const response = await fetch("/api/automode/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, modelIdentityVersion: row.identityConfirmed ? 1 : undefined, timeoutMs: Number(draft?.classifierTimeoutMs) || undefined }),
      });
      const body = await response.json() as { ok?: boolean; latencyMs?: number; text?: string; error?: string };
      record(response.ok && body.ok
        ? { ok: true, text: t("automode.testOk", { ms: body.latencyMs ?? 0, text: body.text ?? "" }) }
        : { ok: false, text: t("automode.testFailed", { error: body.error ?? `HTTP ${response.status}` }) });
    } catch (error) {
      record({ ok: false, text: t("automode.testFailed", { error: error instanceof Error ? error.message : String(error) }) });
    } finally {
      setTesting((current) => current === row ? null : current);
    }
  };

  const updateRows = (rows: ModelRow[]) => {
    if (savingRef.current || loadedCwd !== cwd) return;
    rowsRef.current = rows;
    setModelRows(rows);
    setDraft((current) => current ? withModelList(current, rows.map((row) => row.spec)) : current);
    setSaveError(null);
    setSaved(false);
  };

  const setModel = (id: number, spec: string) => {
    updateRows(rowsRef.current.map((row) => row.id === id ? { ...row, spec, revision: row.revision + 1, identityConfirmed: true } : row));
  };

  const moveModel = (index: number, delta: number) => {
    const next = [...rowsRef.current];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    updateRows(next);
  };

  const effective = loadedCwd === cwd ? state?.effective : undefined;
  const pluginStatus = automodePluginStatus(plugin, runtime, runtimeError, sessionId);
  const runtimeUnavailable = !plugin?.installed || !plugin.enabled || Boolean(plugin.error) || pluginStatus.kind === "error";
  const pluginMessage = pluginStatus.kind === "error"
    ? t("automode.pluginLoadFailed", { error: pluginStatus.error })
    : pluginStatus.kind === "missing" ? t("automode.pluginAbsent")
    : pluginStatus.kind === "disabled" ? t("automode.pluginDisabled")
    : pluginStatus.kind === "loaded" ? t("automode.pluginLoaded")
    : pluginStatus.kind === "dormant" ? t("automode.pluginDormant")
    : pluginStatus.kind === "pending" ? t("automode.pluginInstalled")
    : t("i18n.loading");
  const placeholder = (value: string | number | null) => value === null || value === "" ? t("automode.inherited") : String(value);

  return (
    <div className="settings-general automode-settings">
      <div className="automode-content">
        <fieldset className="automode-form automode-editor" disabled={saving || reloading || loadedCwd !== cwd}>
          <header className="automode-header">
            <div className="automode-heading">
              <span className="automode-shield" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Z" /><path d="m8.5 12 2.5 2.5 4.5-5" /></svg>
              </span>
              <div>
                <h2 className="settings-general-title">{t("common.autoMode")}</h2>
                <p className="settings-general-description">{t("automode.description")}</p>
                {state && <p role="status" className="settings-general-description">{pluginMessage}</p>}
              </div>
            </div>
            {state && (
              <div className="automode-header-controls">
                <label className="automode-scope">
                  <span>{t("automode.scope")}</span>
                  <select
                    value={scope}
                    onChange={(event) => changeScope(event.target.value as Scope)}
                    className="automode-input"
                  >
                    <option value="global">{t("automode.scopeGlobal")}</option>
                    <option value="project" disabled={!cwd || !state.trusted}>
                      {t("automode.scopeProject")}
                    </option>
                  </select>
                </label>
                {draft && <ConfigSwitch checked={draft.enabled} label={t("automode.enabled")} onChange={(next) => update("enabled", next)} />}
              </div>
            )}
          </header>

          {loadError && <p role="alert" className="settings-general-error">{t("automode.loadFailed", { error: userMessage(loadError) })}</p>}
          {!state && !loadError && <p className="settings-general-description">{t("i18n.loading")}</p>}

          {state && effective && draft && baseline && (
            <>
              {cwd && !state.trusted && <p className="settings-general-description">{t("automode.untrusted")}</p>}
              {state.diagnostics.length > 0 && (
                <ul className="settings-general-error">
                  {state.diagnostics.map((line) => <li key={line}>{userMessage(line, "message.warning")}</li>)}
                </ul>
              )}

              <section className="automode-model-card">
                <div className="automode-model-header">
                  <div>
                    <h3 className="settings-general-heading">{t("automode.models")}</h3>
                    <p className="settings-general-description">{t("automode.modelOrderHint")}</p>
                  </div>
                  <ConfigButton variant="secondary" size="small" onClick={() => updateRows([...rowsRef.current, { id: ++nextRowId.current, spec: "", revision: 0 }])}>
                    <span aria-hidden="true">＋</span>{t("automode.addModel")}
                  </ConfigButton>
                </div>
                <div className="automode-models">
                  {modelRows.map((row, index) => (
                    <div key={row.id} className="automode-model" data-model-row={row.id}>
                      <div className="automode-model-row">
                        <span className="automode-order">{index + 1}</span>
                        <ModelSpecField
                          label={t("automode.modelRow", { index: index + 1 })}
                          value={row.spec}
                          options={modelOptions}
                          loading={modelsLoading || saving || reloading}
                          emptyLabel={t("automode.selectModel")}
                          onChange={(spec) => setModel(row.id, spec)}
                        />
                        <div className="automode-row-actions">
                          <ConfigButton className="automode-icon-button" variant="ghost" size="small" title={t("automode.moveUp")} aria-label={t("automode.moveUp")} disabled={index === 0} onClick={() => moveModel(index, -1)}>↑</ConfigButton>
                          <ConfigButton className="automode-icon-button" variant="ghost" size="small" title={t("automode.moveDown")} aria-label={t("automode.moveDown")} disabled={index === modelRows.length - 1} onClick={() => moveModel(index, 1)}>↓</ConfigButton>
                          <ConfigButton variant="secondary" size="small" disabled={runtimeUnavailable || !row.spec.trim() || testing !== null} onClick={() => void runTest(row)}>
                            {testing?.id === row.id && testing.revision === row.revision ? t("automode.testing") : t("automode.test")}
                          </ConfigButton>
                          <ConfigButton variant="ghost" size="small" className="automode-icon-button" title={t("automode.remove")} aria-label={t("automode.remove")} onClick={() => updateRows(rowsRef.current.filter((item) => item.id !== row.id))}>✕</ConfigButton>
                        </div>
                      </div>
                      <div className="automode-model-result">
                        <ResultLine result={results[row.id]?.revision === row.revision ? results[row.id] : undefined} />
                      </div>
                    </div>
                  ))}
                  {modelRows.length === 0 && <p className="settings-general-description">{t("automode.emptyModels")}</p>}
                </div>
                <details className="automode-help">
                  <summary>{t("automode.modelRules")}</summary>
                  <p className="settings-general-description">{t("automode.modelRulesHint")}</p>
                </details>
              </section>

              <details className="automode-advanced" open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
                <summary>{t("automode.advanced")}</summary>
                <section className="settings-general-section">
                  <h3 className="settings-general-heading">{t("automode.budget")}</h3>
                  <div className="automode-budget-grid">
                    <label className="automode-field">
                      <span className="automode-label">{t("automode.reasoning")}</span>
                      <select
                        value={draft.classifierReasoningLevel}
                        onChange={(event) => update("classifierReasoningLevel", event.target.value)}
                        className="automode-input"
                      >
                        <option value="">{t("automode.reasoningServer")}</option>
                        {REASONING_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
                      </select>
                    </label>

                    <NumberField
                      label={t("automode.timeout")}
                      hint={t("automode.timeoutHint", { value: String(state.defaults.classifierTimeoutMs) })}
                      value={draft.classifierTimeoutMs}
                      inheritedValue={placeholder(effective.classifierTimeoutMs)}
                      onChange={(value) => update("classifierTimeoutMs", value)}
                    />
                    <NumberField
                      label={t("automode.maxTokens")}
                      hint={t("automode.maxTokensHint", { value: String(state.defaults.fastClassifierMaxTokens) })}
                      value={draft.fastClassifierMaxTokens}
                      inheritedValue={placeholder(effective.fastClassifierMaxTokens)}
                      onChange={(value) => update("fastClassifierMaxTokens", value)}
                    />
                    <NumberField
                      label={t("automode.transcriptUser")}
                      hint={t("automode.transcriptHint", { value: String(state.defaults.maxUserTranscriptTokens) })}
                      value={draft.maxUserTranscriptTokens}
                      inheritedValue={placeholder(effective.maxUserTranscriptTokens)}
                      onChange={(value) => update("maxUserTranscriptTokens", value)}
                    />
                    <NumberField
                      label={t("automode.transcriptTool")}
                      hint={t("automode.transcriptHint", { value: String(state.defaults.maxToolTranscriptTokens) })}
                      value={draft.maxToolTranscriptTokens}
                      inheritedValue={placeholder(effective.maxToolTranscriptTokens)}
                      onChange={(value) => update("maxToolTranscriptTokens", value)}
                    />
                  </div>
                </section>

                <section className="settings-general-section">
                  <h3 className="settings-general-heading">{t("automode.behavior")}</h3>
                  <div className="settings-chat-options">
                    <div className="settings-chat-option settings-chat-switch-option">
                      <span>{t("automode.classifyReadOnly")}</span>
                      <ConfigSwitch
                        checked={draft.classifyReadOnlyTools}
                        label={t("automode.classifyReadOnly")}
                        onChange={(next) => update("classifyReadOnlyTools", next)}
                      />
                    </div>
                    <div className="settings-chat-option settings-chat-switch-option">
                      <span>{t("automode.allowInside")}</span>
                      <ConfigSwitch
                        checked={draft.allowInsideWorkingDirectory}
                        label={t("automode.allowInside")}
                        onChange={(next) => update("allowInsideWorkingDirectory", next)}
                      />
                    </div>
                    <div className="settings-chat-option settings-chat-switch-option">
                      <span>{t("automode.logEnabled")}</span>
                      <ConfigSwitch
                        checked={draft.logEnabled}
                        label={t("automode.logEnabled")}
                        onChange={(next) => update("logEnabled", next)}
                      />
                    </div>
                    <div className="settings-chat-option settings-chat-switch-option">
                      <span>{t("automode.logIo")}</span>
                      <ConfigSwitch
                        checked={draft.logClassifierIo}
                        disabled={!draft.logEnabled}
                        label={t("automode.logIo")}
                        onChange={(next) => update("logClassifierIo", next)}
                      />
                    </div>
                  </div>
                  <p className="settings-general-description">{t("automode.behaviorHint")}</p>
                  <div className="automode-field automode-paths">
                    <span className="automode-label">{t("automode.deniedPaths")}</span>
                    <textarea
                      aria-label={t("automode.deniedPaths")}
                      value={draft.deniedPaths}
                      onChange={(event) => update("deniedPaths", event.target.value)}
                      rows={4}
                      className="automode-input automode-textarea"
                    />
                    <p className="settings-general-description">{t("automode.deniedPathsHint")}</p>
                  </div>
                </section>

              </details>
            </>
          )}
        </fieldset>
      </div>

      {state && effective && draft && baseline && (
        <footer className="automode-footer">
          <div className="automode-footer-inner">
            <div className="automode-footer-status" role="status">{dirty.length > 0 ? t("automode.unsaved", { count: dirty.length }) : saved ? t("automode.saved") : t("settingsUi.saveHint")}</div>
            <div className="automode-footer-actions">
              <ConfigButton variant="primary" disabled={dirty.length === 0 || saving} onClick={() => void save()}>
                {saving ? t("automode.saving") : t("i18n.save")}
              </ConfigButton>
              <ConfigButton
                variant="secondary"
                disabled={dirty.length === 0 || saving}
                onClick={() => { if (baseline) { setDraft(baseline); resetRows(baseline); } setSaveError(null); setSaved(false); }}
              >
                {t("automode.discard")}
              </ConfigButton>
              <ConfigButton
                variant="secondary"
                disabled={!plugin?.installed || !plugin.enabled || Boolean(plugin.error) || !sessionId || reloading || saving}
                title={sessionId ? t("i18n.reloadSession") : t("automode.noSession")}
                onClick={() => void reloadSession()}
              >
                {reloading ? t("i18n.reloading") : t("i18n.reloadSession")}
              </ConfigButton>
            </div>
            {saveError && <p role="alert" className="settings-general-error" style={{ whiteSpace: "pre-wrap" }}>{userMessage(saveError)}</p>}
          </div>
        </footer>
      )}
    </div>
  );
}

/**
 * One model field: a picker over everything the classifier can resolve, with a
 * plain text input as the fallback for the case where neither model source
 * answered. A spec that is no longer offered (a model deleted from
 * `models.json`) still shows as the current value — otherwise an untouched
 * setting would read as "nothing chosen".
 */
function ModelSpecField({ label, value, options, loading, emptyLabel, onChange }: {
  label: string;
  value: string;
  options: ModelOption[];
  loading: boolean;
  emptyLabel: string;
  onChange: (spec: string) => void;
}) {
  const { t } = useI18n();
  const current = value.trim();
  const selectedLabel = !loading && current && !options.some(
    (option) => modelSpecOf(option.provider, option.modelId) === current.replace(/^desktop-v1:/, ""),
  )
    ? t("automode.modelUnavailable", { model: formatModelSpecLabel(current) })
    : undefined;

  if (!loading && options.length === 0) {
    return (
      <input
        aria-label={label}
        value={value}
        placeholder={emptyLabel}
        onChange={(event) => onChange(event.target.value)}
        className="automode-input"
      />
    );
  }

  return (
    <ModelSelector
      options={options}
      value={splitModelSpec(value)}
      onChange={(provider, modelId) => onChange(modelSpecOf(provider, modelId))}
      onClear={() => onChange("")}
      emptyLabel={loading ? t("i18n.loading") : emptyLabel}
      selectedLabel={selectedLabel}
      disabled={loading}
      ariaLabel={label}
      titleText={t("automode.pickModel")}
      variant="field"
      placement="auto"
    />
  );
}

/** A failed lookup is not an error here: the picker falls back to a text field. */
async function getJson(url: string): Promise<unknown> {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

function ResultLine({ result }: { result?: { ok: boolean; text: string } }) {
  if (!result) return null;
  return (
    <p role="status" className={`automode-result${result.ok ? "" : " is-error"}`}>
      {result.text}
    </p>
  );
}

function NumberField({ label, hint, value, inheritedValue, onChange }: {
  label: string;
  hint: string;
  value: string;
  inheritedValue: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="automode-field">
      <span className="automode-label">
        {label}
      </span>
      <input
        type="number"
        aria-label={label}
        value={value}
        placeholder={inheritedValue}
        onChange={(event) => onChange(event.target.value)}
        className="automode-input"
      />
      <span className="automode-hint">{hint}</span>
    </label>
  );
}

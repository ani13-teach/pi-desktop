import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createRequire } from "node:module";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const dispatcher = `
export let slots = [], pending = [], cursor = 0;
export function begin() { cursor = 0; }
export function reset() { unmount(); slots = []; pending = []; cursor = 0; }
export function unmount() { for (const slot of slots) slot?.cleanup?.(); }
export function flush() { const work = pending; pending = []; for (const fn of work) fn(); }
export function useState(init) {
  const i = cursor++;
  if (!slots[i]) { const value = typeof init === 'function' ? init() : init; slots[i] = { value }; }
  return [slots[i].value, (next) => { slots[i].value = typeof next === 'function' ? next(slots[i].value) : next; }];
}
export function useRef(current) { const i = cursor++; return slots[i] ??= { current }; }
export const useCallback = fn => fn;
export const useMemo = fn => fn();
export function useEffect(fn, deps) {
  const i = cursor++, previous = slots[i];
  if (!previous || !deps || deps.some((d, n) => d !== previous.deps[n])) {
    const slot = slots[i] = { deps, cleanup: previous?.cleanup };
    pending.push(() => { slot.cleanup?.(); slot.cleanup = fn(); });
  }
}
export const useLayoutEffect = useEffect;
export const useId = () => 'fixture-panel';
export const createContext = () => ({ Provider: 'provider' });
export const useContext = () => null;
export function useSyncExternalStore(subscribe, snapshot) {
  const i = cursor++;
  if (!slots[i]) slots[i] = { cleanup: subscribe(() => {}) };
  return snapshot();
}
`;

async function compile(contents, components = false) {
  const built = await build({
    stdin: { contents, loader: "tsx", resolveDir: root }, absWorkingDir: root,
    alias: { "@": root }, bundle: true, platform: "node", format: "cjs", write: false,
    jsx: "automatic", external: ["react/jsx-runtime"], logLevel: "silent",
    plugins: [{ name: "synthetic-react", setup(builder) {
      builder.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: dispatcher }));
      if (components) {
        builder.onResolve({ filter: /hooks\/useI18n$/ }, () => ({ path: "i18n", namespace: "stub" }));
        builder.onResolve({ filter: /^\.\/(ModelsConfig|SkillsConfig|AgentsConfig|PluginsConfig|AutomodeConfig|GeneralSettings|McpConfig|SettingsUi)$/ }, ({ path }) => ({ path: path.slice(2), namespace: "stub" }));
        builder.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({ contents: path === "i18n"
          ? 'export const useI18n = () => ({ t: key => key, userMessage: (_cause, fallback) => fallback, locale: "en" });'
          : path === "SettingsUi" ? 'export function ConfigButton() {}'
          : `export function ${path}() {}` }));
      }
    } }],
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", built.outputFiles[0].text)(require, module, module.exports);
  return module.exports;
}

function browser(t, initial = {}) {
  const originals = Object.fromEntries(["window", "document", "localStorage", "fetch", "requestAnimationFrame", "cancelAnimationFrame", "HTMLElement"].map(key => [key, globalThis[key]]));
  const values = new Map(Object.entries(initial));
  const writes = [];
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { writes.push([key, value]); values.set(key, String(value)); },
    removeItem: key => { writes.push([key, null]); values.delete(key); },
  };
  const win = new EventTarget();
  win.localStorage = storage;
  win.navigator = { languages: ["en"], language: "en" };
  win.matchMedia = () => ({ matches: false, addEventListener() {} });
  const styles = new Map();
  const doc = new EventTarget();
  doc.documentElement = { dataset: {}, classList: { toggle: (key, value) => styles.set(key, value) }, style: { setProperty: (key, value) => styles.set(key, value) } };
  doc.body = { style: { cursor: "", userSelect: "", overflow: "" } };
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.localStorage = storage;
  globalThis.fetch = () => { throw new Error("Unexpected network request"); };
  t.after(() => { for (const [key, value] of Object.entries(originals)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; } });
  return { win, doc, values, writes, styles, restore: () => win.dispatchEvent(new Event("pi-backup-restored")) };
}

function render(debug, component, props) {
  debug.begin();
  let tree = component(props);
  while (typeof tree?.type === "function") tree = tree.type(tree.props);
  return tree;
}
const turn = () => new Promise(done => setImmediate(done));
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== "object") return [];
  return [tree, ...nodes(tree.props?.children)];
}
function find(tree, predicate) {
  const found = nodes(tree).find(predicate);
  assert.ok(found, "Expected fixture element");
  return found;
}

const hookEntry = `
export * as debug from 'react';
export { useTheme } from './hooks/useTheme';
export { I18nProvider } from './hooks/useI18n';
export { useChatAppearance } from './hooks/useChatAppearance';
export { useAudio } from './hooks/useAudio';
export { useModelFavorites } from './hooks/useModelFavorites';
export { useResizablePanel } from './hooks/useResizablePanel';
export * as thinking from './lib/thinking-expansion-preference';
`;

test("restore rereads committed storage for all mounted preferences, not event payloads, without writes or model calls", async t => {
  const f = browser(t, { "pi-theme": "dark", "pi-chat-content-width": "1000", "pi-sound-enabled": "true" });
  const h = await compile(hookEntry);
  const widthRef = { current: 280 };
  const options = { ariaLabel: "fixture", cssVariable: "--sidebar-width", defaultWidth: 280, getMaxWidth: () => 800, growthDirection: "right", maxWidth: 800, minWidth: 200, storageKey: "pi-sidebar-width", widthRef };
  function All() {
    return { theme: h.useTheme(), appearance: h.useChatAppearance(), audio: h.useAudio(), favorites: h.useModelFavorites(), panel: h.useResizablePanel(options), i18n: h.I18nProvider({ children: null }) };
  }
  let view = render(h.debug, All);
  h.debug.flush();
  assert.equal(view.theme.theme, "dark");
  assert.equal(h.thinking.isThinkingExpandedByDefault(), false);
  let thinkingExpanded;
  f.win.addEventListener(h.thinking.THINKING_EXPANDED_EVENT, () => { thinkingExpanded = h.thinking.isThinkingExpandedByDefault(); });
  Object.entries({ "pi-theme": "rose", "pi-locale": "zh-TW", "pi-chat-content-width": "1300", "pi-chat-content-font-size": "19", "pi-sound-enabled": "false", "pi-model-favorites": JSON.stringify([{ provider: "synthetic", modelId: "restored" }]), "pi-sidebar-width": "460", "pi-thinking-expanded": "true" }).forEach(([key, value]) => f.values.set(key, value));
  assert.equal(view.audio.soundEnabledRef.current, true, "storage writes alone must not update cached state");
  assert.equal(f.doc.documentElement.dataset.theme, "dark");
  f.win.dispatchEvent(new CustomEvent("pi-backup-restored", { detail: { "pi-theme": "pine", "pi-sidebar-width": "222" } }));
  view = render(h.debug, All);
  assert.equal(view.theme.theme, "rose");
  assert.equal(view.appearance.width, 1300);
  assert.equal(view.appearance.fontSize, 19);
  assert.equal(view.audio.soundEnabled, false);
  assert.equal(view.audio.soundEnabledRef.current, false);
  assert.deepEqual(view.favorites.favorites, [{ provider: "synthetic", modelId: "restored" }]);
  assert.equal(view.panel.width, 460);
  assert.equal(widthRef.current, 460);
  assert.equal(view.i18n.props.value.locale, "zh-TW");
  assert.equal(f.doc.documentElement.lang, "zh-TW");
  assert.equal(f.doc.documentElement.dataset.theme, "rose");
  assert.equal(f.styles.get("--chat-content-max-width"), "1300px");
  assert.equal(f.styles.get("--chat-content-font-size"), "19px");
  assert.equal(thinkingExpanded, true);
  assert.deepEqual(f.writes, []);
  h.debug.unmount();
});

test("removed/invalid preferences use defaults without normalizing persisted restored values", async t => {
  const f = browser(t, { "pi-theme": "dark", "pi-chat-content-font-size": "20", "pi-sidebar-width": "450", "pi-sound-enabled": "false" });
  const h = await compile(hookEntry);
  const widthRef = { current: 280 };
  const options = { ariaLabel: "fixture", cssVariable: "--right-panel-width", defaultWidth: 280, getDefaultWidth: () => 330, getMaxWidth: () => 800, growthDirection: "left", maxWidth: 800, minWidth: 200, storageKey: "pi-sidebar-width", widthRef };
  function All() { return { theme: h.useTheme(), appearance: h.useChatAppearance(), audio: h.useAudio(), favorites: h.useModelFavorites(), panel: h.useResizablePanel(options) }; }
  render(h.debug, All); h.debug.flush();
  f.values.clear();
  f.values.set("pi-sidebar-width", "9000");
  f.values.set("pi-model-favorites", "invalid-json");
  f.restore();
  let view = render(h.debug, All);
  assert.equal(view.theme.preference, "auto");
  assert.equal(view.appearance.width, 820);
  assert.equal(view.appearance.fontSize, 14);
  assert.equal(view.audio.soundEnabled, true);
  assert.deepEqual(view.favorites.favorites, []);
  assert.equal(view.panel.width, 800);
  assert.equal(f.values.get("pi-sidebar-width"), "9000");
  f.values.delete("pi-sidebar-width");
  f.restore();
  view = render(h.debug, All);
  assert.equal(view.panel.width, 330);
  assert.deepEqual(f.writes, []);
  h.debug.unmount();
});

const componentEntry = `export * as debug from 'react'; export { BackupSettings } from './components/BackupSettings'; export { SettingsPanel } from './components/SettingsPanel';`;
const result = { restored: 3, skipped: 0, deferred: 0, warnings: [], committed: true, runtimeVerified: true, rollbackId: "synthetic-checkpoint" };

async function backupFixture(t) {
  const f = browser(t);
  const h = await compile(componentEntry, true);
  const requests = [], cancels = [];
  let onProgress, resolveRestore, rejectRestore, resolveRollback, rejectRollback;
  f.win.piDesktop = {
    backupListCheckpoints: async () => ({ checkpoints: [] }),
    onBackupProgress: callback => { onProgress = callback; return () => {}; },
    backupCancel: async request => { cancels.push(request); },
    backupInspect: async () => ({ token: "synthetic-token", name: "synthetic.pibak" }),
    backupRestore: request => { requests.push(request); return new Promise((resolve, reject) => { resolveRestore = resolve; rejectRestore = reject; }); },
    backupRollback: request => { requests.push(request); return new Promise((resolve, reject) => { resolveRollback = resolve; rejectRollback = reject; }); },
  };
  let tree;
  const draw = () => tree = render(h.debug, h.BackupSettings);
  draw(); h.debug.flush(); await turn();
  find(draw(), n => n.props?.children === "backup.chooseFile").props.onClick(); await turn();
  // Provide an authenticated synthetic preview through the actual state setter slot.
  const inspectionSlot = h.debug.slots.find(slot => slot?.value?.token === "synthetic-token");
  assert.ok(inspectionSlot);
  inspectionSlot.value = { ...inspectionSlot.value, preview: { fingerprint: "synthetic-plan", summary: { complete: true, createdAt: "2026-01-01", total: 3, kinds: {} } } };
  draw();
  return { ...f, h, requests, cancels, draw,
    restore: () => find(draw(), n => n.props?.children === "backup.restore").props.onClick(),
    progress: phase => onProgress({ operationId: requests.at(-1).operationId, phase, completed: 1, total: 1 }),
    resolveRestore: value => resolveRestore(value), rejectRestore: error => rejectRestore(error), resolveRollback: value => resolveRollback(value), rejectRollback: error => rejectRollback(error),
  };
}

test("only successful restore/rollback API returns dispatch; done progress cannot discard results or cancellation ownership", async t => {
  const f = await backupFixture(t);
  let events = 0;
  f.win.addEventListener("pi-backup-restored", () => events++);
  f.restore();
  f.progress("commit"); f.progress("done");
  assert.equal(events, 0);
  assert.equal(nodes(f.draw()).some(n => n.props?.className === "backup-feedback backup-result"), false);
  f.resolveRestore(result); await turn();
  assert.equal(events, 1);
  let tree = f.draw();
  assert.ok(find(tree, n => n.props?.className === "backup-feedback backup-result"));
  find(tree, n => n.props?.children === "backup.undoRestore").props.onClick();
  f.progress("done");
  assert.equal(events, 1);
  f.resolveRollback(result); await turn();
  tree = f.draw();
  assert.equal(events, 2);
  assert.ok(find(tree, n => n.props?.children === "backup.runtimeVerified"));
  assert.ok(find(tree, n => n.props?.children === "backup.undoRestore"));
  assert.equal(f.cancels.some(item => item.operationId), false);
  assert.deepEqual(f.writes, []);
  f.h.debug.unmount();
});

test("failed, invalid, and uncommitted API replies never dispatch a restore event", async t => {
  for (const failure of [new Error("synthetic failure"), { ...result, committed: false }, { ...result, restored: -1 }]) {
    const f = await backupFixture(t);
    let events = 0;
    f.win.addEventListener("pi-backup-restored", () => events++);
    f.restore(); f.progress("done");
    if (failure instanceof Error) f.rejectRestore(failure); else f.resolveRestore(failure);
    await turn();
    assert.equal(events, 0);
    assert.ok(find(f.draw(), n => n.props?.role === "alert"));
    f.h.debug.unmount();
  }
});

test("rollback API failure does not broadcast a second restore event", async t => {
  const f = await backupFixture(t);
  let events = 0;
  f.win.addEventListener("pi-backup-restored", () => events++);
  f.restore(); f.resolveRestore(result); await turn();
  find(f.draw(), n => n.props?.children === "backup.undoRestore").props.onClick();
  f.progress("done"); f.rejectRollback(new Error("synthetic rollback failure")); await turn();
  assert.equal(events, 1);
  assert.ok(find(f.draw(), n => n.props?.role === "alert"));
  f.h.debug.unmount();
});

test("settings recovery preserves the backup host identity and removes hidden old drafts and dirty guards", async t => {
  const f = browser(t);
  const h = await compile(componentEntry, true);
  const props = { cwd: "/synthetic-project", sessionId: "synthetic-session", initialSection: "general", onClose() {}, onSessionReloaded() {}, quoteSelectionEnabled: false, onQuoteSelectionChange() {} };
  let tree = render(h.debug, h.SettingsPanel, props);
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  f.doc.activeElement = null;
  h.debug.flush();
  const general = find(tree, n => n.type?.name === "GeneralSettings");
  general.props.onDirtyChange(true);
  find(tree, n => n.props?.role === "tab" && n.props?.["aria-controls"]?.includes("automode-panel")).props.onClick();
  tree = render(h.debug, h.SettingsPanel, props);
  find(tree, n => n.type?.name === "AutomodeConfig").props.onDirtyChange(true);
  find(tree, n => n.props?.role === "tab" && n.props?.["aria-controls"]?.includes("backup-panel")).props.onClick();
  tree = render(h.debug, h.SettingsPanel, props);
  const backupHost = find(tree, n => n.props?.role === "tabpanel" && n.props?.id.endsWith("backup-panel"));
  assert.equal(nodes(tree).filter(n => n.props?.role === "tabpanel").length, 3);
  f.restore();
  tree = render(h.debug, h.SettingsPanel, props);
  const restoredHost = find(tree, n => n.props?.role === "tabpanel");
  assert.equal(nodes(tree).filter(n => n.props?.role === "tabpanel").length, 1);
  assert.equal(restoredHost.key, backupHost.key);
  assert.equal(restoredHost.type, backupHost.type);
  assert.equal(restoredHost.props.children.type, backupHost.props.children.type);
  assert.equal(restoredHost.props.hidden, false);
  assert.deepEqual(h.debug.slots.slice(1, 5).map(slot => slot.value), [false, false, false, false]);
  find(tree, n => n.props?.role === "tab" && n.props?.["aria-controls"]?.includes("general-panel")).props.onClick();
  tree = render(h.debug, h.SettingsPanel, props);
  assert.ok(find(tree, n => n.type?.name === "GeneralSettings"));
  // No restore handler should persist a stale draft or rewrite navigation storage.
  assert.equal(f.writes.filter(([key]) => key !== "pi-desktop:settings-navigation").length, 0);
  // DOM focus restoration is not part of this synthetic renderer.
  f.doc.activeElement = null;
  globalThis.HTMLElement = class {};
  h.debug.unmount();
});

test("AppShell event refreshes existing directory/model/chat keys and rereads quote selection without closing settings", async () => {
  const shell = await readFile(new URL("../components/AppShell.tsx", import.meta.url), "utf8");
  const refresh = shell.slice(shell.indexOf("const refreshRestoredState ="), shell.indexOf("const [projectTrust,"));
  for (const setter of ["setRefreshKey", "setExplorerRefreshKey", "setSessionKey", "setModelsRefreshKey"]) assert.match(refresh, new RegExp(`${setter}\\(\\(key\\) => key \\+ 1\\)`));
  assert.match(refresh, /addEventListener\(BACKUP_RESTORED_EVENT, refreshRestoredState\)/);
  assert.doesNotMatch(refresh, /setSettingsSection|localStorage\.setItem|fetch\(/);
  const quote = shell.slice(shell.indexOf("const syncQuoteSelection ="), shell.indexOf("const handleQuoteSelectionChange ="));
  assert.match(quote, /getItem\("pi-quote-selection-enabled"\)/);
  assert.match(quote, /addEventListener\(BACKUP_RESTORED_EVENT, syncQuoteSelection\)/);
  assert.doesNotMatch(quote, /setItem|fetch\(/);
});

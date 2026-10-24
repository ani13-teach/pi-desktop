import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";

// Execute the real hook with stable hook slots and deferred fake HTTP responses.
// Effects are mounted selectively; these are callback tests, not browser coverage.
const root = fileURLToPath(new URL("../", import.meta.url));
const dispatcher = `
let slots = [], cursor = 0;
export let effects = [];
export function reset() { slots = []; begin(); }
export function begin() { cursor = 0; effects = []; }
export function useState(initial) {
  const index = cursor++;
  if (!slots[index]) {
    const slot = { value: typeof initial === 'function' ? initial() : initial };
    slot.set = next => { slot.value = typeof next === 'function' ? next(slot.value) : next; };
    slots[index] = slot;
  }
  return [slots[index].value, slots[index].set];
}
export function useRef(current) { return slots[cursor++] ??= { current }; }
export function useReducer(reducer, initial) {
  const [value, set] = useState(initial);
  return [value, action => set(prev => reducer(prev, action))];
}
export function useMemo(fn, deps) {
  const index = cursor++;
  const prev = slots[index];
  if (!prev || !deps || deps.some((v, i) => !Object.is(v, prev.deps[i]))) {
    slots[index] = { value: fn(), deps };
  }
  return slots[index].value;
}
export const useCallback = (fn, deps) => useMemo(() => fn, deps);
export function useEffect(fn) { cursor++; effects.push(fn); }
export function useLayoutEffect() { cursor++; }
export const useSyncExternalStore = (_subscribe, snapshot) => snapshot();
`;
const built = await build({
  stdin: {
    contents: 'export { useAgentSession } from "./hooks/useAgentSession.ts"; export * as debug from "react";',
    resolveDir: root, loader: "ts",
  },
  alias: { "@": root }, bundle: true, write: false, platform: "node", format: "esm", target: "node24",
  plugins: [{ name: "history-hook-dispatcher", setup(builder) {
    builder.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: dispatcher, loader: "js" }));
  } }],
});
const { useAgentSession, debug } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

function context(id = "tail", hasMore = true) {
  return {
    messages: id ? [{ role: "user", content: id, timestamp: 1 }] : [],
    entryIds: id ? [id] : [], oldestEntryId: id, hasMore, thinkingLevel: "off", model: null,
  };
}
function sessionData(id = "tail", leafId = "leaf-a") {
  return { sessionId: "session-a", filePath: "fixture.jsonl", tree: [], leafId, context: context(id) };
}
function fixture(t, extraOptions = {}) {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const originalEventSource = globalThis.EventSource;
  const sources = [];
  globalThis.EventSource = class {
    readyState = 1;
    constructor() {
      sources.push(this);
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ type: "connected" }) }));
    }
    close() { this.readyState = 2; }
  };
  const requests = [];
  const errors = [];
  const cleanups = [];
  console.error = (...args) => errors.push(args);
  globalThis.fetch = (url, init) => new Promise((resolve, reject) => {
    requests.push({
      url: String(url), init, reject,
      respond: value => resolve(Response.json(value)),
      respondWith: resolve,
      status: status => resolve(new Response(null, { status })),
    });
  });
  debug.reset();
  let leafChange;
  let options = {
    session: { id: "session-a", name: "Fixture" }, newSessionCwd: null, newSessionDraftKey: null,
    onBranchDataChange: (_tree, _leaf, change) => { leafChange = change; },
    ...extraOptions,
  };
  const f = {
    requests, errors, sources,
    render(next = {}) {
      options = { ...options, ...next };
      debug.begin();
      f.hook = useAgentSession(options);
      return f.hook;
    },
    effect(marker) {
      const effect = debug.effects.find(fn => fn.toString().includes(marker));
      assert.ok(effect, `Missing effect: ${marker}`);
      return effect;
    },
    mount() {
      const cleanup = f.effect("sessionHookMountedRef.current = true")();
      cleanups.push(cleanup);
      return cleanup;
    },
    branch() {
      f.effect("onBranchDataChange(data")();
      assert.equal(typeof leafChange, "function");
      return leafChange;
    },
    async seed(id = "tail", leaf = "leaf-a") {
      f.hook.setData(sessionData(id, leaf));
      const pending = f.hook.loadContext("session-a", leaf);
      requests.at(-1).respond({ context: context(id) });
      await pending;
      f.render();
    },
    refreshSession() {
      f.hook.handleAgentEventRef.current({ type: "compaction_end", aborted: false });
      return requests.at(-1);
    },
    scrollFixture() {
      let top = 300;
      const listeners = new Map();
      const container = {
        clientHeight: 100, scrollHeight: 1000,
        get scrollTop() { return top; },
        set scrollTop(value) { top = Math.max(0, Math.min(900, value)); },
        scrollTo({ top: value }) { this.scrollTop = value; },
        getBoundingClientRect: () => ({ top: 0 }),
        addEventListener: (name, fn) => listeners.set(name, fn),
        removeEventListener: name => listeners.delete(name),
      };
      f.hook.scrollContainerRef.current = container;
      cleanups.push(f.effect('container.addEventListener("scroll"')());
      return { container, emit: () => listeners.get("scroll")(),
        wheel: event => listeners.get("wheel")(event), listeners };
    },
  };
  f.render();
  t.after(() => {
    cleanups.reverse().forEach(cleanup => cleanup?.());
    globalThis.fetch = originalFetch;
    globalThis.EventSource = originalEventSource;
    console.error = originalError;
  });
  return f;
}

test("valid prepend uses the latest callback synchronously before changing messages or IDs", async t => {
  const calls = [];
  const f = fixture(t, { onBeforeHistoryPrepend: () => calls.push("old") });
  await f.seed();
  const load = f.hook.loadContext;
  const pending = load("session-a", "leaf-a", "tail");
  f.render({ onBeforeHistoryPrepend: () => {
    f.render();
    calls.push({ messages: f.hook.messages.map(m => m.content), ids: f.hook.entryIds.slice() });
  } });
  assert.equal(f.hook.loadContext, load);
  f.requests.at(-1).respond({ context: context("older") });
  assert.deepEqual(await pending, context("older"));
  f.render();
  assert.deepEqual(calls, [{ messages: ["tail"], ids: ["tail"] }]);
  assert.deepEqual(f.hook.messages.map(m => m.content), ["older", "tail"]);
  assert.deepEqual(f.hook.entryIds, ["older", "tail"]);
  assert.deepEqual(f.hook.data.context.entryIds, ["older", "tail"]);
  assert.equal(f.hook.historyCursor, "older");
});

test("a synchronous context replacement inside the prepend callback prevents the old apply", async t => {
  const f = fixture(t);
  await f.seed();
  let replacement;
  f.render({ onBeforeHistoryPrepend: () => {
    replacement = f.hook.loadContext("session-a", "leaf-b");
  } });
  const pending = f.hook.loadContext("session-a", "leaf-a", "tail");
  f.requests.at(-1).respond({ context: context("stale-history") });
  assert.equal(await pending, undefined);
  f.render();
  assert.deepEqual(f.hook.entryIds, ["tail"]);
  f.requests.at(-1).respond({ context: context("branch-b") });
  await replacement;
  f.render();
  assert.deepEqual(f.hook.entryIds, ["branch-b"]);
});

test("a failed branch context never sends navigate_tree", async t => {
  const f = fixture(t);
  await f.seed();
  const pending = f.branch()("leaf-b");
  f.requests.at(-1).status(500);
  await pending;
  f.render();
  assert.equal(f.hook.activeLeafId, "leaf-a");
  assert.equal(f.hook.data.leafId, "leaf-a");
  assert.deepEqual(f.hook.entryIds, ["tail"]);
  assert.equal(f.hook.historyCursor, "tail");
  assert.equal(f.requests.some(request => request.init?.body), false);
  const history = f.hook.loadContext("session-a", "leaf-a", "tail");
  f.requests.at(-1).respond({ context: context("older") });
  await history;
  f.render();
  assert.deepEqual(f.hook.entryIds, ["older", "tail"]);
});

test("background refresh failure restores the displayed cursor and keeps readable UI pageable", async t => {
  const f = fixture(t);
  await f.seed();
  const page = f.hook.loadContext("session-a", "leaf-a", "tail");
  f.requests.at(-1).respond({ context: context("older") });
  await page;
  const stalePage = f.hook.loadContext("session-a", "leaf-a", "older");
  const staleRequest = f.requests.at(-1);
  f.refreshSession().status(500);
  await nextTurn();
  f.render();
  assert.equal(f.hook.error, null);
  assert.equal(f.hook.loading, false);
  assert.equal(f.hook.activeLeafId, "leaf-a");
  assert.equal(f.hook.historyCursor, "older");
  assert.equal(f.hook.hasEarlierMessages, true);
  assert.deepEqual(f.hook.entryIds, ["older", "tail"]);
  const count = f.requests.length;
  assert.equal(await f.hook.loadContext("session-a", "leaf-a", "tail"), undefined);
  assert.equal(f.requests.length, count, "already applied cursors remain rejected");
  const retry = f.hook.loadContext("session-a", "leaf-a", "older");
  const retryRequest = f.requests.at(-1);
  staleRequest.respond({ context: context("stale-history") });
  assert.equal(await stalePage, undefined, "restoration must not revive the invalidated generation");
  retryRequest.respond({ context: context("earliest", false) });
  assert.deepEqual(await retry, context("earliest", false));
  f.render();
  assert.deepEqual(f.hook.entryIds, ["earliest", "older", "tail"]);
});

test("two consecutive replacements that fail restore the last applied identity", async t => {
  const f = fixture(t);
  await f.seed();
  const first = f.refreshSession();
  const branch = f.branch()("leaf-b");
  const second = f.requests.at(-1);
  f.render();
  assert.equal(f.hook.activeLeafId, "leaf-b");
  second.status(500);
  await branch;
  f.render();
  assert.equal(f.hook.activeLeafId, "leaf-a");
  assert.equal(f.hook.historyCursor, "tail");
  assert.equal(f.hook.hasEarlierMessages, true);
  first.status(500);
  await nextTurn();
  assert.equal(f.requests.some(request => request.init?.body), false);
  const page = f.hook.loadContext("session-a", "leaf-a", "tail");
  f.requests.at(-1).respond({ context: context("older") });
  await page;
  f.render();
  assert.equal(f.hook.error, null);
  assert.deepEqual(f.hook.entryIds, ["older", "tail"]);
});

test("two background replacements restore applied identity when the newest fails and ignore stale success", async t => {
  const f = fixture(t);
  await f.seed();
  const first = f.refreshSession();
  const second = f.refreshSession();
  second.status(500);
  await nextTurn();
  first.respond(sessionData("stale-refresh", "leaf-b"));
  await nextTurn();
  f.render();
  assert.equal(f.hook.error, null);
  assert.equal(f.hook.activeLeafId, "leaf-a");
  assert.equal(f.hook.historyCursor, "tail");
  assert.deepEqual(f.hook.entryIds, ["tail"]);
  const page = f.hook.loadContext("session-a", "leaf-a", "tail");
  f.requests.at(-1).respond({ context: context("older") });
  await page;
  f.render();
  assert.deepEqual(f.hook.entryIds, ["older", "tail"]);
});

test("a failed initial load still exposes its error and settles loading", async t => {
  const f = fixture(t);
  f.mount();
  f.requests.at(-1).status(500);
  await nextTurn();
  f.render();
  assert.match(f.hook.error, /HTTP 500/);
  assert.equal(f.hook.loading, false);
  assert.equal(f.hook.data, null);
  assert.deepEqual(f.hook.entryIds, []);
});

test("same-session branch changes invalidate pending history and only the latest branch navigates", async t => {
  let prepends = 0;
  const f = fixture(t, { onBeforeHistoryPrepend: () => prepends++ });
  await f.seed();
  const history = f.hook.loadContext("session-a", "leaf-a", "tail");
  const oldHistory = f.requests.at(-1);
  const change = f.branch();
  const branchB = change("leaf-b");
  const requestB = f.requests.at(-1);
  const branchC = change("leaf-c");
  const requestC = f.requests.at(-1);
  requestC.respond({ context: context("branch-c") });
  await branchC;
  requestB.respond({ context: context("branch-b") });
  oldHistory.respond({ context: context("old-history") });
  await Promise.all([branchB, history]);
  f.render();
  assert.equal(prepends, 0);
  assert.equal(f.hook.activeLeafId, "leaf-c");
  assert.deepEqual(f.hook.entryIds, ["branch-c"]);
  const commands = f.requests.filter(r => r.init?.body).map(r => JSON.parse(r.init.body));
  assert.deepEqual(commands.map(c => [c.type, c.targetId]), [["navigate_tree", "leaf-c"]]);
});

test("a settled branch response cannot navigate after context is superseded in the await gap", async t => {
  const f = fixture(t);
  await f.seed();
  let replacement;
  let scheduled = false;
  const branchContext = context("branch-b");
  Object.defineProperty(branchContext, "hasMore", { get() {
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(() => { replacement = f.hook.loadContext("session-a", "leaf-b"); });
    }
    return true;
  } });
  const pending = f.branch()("leaf-b");
  f.requests.at(-1).respondWith({ ok: true, json: async () => ({ context: branchContext }) });
  await pending;
  assert.ok(replacement);
  assert.equal(f.requests.some(request => request.init?.body), false);
  f.requests.at(-1).respond({ context: context("replacement-b") });
  await replacement;
  f.render();
  assert.deepEqual(f.hook.entryIds, ["replacement-b"]);
});

test("replacement without before invalidates older requests even for the same leaf and cursor", async t => {
  const f = fixture(t);
  await f.seed();
  const history = f.hook.loadContext("session-a", "leaf-a", "tail");
  const stale = f.requests.at(-1);
  const replacement = f.hook.loadContext("session-a", "leaf-a");
  f.requests.at(-1).respond({ context: context("tail") });
  await replacement;
  const newer = f.hook.loadContext("session-a", "leaf-a", "tail");
  const latest = f.requests.at(-1);
  stale.respond({ context: context("stale") });
  await history;
  const count = f.requests.length;
  const duplicate = f.hook.loadContext("session-a", "leaf-a", "tail");
  assert.equal(f.requests.length, count, "stale finally must not release the newer request");
  latest.respond({ context: context("older") });
  assert.deepEqual(await newer, context("older"));
  assert.deepEqual(await duplicate, context("older"));
  f.render();
  assert.deepEqual(f.hook.entryIds, ["older", "tail"]);
});

test("duplicates share one request and apply; mismatched cursors or leaves are rejected", async t => {
  let prepends = 0;
  const f = fixture(t, { onBeforeHistoryPrepend: () => prepends++ });
  await f.seed();
  const pending = f.hook.loadContext("session-a", "leaf-a", "tail");
  const duplicate = f.hook.loadContext("session-a", "leaf-a", "tail");
  const count = f.requests.length;
  for (const [leaf, cursor] of [["leaf-a", "wrong"], ["leaf-b", "tail"]]) {
    assert.equal(await f.hook.loadContext("session-a", leaf, cursor), undefined);
  }
  assert.equal(f.requests.length, count);
  f.requests.at(-1).respond({ context: context("older") });
  const [first, second] = await Promise.all([pending, duplicate]);
  assert.deepEqual(first, context("older"));
  assert.equal(first, second);
  f.render();
  assert.equal(prepends, 1);
  assert.deepEqual(f.hook.entryIds, ["older", "tail"]);
  assert.deepEqual(f.hook.messages.map(m => m.content), ["older", "tail"]);
  assert.equal(await f.hook.loadContext("session-a", "leaf-a", "tail"), undefined);
  assert.equal(f.requests.length, count);
});

test("a nonempty page with an unchanged cursor stops pagination and cannot apply twice", async t => {
  let prepends = 0;
  const f = fixture(t, { onBeforeHistoryPrepend: () => prepends++ });
  await f.seed();
  const pending = f.hook.loadContext("session-a", "leaf-a", "tail");
  const count = f.requests.length;
  f.requests.at(-1).respond({ context: context("tail") });
  assert.equal((await pending).hasMore, false);
  assert.equal(await f.hook.loadContext("session-a", "leaf-a", "tail"), undefined);
  f.render();
  assert.equal(prepends, 1);
  assert.equal(f.hook.hasEarlierMessages, false);
  assert.equal(f.requests.length, count);
});

test("one aborted history consumer does not cancel the shared page or its other consumer", async t => {
  for (const cancelled of ["owner", "joiner"]) {
    await t.test(cancelled, async t => {
      let prepends = 0;
      const f = fixture(t, { onBeforeHistoryPrepend: () => prepends++ });
      await f.seed();
      const controller = new AbortController();
      const owner = f.hook.loadContext("session-a", "leaf-a", "tail",
        cancelled === "owner" ? { signal: controller.signal } : undefined);
      const joiner = f.hook.loadContext("session-a", "leaf-a", "tail",
        cancelled === "joiner" ? { signal: controller.signal } : undefined);
      const count = f.requests.length;
      controller.abort();
      assert.equal(f.requests.at(-1).init?.signal, undefined);
      f.requests.at(-1).respond({ context: context("older") });
      const results = await Promise.all([owner, joiner]);
      assert.deepEqual(results, cancelled === "owner"
        ? [undefined, context("older")] : [context("older"), undefined]);
      f.render();
      assert.equal(f.requests.length, count);
      assert.equal(prepends, 1);
      assert.deepEqual(f.hook.entryIds, ["older", "tail"]);
    });
  }
});

test("a branch replacement invalidates every consumer of a shared history page", async t => {
  let prepends = 0;
  const f = fixture(t, { onBeforeHistoryPrepend: () => prepends++ });
  await f.seed();
  const owner = f.hook.loadContext("session-a", "leaf-a", "tail");
  const joiner = f.hook.loadContext("session-a", "leaf-a", "tail");
  const stale = f.requests.at(-1);
  const replacement = f.hook.loadContext("session-a", "leaf-b");
  f.requests.at(-1).respond({ context: context("branch-b") });
  await replacement;
  stale.respond({ context: context("stale-history") });
  assert.deepEqual(await Promise.all([owner, joiner]), [undefined, undefined]);
  f.render();
  assert.equal(prepends, 0);
  assert.deepEqual(f.hook.entryIds, ["branch-b"]);
});

test("failed history pages release ownership so the same cursor can be retried", async t => {
  const f = fixture(t);
  await f.seed();
  const failed = f.hook.loadContext("session-a", "leaf-a", "tail");
  f.requests.at(-1).reject(new Error("fake transport failure"));
  assert.equal(await failed, undefined);
  assert.equal(f.errors.length, 1);
  const retry = f.hook.loadContext("session-a", "leaf-a", "tail");
  f.requests.at(-1).respond({ context: context("older") });
  assert.deepEqual(await retry, context("older"));
});

test("an empty metadata page advances without a prepend commit, then older messages remain reachable", async t => {
  let prepends = 0;
  const f = fixture(t, { onBeforeHistoryPrepend: () => prepends++ });
  await f.seed();
  const messages = f.hook.messages;
  const ids = f.hook.entryIds;
  const dataMessages = f.hook.data.context.messages;
  const dataIds = f.hook.data.context.entryIds;
  const pending = f.hook.loadContext("session-a", "leaf-a", "tail");
  const emptyPage = { ...context(null), oldestEntryId: "metadata", hasMore: true };
  f.requests.at(-1).respond({ context: emptyPage });
  assert.deepEqual(await pending, emptyPage);
  f.render();
  assert.equal(prepends, 0);
  assert.equal(f.hook.messages, messages);
  assert.equal(f.hook.entryIds, ids);
  assert.equal(f.hook.data.context.messages, dataMessages);
  assert.equal(f.hook.data.context.entryIds, dataIds);
  assert.equal(f.hook.historyCursor, "metadata");
  assert.equal(f.hook.data.context.oldestEntryId, "metadata");
  assert.equal(f.hook.hasEarlierMessages, true);
  assert.equal(f.hook.data.context.hasMore, true);
  const older = f.hook.loadContext("session-a", "leaf-a", "metadata");
  f.requests.at(-1).respond({ context: context("older", false) });
  assert.deepEqual(await older, context("older", false));
  f.render();
  assert.equal(prepends, 1);
  assert.deepEqual(f.hook.entryIds, ["older", "tail"]);
  assert.equal(f.hook.hasEarlierMessages, false);
});

test("an empty page with an unchanged cursor stops without a prepend commit", async t => {
  let prepends = 0;
  const f = fixture(t, { onBeforeHistoryPrepend: () => prepends++ });
  await f.seed();
  const messages = f.hook.messages;
  const ids = f.hook.entryIds;
  const pending = f.hook.loadContext("session-a", "leaf-a", "tail");
  f.requests.at(-1).respond({ context: { ...context(null), oldestEntryId: "tail" } });
  assert.deepEqual(await pending, { ...context(null), oldestEntryId: "tail", hasMore: false });
  f.render();
  assert.equal(f.hook.messages, messages);
  assert.equal(f.hook.entryIds, ids);
  assert.equal(f.hook.historyCursor, "tail");
  assert.equal(f.hook.hasEarlierMessages, false);
  assert.equal(f.hook.data.context.hasMore, false);
  assert.equal(prepends, 0);
  const count = f.requests.length;
  assert.equal(await f.hook.loadContext("session-a", "leaf-a", "tail"), undefined);
  assert.equal(f.requests.length, count);
});

test("loadSession invalidates history immediately and latest replacement wins out of order", async t => {
  const f = fixture(t);
  await f.seed();
  const history = f.hook.loadContext("session-a", "leaf-a", "tail");
  const staleHistory = f.requests.at(-1);
  const first = f.refreshSession();
  const second = f.refreshSession();
  staleHistory.respond({ context: context("old-history") });
  await history;
  f.render();
  assert.deepEqual(f.hook.entryIds, ["tail"], "replacement invalidates history before its own response");
  second.respond(sessionData("newest"));
  await nextTurn();
  first.respond(sessionData("old-session"));
  await nextTurn();
  f.render();
  assert.deepEqual(f.hook.entryIds, ["newest"]);
  assert.equal(f.hook.historyCursor, "newest");
});

test("a stale loadSession 404 or failure cannot clear a newer branch or loading state", async t => {
  for (const status of [404, 500]) {
    await t.test(`HTTP ${status}`, async t => {
      const f = fixture(t);
      f.mount();
      const initial = f.requests.at(-1);
      const replacement = f.hook.loadContext("session-a", "leaf-b");
      f.requests.at(-1).respond({ context: context("branch-b") });
      await replacement;
      initial.status(status);
      await nextTurn();
      f.render();
      assert.deepEqual(f.hook.entryIds, ["branch-b"]);
      assert.equal(f.hook.error, null);
      assert.equal(f.hook.loading, false);
    });
  }
});

test("a superseded initial load still inspects session runtime without overwriting newer context", async t => {
  const f = fixture(t);
  f.mount();
  const initial = f.requests.at(-1);
  const latest = f.refreshSession();
  latest.respond(sessionData("newest"));
  await nextTurn();
  initial.respond(sessionData("initial"));
  await nextTurn();
  const state = f.requests.at(-1);
  assert.match(state.url, /\/state$/);
  state.respond({ running: false, runtimeActive: true, state: { systemPrompt: "fixture-state" } });
  await nextTurn();
  assert.equal(f.sources.length, 1, "runtime discovery still reconnects the event stream");
  const tools = f.requests.at(-1);
  assert.equal(JSON.parse(tools.init.body).type, "get_tools");
  tools.respond({ success: true, data: [] });
  await nextTurn();
  f.render();
  assert.deepEqual(f.hook.entryIds, ["newest"]);
  assert.equal(f.hook.systemPrompt, "fixture-state");
  assert.equal(f.hook.loading, false);
});

test("session identity changes, synchronous session prop changes, and unmount reject history", async t => {
  for (const mode of ["sid", "prop", "unmount"]) {
    await t.test(mode, async t => {
      let prepends = 0;
      const f = fixture(t, { onBeforeHistoryPrepend: () => prepends++ });
      let unmount;
      if (mode === "unmount") {
        unmount = f.mount();
        f.requests.at(-1).respond(sessionData());
        await nextTurn();
        f.requests.at(-1).respond({ running: false });
        await nextTurn();
      } else await f.seed();
      const pending = f.hook.loadContext("session-a", "leaf-a", "tail");
      const request = f.requests.at(-1);
      if (mode === "sid") f.hook.sessionIdRef.current = "session-b";
      if (mode === "prop") f.render({ session: { id: "session-b" } });
      if (mode === "unmount") unmount();
      request.respond({ context: context("stale") });
      assert.equal(await pending, undefined);
      f.render();
      assert.equal(prepends, 0);
      assert.deepEqual(f.hook.entryIds, ["tail"]);
    });
  }
});

test("compensation keeps follow intent, ignores its own scroll event, then recognizes real user motion", t => {
  const f = fixture(t);
  const { container, emit } = f.scrollFixture();
  container.scrollTop = 200;
  emit();
  assert.equal(f.hook.isFollowingTail(), false);
  f.hook.applyScrollCompensation(5000);
  assert.equal(container.scrollTop, 900, "browser clamping is respected");
  assert.equal(f.hook.isFollowingTail(), false);
  emit();
  assert.equal(f.hook.isFollowingTail(), false, "compensation must not reattach at the tail");
  container.scrollTop = 899;
  emit();
  assert.equal(f.hook.isFollowingTail(), false, "upward motion detaches even within the tail tolerance");
  container.scrollTop = 900;
  emit();
  assert.equal(f.hook.isFollowingTail(), true, "downward motion to the tail reattaches");
  f.hook.applyScrollCompensation(400);
  emit();
  assert.equal(f.hook.isFollowingTail(), true);
  container.scrollTop = 390;
  emit();
  assert.equal(f.hook.isFollowingTail(), false);
  assert.equal(f.hook.scrollNavigationRevisionRef.current, 0);
});

test("upward wheel detaches before scroll and only downward movement reattaches", t => {
  const f = fixture(t);
  const { container, emit, wheel } = f.scrollFixture();
  f.hook.scrollToBottom("auto");
  wheel({ deltaY: -1 });
  assert.equal(f.hook.isFollowingTail(), false);
  emit();
  assert.equal(f.hook.isFollowingTail(), false, "an unchanged tail must not undo wheel intent");
  container.scrollTop = 899;
  emit();
  assert.equal(f.hook.isFollowingTail(), false);
  wheel({ deltaY: 1 });
  assert.equal(f.hook.isFollowingTail(), false);
  container.scrollTop = 900;
  emit();
  assert.equal(f.hook.isFollowingTail(), true);
  wheel({ deltaY: -1, ctrlKey: true });
  assert.equal(f.hook.isFollowingTail(), true, "zoom does not change follow intent");
});

test("a different user coordinate before the compensation event is not swallowed", t => {
  const f = fixture(t);
  const { container, emit } = f.scrollFixture();
  f.hook.applyScrollCompensation(500);
  container.scrollTop = 490;
  emit();
  assert.equal(f.hook.isFollowingTail(), false);
});

test("explicit message navigation increments revision but compensation and tail scrolling do not", t => {
  const f = fixture(t);
  f.scrollFixture();
  const revision = f.hook.scrollNavigationRevisionRef;
  const element = { getBoundingClientRect: () => ({ top: 100 }) };
  f.hook.scrollToMessage(element);
  assert.equal(revision.current, 1);
  f.hook.lastUserMsgRef.current = element;
  f.hook.scrollUserMsgToTop();
  assert.equal(revision.current, 2);
  f.hook.scrollToBottom("auto");
  f.hook.applyScrollCompensation(400);
  f.render();
  assert.equal(f.hook.scrollNavigationRevisionRef, revision);
  assert.equal(revision.current, 2);
  assert.equal(f.hook.promptAnchorActive, false);
  assert.equal(f.hook.isFollowingTail(), true);
});

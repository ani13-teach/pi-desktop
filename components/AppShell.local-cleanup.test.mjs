import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("./AppShell.tsx", import.meta.url), "utf8");
const start = source.indexOf("  useEffect(() => {\n    if (!projectTrustCwd || !window.piDesktop?.getLocalCleanupEnabled");
assert.ok(start >= 0);
const effect = source.slice(start, source.indexOf("  }, [projectTrustCwd]);", start) + "  }, [projectTrustCwd]);".length);

async function harness({ enabled = true, fail = false, deferred = false } = {}) {
  const storage = new Map(), listeners = new Map();
  const state = { enabled, fail, calls: 0, now: 100 * 86400000, complete: null, interval: null, intervalMs: null };
  let dispose;
  const context = {
    projectTrustCwd: "C:/fixture/project",
    Date: { now: () => state.now },
    useEffect: callback => { dispose = callback(); },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    window: {
      piDesktop: {
        getLocalCleanupEnabled: async () => state.enabled,
        cleanLocalArtifacts: async () => {
          state.calls++;
          if (deferred) await new Promise(resolve => { state.complete = resolve; });
          if (state.fail) throw new Error("busy");
          return { removed: 1, bytes: 4, skipped: 0 };
        },
      },
      addEventListener: (key, callback) => listeners.set(key, callback),
      removeEventListener: key => listeners.delete(key),
      setInterval: (callback, ms) => { state.interval = callback; state.intervalMs = ms; return 1; },
      clearInterval: () => { state.interval = null; },
    },
  };
  vm.runInNewContext(effect, context);
  const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  await flush();
  return { state, storage, listeners, flush, dispose: () => dispose() };
}

test("automatic cleanup defaults to no work when disabled and responds to saved settings", async () => {
  const h = await harness({ enabled: false });
  assert.equal(h.state.calls, 0);
  h.state.enabled = true;
  h.listeners.get("pi-local-cleanup-changed")();
  await h.flush();
  assert.equal(h.state.calls, 1);
  h.dispose();
  assert.equal(h.listeners.size, 0);
  assert.equal(h.state.interval, null);
});

test("checks hourly, runs at most daily and stops after disabling", async () => {
  const h = await harness();
  assert.equal(h.state.calls, 1);
  assert.equal(h.state.intervalMs, 3600000);
  h.state.interval(); await h.flush();
  assert.equal(h.state.calls, 1);
  h.state.now += 86400000;
  h.state.interval(); await h.flush();
  assert.equal(h.state.calls, 2);
  h.state.enabled = false;
  h.state.now += 86400000;
  h.state.interval(); await h.flush();
  assert.equal(h.state.calls, 2);
  h.dispose();
});

test("busy cleanup does not record success and retries on the next check", async () => {
  const h = await harness({ fail: true });
  assert.equal(h.storage.size, 0);
  h.state.fail = false;
  h.state.interval(); await h.flush();
  assert.equal(h.state.calls, 2);
  assert.equal(h.storage.size, 1);
  h.dispose();
});

test("does not overlap delayed cleanup requests", async () => {
  const h = await harness({ deferred: true });
  h.state.interval(); h.listeners.get("pi-local-cleanup-changed")(); await h.flush();
  assert.equal(h.state.calls, 1);
  assert.equal(h.storage.size, 0);
  h.state.complete(); await h.flush();
  assert.equal(h.storage.size, 1);
  h.dispose();
});

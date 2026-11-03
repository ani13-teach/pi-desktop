import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { createJiti } from "jiti";

const root = fileURLToPath(new URL("../", import.meta.url));
const jiti = createJiti(import.meta.url, { alias: { "@": root, "next/server": join(root, "desktop/shims/next-server.ts") } });
const { createDesktopModelRuntime } = await jiti.import("./desktop-model-runtime.ts");
const { getAuthModelCatalog, refreshAuthModelCatalog, loadAuthModelRuntime, loadCandidateAuthModelRuntime } = await jiti.import("./auth-model-catalog.ts");
const { POST } = await jiti.import("../app/api/models-config/auth-models/route.ts");

const post = body => POST(new Request("http://localhost/api/models-config/auth-models", {
  method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
}));

test("catalog update validates requests, refreshes one provider and restores cached new models offline", async t => {
  const dir = mkdtempSync(join(tmpdir(), "pi-auth-catalog-refresh-"));
  const previousDir = process.env.PI_CODING_AGENT_DIR;
  const previousOffline = process.env.PI_OFFLINE;
  process.env.PI_CODING_AGENT_DIR = dir;
  delete process.env.PI_OFFLINE;
  const modelsPath = join(dir, "models.json");
  const authPath = join(dir, "auth.json");
  const settingsPath = join(dir, "settings.json");
  const requests = [];
  let status = 200;
  let remoteModels = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    res.writeHead(status, { "Content-Type": "application/json", "Last-Modified": new Date("2100-01-01").toUTCString() });
    res.end(JSON.stringify({ models: remoteModels }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    writeFileSync(modelsPath, JSON.stringify({ providers: {} }));
    writeFileSync(authPath, JSON.stringify({ "openai-codex": {
      type: "oauth", access: "fixture-secret-access", refresh: "fixture-secret-refresh",
      expires: Number.MAX_SAFE_INTEGER, accountId: "fixture-account",
    } }));
    writeFileSync(settingsPath, JSON.stringify({ enabledModels: ["openai-codex/*"] }));
    const runtime = await createDesktopModelRuntime({ agentDir: dir, catalogBaseUrl: `http://127.0.0.1:${server.address().port}` });
    const baseline = runtime.getModels("openai-codex")[0];
    assert.ok(baseline);
    const config = { providers: { "openai-codex": { modelOverrides: { [baseline.id]: { contextWindow: 123456 } } } }, desktopModelSelections: { "openai-codex": [baseline.id] } };
    writeFileSync(modelsPath, JSON.stringify(config));
    await runtime.refresh({ allowNetwork: false });
    remoteModels = [{ ...baseline, id: "fixture-new-catalog-model", name: "New catalog model" }];
    const originalFiles = [modelsPath, settingsPath, authPath].map(path => readFileSync(path, "utf8"));

    await t.test("reject malformed and unknown providers without network access", async () => {
      for (const body of ["{", {}, { providerId: "" }, { providerId: 12 }, { providerId: "fixture-unknown" }]) {
        const response = await post(body);
        assert.equal(response.status, 400);
      }
      assert.deepEqual(requests, []);
    });
    await t.test("fetch new model without changing selections, overrides or credentials", async () => {
      const catalog = await refreshAuthModelCatalog("openai-codex", runtime);
      assert.equal(requests.length, 1);
      assert.match(requests[0], /^\/api\/models\/providers\/openai-codex\?/);
      const provider = catalog.providers["openai-codex"];
      assert.ok(provider.models.some(model => model.id === "fixture-new-catalog-model"));
      assert.deepEqual(provider.selectedIds, [baseline.id]);
      assert.equal(provider.models.find(model => model.id === baseline.id).contextWindow, 123456);
      assert.equal(provider.models.find(model => model.id === "fixture-new-catalog-model").enabled, false);
      assert.deepEqual([modelsPath, settingsPath, authPath].map(path => readFileSync(path, "utf8")), originalFiles);
    });
    await t.test("force fetch again despite fresh cache", async () => {
      await refreshAuthModelCatalog("openai-codex", runtime);
      assert.equal(requests.length, 2);
    });
    await t.test("fresh local catalog and save validation restore new models with no network", async () => {
      const before = requests.length;
      const restored = await loadAuthModelRuntime(modelsPath, dir);
      assert.ok(restored.getModel("openai-codex", "fixture-new-catalog-model"));
      const candidate = await loadCandidateAuthModelRuntime(config, dir);
      assert.ok(candidate.getModel("openai-codex", "fixture-new-catalog-model"));
      assert.deepEqual((await getAuthModelCatalog()).providers["openai-codex"].selectedIds, [baseline.id]);
      assert.equal(requests.length, before);
    });
    await t.test("network error is reported and previous cache remains usable", async () => {
      status = 403;
      await assert.rejects(refreshAuthModelCatalog("openai-codex", runtime), error => error.status === 502 && !error.message.includes("fixture-secret"));
      assert.ok((await loadAuthModelRuntime(modelsPath, dir)).getModel("openai-codex", "fixture-new-catalog-model"));
      assert.deepEqual([modelsPath, settingsPath, authPath].map(path => readFileSync(path, "utf8")), originalFiles);
    });
    await t.test("offline mode is explicit and makes no request", async () => {
      const before = requests.length;
      process.env.PI_OFFLINE = "1";
      const response = await post({ providerId: "openai-codex" });
      assert.equal(response.status, 409);
      assert.equal(requests.length, before);
      delete process.env.PI_OFFLINE;
    });
    await t.test("missing credentials do not report a successful update", async () => {
      const before = requests.length;
      writeFileSync(authPath, "{}");
      await assert.rejects(refreshAuthModelCatalog("openai-codex", runtime), error => error.status === 409);
      assert.equal(requests.length, before);
    });
    await t.test("aborted refresh is a timeout rather than success", async () => {
      const fake = { getProviders: () => [{ id: "openai-codex" }], checkAuth: async () => ({ type: "oauth" }), refresh: async () => ({ aborted: true, errors: new Map() }) };
      await assert.rejects(refreshAuthModelCatalog("openai-codex", fake), error => error.status === 504);
    });
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previousDir;
    if (previousOffline === undefined) delete process.env.PI_OFFLINE; else process.env.PI_OFFLINE = previousOffline;
    rmSync(dir, { recursive: true, force: true });
  }
});

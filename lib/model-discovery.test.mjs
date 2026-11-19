import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject(path) {
  try {
    const { createJiti } = await import("jiti");
    return createJiti(import.meta.url).import(path);
  } catch {
    return import(path);
  }
}

const { buildModelsListUrl, parseDiscoveredModels } = await loadSubject("./model-discovery.ts");
const { resolveModelDiscoveryAuth } = await loadSubject("./model-discovery-auth.ts");

test("builds protocol-appropriate model list URLs", () => {
  const origin = "https://api.example.com";
  for (const api of ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"]) {
    const suffix = api === "anthropic-messages" ? "?limit=1000" : api === "google-generative-ai" ? "?pageSize=1000" : "";
    const defaultVersion = api === "google-generative-ai" ? "/v1beta" : "/v1";
    for (const path of ["", "/", defaultVersion, defaultVersion + "/"]) {
      assert.equal(buildModelsListUrl(origin + path, api).toString(), origin + defaultVersion + "/models" + suffix);
    }
    assert.equal(buildModelsListUrl(origin + "/proxy/v1/", api).toString(), origin + "/proxy/v1/models" + suffix);
  }
  assert.equal(buildModelsListUrl(origin + "/custom/models/", "openai-responses").toString(), origin + "/custom/models/");
  assert.equal(buildModelsListUrl(origin + "/proxy", "google-generative-ai").toString(), origin + "/proxy/v1beta/models?pageSize=1000");
  assert.equal(buildModelsListUrl(origin + "/proxy?limit=42", "anthropic-messages").toString(), origin + "/proxy/v1/models?limit=42");
  assert.equal(buildModelsListUrl(origin + "/proxy/v1beta?pageSize=42", "google-generative-ai").toString(), origin + "/proxy/v1beta/models?pageSize=42");
});

test("parses OpenAI, Anthropic, Google, and string model lists", () => {
  assert.deepEqual(parseDiscoveredModels({ data: [{ id: "gpt-5" }, { id: "claude", display_name: "Claude" }] }), [
    { id: "claude", name: "Claude" },
    { id: "gpt-5" },
  ]);
  assert.deepEqual(parseDiscoveredModels({ models: [{ name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro" }] }), [
    { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
  ]);
  assert.deepEqual(parseDiscoveredModels(["zeta", "alpha", "alpha"]), [
    { id: "alpha" },
    { id: "zeta" },
  ]);
});

test("resolves environment-backed headers without an API key", async () => {
  process.env.PI_DESKTOP_DISCOVERY_TEST_TOKEN = "resolved-token";
  try {
    const auth = await resolveModelDiscoveryAuth("pi-desktop-header-only-test", {
      baseUrl: "https://example.invalid/v1",
      api: "openai-completions",
      headers: { "X-Discovery-Token": "$PI_DESKTOP_DISCOVERY_TEST_TOKEN" },
    });
    assert.equal(auth.apiKey, undefined);
    assert.deepEqual(auth.headers, { "X-Discovery-Token": "resolved-token" });
  } finally {
    delete process.env.PI_DESKTOP_DISCOVERY_TEST_TOKEN;
  }
});

import React from "react";
import { createRoot } from "react-dom/client";
import { AutomodeConfig } from "../../components/AutomodeConfig";
import { I18nProvider } from "../../hooks/useI18n";

// Synthetic transport only: no backend, user configuration or model calls.
const models = [
  { provider: "KBQ", modelId: "glm-primary", name: "[0.12]glm-5.3-flash" },
  { provider: "KBQ", modelId: "glm-backup", name: "[0.2]glm-5.3-flash" },
  { provider: "KBQ", modelId: "glm-special", name: "[特价]glm-5.3-flash" },
  { provider: "KBQ", modelId: "deepseek", name: "DeepSeek V4.1 Flash" },
  { provider: "蓝色鲸鱼", modelId: "deepseek", name: "DeepSeek V4.1 Flash" },
];
const effective = {
  enabled: true, classifierModel: "KBQ/glm-primary",
  classifierFallbackModels: ["KBQ/glm-backup", "KBQ/glm-special", "KBQ/deepseek", "蓝色鲸鱼/deepseek"],
  classifierReasoningLevel: null, classifierTimeoutMs: 15000,
  fastClassifierMaxTokens: 1024, maxUserTranscriptTokens: 2048, maxToolTranscriptTokens: 2048,
  classifyReadOnlyTools: false, allowInsideWorkingDirectory: false,
  deniedPaths: [], log: { enabled: true, classifierIo: false }, ruleCounts: null,
};
const defaults = {
  classifierTimeoutMs: 15000, fastClassifierMaxTokens: 1024,
  maxUserTranscriptTokens: 2048, maxToolTranscriptTokens: 2048,
};
const pluginPath = "C:/mock-automode/extensions/auto-mode.ts";
const plugin = { installed: true, enabled: true, active: null, paths: [pluginPath], path: "C:/mock-automode", version: "1.14.0", error: null };
const runtime = { extensionRuntime: { loaded: [{ path: pluginPath, resolvedPath: pluginPath }], errors: [] } };
const fixture: any = { requests: [], pending: [], reloads: 0 };
(window as any).fixture = fixture;
window.fetch = async (input, init) => {
  const url = String(input);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  fixture.requests.push({ url, method: init?.method ?? "GET", body });
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  // Deliberately ignore AbortSignal so generation guards must reject stale replies.
  const reply = (kind: string, data: unknown, status = 200) => {
    const response = json(data, status);
    if (!fixture["defer" + kind]) return Promise.resolve(response);
    return new Promise<Response>(resolve => fixture.pending.push({ kind, url, body, finish: () => resolve(response) }));
  };
  if (url === "/api/models-config") return json({});
  if (url.startsWith("/api/models?")) return json({ modelList: fixture.modelsEmpty ? [] : models.map(model => ({ ...model, id: model.modelId })) });
  if (url === "/api/automode/test") {
    if (fixture.deferTest) {
      return new Promise<Response>(resolve => {
        fixture.finishTest = () => resolve(json({ ok: true, latencyMs: 321, text: body.model }));
      });
    }
    return fixture.testFail ? json({ ok: false, error: "模拟连接失败" }, 500) : json({ ok: true, latencyMs: 125, text: "allow" });
  }
  if (url.startsWith("/api/automode")) {
    if (fixture.loadFail) return json({ error: "模拟加载失败" }, 500);
    if (init?.method === "PUT") Object.assign(fixture.current, body.patch);
    return reply("Plugin", {
      builtin: { version: null, basedOn: null }, plugin: fixture.plugin,
      trusted: fixture.trusted, global: { values: fixture.current, error: null }, globalEffective: fixture.current,
      project: { values: {}, error: null }, effective: fixture.current, defaults, diagnostics: [],
    });
  }
  if (url.startsWith("/api/agent/")) {
    if (body.type === "reload") return reply("Reload", { success: true, data: {} });
    if (body.type === "get_state" && fixture.dormant) return reply("Runtime", { error: "Session is dormant", code: "session_dormant" }, 409);
    if (body.type === "get_state") return fixture.runtimeError
      ? reply("Runtime", { error: fixture.runtimeError }, 500)
      : reply("Runtime", { success: true, data: fixture.runtime });
  }
  throw new Error("Unexpected fixture request: " + url);
};
localStorage.setItem("pi-locale", "zh-CN");
const root = createRoot(document.getElementById("root")!);
let revision = 0;
fixture.render = (options = {}) => {
  Object.assign(fixture, options);
  root.render(
    <I18nProvider key={revision}>
      <AutomodeConfig cwd={fixture.cwd} sessionId={fixture.sessionId} active={fixture.active} onReloaded={() => { fixture.reloads++; }} />
    </I18nProvider>
  );
};
fixture.mount = (options = {}) => {
  revision++;
  Object.assign(fixture, {
    trusted: true, modelsEmpty: false, loadFail: false, testFail: false,
    deferTest: false, finishTest: null, deferPlugin: false, deferRuntime: false, deferReload: false,
    cwd: "C:/mock-project", sessionId: "mock-session", active: true, dormant: false, runtimeError: null,
    current: structuredClone(effective), plugin: structuredClone(plugin), runtime: structuredClone(runtime),
  }, options);
  fixture.render();
};
fixture.mount();

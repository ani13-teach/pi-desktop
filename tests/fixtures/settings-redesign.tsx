import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { SettingsPanel } from "../../components/SettingsPanel";
import { I18nProvider, useI18n } from "../../hooks/useI18n";
import { useTheme } from "../../hooks/useTheme";
import { useChatAppearance } from "../../hooks/useChatAppearance";
import type { SkillsResponse, PluginsResponse, SubagentProfilesResponse, SubagentSettingsResponse, ShellToolSettingsResponse } from "../../lib/api-types";
import type { AuthModelCatalog } from "../../lib/auth-model-types";
import type { McpOverview } from "../../lib/mcp-types";
import type { EffectiveValues } from "../../components/automode-draft";
import type { DesktopBridge } from "../../shared/contract";

// No production preload, backend, configuration or resource loader is imported.
const skills: SkillsResponse = { projectResourcesLoaded: true, diagnostics: [], skills: [
  { name: "工程验收", description: "记录设备调试、检查交付结果和验证清单。", filePath: "C:/synthetic-only/skills/engineering/SKILL.md", baseDir: "C:/synthetic-only/skills/engineering", disableModelInvocation: false, sourceInfo: { source: "user", scope: "global" } },
  { name: "项目巡检", description: "检查项目中的测试和构建状态。", filePath: "C:/synthetic-only/project/skills/check/SKILL.md", baseDir: "C:/synthetic-only/project/skills/check", disableModelInvocation: true, sourceInfo: { source: "project", scope: "project" } },
] };
const plugins: PluginsResponse = { projectResourcesLoaded: true, diagnostics: [], totals: { extensions: 1, skills: 0, prompts: 1, themes: 0 }, standaloneExtensions: [], packages: [
  { kind: "npm", source: "npm:synthetic-tools", scope: "global", canCheckForUpdates: true, filtered: false, disabled: false, installedPath: "C:/synthetic-only/packages/tools", packageName: "synthetic-tools", version: "1.2.3", counts: { extensions: 1, skills: 0, prompts: 1, themes: 0 }, status: "loaded", resources: [
    { kind: "extension", name: "工程工具", path: "C:/synthetic-only/packages/tools/index.js", relativePath: "index.js" },
    { kind: "prompt", name: "验收清单", path: "C:/synthetic-only/packages/tools/check.md", relativePath: "check.md" },
  ] },
] };
const profiles: SubagentProfilesResponse = { profiles: [{ name: "scout", displayName: "项目巡检员", description: "读取工程信息并生成验收结论。", systemPrompt: "检查项目中的问题并汇总已验证结果。", tools: ["read", "grep", "find"], loadSkills: true, loadExtensions: false, model: "Synthetic/alpha", inheritContext: false, runInBackground: true, promptMode: "replace", enabled: true, scope: "builtin", effective: true, filePath: "C:/synthetic-only/agents/scout.md" }] };
const subagents: SubagentSettingsResponse = { maxConcurrent: 4 };
const shell: ShellToolSettingsResponse = { isWindows: true, powerShellEnabled: true };
const authCatalog: AuthModelCatalog = { providers: { "openai-codex": { selectedIds: ["synthetic-codex"], models: [{ id: "synthetic-codex", name: "Synthetic Codex", contextWindow: 128000, maxTokens: 16000, enabled: true }] } } };
const modelConfig = { providers: { Synthetic: { baseUrl: "https://synthetic.invalid/v1", api: "openai-completions", apiKey: "fixture-not-a-secret", models: [{ id: "alpha", name: "工程 Alpha", contextWindow: 128000, maxTokens: 8192, reasoning: true, input: ["text"], cost: { input: 1, output: 2 } }, { id: "beta", name: "工程 Beta", contextWindow: 64000, maxTokens: 4096 }] } } };
const effective: EffectiveValues = { enabled: true, classifierModel: "Synthetic/alpha", classifierFallbackModels: ["Synthetic/beta"], classifierReasoningLevel: null, classifierTimeoutMs: 15000, fastClassifierMaxTokens: 1024, maxUserTranscriptTokens: 2048, maxToolTranscriptTokens: 2048, classifyReadOnlyTools: false, allowInsideWorkingDirectory: false, deniedPaths: [], log: { enabled: true, classifierIo: false }, ruleCounts: {} };
const mcp: McpOverview = {
  config: { global: { scope: "global", path: "C:/synthetic-only/mcp.json", revision: "fixture-v1", exists: true, editable: true, servers: [{ name: "工程目录", overrideOnly: false, config: { command: "synthetic-never-executed", args: ["--fixture"], enabled: true, exposure: "codemode" } }] }, project: { scope: "project", path: "C:/synthetic-only/project/mcp.json", revision: "fixture-p1", exists: false, editable: true, servers: [] } }, projectTrusted: true, configRoot: "C:/synthetic-only/project", affectedSessions: [],
  session: { id: "synthetic-session", runtimeActive: true, busy: false, provider: "external", generation: 1, appliedRevision: "fixture-v1", pending: false, applyState: "idle", activeTools: ["codemode"], snapshot: { generation: 1, started: true, errors: [], autoEnableCodemode: true, servers: [{ name: "工程目录", source: "global", scope: "global", enabled: true, exposure: "codemode", state: "connected", tools: [{ name: "inspect_fixture", exposure: "codemode", callable: true }], hasResources: true }] } },
};
const fixture = { cleanupEnabled: false, cleanupCalls: 0, cleanupMode: "success", finishCleanup: null as null | (() => void), cacheExportMode: "success", cacheExportCalls: 0, finishLogExport: null as null | (() => void), observed: {} as Record<string,unknown>, requests: [] as { url: string; method: string; body: any }[], forbidden: [] as string[], bridgeCalls: [] as string[], closes: 0, quoteChanges: 0, reloads: 0, confirms: [] as string[], confirmResult: false, failNext: "", deferNext: "", deferGet: "", finishGet: null as null | (() => void), projectOverrides: {} as Record<string, unknown>, setCwd: (_cwd: string) => {}, finishSave: null as null | (() => void), code: true, shell: true, current: structuredClone(effective), mount: () => {} };
const autoState = (url: string) => {
  const cwd = new URL(url, "https://fixture.invalid").searchParams.get("cwd");
  const global = cwd?.endsWith("project-B") ? { ...fixture.current, classifierModel: "Synthetic/beta" } : fixture.current;
  return { trusted: true, global: { values: global, error: null }, project: { values: fixture.projectOverrides, error: null }, globalEffective: global, effective: { ...global, ...fixture.projectOverrides }, defaults: { classifierTimeoutMs: 15000, fastClassifierMaxTokens: 1024, maxUserTranscriptTokens: 2048, maxToolTranscriptTokens: 2048 }, diagnostics: [] };
};
(window as any).fixture = fixture;
const forbidden = (name: string): never => { fixture.forbidden.push(name); throw new Error("Forbidden external action: " + name); };
window.fetch = async (input, init) => {
  const url = String(input), method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : null;
  fixture.requests.push({ url, method, body });
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  if (method === "GET" && fixture.deferGet === url) {
    fixture.deferGet = "";
    const snapshot = url === "/api/tools/settings" ? { ...shell, powerShellEnabled: fixture.shell } : autoState(url);
    await new Promise<void>(resolve => { fixture.finishGet = resolve; });
    return json(snapshot);
  }
  if (method === "PUT" && fixture.deferNext === url) { fixture.deferNext = ""; await new Promise<void>(resolve => { fixture.finishSave = resolve; }); }
  if (method === "PUT" && fixture.failNext === url) { fixture.failNext = ""; return json({ error: "ENOSPC: synthetic save failure" }, 500); }
  if (url === "/api/tools/codemode" && ["GET", "PUT"].includes(method)) { if (method === "PUT") fixture.code = body.enabled; return json({ enabled: fixture.code }); }
  if (url === "/api/tools/settings" && ["GET", "PUT"].includes(method)) { if (method === "PUT") fixture.shell = body.enabled; return json({ ...shell, powerShellEnabled: fixture.shell }); }
  if (url === "/api/web-auth" && method === "GET") return json({ enabled: true });
  if (url === "/api/models-config" && method === "GET") return json(modelConfig);
  if (url === "/api/models-config/auth-models" && method === "GET") return json(authCatalog);
  if (url === "/api/auth/providers" && method === "GET") return json({ oauthProviders: [{ id: "openai-codex", name: "ChatGPT", usesCallbackServer: false, loggedIn: true }], apiKeyProviders: [{ id: "openai", displayName: "OpenAI", configured: true, modelCount: 1, source: "fixture" }] });
  if (url.startsWith("/api/models?") && method === "GET") return json({ modelList: modelConfig.providers.Synthetic.models.map(model => ({ ...model, provider: "Synthetic" })), modelError: null });
  if (url.startsWith("/api/skills?") && method === "GET") return json(skills);
  if (url.startsWith("/api/plugins?") && method === "GET") return json(plugins);
  if (url.startsWith("/api/subagents/profiles?") && method === "GET") return json(profiles);
  if (url === "/api/subagents/settings" && method === "GET") return json(subagents);
  if (url.startsWith("/api/mcp?") && method === "GET") return json(mcp);
  if ((url === "/api/automode" || url.startsWith("/api/automode?")) && ["GET", "PUT"].includes(method)) { if (method === "PUT") Object.assign(fixture.current, body.patch); return json(autoState(url)); }
  if (url === "/api/agent/synthetic-session" && method === "POST" && body.type === "reload") return json({ success: true, data: {} });
  if (url === "/api/agent/synthetic-session" && method === "POST" && body.type === "get_state") return json({ success: true, data: { isStreaming: false, pendingMessageCount: 0 } });
  return forbidden(method + " " + url);
};
const bridge: Pick<DesktopBridge, "exportCacheLog" | "getLocalCleanupEnabled" | "setLocalCleanupEnabled" | "cleanLocalArtifacts"> = {
  async getLocalCleanupEnabled() { return fixture.cleanupEnabled; },
  async setLocalCleanupEnabled(enabled) { fixture.cleanupEnabled = enabled; return enabled; },
  async cleanLocalArtifacts() {
    fixture.cleanupCalls++;
    if (fixture.cleanupMode === "defer") await new Promise<void>(resolve => { fixture.finishCleanup = resolve; });
    if (fixture.cleanupMode === "error") throw new Error("Task is busy");
    return { removed: 3, bytes: 1048576, skipped: 2 };
  },
  async exportCacheLog() {
    fixture.cacheExportCalls++;
    if (fixture.cacheExportMode === "defer") await new Promise<void>(resolve => { fixture.finishLogExport = resolve; });
    if (fixture.cacheExportMode === "cancel") return { cancelled: true };
    if (fixture.cacheExportMode === "error") throw new Error("ENOSPC: synthetic export failure");
    return { cancelled: false, filePath: "C:/synthetic-only/" + "cache-log-folder/".repeat(12) + "cache.jsonl", events: 42, bytes: 8192 };
  },

};
Object.defineProperty(window, "piDesktop", { value: Object.freeze(bridge), configurable: false, writable: false });
for (const name of ["XMLHttpRequest", "WebSocket", "EventSource"] as const) (window as any)[name] = class { constructor() { forbidden(name); } };
window.open = () => forbidden("window.open");
window.confirm = message => { fixture.confirms.push(message ?? ""); return fixture.confirmResult; };
navigator.sendBeacon = () => forbidden("sendBeacon");
localStorage.clear();
for (const [key, value] of Object.entries({ "pi-locale": "zh-CN", "pi-theme": "light", "pi-chat-content-width": "1000", "pi-chat-content-font-size": "16", "pi-thinking-expanded": "false", "synthetic-quote": "true" })) localStorage.setItem(key, value);
function Harness() {
  const {theme} = useTheme();
  const {width,fontSize} = useChatAppearance();
  const {locale} = useI18n();
  fixture.observed = {theme,width,fontSize,locale};
  const [quote, setQuote] = useState(() => localStorage.getItem("synthetic-quote") !== "false");
  const [open, setOpen] = useState(true);
  const [cwd, setCwd] = useState("C:/synthetic-only/project");
  fixture.setCwd = setCwd;
  return <><button id="outside-focus">外部焦点</button>{open && <SettingsPanel cwd={cwd} sessionId="synthetic-session" initialSection="general" onClose={() => { fixture.closes++; setOpen(false); }} onSessionReloaded={() => { fixture.reloads++; }} quoteSelectionEnabled={quote} onQuoteSelectionChange={value => { fixture.quoteChanges++; localStorage.setItem("synthetic-quote", String(value)); setQuote(value); }} />}</>;
}
const root = createRoot(document.getElementById("root")!);
let revision = 0;
fixture.mount = () => root.render(<I18nProvider key={++revision}><Harness /></I18nProvider>);
fixture.mount();

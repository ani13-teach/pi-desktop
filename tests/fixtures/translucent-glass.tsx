import React from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "../../components/AppShell";
import { I18nProvider } from "../../hooks/useI18n";
import "../../renderer/desktop.css";
import "../../renderer/mcp-settings.css";

const cwd = "C:/synthetic-only/pi-web";
const timestamp = new Date().toISOString();
const sessions = ["检查界面升级", "整理模型配置", "检查文件预览和代码显示"].map((name, index) => ({
  id: `glass-session-${index}`, path: `${cwd}/sessions/${index}.jsonl`, cwd, projectRoot: cwd,
  name, firstMessage: name, messageCount: 6 + index, created: timestamp, modified: timestamp, branch: "main",
}));
const model = { id: "engineering-model", name: "工程助手", provider: "Synthetic", contextWindow: 128000, maxTokens: 8192, reasoning: true, input: ["text", "image"] };
const messages = [
  { role: "user", content: "保持现有布局，升级浅色界面的视觉风格。", timestamp: Date.now() },
  { role: "assistant", content: [{ type: "text", text: "## 界面升级\n\n侧栏使用柔雾蓝，聊天区域保持白色，功能和操作位置沿用现有布局。\n\n```typescript\nconst appearance = {\n  sidebar: 'mist-blue',\n  canvas: 'white',\n  accent: 'cobalt',\n};\n```\n\n- 保留项目、会话与文件浏览器\n- 保留模型、思考与工具选择\n- 统一输入框、按钮和弹窗的选中反馈" }], provider: "Synthetic", model: model.id, api: "openai-responses", stopReason: "stop", timestamp: Date.now() },
];
const fixture = { requests: [] as string[], forbidden: [] as string[] };
(window as any).glassFixture = fixture;
localStorage.setItem("pi-theme", "light");
localStorage.setItem("pi-locale", "zh-CN");
localStorage.setItem("pi-sidebar-explorer-open", "true");
document.documentElement.dataset.theme = "light";
window.history.replaceState(null, "", `?cwd=${encodeURIComponent(cwd)}`);
window.fetch = async (input, init) => {
  const url = new URL(String(input), location.href);
  const path = url.pathname;
  const method = init?.method ?? "GET";
  fixture.requests.push(`${method} ${path}`);
  const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
  if (path === "/api/cwd/validate" && method === "POST") return json({ cwd, projectRoot: cwd, projectKey: cwd });
  if (path === "/api/sessions" && method === "GET") return json({ sessions, sessionListVersion: 1 });
  if (path === "/api/agent/running") return json({ sessionListVersion: 1, runningSessionIds: [] });
  if (path === "/api/home") return json({ home: "C:/synthetic-only" });
  if (path === "/api/push/config") return json({ publicKey: "" });
  if (path === "/api/worktrees" && method === "GET") return json({ projectRoot: cwd, projectKey: cwd, isGit: true, isTopLevel: true, currentWorktreePath: cwd, worktrees: [{ path: cwd, branch: "main", isMain: true }] });
  if (path === "/api/project-trust" && method === "GET") return json({ trusted: true, requiresTrust: false });
  if (path === "/api/models") return json({ models: { "Synthetic/engineering-model": "工程助手" }, modelList: [model], defaultModel: { provider: "Synthetic", modelId: model.id } });
  if (path === "/api/skills") return json({ skills: [], diagnostics: [], projectResourcesLoaded: true });
  if (path === "/api/git/status") return json({ isGit: true, files: [], changes: [] });
  if (path === "/api/file-index") return json({ entries: [], truncated: false });
  if (path.startsWith("/api/files/") && url.searchParams.get("type") === "list") return json({ entries: [
    ...["app", "components", "hooks", "lib", "renderer"].map(name => ({ name, isDir: true, size: 0 })),
    { name: "package.json", isDir: false, size: 1024 },
  ] });
  if (/^\/api\/sessions\/glass-session-\d+$/.test(path) && method === "GET") return json({
    tree: [], leafId: "answer", cwd, filePath: sessions[0].path,
    context: { messages, entryIds: ["question", "answer"], oldestEntryId: "question", hasMore: false, model: { provider: "Synthetic", modelId: model.id }, thinkingLevel: "auto" },
  });
  if (/^\/api\/sessions\/glass-session-\d+\/state$/.test(path)) return json({ running: false, runtimeActive: false });
  if (/^\/api\/sessions\/glass-session-\d+\/questions$/.test(path)) return json({ questions: [], hasMore: false });
  if (path === "/api/tools/codemode" && method === "GET") return json({ enabled: true });
  if (path === "/api/tools/settings" && method === "GET") return json({ isWindows: true, powerShellEnabled: true });
  if (path === "/api/web-auth" && method === "GET") return json({ enabled: false });
  fixture.forbidden.push(`${method} ${path}`);
  throw new Error(`Unexpected fixture request: ${method} ${path}`);
};
createRoot(document.getElementById("root")!).render(<I18nProvider><AppShell /></I18nProvider>);

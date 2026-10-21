import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { DefaultResourceLoader, getAgentDir, SettingsManager } from "@earendil-works/pi-coding-agent";

const jiti = createJiti(import.meta.url);
const entries = new URL("../local-plugins/pi-shared-extensions/entries/", import.meta.url);

test("four TUI entries load without Desktop or legacy plugins and share feature paths", async t => {
  const root = await mkdtemp(join(tmpdir(), "pi-shared-entries-"));
  const agentDir = join(root, "agent");
  const cwd = join(root, "project");
  await mkdir(agentDir); await mkdir(cwd);
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  t.after(async () => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  assert.equal(getAgentDir(), agentDir);
  const ids = ["responses-instructions", "codemode-preference", "model-thinking-memory", "rpiv-todo"];
  const paths = ids.map(id => fileURLToPath(new URL(`${id}.ts`, entries)));
  // Desktop builtin overrides must not disable the independently installed TUI entries.
  const settingsManager = SettingsManager.inMemory({ extensions: ids.map(id => `-builtin:${id}`) });
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, additionalExtensionPaths: paths,
    noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.equal(loader.getExtensions().extensions.length, 4);

  const configDir = join(agentDir, "extensions", "responses-instructions");
  await mkdir(configDir, { recursive: true });
  await writeFile(join(configDir, "config.json"), JSON.stringify({ excludedProviders: ["excluded"] }));
  await writeFile(join(agentDir, "model-thinking-levels.json"), JSON.stringify({ "local/model": "high" }));
  const hooks = async id => {
    const handlers = new Map();
    let level = "low";
    const { default: factory } = await jiti.import(fileURLToPath(new URL(`${id}.ts`, entries)));
    factory({ on: (name, handler) => handlers.set(name, handler), getThinkingLevel: () => level,
      setThinkingLevel: value => { level = value; }, getActiveTools: () => ["codemode"] });
    return { handlers, level: () => level };
  };
  const responses = await hooks("responses-instructions");
  const event = { payload: { input: [{ role: "developer", content: "system" }, { role: "user", content: "hello" }] } };
  const context = { model: { api: "openai-responses", provider: "excluded" }, getSystemPrompt: () => "system" };
  assert.equal(responses.handlers.get("before_provider_request")(event, context), undefined);
  const moved = responses.handlers.get("before_provider_request")(event, { ...context, model: { ...context.model, provider: "included" } });
  assert.equal(moved.instructions, "system");
  const thinking = await hooks("model-thinking-memory");
  thinking.handlers.get("session_start")({}, { model: { provider: "local", id: "model" }, hasUI: false });
  assert.equal(thinking.level(), "high");
  thinking.handlers.get("thinking_level_select")({ level: "high" }, {});
  thinking.handlers.get("thinking_level_select")({ level: "medium" }, { model: { provider: "local", id: "model" } });
  thinking.handlers.get("session_shutdown")();
  assert.equal(JSON.parse(await readFile(join(agentDir, "model-thinking-levels.json"), "utf8"))["local/model"], "medium");
  const codemode = await hooks("codemode-preference");
  const promptEvent = { systemPromptOptions: { promptGuidelines: [] } };
  codemode.handlers.get("before_agent_start")(promptEvent);
  assert.equal(promptEvent.systemPromptOptions.promptGuidelines.length, 3);
});

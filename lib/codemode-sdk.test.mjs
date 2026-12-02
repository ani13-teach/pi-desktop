import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createOfficialPluginFixture } from "../tests/helpers/official-plugin-fixture.mjs";
import { Type } from "typebox";
import { createAssistantMessageEventStream, getCurrentSystemPrompt, getCurrentTools, InMemoryCredentialStore, InMemoryModelsStore } from "@earendil-works/pi-ai";
import { createAgentSessionFromServices, createAgentSessionServices, createEventBus, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";

const official = await createOfficialPluginFixture();
const { FilteredResourceLoader, filteredSubagentLoaderOptions, writeCodemodeEnabled, AgentSessionWrapper, createPiAutomode, buildEffectiveConfigFromSources, CHAT_ONLY_RESOURCE_LOADER_OPTIONS } = official.backend;
test.after(() => official.dispose());

async function fixture(t, { enabled = true, extension = () => {}, guard, noExtensions = false, chatOnly = false, defaultTools, extensions, officialPlugins, onlyCodemode = false, selection = ["read", "bash", "edit", "write"] } = {}) {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-codemode-sdk-"));
  const agentDir = join(root, "agent");
  await mkdir(agentDir);
  const path = join(agentDir, "settings.json");
  await writeFile(path, JSON.stringify({ defaultTools: defaultTools ?? (enabled ? ["+codemode"] : ["-codemode"]), extensions, officialPlugins: { ...officialPlugins, ...(guard ? { automode: false, "project-command-bash": false } : {}) }, compaction: { enabled: false }, retry: { enabled: false } }));
  let session, wrapper;
  t.after(async () => {
    try { if (session) await session.abort(); if (wrapper) await wrapper.shutdown(); }
    finally { await rm(root, { recursive: true, force: true }); }
  });
  const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsStore: new InMemoryModelsStore(), modelsPath: null, refreshOnCreate: false });
  const requests = [];
  let pendingCode;
  const localProvider = {
    api: "codemode-local-api", baseUrl: "https://codemode.invalid", apiKey: "fixture-only",
    models: [{ id: "mock", name: "Mock", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32768, maxTokens: 2048 }],
    streamSimple(model, context) {
      const stream = createAssistantMessageEventStream();
      requests.push(structuredClone(context));
      const classifier = getCurrentSystemPrompt(context.messages).includes("auto-mode security classifier");
      const code = classifier ? undefined : pendingCode;
      if (!classifier) pendingCode = undefined;
      queueMicrotask(() => {
        const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id,
          content: code === undefined ? [{ type: "text", text: classifier ? "0" : "local response" }] : [{ type: "toolCall", id: `code-${requests.length}`, name: "codemode", arguments: { code } }],
          stopReason: code === undefined ? "stop" : "toolUse", timestamp: Date.now(),
          usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
        stream.push({ type: "start", partial: { ...message, content: [], stopReason: "pending" } });
        for (const [contentIndex, block] of message.content.entries()) {
          if (block.type === "toolCall") {
            stream.push({ type: "toolcall_start", contentIndex, partial: message });
            stream.push({ type: "toolcall_end", contentIndex, toolCall: block, partial: message });
          }
        }
        stream.push({ type: "done", reason: message.stopReason, message });
        stream.end();
      });
      return stream;
    },
  };
  runtime.registerProvider("codemode-local", localProvider);
  runtime.registerProvider("DeepSeek", { api: "codemode-local-api", baseUrl: "http://127.0.0.1:1", apiKey: "local-only", models: [{ id: "deepseek-flash", name: "Local classifier", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32768, maxTokens: 2048 }], streamSimple: localProvider.streamSimple });
  const settingsManager = SettingsManager.create(root, agentDir);
  const loaderOptions = {
    cwd: root, agentDir, settingsManager, eventBus: createEventBus(), noExtensions: noExtensions || onlyCodemode,
    ...(onlyCodemode ? { additionalExtensionPaths: [official.entries.codemode] } : {}),
    noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    extensionFactories: chatOnly ? [] : [extension, ...(guard ? [guard] : [])],
    ...(chatOnly ? CHAT_ONLY_RESOURCE_LOADER_OPTIONS : {}),
  };
  const filteredOptions = await filteredSubagentLoaderOptions(loaderOptions, settingsManager);
  const services = await createAgentSessionServices({ cwd: root, agentDir, settingsManager, modelRuntime: runtime,
    resourceLoaderOptions: filteredOptions });
  const loader = new FilteredResourceLoader(loaderOptions, {
    loader: services.resourceLoader, extensionPaths: filteredOptions.additionalExtensionPaths,
  });
  services.resourceLoader = loader;
  assert.deepEqual(loader.getExtensions().errors, []);
  ({ session } = await createAgentSessionFromServices({ services,
    model: runtime.getModel("codemode-local", "mock"), sessionManager: SessionManager.inMemory(root), ...(chatOnly ? { tools: [] } : {}) }));
  const events = [];
  wrapper = new AgentSessionWrapper(session, { chatOnly });
  wrapper.start();
  wrapper.onEvent((event) => events.push(event));
  wrapper.beginExtensionBinding();
  await wrapper.waitUntilReady();
  wrapper.setActiveToolSelection(chatOnly ? [] : selection);
  async function run(code) {
    pendingCode = code;
    await wrapper.send({ type: "prompt", message: "Run the local fixture script" });
    await session.waitForIdle();
    const result = [...session.messages].reverse().find((message) => message.role === "toolResult" && message.toolName === "codemode");
    assert.ok(result, "the model issued a real codemode call and it produced a tool result");
    return result;
  }
  return { root, path, session, wrapper, loader, requests, events, run };
}

test("real SDK registers codemode once, keeps it opt-in and switches it both ways on reload", { timeout: 20000 }, async (t) => {
  const { path, session, wrapper } = await fixture(t, { enabled: false });
  assert.equal(session.getAllTools().filter((tool) => tool.name === "codemode").length, 1);
  assert.equal(session.getActiveToolNames().includes("codemode"), false);
  await writeCodemodeEnabled(true, path);
  await wrapper.send({ type: "reload" });
  assert.ok(session.getActiveToolNames().includes("codemode"));
  for (const tool of ["read", "bash", "edit", "write"]) assert.ok(session.getActiveToolNames().includes(tool));
  wrapper.setActiveToolSelection(["read", "grep", "find", "ls"]);
  assert.ok(session.getActiveToolNames().includes("codemode"), "read-only preset keeps the preference");
  assert.equal(session.getActiveToolNames().includes("write"), false);
  await writeCodemodeEnabled(false, path);
  await wrapper.send({ type: "reload" });
  assert.equal(session.getActiveToolNames().includes("codemode"), false);
  assert.ok(session.getActiveToolNames().includes("grep"));
  assert.equal(session.getAllTools().filter((tool) => tool.name === "codemode").length, 1);
});

test("codemode usage rules live in the real system prompt and follow activation", { timeout: 20000 }, async (t) => {
  const { path, wrapper, session, requests } = await fixture(t);
  const rules = session.getAllTools().find((tool) => tool.name === "codemode").promptGuidelines;
  const required = [
    `提示词规则

何时使用 codemode：
- 同一批次有 ≥2 个工具调用时，必须通过 codemode 编排，不得在外层直接并行发起。
- 连续多步操作且中途无需模型判断时，优先使用 codemode。
- 需要对结果做筛选、统计、去重或汇总时，优先使用 codemode。

何时直接调用：
- 单次工具调用直接调用即可，无需经过 codemode。

执行模式：
- 互相独立的调用使用 Promise.allSettled 并行，保留失败信息。
- 有依赖关系或可能冲突的变更按顺序执行。
- 只向模型返回下一步判断所需的内容，过滤多余输出。`,
  ];
  for (const rule of required) assert.ok(rules.some((guideline) => guideline.includes(rule)), rule);
  for (const enabled of [true, false, true]) {
    await writeCodemodeEnabled(enabled, path);
    await wrapper.send({ type: "reload" });
    await wrapper.send({ type: "prompt", message: "Inspect the local tool prompt fixture" });
    await session.waitForIdle();
    const request = requests.at(-1);
    const systemPrompt = getCurrentSystemPrompt(request.messages);
    const tools = getCurrentTools(request.messages);
    const codemode = tools.find((tool) => tool.name === "codemode");
    assert.equal(Boolean(codemode), enabled);
    for (const rule of required) assert.equal(systemPrompt.includes(rule), enabled, rule);
    if (enabled) {
      for (const guideline of rules) {
        assert.equal(systemPrompt.split(guideline).length - 1, 1, "each guideline reaches the model exactly once");
        assert.ok(!codemode.description.includes(guideline), "usage rules stay out of the tool description");
      }
      assert.match(codemode.description, /^Run JavaScript that calls other tools/);
      assert.match(codemode.description, /QuickJS sandbox/);
      assert.equal(rules.filter((rule) => rule.includes("必须通过 codemode")).length, 1);
    }
    for (const name of ["read", "bash", "edit", "write"]) assert.ok(tools.some((tool) => tool.name === name));
  }
});

test("a genuinely chat-only session stays empty across preference changes and reload", { timeout: 20000 }, async (t) => {
  const { path, session, wrapper } = await fixture(t, { chatOnly: true, enabled: false });
  await writeCodemodeEnabled(true, path);
  await wrapper.send({ type: "reload" });
  assert.deepEqual(session.getActiveToolNames(), []);
  assert.equal(session.getAllTools().some((tool) => tool.name === "codemode"), false);
});

test("a codemode-only normal session can be disabled and re-enabled from an empty loadout", { timeout: 20000 }, async (t) => {
  const { path, session, wrapper } = await fixture(t, { defaultTools: ["codemode"], selection: ["codemode"], onlyCodemode: true });
  assert.deepEqual(session.getActiveToolNames(), ["codemode"]);
  await writeCodemodeEnabled(false, path);
  await wrapper.send({ type: "reload" });
  assert.deepEqual(session.getActiveToolNames(), []);
  await writeCodemodeEnabled(true, path);
  await wrapper.send({ type: "reload" });
  assert.deepEqual(session.getActiveToolNames(), ["codemode"]);
});

test("official sandbox batches real reads and exposes only the selected result to the model", { timeout: 20000 }, async (t) => {
  const { root, run, requests, session, events } = await fixture(t);
  await writeFile(join(root, "a.md"), "# Alpha\nSECRET_BODY_A");
  await writeFile(join(root, "b.md"), "# Beta\nSECRET_BODY_B");
  const result = await run('const files = ["a.md", "b.md"]; const data = await Promise.all(files.map(path => tools.read({ path }))); return data.map(value => value.split("\\n")[0]);');
  assert.equal(result.isError, false, JSON.stringify(result));
  const text = result.content.filter((block) => block.type === "text").map((block) => block.text).join("\n");
  assert.match(text, /Script completed/);
  assert.match(text, /Alpha/);
  assert.match(text, /Beta/);
  assert.doesNotMatch(text, /SECRET_BODY/);
  assert.ok(!JSON.stringify(requests).includes("SECRET_BODY"), "intermediate file text is not injected into model context");
  const names = getCurrentTools(requests[0].messages).map((tool) => tool.name);
  for (const name of ["codemode", "read", "bash", "edit", "write"]) assert.ok(names.includes(name), `${name} is still declared in on mode`);
  assert.equal(events.filter((event) => event.type === "tool_execution_start" && event.toolName === "read" && event.parentToolCallId).length, 2);
  assert.equal(session.messages.filter((message) => message.role === "toolResult" && message.toolName === "read").length, 0);
});

test("codemode nested calls still pass the real automode guard; denied tools never execute", { timeout: 20000 }, async (t) => {
  const calls = [];
  const classified = [];
  const guarded = [];
  const config = buildEffectiveConfigFromSources({ inlineSettings: [{ autoMode: { log: { enabled: false } }, permissions: { deny: ["Bash(*)", "Edit(*)", "Write(*)"] } }] });
  const guard = createPiAutomode({
    loadConfig: () => config,
    saveClassifierModel: () => { throw new Error("no classifier settings should be persisted"); },
    classifyAction: async (_ctx, _config, action) => { classified.push(JSON.parse(action).toolName); return { decision: "allow", reason: "local mock", durationMs: 0 }; },
  });
  const { run, events } = await fixture(t, {
    guard,
    extension(pi) {
      pi.on("tool_call", (event) => { guarded.push(event); });
      for (const name of ["bash", "edit", "write"]) pi.registerTool({
        name, label: name, description: "Non-executing safety fixture", parameters: Type.Object({ command: Type.Optional(Type.String()), path: Type.Optional(Type.String()), content: Type.Optional(Type.String()), edits: Type.Optional(Type.Array(Type.Any())) }),
        async execute() { calls.push(name); return { content: [{ type: "text", text: "should not execute" }], details: undefined }; },
      });
    },
  });
  const result = await run('return await Promise.allSettled([tools.bash({ command: "echo fixture" }), tools.edit({ path: "fixture.txt", edits: [] }), tools.write({ path: "fixture.txt", content: "fixture" })]);');
  assert.equal(result.isError, false, "allSettled handles rejection without disguising nested failures");
  assert.match(JSON.stringify(result.content), /rejected/);
  assert.deepEqual(calls, []);
  assert.ok(classified.includes("codemode"), "the outer script still goes through classification");
  assert.deepEqual(classified.filter((name) => name !== "codemode"), [], "deterministic deny blocks nested calls before classification");
  for (const name of ["bash", "edit", "write"]) {
    assert.ok(guarded.some((event) => event.toolName === name && event.parentToolCallId));
    assert.ok(events.some((event) => event.type === "tool_execution_end" && event.toolName === name && event.parentToolCallId && event.isError));
  }
});

test("real SDK writes only after one-time approval and asks again for the next write", { timeout: 20000 }, async (t) => {
  const classified = [];
  const guard = createPiAutomode({
    loadConfig: () => buildEffectiveConfigFromSources({ inlineSettings: [{ autoMode: { log: { enabled: false } } }] }),
    classifyAction: async (_ctx, _config, action) => {
      const parsed = JSON.parse(action);
      classified.push(parsed);
      return parsed.toolName === "write"
        ? { decision: "block", tier: "soft_deny", reason: "Fixture write requires specific consent" }
        : { decision: "allow", tier: "none", reason: "Fixture orchestration allowed" };
    },
  });
  const { root, run, wrapper } = await fixture(t, { guard });
  const paths = [join(root, "approved.txt"), join(root, "declined.txt")];
  const requests = [], responses = [];
  wrapper.onEvent(event => {
    if (event.type !== "extension_ui_request" || event.method !== "confirm") return;
    const index = requests.length;
    requests.push(event);
    responses.push((async () => {
      assert.equal(event.title, "授权本次操作");
      assert.ok(event.message.includes(JSON.stringify(paths[index])));
      await assert.rejects(readFile(paths[index], "utf8"), { code: "ENOENT" }, "write must wait for the actual UI response");
      await wrapper.send({ type: "extension_ui_response", id: event.id, confirmed: index === 0 });
    })());
  });
  const approved = await run(`return await tools.write({ path: ${JSON.stringify(paths[0])}, content: "approved content" });`);
  assert.equal(approved.isError, false);
  assert.equal(await readFile(paths[0], "utf8"), "approved content");
  const declined = await run(`return await tools.write({ path: ${JSON.stringify(paths[1])}, content: "must not be written" });`);
  assert.equal(declined.isError, true);
  await Promise.all(responses);
  assert.equal(requests.length, 2, "the first response must not approve a later operation");
  assert.equal(classified.filter(action => action.toolName === "write").length, 2);
  await assert.rejects(readFile(paths[1], "utf8"), { code: "ENOENT" });
});

test("read-only preset does not make edit or write callable through codemode", { timeout: 20000 }, async (t) => {
  const { run, session, events } = await fixture(t, { selection: ["read", "grep", "find", "ls"] });
  for (const name of ["edit", "write", "bash"]) {
    const result = await run(`return await tools.${name}({});`);
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result.content), new RegExp(`tools\\.${name} does not exist`));
    assert.equal(session.getActiveToolNames().includes(name), false);
    assert.equal(events.some((event) => event.type === "tool_execution_start" && event.toolName === name), false);
  }
});

test("automode can reject the outer codemode script before any nested tool executes", { timeout: 20000 }, async (t) => {
  let executed = 0;
  const config = buildEffectiveConfigFromSources({ inlineSettings: [{ autoMode: { log: { enabled: false } } }] });
  const guard = createPiAutomode({ loadConfig: () => config,
    classifyAction: async () => ({ decision: "block", reason: "fixture classifier denial", durationMs: 0 }),
  });
  const { run, events } = await fixture(t, { guard, extension(pi) {
    pi.registerTool({ name: "fixture_step", label: "fixture", description: "local fixture", parameters: Type.Object({}),
      async execute() { executed += 1; return { content: [{ type: "text", text: "unexpected" }], details: undefined }; },
    });
  } });
  const result = await run('return await tools.fixture_step({});');
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result.content), /fixture classifier denial/);
  assert.equal(executed, 0);
  assert.equal(events.some((event) => event.parentToolCallId), false);
});

test("disabling built-in extensions prevents codemode registration", { timeout: 20000 }, async (t) => {
  const { session } = await fixture(t, { noExtensions: true });
  assert.equal(session.getAllTools().some((tool) => tool.name === "codemode"), false);
  assert.equal(session.getActiveToolNames().includes("codemode"), false);
});

test("official codemode switches are recomputed on every real session reload", { timeout: 20000 }, async (t) => {
  const { path, session, wrapper } = await fixture(t);
  const updateExtensions = async (enabled) => {
    const settings = JSON.parse(await readFile(path, "utf8"));
    await writeFile(path, JSON.stringify({ ...settings, officialPlugins: { ...settings.officialPlugins, codemode: enabled } }));
    await wrapper.send({ type: "reload" });
  };
  assert.equal(session.getAllTools().filter((tool) => tool.name === "codemode").length, 1);
  await updateExtensions(false);
  assert.equal(session.getAllTools().some((tool) => tool.name === "codemode"), false);
  assert.equal(session.getActiveToolNames().includes("codemode"), false);
  await updateExtensions(true);
  assert.equal(session.getAllTools().filter((tool) => tool.name === "codemode").length, 1);
  assert.equal(session.getActiveToolNames().includes("codemode"), true);
});

test("official disabled switch prevents desktop-filtered codemode registration at startup", { timeout: 20000 }, async (t) => {
  const { session } = await fixture(t, { officialPlugins: { codemode: false } });
  assert.equal(session.getAllTools().some((tool) => tool.name === "codemode"), false);
});

test("desktop reload updates disk extension code and resets module state even when the list changes", { timeout: 20000 }, async (t) => {
  const { root, wrapper, loader } = await fixture(t);
  const directory = join(root, "agent", "extensions");
  await mkdir(directory);
  const sourcePath = join(directory, "version.js");
  const source = (version) => `let loads = 0; export default function(pi) { loads++; pi.registerCommand("disk-version", { description: "${version}:" + loads, handler: async () => {} }); }`;
  const description = () => loader.getExtensions().extensions.flatMap((extension) => [...extension.commands.values()])
    .find((command) => command.name === "disk-version")?.description;
  await writeFile(sourcePath, source("v1"));
  await wrapper.send({ type: "reload" });
  assert.equal(description(), "v1:1");
  await wrapper.send({ type: "reload" });
  assert.equal(description(), "v1:1", "same-path module state is reset");
  await writeFile(sourcePath, source("v2"));
  await writeFile(join(directory, "second.js"), 'export default function(pi) { pi.registerCommand("second", { handler: async () => {} }); }');
  await wrapper.send({ type: "reload" });
  assert.equal(description(), "v2:1", "source and discovery changes take effect together");
  assert.deepEqual(loader.getExtensions().errors, []);
});

test("official codemode wins over a user disk copy on desktop reload", { timeout: 20000 }, async (t) => {
  const { root, wrapper, loader, session } = await fixture(t);
  const directory = join(root, "agent", "extensions");
  await mkdir(directory);
  const sourcePath = join(directory, "codemode.js");
  await writeFile(sourcePath, 'throw new Error("shadowed user codemode must never execute"); export default function() {}');
  await wrapper.send({ type: "reload" });
  assert.deepEqual(loader.getExtensions().errors, [], "shadowed source was not evaluated");
  assert.equal(session.getAllTools().filter((tool) => tool.name === "codemode").length, 1);
  assert.equal(loader.getExtensions().extensions.some((extension) => extension.path === official.entries.codemode), true, "official codemode wins over a user copy");
  await rm(sourcePath);
  await wrapper.send({ type: "reload" });
  assert.equal(session.getAllTools().filter((tool) => tool.name === "codemode").length, 1);
  assert.equal(loader.getExtensions().extensions.some((extension) => extension.path === official.entries.codemode), true);
});

test("desktop startup and settings UI use official discovery and the localized toggle", async () => {
  const rpc = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  assert.match(rpc, /filteredSubagentLoaderOptions\(resourceLoaderOptions, settingsManager\)/);
  const shared = await readFile(new URL("./extension-loader-options.ts", import.meta.url), "utf8");
  assert.match(shared, /readOfficialPlugins\(officialOptions\)/);
  assert.match(shared, /officialPluginEnabled\(plugin, options.agentDir\)/);
  const panel = await readFile(new URL("../components/SettingsPanel.tsx", import.meta.url), "utf8");
  const generalSettings = panel.match(/<GeneralSettings\b[^>]*\/>/)?.[0] ?? "";
  assert.match(generalSettings, /\bcwd=\{cwd\}/);
  assert.match(generalSettings, /\bsessionId=\{sessionId\}/);
  assert.match(generalSettings, /\bonSessionReloaded=\{onSessionReloaded\}/);
  const ui = await readFile(new URL("../components/GeneralSettings.tsx", import.meta.url), "utf8");
  assert.match(ui, /sendAgentCommand\(sessionId, \{ type: "reload" \}\)/);
  assert.match(ui, /load\("code", "\/api\/tools\/codemode"\)/);
  assert.match(ui, /fetch\(key === "code" \? "\/api\/tools\/codemode"/);
  assert.match(ui, /settingsUi\.cleanupTitle/);
  assert.match(ui, /cleanLocalArtifacts/);
  for (const locale of ["en", "zh-CN", "zh-TW"]) {
    const source = await readFile(new URL(`./i18n/messages/${locale}.ts`, import.meta.url), "utf8");
    for (const key of ["settings.enableCodemode", "settings.codemodeDescription"]) assert.ok(source.includes(`"${key}":`));
  }
});

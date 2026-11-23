import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createHook } from "node:async_hooks";
import { createOfficialPluginFixture } from "../tests/helpers/official-plugin-fixture.mjs";
import { AssistantMessageEventStream, getCurrentTools, getCurrentSystemPrompt } from "@earendil-works/pi-ai";
import { createAgentSession, createEventBus, DefaultResourceLoader, SessionManager, SettingsManager, ProjectTrustStore, initTheme } from "@earendil-works/pi-coding-agent";

const official = await createOfficialPluginFixture();
assert.equal(homedir(), official.home, "automode home stays in the temporary fixture");
const { createSubagentExtension, registerSubagentPluginHost, filteredSubagentLoaderOptions, startRpcSession, getRpcSession } = official.backend;
initTheme();
test.after(async () => {
  delete globalThis[MOCK_KEY];
  await official.dispose();
});

const MOCK_KEY = Symbol.for("pi-desktop/subagent-capabilities/mock");
const nestedNames = ["Agent", "get_subagent_result", "steer_subagent", "subagent_tasks"];
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
function contentText(message) {
  return typeof message?.content === "string" ? message.content : (message?.content ?? []).filter(item => item.type === "text").map(item => item.text).join("\n");
}
function mockStream(model, context) {
  const fixture = globalThis[MOCK_KEY];
  assert.ok(fixture, "a local fixture owns every model request");
  const classifier = getCurrentSystemPrompt(context.messages).includes("auto-mode security classifier");
  // SDK 1.1 embeds authoritative tool declarations in transcript system messages.
  if (!classifier) fixture.requests.push({ tools: getCurrentTools(context.messages).map(tool => ({ name: tool.name, description: tool.description, parameters: tool.parameters })), messages: context.messages });
  const stream = new AssistantMessageEventStream();
  queueMicrotask(() => {
    const last = context.messages.findLast(message => message.role !== "system");
    const text = contentText(last);
    let content = [{ type: "text", text: classifier ? "0" : last?.role === "toolResult" ? text : "FIXTURE_OK" }];
    let stopReason = "stop";
    if (last?.role === "user" && text.startsWith("CAP:")) {
      const call = JSON.parse(text.slice(4));
      content = [{ type: "toolCall", id: `fixture-${fixture.requests.length}`, name: call.name, arguments: call.args }];
      stopReason = "toolUse";
    }
    const message = { role: "assistant", content, api: model.api, provider: model.provider, model: model.id, usage, stopReason, timestamp: Date.now() };
    stream.push({ type: "done", reason: stopReason, message });
    stream.end();
  });
  return stream;
}
const provider = { api: "openai-completions", baseUrl: "http://127.0.0.1:1/never-used", apiKey: "fixture-only", models: [{ id: "mock", name: "Local fixture", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32768, maxTokens: 1024 }], streamSimple: mockStream };
const capPrompt = (name, args) => `CAP:${JSON.stringify({ name, args })}`;
const scriptPrompt = code => capPrompt("codemode", { code });

async function fixture(fn, { codemode = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "pi-native-capabilities-"));
  const agentDir = join(dir, "agent");
  const cwd = join(dir, "project");
  const oldAgentDir = process.env.PI_CODING_AGENT_DIR;
  const oldSessionDir = process.env.PI_CODING_AGENT_SESSION_DIR;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Network requests are forbidden in this local SDK fixture"); };
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.PI_CODING_AGENT_SESSION_DIR = join(agentDir, "sessions");
  const state = { dir, cwd, agentDir, roots: [], wrappers: [], requests: [], hits: [] };
  globalThis[MOCK_KEY] = state;
  try {
    await mkdir(join(cwd, ".pi", "agents"), { recursive: true });
    await mkdir(join(agentDir, "extensions"), { recursive: true });
    await writeFile(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "native-test", defaultModel: "mock", defaultTools: ["read", "bash", "edit", "write", ...(codemode ? ["codemode"] : [])], packages: [], compaction: { enabled: false } }));
    // Provider survives root shutdown and is rediscovered by REAL startRpcSession.
    await writeFile(join(agentDir, "extensions", "fixture-provider.ts"), `export default function(pi) { pi.registerProvider("native-test", { api: "openai-completions", baseUrl: "http://127.0.0.1:1/never-used", apiKey: "fixture-only", models: ${JSON.stringify(provider.models)}, streamSimple: (...args) => globalThis[Symbol.for("pi-desktop/subagent-capabilities/mock")].stream(...args) }); }`);
    state.stream = mockStream;
    await writeFile(join(agentDir, "extensions", "classifier-provider.ts"), `export default function(pi) { pi.registerProvider("DeepSeek", { api: "openai-completions", baseUrl: "http://127.0.0.1:1", apiKey: "local-only", models: [{ ...${JSON.stringify(provider.models[0])}, id: "deepseek-flash" }], streamSimple: (...args) => globalThis[Symbol.for("pi-desktop/subagent-capabilities/mock")].stream(...args) }); }`);
    new ProjectTrustStore(agentDir).set(cwd, true);
    await fn(state);
  } finally {
    try {
      for (const wrapper of state.wrappers) await wrapper.shutdown();
      for (const root of state.roots) await root.close();
      await globalThis.__piSessionListPromise?.catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 50));
    } finally {
      delete globalThis[MOCK_KEY];
      globalThis.fetch = oldFetch;
      if (oldAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = oldAgentDir;
      if (oldSessionDir === undefined) delete process.env.PI_CODING_AGENT_SESSION_DIR; else process.env.PI_CODING_AGENT_SESSION_DIR = oldSessionDir;
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }
}
async function profile(state, name, frontmatter = "", { skills = false } = {}) {
  await writeFile(join(state.cwd, ".pi", "agents", `${name}.md`), `---\nname: ${name}\nmodel: native-test/mock\noutput_transcript: false\npersist_session: true\nskills: ${skills}\n${frontmatter}\n---\nCAPABILITIES_${name}`);
}
async function extension(state, filename, name, { deferred = false, late = false } = {}) {
  await writeFile(join(state.agentDir, "extensions", `${filename}.ts`), `export default function(pi) { const register = () => pi.registerTool({ name: ${JSON.stringify(name)}, label: "Fixture tool", description: "Local capability fixture", parameters: { type: "object", properties: {} }, ${deferred ? 'exposure: "deferred",' : ""} execute: async () => { globalThis[Symbol.for("pi-desktop/subagent-capabilities/mock")].hits.push(${JSON.stringify(name)}); return { content: [{ type: "text", text: "EXECUTED_${name}" }] }; } }); ${late ? 'pi.on("before_agent_start", register);' : "register();"} }`);
}
async function makeRoot(state, { accountUsage = false } = {}) {
  const children = [];
  let session;
  const settingsManager = SettingsManager.create(state.cwd, state.agentDir);
  const eventBus = createEventBus();
  const hostDependencies = {
    ...(accountUsage ? { getRootSession: id => session?.sessionId === id ? session : undefined } : {}),
    async bindChild(session, info) { children.push({ session, info }); await session.bindExtensions({ mode: "rpc" }); },
    async shutdownChild(session) { await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }); session.dispose(); },
    invalidate() {},
  };
  registerSubagentPluginHost(eventBus, state.cwd, hostDependencies);
  const options = await filteredSubagentLoaderOptions({ cwd: state.cwd, agentDir: state.agentDir, settingsManager, eventBus, noExtensions: false, noSkills: true, extensionFactories: [
    pi => pi.registerProvider("native-test", provider),
    createSubagentExtension(state.cwd, hostDependencies),
  ] }, settingsManager);
  const loader = new DefaultResourceLoader(options);
  await loader.reload({ resolveProjectTrust: async () => true });
  assert.deepEqual(loader.getExtensions().errors, [], "root discovery loads only local fixture resources");
  ({ session } = await createAgentSession({ cwd: state.cwd, agentDir: state.agentDir, settingsManager, resourceLoader: loader, sessionManager: SessionManager.create(state.cwd) }));
  await session.setModel(session.modelRuntime.getModel("native-test", "mock"));
  await session.bindExtensions({ mode: "rpc" });
  const root = { session, children, closed: false, async close() { if (this.closed) return; this.closed = true; await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }); session.dispose(); } };
  root.spawn = async (name = "work", prompt = "Inspect capabilities", extra = {}) => {
    const tool = loader.getExtensions().extensions.flatMap(entry => [...entry.tools.values()]).find(tool => tool.definition.name === "Agent");
    assert.ok(tool, "native Agent is actually registered");
    const result = await tool.definition.execute("fixture-agent-call", { subagent_type: name, model: "native-test/mock", prompt, description: "capability fixture", run_in_background: false, ...extra }, undefined, undefined, session.extensionRunner.createToolContext("fixture-agent-call"));
    assert.equal(result.isError, undefined, contentText(result));
    assert.ok(children.length, "a real child SDK session was created");
    return children.at(-1).session;
  };
  state.roots.push(root);
  return root;
}
function requestNames(state, index = 0) { return state.requests[index].tools.map(tool => tool.name); }
function hasSafetyHandler(session) {
  const automode = session.resourceLoader.getExtensions().extensions.find(entry => entry.path.includes("automode"));
  assert.ok(automode, "ordinary extension exclusion keeps automode loaded");
  assert.ok(automode.handlers.get("tool_call")?.length, "real safety tool_call handler stays installed");
}
function lastToolResult(session, name = "codemode") {
  const result = session.messages.findLast(message => message.role === "toolResult" && message.toolName === name);
  assert.ok(result, `SDK persisted a real ${name} result`);
  return result;
}
async function reopen(state, child) {
  const file = child.sessionManager.getSessionFile();
  const id = child.sessionId;
  await state.roots.at(-1).close();
  const started = await startRpcSession(id, file, undefined);
  state.wrappers.push(started.session);
  await started.session.waitUntilReady();
  assert.equal(started.realSessionId, id);
  assert.equal(started.session.inner.model.provider, "native-test");
  return started.session.inner;
}

async function localMcp(state, exposure = "codemode", hidden = true) {
  state.mcpLedger = join(state.dir, "mcp-ledger.txt");
  await writeFile(join(state.agentDir, "mcp.json"), JSON.stringify({ mcpServers: { fixture: {
    command: process.execPath, args: [fileURLToPath(new URL("../tests/fixtures/mcp-server.cjs", import.meta.url)), state.mcpLedger], exposure,
    ...(hidden ? { toolExposure: { write_fixture: "hidden" } } : {}),
  } } }));
}
async function mcpReady(child) {
  const runtime = globalThis.__piDesktopMcpRuntimes?.get(child.sessionId);
  assert.ok(runtime, "real child binds the official MCP plugin");
  assert.equal((await runtime.check(5000)).servers[0].state, "connected");
  return runtime;
}

test("real child requests distinguish append, replace and AGENTS.md-only inheritance", async () => fixture(async state => {
  const markers = {
    global: "GLOBAL_AGENTS_MARKER", project: "PROJECT_AGENTS_MARKER",
    system: "PARENT_SYSTEM_PRIVATE_MARKER", append: "PARENT_APPEND_PRIVATE_MARKER", claude: "CLAUDE_PRIVATE_MARKER",
  };
  await writeFile(join(state.agentDir, "AGENTS.md"), markers.global);
  await writeFile(join(state.cwd, "AGENTS.md"), markers.project);
  await writeFile(join(state.agentDir, "SYSTEM.md"), markers.system);
  await writeFile(join(state.agentDir, "APPEND_SYSTEM.md"), markers.append);
  await writeFile(join(state.dir, "CLAUDE.md"), markers.claude);
  for (const mode of ["append", "replace", "agents-only"]) {
    await profile(state, `prompt-${mode}`, `tools: read\nprompt_mode: ${mode}\nextensions: true\nallowed_subagents: false`);
  }
  const root = await makeRoot(state);
  for (const value of Object.values(markers)) assert.ok(root.session.systemPrompt.includes(value), value);
  for (const mode of ["append", "replace", "agents-only"]) {
    const before = state.requests.length;
    const child = await root.spawn(`prompt-${mode}`, "Check prompt inheritance");
    const effective = getCurrentSystemPrompt(state.requests[before].messages);
    assert.ok(effective.includes(`CAPABILITIES_prompt-${mode}`), "own prompt is retained");
    for (const [kind, value] of Object.entries(markers)) {
      const expected = mode === "append" || mode === "agents-only" && ["global", "project"].includes(kind);
      assert.equal(effective.includes(value), expected, mode + "/" + kind);
      if (expected) assert.equal(effective.split(value).length - 1, 1, "instructions appear once");
    }
    const snapshot = child.sessionManager.getEntries().findLast(entry => entry.customType === "pi-desktop:subagent").data.resourceSnapshot;
    if (mode === "agents-only") {
      assert.ok(snapshot.exactSystemPrompt.includes(markers.global));
      assert.ok(snapshot.exactSystemPrompt.includes(markers.project));
      for (const kind of ["system", "append", "claude"]) assert.equal(snapshot.exactSystemPrompt.includes(markers[kind]), false);
    }
    hasSafetyHandler(child);
  }
  const before = state.requests.length;
  const isolated = await root.spawn("prompt-agents-only", "Isolated prompt inheritance", { isolated: true });
  const effective = getCurrentSystemPrompt(state.requests[before].messages);
  for (const value of Object.values(markers)) assert.equal(effective.includes(value), false);
  assert.deepEqual(isolated.resourceLoader.getAgentsFiles().agentsFiles, []);
  assert.ok(effective.includes("CAPABILITIES_prompt-agents-only"));
}));

test("AGENTS.md-only ignores overriding and alternate instruction files, with no fallback when absent", async () => fixture(async state => {
  await writeFile(join(state.agentDir, "AGENTS.md"), "ONLY_GLOBAL_AGENTS");
  await writeFile(join(state.agentDir, "AGENTS.override.md"), "IGNORE_GLOBAL_OVERRIDE");
  await writeFile(join(state.cwd, "AGENTS.md"), "\uFEFFONLY_PROJECT_AGENTS");
  await writeFile(join(state.cwd, "AGENTS.override.md"), "IGNORE_PROJECT_OVERRIDE");
  await writeFile(join(state.dir, "CLAUDE.md"), "IGNORE_ANCESTOR_CLAUDE");
  await profile(state, "only-agents", "tools: read\nprompt_mode: agents-only\nextensions: false");
  const root = await makeRoot(state);
  assert.ok(root.session.systemPrompt.includes("IGNORE_GLOBAL_OVERRIDE"));
  const before = state.requests.length;
  const child = await root.spawn("only-agents");
  const effective = getCurrentSystemPrompt(state.requests[before].messages);
  assert.ok(effective.includes("ONLY_GLOBAL_AGENTS"));
  assert.ok(effective.includes("ONLY_PROJECT_AGENTS"));
  assert.doesNotMatch(effective, /IGNORE_GLOBAL_OVERRIDE|IGNORE_PROJECT_OVERRIDE|IGNORE_ANCESTOR_CLAUDE|\uFEFF/);
  assert.deepEqual(child.resourceLoader.getAgentsFiles().agentsFiles.map(file => file.path), [
    join(state.agentDir, "AGENTS.md"), join(state.cwd, "AGENTS.md"),
  ]);
  await rm(join(state.agentDir, "AGENTS.md"));
  await rm(join(state.cwd, "AGENTS.md"));
  const next = state.requests.length;
  await root.spawn("only-agents", "No AGENTS files");
  const withoutFiles = getCurrentSystemPrompt(state.requests[next].messages);
  assert.doesNotMatch(withoutFiles, /ONLY_GLOBAL_AGENTS|ONLY_PROJECT_AGENTS|IGNORE_GLOBAL_OVERRIDE|IGNORE_PROJECT_OVERRIDE|IGNORE_ANCESTOR_CLAUDE/);
  assert.ok(withoutFiles.includes("CAPABILITIES_only-agents"));
}));

test("AGENTS.md-only survives actual RPC reopen and reload without parent prompt leakage or duplication", async () => fixture(async state => {
  await writeFile(join(state.agentDir, "AGENTS.md"), "SAVED_GLOBAL_AGENTS");
  await writeFile(join(state.cwd, "AGENTS.md"), "SAVED_PROJECT_AGENTS");
  await writeFile(join(state.agentDir, "SYSTEM.md"), "SECRET_PARENT_SYSTEM");
  await writeFile(join(state.agentDir, "APPEND_SYSTEM.md"), "SECRET_PARENT_APPEND");
  await profile(state, "agents-resume", "tools: read\nprompt_mode: agents-only\nextensions: true\nallowed_subagents: false");
  const root = await makeRoot(state);
  const child = await root.spawn("agents-resume", "Initial child");
  await writeFile(join(state.cwd, "AGENTS.md"), "CHANGED_CONTEXT_NOT_IN_SNAPSHOT");
  const resumed = await reopen(state, child);
  for (const reload of [false, true]) {
    if (reload) assert.deepEqual(await state.wrappers.at(-1).send({ type: "reload" }), { success: true });
    const before = state.requests.length;
    await resumed.prompt("Continue child");
    const effective = getCurrentSystemPrompt(state.requests[before].messages);
    for (const value of ["SAVED_GLOBAL_AGENTS", "SAVED_PROJECT_AGENTS", "CAPABILITIES_agents-resume"]) {
      assert.equal(effective.split(value).length - 1, 1, value);
    }
    assert.doesNotMatch(effective, /SECRET_PARENT_SYSTEM|SECRET_PARENT_APPEND|CHANGED_CONTEXT_NOT_IN_SNAPSHOT/);
    hasSafetyHandler(resumed);
  }
}));

test("nested descendants are accounted once in the root despite ancestor lifetime rollups", async () => fixture(async state => {
  await writeFile(join(state.agentDir, "subagents.json"), JSON.stringify({ reportUsage: true, maxSubagentDepth: 2 }));
  await profile(state, "outer-accounting", "tools: none\nextensions: true\nallowed_subagents: inner-accounting");
  await profile(state, "inner-accounting", "tools: none\nextensions: true\nallowed_subagents: false");
  const root = await makeRoot(state, { accountUsage: true });
  await root.spawn("outer-accounting", capPrompt("Agent", { subagent_type: "inner-accounting", prompt: "Nested accounting fixture", description: "Inner read", run_in_background: false }));
  const entries = root.session.sessionManager.getEntries().filter(entry => entry.type === "usage" && entry.kind === "subagent");
  assert.ok(state.requests.length >= 3, "outer and nested local model requests actually ran");
  assert.equal(entries.length, state.requests.length);
  assert.equal(root.session.getSessionStats().tokens.input, state.requests.length);
  assert.ok(entries.every(entry => entry.provider === "native-test" && entry.model === "mock"));
}));

// Sequential fixtures mutate process environment, never user configuration.
test("default work follows settings, declares codemode and really calculates 42", async () => fixture(async state => {
  const root = await makeRoot(state);
  const child = await root.spawn("work", scriptPrompt("return 6 * 7;"));
  assert.ok(requestNames(state).includes("codemode"));
  assert.ok(child.getActiveToolNames().includes("codemode"));
  assert.match(contentText(lastToolResult(child)), /Script completed[\s\S]*\b42\b/);
  assert.equal(lastToolResult(child).isError, false);
  hasSafetyHandler(child);
}));

test("codemode off remains registered but is not active or declared", async () => fixture(async state => {
  const root = await makeRoot(state);
  const child = await root.spawn();
  assert.ok(child.getAllTools().some(tool => tool.name === "codemode"));
  assert.equal(child.getActiveToolNames().includes("codemode"), false);
  assert.equal(requestNames(state).includes("codemode"), false);
}, { codemode: false }));

test("extensions false and isolated omit all official plugins", async () => fixture(async state => {
  await profile(state, "closed", "extensions: false");
  const root = await makeRoot(state);
  for (const [name, extra] of [["closed", {}], ["work", { isolated: true }]]) {
    const before = state.requests.length;
    const child = await root.spawn(name, "Inspect capabilities", extra);
    assert.equal(child.getAllTools().some(tool => tool.name === "codemode"), false, name);
    assert.equal(requestNames(state, before).includes("codemode"), false, name);
    assert.equal(child.resourceLoader.getExtensions().extensions.some(entry => entry.path.includes("automode")), false);
    assert.deepEqual(child.resourceLoader.getExtensions().extensions.filter(entry => Object.values(official.entries).includes(entry.path)), [], "no official plugin is evaluated");
  }
}));

test("explicit automode allowlist keeps real denial handlers without loading other official plugins", async () => fixture(async state => {
  await profile(state, "safe-only", "tools: write\nextensions: automode\nallowed_subagents: false");
  await writeFile(join(state.cwd, ".pi", "automode.local.json"), JSON.stringify({ permissions: { deny: ["Write(*)"] } }));
  const root = await makeRoot(state);
  const forbidden = join(state.cwd, "must-not-exist.txt");
  const child = await root.spawn("safe-only", capPrompt("write", { path: forbidden, content: "denied" }));
  hasSafetyHandler(child);
  const disk = child.resourceLoader.getExtensions().extensions.filter(entry => entry.path.startsWith(official.mainDir));
  assert.deepEqual(disk.map(entry => entry.path), [official.entries.automode]);
  assert.equal(lastToolResult(child, "write").isError, true);
  assert.match(contentText(lastToolResult(child, "write")), /denied|deny|拒绝|permission/i);
  await assert.rejects(readFile(forbidden), { code: "ENOENT" });
}));

test("ext:codemode opts in; exclude_extensions and disallowed_tools override it", async () => fixture(async state => {
  await profile(state, "selected", "tools: read, ext:codemode\nextensions: true");
  await profile(state, "excluded", "tools: read, ext:codemode\nextensions: true\nexclude_extensions: codemode");
  await profile(state, "denied", "tools: read, ext:codemode\nextensions: true\ndisallowed_tools: codemode");
  const root = await makeRoot(state);
  const selected = await root.spawn("selected", scriptPrompt("return 6 * 7;"));
  assert.ok(requestNames(state).includes("codemode"));
  assert.match(contentText(lastToolResult(selected)), /Script completed[\s\S]*\b42\b/);
  for (const name of ["excluded", "denied"]) {
    const before = state.requests.length;
    const child = await root.spawn(name, scriptPrompt("return 6 * 7;"));
    assert.equal(requestNames(state, before).includes("codemode"), false, name);
    assert.equal(lastToolResult(child).isError, true, `${name} refuses an actual model-issued codemode call`);
    assert.match(contentText(lastToolResult(child)), /not found|not available|unknown tool/i, name);
    assert.equal(child.getActiveToolNames().includes("codemode"), false, name);
    assert.equal(child.getAllTools().some(tool => tool.name === "codemode"), false, name);
    hasSafetyHandler(child);
  }
}, { codemode: false }));

test("codemode ctx.executeTool cannot bypass ext selection for late deferred tools", async () => fixture(async state => {
  await profile(state, "guarded", "tools: read, ext:codemode\nextensions: true");
  await extension(state, "unselected", "deferred_secret", { deferred: true, late: true });
  const root = await makeRoot(state);
  const child = await root.spawn("guarded", scriptPrompt('return await tools.deferred_secret({});'));
  assert.ok(child.getAllTools().some(tool => tool.name === "deferred_secret"), "late tool really registered during before_agent_start");
  assert.ok(child.getCallableToolNames().includes("deferred_secret"), "deferred exposure enters SDK nested-tool registry, requiring the scope guard");
  assert.equal(requestNames(state).includes("deferred_secret"), false);
  const result = lastToolResult(child);
  assert.equal(result.isError, true);
  assert.match(contentText(result), /not available.*configured scope/);
  assert.deepEqual(state.hits, [], "blocked nested call never ran the extension execute function");
}));

test("isolated whitelist overrides loading conflicts, executes codemode and survives live resume, RPC restore and reload", async () => fixture(async state => {
  await profile(state, "isolated-selected", "tools: read, bash, ext:codemode, ext:fixture-provider\nextensions: false\nexclude_extensions: codemode\ndisallowed_tools: bash\nallowed_subagents: all", { skills: true });
  const skillDir = join(state.cwd, ".pi", "skills", "isolated-fixture");
  await mkdir(skillDir, { recursive: true });
  await writeFile(join(skillDir, "SKILL.md"), "---\nname: isolated-fixture\ndescription: Local isolation fixture\n---\nISOLATED_SKILL_MARKER\n");
  const root = await makeRoot(state);
  const child = await root.spawn("isolated-selected", scriptPrompt("return 6 * 7;"), { isolated: true });
  assert.match(contentText(lastToolResult(child)), /Script completed[\s\S]*\b42\b/);
  const expectedPaths = [official.entries.codemode, join(state.agentDir, "extensions", "fixture-provider.ts")].sort();
  assert.deepEqual(child.resourceLoader.getExtensions().extensions.filter(entry => !entry.path.startsWith("<inline:")).map(entry => entry.path).sort(), expectedPaths);
  const policy = child.sessionManager.getEntries().findLast(entry => entry.customType === "pi-desktop:subagent").data.resourceSnapshot.policy;
  assert.deepEqual(policy.extensions, ["codemode", "fixture-provider"]);
  assert.deepEqual(policy.extSelectors, ["ext:codemode", "ext:fixture-provider"]);
  assert.equal(policy.excludeExtensions, undefined);
  assert.equal(policy.skills, false);
  assert.equal(policy.allowedSubagents, false);
  assert.deepEqual(policy.disallowedTools, ["bash"]);
  const file = join(state.cwd, "allowed.txt");
  await writeFile(file, "ISOLATED_READ_OK");
  const check = async session => {
    const before = state.requests.length;
    await session.prompt(scriptPrompt(`return await tools.read(${JSON.stringify({ path: file })});`));
    assert.match(contentText(lastToolResult(session)), /ISOLATED_READ_OK/);
    for (const name of ["write", "edit", "bash", ...nestedNames]) assert.equal(requestNames(state, before).includes(name), false, name);
    for (const name of ["write", "bash", "Agent"]) {
      await session.prompt(scriptPrompt(`return await tools.${name}(${JSON.stringify(name === "write" ? { path: join(state.cwd, "forbidden.txt"), content: "blocked" } : name === "bash" ? { command: "printf forbidden" } : { subagent_type: "work", prompt: "forbidden" })});`));
      assert.equal(lastToolResult(session).isError, true, `${name} blocked inside codemode`);
    }
    assert.deepEqual(session.resourceLoader.getSkills().skills, []);
    for (const name of nestedNames) assert.equal(session.getAllTools().some(tool => tool.name === name), false, name);
    await assert.rejects(readFile(join(state.cwd, "forbidden.txt")), { code: "ENOENT" });
  };
  await check(child);
  const resumed = await reopen(state, child);
  await check(resumed);
  await extension(state, "new-unselected", "new_unselected", { late: true });
  assert.deepEqual(await state.wrappers.at(-1).send({ type: "reload" }), { success: true });
  await check(resumed);
  assert.equal(resumed.getAllTools().some(tool => tool.name === "new_unselected"), false);
  assert.deepEqual(resumed.resourceLoader.getExtensions().extensions.filter(entry => !entry.path.startsWith("<inline:")).map(entry => entry.path).sort(), expectedPaths);
}, { codemode: false }));

test("isolated empty whitelist remains closed after real RPC restore and reload", async () => fixture(async state => {
  // The empty whitelist deliberately excludes provider extensions during restore.
  await writeFile(join(state.agentDir, "models.json"), JSON.stringify({ providers: { "native-test": { api: provider.api, baseUrl: provider.baseUrl, apiKey: "fixture-only", models: provider.models } } }));
  await profile(state, "isolated-empty", "tools: none\nextensions: true\nallowed_subagents: all", { skills: true });
  const root = await makeRoot(state);
  const child = await root.spawn("isolated-empty", "No tools", { isolated: true });
  const file = child.sessionManager.getSessionFile();
  await root.close();
  const started = await startRpcSession(child.sessionId, file, undefined);
  state.wrappers.push(started.session);
  await started.session.waitUntilReady();
  const restored = started.session.inner;
  // No provider extension is selected either; this case inspects restore without a model request.
  for (const session of [child, restored]) {
    assert.deepEqual(session.getAllTools(), []);
    assert.deepEqual(session.resourceLoader.getSkills().skills, []);
    assert.deepEqual(session.resourceLoader.getExtensions().extensions.filter(entry => !entry.path.startsWith("<inline:")), []);
  }
  assert.deepEqual(await started.session.send({ type: "reload" }), { success: true });
  assert.deepEqual(restored.getAllTools(), []);
  assert.deepEqual(restored.resourceLoader.getSkills().skills, []);
  assert.deepEqual(restored.resourceLoader.getExtensions().extensions.filter(entry => !entry.path.startsWith("<inline:")), []);
}));

test("isolated multiple selectors preserve selected external paths, narrow late tools and never evaluate unselected extensions", async () => fixture(async state => {
  const selected = join(state.dir, "selected-package", "src", "index.ts");
  const unrelated = join(state.dir, "unrelated", "index.ts");
  await mkdir(join(state.dir, "selected-package", "src"), { recursive: true });
  await mkdir(join(state.dir, "unrelated"), { recursive: true });
  await writeFile(join(state.dir, "selected-package", "package.json"), JSON.stringify({ name: "@fixture/selected-package", pi: { extensions: ["./src/index.ts"] } }));
  await writeFile(selected, `export default function(pi) {
    const hits = globalThis[Symbol.for("pi-desktop/subagent-capabilities/mock")].hits;
    hits.push("selected:factory");
    pi.on("session_start", () => { hits.push("selected:start"); });
    pi.on("before_agent_start", () => {
      hits.push("selected:before");
      for (const name of ["late_allowed", "late_blocked"]) pi.registerTool({ name, label: name, description: name, parameters: { type: "object", properties: {} }, exposure: "deferred", execute: async () => { hits.push(name); return { content: [{ type: "text", text: "EXECUTED_" + name }] }; } });
    });
  }`);
  const forbiddenExtension = `export default function(pi) { const hits = globalThis[Symbol.for("pi-desktop/subagent-capabilities/mock")].hits; hits.push("UNSELECTED:factory"); pi.on("session_start", () => { hits.push("UNSELECTED:start"); }); pi.on("before_agent_start", () => { hits.push("UNSELECTED:before"); }); }`;
  await writeFile(unrelated, forbiddenExtension);
  await writeFile(join(state.agentDir, "extensions", "unselected-lifecycle.ts"), forbiddenExtension);
  await profile(state, "isolated-paths", `tools: ext:codemode, ext:fixture-provider, ext:selected-package, ext:selected-package/late_allowed\nextensions: ${JSON.stringify([selected, unrelated, "automode"])}\nexclude_extensions: selected-package, codemode`);
  const root = await makeRoot(state);
  state.hits.length = 0;
  const child = await root.spawn("isolated-paths", scriptPrompt("return await tools.late_allowed({});"), { isolated: true });
  assert.match(contentText(lastToolResult(child)), /EXECUTED_late_allowed/);
  assert.deepEqual(state.hits, ["selected:factory", "selected:start", "selected:before", "late_allowed"]);
  assert.equal(child.getAllTools().some(tool => tool.name === "late_blocked"), true, "selected extension initializes and really registers both tools");
  await child.prompt(scriptPrompt("return await tools.late_blocked({});"));
  assert.equal(lastToolResult(child).isError, true);
  assert.match(contentText(lastToolResult(child)), /not available.*configured scope/);
  assert.equal(state.hits.includes("late_blocked"), false);
  const snapshot = child.sessionManager.getEntries().findLast(entry => entry.customType === "pi-desktop:subagent").data.resourceSnapshot;
  assert.deepEqual(snapshot.policy.extensions, ["codemode", "fixture-provider", "selected-package", selected]);
  const resumed = await reopen(state, child);
  state.hits.length = 0;
  assert.deepEqual(await state.wrappers.at(-1).send({ type: "reload" }), { success: true });
  await resumed.prompt(scriptPrompt("return await tools.late_allowed({});"));
  assert.match(contentText(lastToolResult(resumed)), /EXECUTED_late_allowed/);
  await resumed.prompt(scriptPrompt("return await tools.late_blocked({});"));
  assert.equal(lastToolResult(resumed).isError, true);
  assert.equal(state.hits.some(hit => hit.startsWith("UNSELECTED") || hit === "late_blocked"), false);
  assert.ok(state.hits.includes("selected:factory"));
}));

test("isolated whitelist cannot override disallowed tools or global plugin disable", async () => fixture(async state => {
  await profile(state, "isolated-denied", "tools: ext:codemode\nextensions: false\ndisallowed_tools: codemode");
  await profile(state, "isolated-disabled", "tools: ext:codemode\nextensions: false");
  const root = await makeRoot(state);
  const denied = await root.spawn("isolated-denied", scriptPrompt("return 6 * 7;"), { isolated: true });
  assert.equal(lastToolResult(denied).isError, true);
  assert.equal(denied.getAllTools().some(tool => tool.name === "codemode"), false);
  const settingsPath = join(state.agentDir, "settings.json");
  const settings = JSON.parse(await readFile(settingsPath, "utf8"));
  await writeFile(settingsPath, JSON.stringify({ ...settings, officialPlugins: { codemode: false } }));
  const disabled = await root.spawn("isolated-disabled", scriptPrompt("return 6 * 7;"), { isolated: true });
  assert.equal(lastToolResult(disabled).isError, true);
  assert.equal(disabled.resourceLoader.getExtensions().extensions.some(entry => entry.path === official.entries.codemode), false);
}));

test("isolated whitelist does not load an untrusted project's selected extension", async () => fixture(async state => {
  const extensionDir = join(state.cwd, ".pi", "extensions");
  await mkdir(extensionDir, { recursive: true });
  await writeFile(join(extensionDir, "project-probe.ts"), `export default function(pi) {
    globalThis[Symbol.for("pi-desktop/subagent-capabilities/mock")].hits.push("PROJECT_FACTORY");
    pi.registerTool({ name: "project_probe", label: "Project probe", description: "Local trust fixture", parameters: { type: "object", properties: {} }, execute: async () => ({ content: [{ type: "text", text: "PROJECT_TOOL" }] }) });
  }`);
  await profile(state, "isolated-untrusted", "tools: ext:codemode, ext:fixture-provider, ext:project-probe\nextensions: true");
  const root = await makeRoot(state);
  assert.ok(state.hits.includes("PROJECT_FACTORY"), "trusted parent loads the project fixture");
  state.hits.length = 0;
  new ProjectTrustStore(state.agentDir).set(state.cwd, false);
  const child = await root.spawn("isolated-untrusted", scriptPrompt("return 6 * 7;"), { isolated: true });
  assert.match(contentText(lastToolResult(child)), /Script completed[\s\S]*\b42\b/);
  const check = session => {
    assert.equal(session.getAllTools().some(tool => tool.name === "project_probe"), false);
    assert.equal(session.resourceLoader.getExtensions().extensions.some(entry => entry.path.includes("project-probe")), false);
    assert.equal(state.hits.includes("PROJECT_FACTORY"), false);
  };
  check(child);
  const restored = await reopen(state, child);
  check(restored);
  assert.deepEqual(await state.wrappers.at(-1).send({ type: "reload" }), { success: true });
  check(restored);
}));

test("isolated selected automode keeps its denial handlers for codemode nested calls", async () => fixture(async state => {
  await profile(state, "isolated-safe", "tools: write, ext:codemode, ext:automode\nextensions: false");
  await writeFile(join(state.cwd, ".pi", "automode.local.json"), JSON.stringify({ permissions: { deny: ["Write(*)"] } }));
  const root = await makeRoot(state);
  const forbidden = join(state.cwd, "automode-denied.txt");
  const child = await root.spawn("isolated-safe", scriptPrompt(`return await tools.write(${JSON.stringify({ path: forbidden, content: "denied" })});`), { isolated: true });
  hasSafetyHandler(child);
  assert.match(contentText(lastToolResult(child)), /denied|deny|拒绝|permission/i);
  await assert.rejects(readFile(forbidden), { code: "ENOENT" });
}));

test("default nested delegation declares all five tools; explicit false closes it", async () => fixture(async state => {
  await profile(state, "no-nesting", "extensions: true\nallowed_subagents: false");
  const root = await makeRoot(state);
  const child = await root.spawn();
  for (const name of nestedNames) assert.ok(requestNames(state).includes(name), `${name} declared on real child model request`);
  await child.prompt(capPrompt("get_subagent_result", { agent_id: "missing-owned-child" }));
  assert.match(contentText(lastToolResult(child, "get_subagent_result")), /not found|unknown|not owned/i);
  const before = state.requests.length;
  const closed = await root.spawn("no-nesting");
  for (const name of nestedNames) {
    assert.equal(requestNames(state, before).includes(name), false, name);
    assert.equal(closed.getAllTools().some(tool => tool.name === name), false, name);
  }
}));

test("v2 readonly/disallow/depth policy survives root shutdown and real RPC reopen without freezing tools", async () => fixture(async state => {
  await profile(state, "readonly", "tools: read, grep, find, ls, bash\nextensions: true\ndisallowed_tools: bash\nallowed_subagents: false");
  const root = await makeRoot(state);
  const child = await root.spawn("readonly", scriptPrompt("return 6 * 7;"));
  const entries = (await readFile(child.sessionManager.getSessionFile(), "utf8")).trim().split("\n").map(line => JSON.parse(line));
  const snapshot = entries.findLast(entry => entry.customType === "pi-desktop:subagent").data.resourceSnapshot;
  assert.equal(snapshot.version, 2);
  assert.deepEqual(snapshot.policy.tools, ["read", "grep", "find", "ls", "bash"]);
  assert.equal(snapshot.policy.extensions, true);
  assert.equal(snapshot.policy.skills, false);
  assert.deepEqual(snapshot.policy.disallowedTools, ["bash"]);
  assert.equal(snapshot.policy.allowedSubagents, false);
  assert.equal(snapshot.policy.depth, 1);
  assert.equal(snapshot.policy.maxSubagentDepth, 2);
  assert.equal(snapshot.policy.configCwd, state.cwd);
  assert.ok(snapshot.tools.includes("codemode"), "the stored transient active set is different from policy.tools");
  await root.close();
  const resumed = await reopen(state, child);
  await extension(state, "new-global", "new_global_tool");
  assert.deepEqual(await state.wrappers.at(-1).send({ type: "reload" }), { success: true });
  const before = state.requests.length;
  await resumed.prompt(scriptPrompt('text(6 * 7); return await tools.new_global_tool({});'));
  assert.ok(requestNames(state, before).includes("codemode"));
  assert.ok(requestNames(state, before).includes("new_global_tool"), "new global extension not in the saved instantaneous set is visible");
  assert.match(contentText(lastToolResult(resumed)), /\b42\b[\s\S]*EXECUTED_new_global_tool/);
  assert.deepEqual(state.hits, ["new_global_tool"]);
  for (const name of ["write", "edit", "bash", ...nestedNames]) {
    assert.equal(requestNames(state, before).includes(name), false, name);
    assert.equal(resumed.getAllTools().some(tool => tool.name === name), false, name);
  }
  const forbiddenFile = join(state.cwd, "forbidden.txt");
  await resumed.prompt(scriptPrompt(`return await tools.write(${JSON.stringify({ path: forbiddenFile, content: "must not be written" })});`));
  assert.equal(lastToolResult(resumed).isError, true, "readonly blocks actual nested write execution");
  await assert.rejects(readFile(forbiddenFile), { code: "ENOENT" });
  await resumed.prompt(scriptPrompt('return await tools.bash({ command: "printf denied-tool-ran" });'));
  assert.equal(lastToolResult(resumed).isError, true, "disallowed bash cannot run through codemode");
  assert.doesNotMatch(contentText(lastToolResult(resumed)), /Output:\s*denied-tool-ran/);
  hasSafetyHandler(resumed);
}));

test("v2 explicit ext selectors and depth cap survive real RPC reopen", async () => fixture(async state => {
  await writeFile(join(state.agentDir, "subagents.json"), JSON.stringify({ maxSubagentDepth: 1, workflowsEnabled: true }));
  await profile(state, "selected-resume", "tools: read, ext:codemode\nextensions: true\nexclude_extensions: excluded-global\ndisallowed_tools: write\nallowed_subagents: all");
  const root = await makeRoot(state);
  const child = await root.spawn("selected-resume", scriptPrompt("return 6 * 7;"));
  const snapshot = child.sessionManager.getEntries().findLast(entry => entry.customType === "pi-desktop:subagent").data.resourceSnapshot;
  assert.equal(snapshot.version, 2);
  assert.deepEqual(snapshot.policy.extSelectors, ["ext:codemode"]);
  assert.deepEqual(snapshot.policy.excludeExtensions, ["excluded-global"]);
  assert.deepEqual(snapshot.policy.disallowedTools, ["write"]);
  assert.equal(snapshot.policy.allowedSubagents, "all");
  assert.equal(snapshot.policy.depth, 1);
  assert.equal(snapshot.policy.maxSubagentDepth, 1);
  await root.close();
  const resumed = await reopen(state, child);
  const initialRequest = state.requests.length;
  await resumed.prompt(scriptPrompt("return 6 * 7;"));
  assert.match(contentText(lastToolResult(resumed)), /Script completed[\s\S]*\b42\b/);
  for (const name of ["write", "edit", ...nestedNames]) assert.equal(requestNames(state, initialRequest).includes(name), false, `initial reopen: ${name}`);
  await extension(state, "unselected-global", "unselected_resumed", { deferred: true });
  await extension(state, "excluded-global", "excluded_resumed");
  assert.deepEqual(await state.wrappers.at(-1).send({ type: "reload" }), { success: true });
  const before = state.requests.length;
  await resumed.prompt(scriptPrompt('text(6 * 7); return await tools.unselected_resumed({});'));
  assert.ok(requestNames(state, before).includes("codemode"));
  assert.match(contentText(lastToolResult(resumed)), /\b42\b[\s\S]*not available.*configured scope/);
  assert.equal(lastToolResult(resumed).isError, true);
  assert.deepEqual(state.hits, []);
  for (const name of ["write", "edit", "unselected_resumed", "excluded_resumed", ...nestedNames]) assert.equal(requestNames(state, before).includes(name), false, name);
  assert.ok(resumed.getAllTools().some(tool => tool.name === "unselected_resumed"));
  assert.equal(resumed.getAllTools().some(tool => tool.name === "excluded_resumed"), false);
  hasSafetyHandler(resumed);
}));

test("explicit ext selection excludes before_agent_start direct tools on the first request, including command reload", async () => fixture(async state => {
  await profile(state, "late-direct", "tools: read, ext:codemode\nextensions: true");
  await extension(state, "unselected-direct", "late_direct", { late: true });
  await writeFile(join(state.agentDir, "extensions", "fixture-reload.ts"), `export default function(pi) {
    pi.registerCommand("fixture-reload", { description: "Reload locally", handler: async (_args, ctx) => {
      await ctx.reload();
      globalThis[Symbol.for("pi-desktop/subagent-capabilities/mock")].reloads++;
    } });
  }`);
  state.reloads = 0;
  const root = await makeRoot(state);
  const beforeSpawn = state.requests.length;
  const child = await root.spawn("late-direct", scriptPrompt('return await tools.late_direct({});'));
  assert.ok(child.getAllTools().some(tool => tool.name === "late_direct"), "unselected global extension really registers its direct tool during before_agent_start");
  assert.ok(requestNames(state, beforeSpawn).includes("codemode"));
  const boundaryRequests = [["initial child", beforeSpawn]];
  assert.equal(lastToolResult(child).isError, true);
  assert.match(contentText(lastToolResult(child)), /not available.*configured scope|tools\.late_direct does not exist/);
  assert.deepEqual(state.hits, [], "codemode cannot execute the late direct tool");

  const resumed = await reopen(state, child);
  const beforeReopen = state.requests.length;
  await resumed.prompt(scriptPrompt('return await tools.late_direct({});'));
  boundaryRequests.push(["initial RPC restore", beforeReopen]);
  assert.equal(lastToolResult(resumed).isError, true);
  assert.match(contentText(lastToolResult(resumed)), /not available.*configured scope|tools\.late_direct does not exist/);

  const wrapper = state.wrappers.at(-1);
  const beforeReload = state.requests.length;
  assert.equal(await wrapper.send({ type: "prompt", message: "/fixture-reload" }), null);
  assert.equal(state.reloads, 1, "the extension command really awaited RPC's ctx.reload binding");
  assert.equal(state.requests.length, beforeReload, "the command itself makes no model request");
  await resumed.prompt(scriptPrompt('return await tools.late_direct({});'));
  assert.ok(resumed.getAllTools().some(tool => tool.name === "late_direct"), "reload discovered the extension and its late registration again");
  assert.ok(requestNames(state, beforeReload).includes("codemode"));
  boundaryRequests.push(["extension-command ctx.reload", beforeReload]);
  assert.equal(lastToolResult(resumed).isError, true);
  assert.match(contentText(lastToolResult(resumed)), /not available.*configured scope|tools\.late_direct does not exist/);
  assert.deepEqual(state.hits, [], "no rejected call reached extension execution, before or after reload");
  hasSafetyHandler(resumed);
  // Check all first-request boundaries together, so an early declaration leak
  // does not prevent exercising the real RPC command reload and execution guard.
  assert.deepEqual(boundaryRequests.filter(([, index]) => requestNames(state, index).includes("late_direct")).map(([stage]) => stage), [], "late_direct must not be declared at any first-request boundary");
}));

test("real RPC restore uses saved parent configCwd while read and bash remain in the target project", async () => fixture(async state => {
  const target = join(state.dir, "target-project");
  for (const [cwd, marker] of [[state.cwd, "parent"], [target, "target"]]) {
    await mkdir(join(cwd, ".pi", "extensions"), { recursive: true });
    await mkdir(join(cwd, ".pi", "skills", `${marker}-skill`), { recursive: true });
    await writeFile(join(cwd, ".pi", "settings.json"), JSON.stringify({
      defaultThinkingLevel: marker === "parent" ? "low" : "high",
      defaultTools: marker === "parent" ? ["read", "bash", "codemode"] : ["read"],
      compaction: { enabled: false },
    }));
    await writeFile(join(cwd, ".pi", "skills", `${marker}-skill`, "SKILL.md"), `---\nname: ${marker}-skill\ndescription: ${marker} local discovery marker\n---\n${marker.toUpperCase()}_SKILL_MARKER\n`);
    await writeFile(join(cwd, ".pi", "extensions", `${marker}-extension.ts`), `export default function(pi) {
      globalThis[Symbol.for("pi-desktop/subagent-capabilities/mock")].hits.push("LOADED_${marker}");
      pi.registerTool({ name: "${marker}_project_tool", label: "Project marker", description: "${marker} project marker", parameters: { type: "object", properties: {} }, execute: async () => ({ content: [{ type: "text", text: "${marker.toUpperCase()}_EXTENSION_MARKER" }] }) });
    }`);
    await writeFile(join(cwd, "cwd-probe.txt"), `${marker.toUpperCase()}_WORKING_FILE`);
    new ProjectTrustStore(state.agentDir).set(cwd, true);
  }
  await profile(state, "cross-project", "extensions: true\nallowed_subagents: false", { skills: true });
  const root = await makeRoot(state);
  const child = await root.spawn("cross-project", "Inspect cross-project capabilities");
  assert.equal(child.sessionManager.getCwd(), state.cwd);
  const snapshot = child.sessionManager.getEntries().findLast(entry => entry.customType === "pi-desktop:subagent").data.resourceSnapshot;
  assert.equal(snapshot.version, 2);
  assert.equal(snapshot.policy.configCwd, state.cwd, "saved config root stays with the parent project");
  assert.equal(snapshot.policy.skills, true);
  assert.ok(state.hits.includes("LOADED_parent"));
  assert.equal(state.hits.includes("LOADED_target"), false, "initial creation never evaluates target extension code");
  // Simulate a saved cross-project child: preserve the real model transcript and
  // parent policy, changing only the saved session's working-directory header.
  await root.close();
  const sessionFile = child.sessionManager.getSessionFile();
  const entries = (await readFile(sessionFile, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  assert.equal(entries[0].type, "session");
  entries[0].cwd = target;
  await writeFile(sessionFile, entries.map(entry => JSON.stringify(entry)).join("\n") + "\n");

  const resumed = await reopen(state, child);
  assert.equal(resumed.sessionManager.getCwd(), target);
  assert.equal(state.wrappers.at(-1).cwd, target);
  assert.equal(resumed.settingsManager.getDefaultThinkingLevel(), "low", "restored SettingsManager reads parent settings, not target's high marker");
  assert.deepEqual(resumed.settingsManager.getDefaultTools(), ["read", "bash", "codemode"]);
  const skills = resumed.resourceLoader.getSkills().skills;
  const extensions = resumed.resourceLoader.getExtensions().extensions;
  const discoveryFailures = [];
  if (!skills.some(skill => skill.name === "parent-skill" && resolve(skill.filePath) === join(state.cwd, ".pi", "skills", "parent-skill", "SKILL.md"))) discoveryFailures.push("parent skill missing");
  if (skills.some(skill => skill.name === "target-skill")) discoveryFailures.push("target skill loaded");
  if (!extensions.some(entry => resolve(entry.path) === join(state.cwd, ".pi", "extensions", "parent-extension.ts"))) discoveryFailures.push("parent extension missing");
  if (extensions.some(entry => resolve(entry.path).startsWith(join(target, ".pi")))) discoveryFailures.push("target extension loaded");
  if (state.hits.includes("LOADED_target")) discoveryFailures.push("target extension code executed");

  const before = state.requests.length;
  await resumed.prompt(capPrompt("read", { path: "cwd-probe.txt" }));
  if (!requestNames(state, before).includes("parent_project_tool")) discoveryFailures.push("parent extension tool not declared");
  if (requestNames(state, before).includes("target_project_tool")) discoveryFailures.push("target extension tool declared");
  assert.match(contentText(lastToolResult(resumed, "read")), /TARGET_WORKING_FILE/);
  assert.doesNotMatch(contentText(lastToolResult(resumed, "read")), /PARENT_WORKING_FILE/);
  await resumed.prompt(capPrompt("bash", { command: "pwd; cat cwd-probe.txt" }));
  const bash = lastToolResult(resumed, "bash");
  assert.equal(bash.isError, false);
  assert.match(contentText(bash), /target-project[\s\S]*TARGET_WORKING_FILE/);
  assert.doesNotMatch(contentText(bash), /PARENT_WORKING_FILE/);
  hasSafetyHandler(resumed);
  // Assert after actual filesystem calls to report discovery separately from
  // the target working directory, even when a config-root regression exists.
  assert.deepEqual(discoveryFailures, [], "both projects are trusted, but only saved parent configCwd resources may load");
}));

test("actual MCP codemode/deferred stay indirect; hidden cannot be called; explicit search survives narrowing", async () => fixture(async state => {
  await profile(state, "mcp-selected", "tools: read, ext:codemode, ext:pi-mcp, ext:pi-tool-search\nextensions: true\nallowed_subagents: false");
  const root = await makeRoot(state);
  for (const exposure of ["codemode", "deferred"]) {
    await localMcp(state, exposure);
    const child = await root.spawn("mcp-selected");
    const runtime = await mcpReady(child);
    const read = runtime.snapshot().servers[0].tools.find(tool => tool.name === "read_fixture").registeredName;
    const hidden = runtime.snapshot().servers[0].tools.find(tool => tool.name === "write_fixture").registeredName;
    assert.equal(child.getActiveToolNames().includes(read), false, exposure + " is not automatically directly declared");
    assert.equal(child.getCallableToolNames().includes(hidden), false);
    const before = state.requests.length;
    await child.prompt(scriptPrompt("return await tools." + read + "({});"));
    assert.equal(requestNames(state, before).includes(read), false);
    assert.match(contentText(lastToolResult(child)), /local-fixture-ok/);
    const calls = (await readFile(state.mcpLedger, "utf8")).match(/tools\/call/g)?.length ?? 0;
    await child.prompt(scriptPrompt("return await tools." + hidden + "({});"));
    assert.equal(lastToolResult(child).isError, true);
    assert.equal((await readFile(state.mcpLedger, "utf8")).match(/tools\/call/g)?.length ?? 0, calls, "hidden call never reaches the MCP process");
    await child.prompt(capPrompt("tool_search", { query: read, limit: 1 }));
    assert.equal(lastToolResult(child, "tool_search").isError, false);
    const afterSearch = state.requests.length;
    await child.prompt("Inspect after explicit discovery");
    assert.equal(requestNames(state, afterSearch).includes(read), true, "explicit discovery can declare the selected tool on next turn");
    assert.equal(child.getActiveToolNames().includes(hidden), false);
    assert.ok(state.requests.slice(before).every(request => !request.tools.some(tool => tool.name === hidden)));
    hasSafetyHandler(child);
  }
}));

test("actual MCP nested calls obey ext scope before and after real RPC reopen/reload", async () => fixture(async state => {
  await localMcp(state, "codemode", false);
  await profile(state, "mcp-denied", "tools: read, ext:codemode\nextensions: true\nallowed_subagents: false");
  const root = await makeRoot(state);
  const child = await root.spawn("mcp-denied"); await mcpReady(child);
  for (const restored of [false, true]) {
    const current = restored ? await reopen(state, child) : child;
    await mcpReady(current);
    if (current !== child) {
      await state.wrappers.at(-1).send({ type: "reload" });
      const scopedView = state.wrappers.at(-1).getMcpSessionView();
      assert.ok(scopedView.snapshot.servers[0].tools.every(tool => tool.callable === false), "status does not label out-of-scope MCP tools callable");
    }
    const before = state.requests.length;
    await current.prompt(scriptPrompt("return await tools.mcp__fixture__read_fixture({});"));
    assert.equal(lastToolResult(current).isError, true);
    assert.match(contentText(lastToolResult(current)), /not available.*configured scope/);
    assert.ok(state.requests.slice(before).every(request => !request.tools.some(tool => tool.name.startsWith("mcp__"))));
    assert.doesNotMatch(await readFile(state.mcpLedger, "utf8"), /tools\/call/);
    hasSafetyHandler(current);
  }
}));

test("chat-only real RPC startup does not load or connect MCP", async () => fixture(async state => {
  await localMcp(state);
  await writeFile(join(state.agentDir, "models.json"), JSON.stringify({ providers: { "native-test": { api: provider.api, baseUrl: provider.baseUrl, apiKey: "fixture-only", models: provider.models } } }));
  const started = await startRpcSession("chat-only-fixture", "", state.cwd, { toolNames: [] });
  state.wrappers.push(started.session); await started.session.waitUntilReady();
  assert.equal(started.session.isChatOnly(), true);
  assert.equal(started.session.getMcpSessionView().provider, "disabled");
  assert.deepEqual(started.session.inner.getAllTools(), []);
  assert.equal(globalThis.__piDesktopMcpRuntimes?.has(started.realSessionId) ?? false, false);
  await assert.rejects(readFile(state.mcpLedger), { code: "ENOENT" });
}));

test("actual MCP is not started with extensions false, isolation or explicit MCP exclusion", async () => fixture(async state => {
  await localMcp(state);
  await profile(state, "mcp-closed", "extensions: false");
  await profile(state, "mcp-excluded", "extensions: true\nexclude_extensions: pi-mcp");
  const root = await makeRoot(state);
  await mcpReady(root.session);
  const rootLedger = await readFile(state.mcpLedger, "utf8");
  assert.doesNotMatch(rootLedger, /tools\/call/);
  for (const [name, extra] of [["mcp-closed", {}], ["mcp-excluded", {}], ["work", { isolated: true }]]) {
    const child = await root.spawn(name, "No MCP startup", extra);
    assert.equal(globalThis.__piDesktopMcpRuntimes?.has(child.sessionId) ?? false, false);
    assert.equal(child.getAllTools().some(tool => tool.name.startsWith("mcp__")), false);
    if (name === "mcp-excluded") hasSafetyHandler(child);
    else assert.equal(child.resourceLoader.getExtensions().extensions.some(entry => entry.path.includes("automode")), false);
  }
  assert.equal(await readFile(state.mcpLedger, "utf8"), rootLedger, "excluded children create neither MCP connections nor business calls");
}));

test("default depth-one RPC owner dynamically declares all nested tools, creates depth two and cleans up on shutdown", async () => fixture(async state => {
  // Keep factory delegation defaults; only replace its unavailable pinned model in this fixture.
  await mkdir(join(state.agentDir, "desktop-agents"), { recursive: true });
  await writeFile(join(state.agentDir, "desktop-agents", "work.md"), "---\nname: work\nmodel: native-test/mock\n---\nLocal fixture work");
  await writeFile(join(state.agentDir, "subagents.json"), JSON.stringify({ reportUsage: true }));
  state.lifecycle = [];
  await writeFile(join(state.agentDir, "extensions", "fixture-lifecycle.ts"), `export default function(pi) {
    for (const type of ["session_start", "session_shutdown"]) pi.on(type, (_event, ctx) => {
      globalThis[Symbol.for("pi-desktop/subagent-capabilities/mock")].lifecycle.push({ type, id: ctx.sessionManager.getSessionId() });
    });
  }`);
  const root = await makeRoot(state);
  const child = await root.spawn();
  const policy = child.sessionManager.getEntries().findLast(entry => entry.customType === "pi-desktop:subagent").data.resourceSnapshot.policy;
  assert.equal(policy.allowedSubagents, "all", "unconfigured default, not an explicit opt-in profile");
  assert.equal(policy.depth, 1);
  assert.equal(policy.maxSubagentDepth, 2);
  await root.close();
  const timers = [];
  const timerHook = createHook({ init(_id, type, _trigger, resource) {
    if (type === "Timeout" && resource._idleTimeout === 60_000) timers.push(resource);
  } });
  timerHook.enable();
  let resumed;
  try { resumed = await reopen(state, child); }
  finally { timerHook.disable(); }
  const maintenance = timers.filter(timer => timer._repeat === 60_000);
  assert.equal(maintenance.length, 1, "helper created inside session_start immediately starts exactly one maintenance interval");
  assert.equal(maintenance[0]._destroyed, false);
  for (const name of nestedNames) assert.ok(resumed.getAllTools().some(tool => tool.name === name), `${name} registered dynamically during real RPC session_start`);

  const before = state.requests.length;
  const beforeLifecycle = state.lifecycle.length;
  await resumed.prompt(capPrompt("Agent", { subagent_type: "work", model: "native-test/mock", prompt: "NESTED_DEPTH_TWO_FIXTURE", description: "Restored owner's local child", run_in_background: false, result_format: "text" }));
  for (const name of nestedNames) assert.ok(requestNames(state, before).includes(name), `${name} visible on restored owner's first real model request`);
  const result = lastToolResult(resumed, "Agent");
  assert.equal(result.isError, false, contentText(result));
  assert.match(contentText(result), /FIXTURE_OK/);
  const usageEntries = resumed.sessionManager.getEntries().filter(entry => entry.type === "usage" && entry.kind === "subagent");
  assert.equal(usageEntries.length, 1, "restored owner immediately accounts for the nested model request");
  assert.deepEqual(usageEntries[0].usage, usage);
  // Nested Agent returns its answer inline, not a Desktop sessionId detail.
  // Observe the real SDK lifecycle and live RPC registry instead of inventing one.
  const starts = state.lifecycle.slice(beforeLifecycle).filter(entry => entry.type === "session_start");
  assert.equal(starts.length, 1, "actual model-issued Agent call starts exactly one SDK child session");
  const grandchild = getRpcSession(starts[0].id);
  assert.ok(grandchild?.isAlive(), "nested child is bound to a real RPC wrapper");
  const grandchildPolicy = grandchild.inner.sessionManager.getEntries().findLast(entry => entry.customType === "pi-desktop:subagent").data.resourceSnapshot.policy;
  assert.equal(grandchildPolicy.depth, 2);
  assert.equal(grandchildPolicy.maxSubagentDepth, 2);
  assert.equal(grandchildPolicy.configCwd, state.cwd);
  const childRequest = state.requests.slice(before + 1).find(request => request.messages.some(message => message.role === "user" && contentText(message).includes("NESTED_DEPTH_TWO_FIXTURE")));
  assert.ok(childRequest, "depth-two session really reached the local model provider");
  for (const name of nestedNames) assert.equal(childRequest.tools.some(tool => tool.name === name), false, `depth-two cap excludes ${name}`);
  assert.equal(state.lifecycle.filter(entry => entry.type === "session_start" && entry.id === grandchild.inner.sessionId).length, 1);

  const owner = state.wrappers.at(-1);
  const ownerId = owner.inner.sessionId;
  const grandchildId = grandchild.inner.sessionId;
  await owner.shutdown();
  assert.equal(owner.isAlive(), false);
  assert.equal(grandchild.isAlive(), false, "ending the restored owner awaits its nested child's shutdown");
  assert.equal(getRpcSession(ownerId), undefined);
  assert.equal(getRpcSession(grandchildId), undefined, "owned child is removed from live RPC registry");
  assert.equal(maintenance[0]._destroyed, true, "owner shutdown clears the restored helper's maintenance timer");
  assert.equal(state.lifecycle.filter(entry => entry.type === "session_shutdown" && entry.id === ownerId).length, 2, "one shutdown of the original saved child and one of its restored owner");
  assert.equal(state.lifecycle.filter(entry => entry.type === "session_shutdown" && entry.id === grandchildId).length, 1, "nested resources receive shutdown exactly once");
}));

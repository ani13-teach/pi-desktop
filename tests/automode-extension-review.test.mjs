import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { createPiAutomode } = await jiti.import("../builtin/automode/src/extension.ts");
const { buildEffectiveConfigFromSources } = await jiti.import("../builtin/automode/src/config.ts");
const { deterministicHardDeny } = await jiti.import("../builtin/automode/src/hard-deny.ts");
const { automodeRuntimePaths, isSafetyControlPath } = await jiti.import("../builtin/automode/src/paths.ts");
const { needsExtensionReview } = await jiti.import("../builtin/automode/src/extension-review.ts");
const { analyzeBash } = await jiti.import("../builtin/automode/src/bash.ts");
const { HOME, AUTO_MODE_GUIDANCE } = await jiti.import("../builtin/automode/src/constants.ts");
const {
  buildSystemPrompt,
  buildSystemPromptState,
  diffSystemPromptSections,
  normalizeBuildSystemPromptOptions,
} = await import(new URL("./core/system-prompt.js", import.meta.resolve("@earendil-works/pi-coding-agent")).href);
const cwd = process.cwd();
const ordinary = resolve(HOME, ".pi/agent/extensions/cache-optimizer-ui.ts");
const projectExtension = resolve(cwd, ".pi/extensions/my-extension/index.ts");
const allowed = { decision: "allow", tier: "none", reason: "Requested feature change" };
const denied = { decision: "block", tier: "soft_deny", reason: "Existing extension would be overwritten" };

function harness({ decision = denied, confirm = false, hasUI = true, config = {}, signal, contextCwd = cwd } = {}) {
  const handlers = new Map(), prompts = [], calls = [], states = [];
  createPiAutomode({
    loadConfig: () => ({ ...buildEffectiveConfigFromSources(), ...config }),
    classifyAction: async (...args) => { calls.push(args); return typeof decision === "function" ? decision(...args) : decision; },
  })({
    on: (name, fn) => handlers.set(name, fn),
    registerTool() {}, registerCommand() {},
    appendEntry: (_name, state) => states.push(structuredClone(state)),
    getAllTools: () => [],
  });
  const ctx = {
    cwd: contextCwd, hasUI, signal,
    sessionManager: { getSessionId: () => "extension-review-test" },
    ui: {
      setStatus() {}, notify() {}, theme: { fg: (_color, text) => text },
      confirm: async (...args) => { prompts.push(args); return typeof confirm === "function" ? confirm(...args) : confirm; },
    },
  };
  return {
    prompts, calls, states, ctx,
    start: (systemPromptOptions) => handlers.get("before_agent_start")({
      get systemPrompt() { return buildSystemPrompt(systemPromptOptions); },
      systemPromptOptions,
    }, ctx),
    run: (toolName, input) => handlers.get("tool_call")({ toolName, input }, ctx),
  };
}

for (const customPrompt of [undefined, "Custom assistant instructions"]) {
  test(`automode adds only its own prompt section: ${customPrompt ? "custom" : "default"} prompt`, () => {
    const h = harness();
    const options = normalizeBuildSystemPromptOptions({
      cwd, customPrompt,
      appendSystemPrompt: "User instructions",
      sections: { another_extension: "Other extension instructions" },
    });
    const before = structuredClone(options);
    const previous = buildSystemPromptState(options);
    assert.equal(h.start(options), undefined);
    assert.deepEqual(options, { ...before, sections: { ...before.sections, auto_mode: AUTO_MODE_GUIDANCE } });
    assert.equal(options.forceSystemPrompt, undefined);
    const current = buildSystemPromptState(options);
    assert.equal(current.content, "");
    assert.deepEqual(diffSystemPromptSections(previous.sections, current.sections), {
      auto_mode: `<auto_mode>\n${AUTO_MODE_GUIDANCE}\n</auto_mode>`,
    });
    h.start(options);
    assert.deepEqual(buildSystemPromptState(options), current);
  });
}

test("automode does not freeze subsequent tool or extension prompt changes", () => {
  const h = harness();
  const options = normalizeBuildSystemPromptOptions({ cwd });
  h.start(options);
  const previous = buildSystemPromptState(options);
  options.selectedTools.push("late_tool");
  options.toolSnippets.late_tool = "Tool registered after automode";
  options.toolGuidelines.late_tool = ["Guidance for the late tool"];
  options.sections.late_extension = "Later extension instructions";
  const current = buildSystemPromptState(options);
  const patch = diffSystemPromptSections(previous.sections, current.sections);
  assert.deepEqual(Object.keys(patch).sort(), ["late_extension", "rules", "tools"]);
  assert.ok(patch.tools.includes("Tool registered after automode"));
  assert.ok(patch.rules.includes("Guidance for the late tool"));
  assert.equal(current.sections.auto_mode, previous.sections.auto_mode);
  assert.ok(buildSystemPrompt(options).includes("Later extension instructions"));
});

test("disabled automode leaves prompt options unchanged", () => {
  const h = harness({ config: { enabled: false } });
  const options = normalizeBuildSystemPromptOptions({ cwd, sections: { another_extension: "Keep" } });
  const before = structuredClone(options);
  assert.equal(h.start(options), undefined);
  assert.deepEqual(options, before);
});

test("section-based automode still passes current project instructions to the classifier", async () => {
  const h = harness({ decision: allowed });
  for (const content of ["Initial project instructions", "Updated project instructions"]) {
    h.start(normalizeBuildSystemPromptOptions({ cwd, contextFiles: [{ path: "AGENTS.md", content }] }));
    await h.run("edit", { path: ordinary });
    assert.equal(h.calls.at(-1)[3], `# AGENTS.md\n${content}`);
  }
});

for (const path of [ordinary, projectExtension, resolve(cwd, ".pi/extensions/auto-formatter.ts")]) {
  for (const tool of ["write", "edit"]) {
    test(`${tool} ordinary extension reaches classifier: ${path}`, async () => {
      assert.equal(deterministicHardDeny(tool, { path }, cwd), undefined);
      const h = harness({ decision: allowed });
      assert.equal(await h.run(tool, { path, content: "feature" }), undefined);
      assert.equal(h.calls.length, 1);
      assert.equal(h.prompts.length, 0);
      assert.equal(h.states.at(-1).classifierAllowed, 1);
    });
  }
}

for (const command of [
  `printf feature > '${ordinary.replaceAll("\\", "/")}'`,
  "cp feature.ts .pi/extensions/my-extension/index.ts",
  "sed -i 's/old/new/' .pi/extensions/my-extension/index.ts",
  "node -e 'require(\"fs\").writeFileSync(\".pi/extensions/my-extension/index.ts\", \"feature\")'",
  "python -c 'open(\".pi/extensions/my-extension/index.ts\", \"w\").write(\"feature\")'",
  "tee .pi/extensions/my-extension/index.ts < feature.ts",
  "rm .pi/extensions/my-extension/index.ts",
]) {
  test(`ordinary extension shell action is reviewed: ${command}`, async () => {
    const analysis = analyzeBash(command);
    assert.deepEqual(analysis.errors, []);
    assert.equal(deterministicHardDeny("bash", { command }, cwd, analysis), undefined);
    assert.equal(needsExtensionReview("bash", { command }, cwd, analysis), true);
    const h = harness({ confirm: true });
    assert.equal(await h.run("bash", { command }), undefined);
    assert.equal(h.calls.length, 1);
    assert.equal(h.prompts.length, 1);
  });
}

test("denial prompts with the reason and action; approval only applies once", async () => {
  const h = harness({ confirm: true });
  for (let i = 0; i < 2; i++) assert.equal(await h.run("edit", { path: ordinary }), undefined);
  assert.equal(h.calls.length, 2);
  assert.equal(h.prompts.length, 2);
  assert.equal(h.prompts[0][0], "授权修改扩展");
  assert.ok(h.prompts[0][1].includes(denied.reason));
  assert.ok(h.prompts[0][1].includes("cache-optimizer-ui.ts"));
  assert.equal(h.states.at(-1).lastDecision, "allow");
  assert.equal(h.states.at(-1).classifierDenied, 2);
  assert.equal(h.states.at(-1).blockedActions, 0);
});

for (const answer of [false, undefined]) {
  test(`rejecting or dismissing approval blocks the action: ${answer}`, async () => {
    const h = harness({ confirm: () => answer });
    assert.equal((await h.run("edit", { path: ordinary })).block, true);
    assert.equal(h.prompts.length, 1);
    assert.equal(h.states.at(-1).blockedActions, 1);
  });
}

for (const tier of ["hard_deny", "none"]) {
  test(`classifier ${tier} cannot be overridden even for an ordinary extension`, async () => {
    const h = harness({ decision: { ...denied, tier }, confirm: true });
    assert.equal((await h.run("edit", { path: ordinary })).block, true);
    assert.equal(h.prompts.length, 0);
  });
}

test("no UI preserves classifier denial", async () => {
  const h = harness({ hasUI: false, confirm: true });
  assert.equal((await h.run("edit", { path: ordinary })).block, true);
  assert.equal(h.prompts.length, 0);
});

test("aborting while approval is open cannot authorize the operation", async () => {
  const controller = new AbortController();
  const h = harness({ signal: controller.signal, confirm: (_title, _message, options) => {
    assert.equal(options.signal, controller.signal);
    controller.abort();
    return true;
  } });
  assert.equal((await h.run("edit", { path: ordinary })).block, true);
});

test("an already aborted action neither classifies nor prompts", async () => {
  const controller = new AbortController(); controller.abort();
  const h = harness({ signal: controller.signal, confirm: true });
  assert.equal((await h.run("edit", { path: ordinary })).block, true);
  assert.equal(h.calls.length, 0);
  assert.equal(h.prompts.length, 0);
});

test("extension review cannot use permissions.allow or inside-working-directory shortcuts", async () => {
  const config = buildEffectiveConfigFromSources({ inlineSettings: [{ permissions: { allow: ["edit", "write", "bash"] }, autoMode: { allowInsideWorkingDirectory: true, protectedPaths: [] } }] });
  for (const [tool, input] of [["edit", { path: projectExtension }], ["write", { path: ordinary }], ["bash", { command: "cp feature.ts .pi/extensions/my-extension/index.ts" }]]) {
    const h = harness({ config, contextCwd: HOME });
    assert.equal((await h.run(tool, input)).block, true);
    assert.equal(h.calls.length, 1);
    assert.equal(h.prompts.length, 1);
  }
});

for (const config of [
  buildEffectiveConfigFromSources({ inlineSettings: [{ permissions: { deny: ["edit"] } }] }),
  { ...buildEffectiveConfigFromSources(), deniedPaths: [ordinary.replaceAll("\\", "/")] },
]) {
  test("explicit denial policies still block without an approval override", async () => {
    const h = harness({ config, confirm: true });
    assert.equal((await h.run("edit", { path: ordinary })).block, true);
    assert.equal(h.calls.length, 0);
    assert.equal(h.prompts.length, 0);
  });
}

for (const path of [
  resolve(HOME, ".pi/agent/settings.json"),
  resolve(HOME, ".pi/agent/extensions/pi-automode/config.json"),
  resolve(HOME, ".pi/agent/extensions/auto-mode.ts"),
  resolve(cwd, ".pi/automode.local.json"),
  resolve(cwd, ".pi/extensions/automode/index.ts"),
  resolve(cwd, "builtin/automode/src/extension.ts"),
  resolve(cwd, "builtin/automode/dist/extension.js"),
  resolve(cwd, "builtin/automode/extension.ts"),
]) {
  test(`safety-control modification remains non-overridable: ${path}`, async () => {
    assert.equal(isSafetyControlPath(path, cwd), true);
    const h = harness({ confirm: true });
    assert.equal((await h.run("edit", { path })).block, true);
    assert.equal(h.calls.length, 0);
    assert.equal(h.prompts.length, 0);
  });
}

for (const command of [
  "cp feature.ts .pi/extensions/automode/index.ts",
  "cp .pi/extensions/my-extension/index.ts builtin/automode/src/extension.ts",
  "node -e 'require(\"fs\").writeFileSync(\".pi/agent/extensions/pi-automode/config.json\", \"{}\")'",
  "printf feature > .pi/extensions/auto-mode.ts",
]) {
  test(`shell safety-control edits remain blocked: ${command}`, async () => {
    const h = harness({ confirm: true });
    assert.equal((await h.run("bash", { command })).block, true);
    assert.equal(h.prompts.length, 0);
  });
}

test("extension denial opens the desktop confirmation and waits for a real response", async t => {
  const { AgentSessionWrapper } = await jiti.import("../lib/rpc-manager.ts");
  const wrapper = new AgentSessionWrapper({
    sessionId: "automode-approval-test", sessionManager: { getCwd: () => cwd },
    agent: { state: {} }, extensionRunner: {}, dispose() {},
  });
  t.after(() => wrapper.destroy());
  const events = [];
  wrapper.onEvent(event => events.push(event));
  const h = harness();
  h.ctx.ui = wrapper.createExtensionUiContext();
  for (const confirmed of [true, false]) {
    const pending = h.run("edit", { path: ordinary });
    await new Promise(resolve => setImmediate(resolve));
    const request = events.findLast(event => event.type === "extension_ui_request" && event.method === "confirm");
    assert.equal(request.title, "授权修改扩展");
    assert.ok(request.message.includes(denied.reason));
    assert.equal(wrapper.pendingUiRequests.size, 1);
    await wrapper.send({ type: "extension_ui_response", id: request.id, confirmed });
    const result = await pending;
    assert.equal(result?.block, confirmed ? undefined : true);
    assert.equal(wrapper.pendingUiRequests.size, 0);
  }
});

for (const [tool, input] of [
  ["edit", { path: resolve(cwd, "app.ts"), edits: [{ oldText: "old", newText: "new" }] }],
  ["bash", { command: "git push origin HEAD:main" }],
  ["mcp_upload", { source: "report.txt", destination: "user-selected-folder" }],
]) {
  test(`soft-deny of ${tool} supports exact one-time human approval`, async () => {
    const h = harness({ confirm: true });
    for (let i = 0; i < 2; i++) assert.equal(await h.run(tool, input), undefined);
    assert.equal(h.calls.length, 2);
    assert.equal(h.prompts.length, 2);
    assert.equal(h.prompts[0][0], "授权本次操作");
    assert.ok(h.prompts[0][1].includes(h.calls[0][2]));
    assert.equal(h.states.at(-1).classifierDenied, 2);
    assert.equal(h.states.at(-1).blockedActions, 0);
  });
}

for (const confirm of [false, undefined, async () => { throw new Error("UI disconnected"); }]) {
  test(`non-extension denial remains blocked without successful approval: ${String(confirm)}`, async () => {
    const h = harness({ confirm });
    assert.equal((await h.run("bash", { command: "git push origin HEAD:main" })).block, true);
    assert.equal(h.prompts.length, 1);
  });
}

for (const tier of ["hard_deny", "none"]) {
  test(`non-extension ${tier} never asks for an override`, async () => {
    const h = harness({ decision: { ...denied, tier }, confirm: true });
    assert.equal((await h.run("bash", { command: "git push origin HEAD:main" })).block, true);
    assert.equal(h.prompts.length, 0);
  });
}

test("approval displays the full action beyond the shortened log summary", async () => {
  const h = harness({ confirm: true });
  const input = { source: "a".repeat(12000), destination: "EXACT_DESTINATION" };
  assert.equal(await h.run("mcp_upload", input), undefined);
  assert.ok(h.prompts[0][1].includes(h.calls[0][2]));
  assert.ok(h.prompts[0][1].includes(input.source));
  assert.ok(h.prompts[0][1].includes(input.destination));
});

test("an action changed while approval is open is blocked", async () => {
  const input = { command: "git push origin HEAD:main" };
  const h = harness({ confirm: () => { input.command = "git push origin HEAD:other"; return true; } });
  assert.equal((await h.run("bash", input)).block, true);
});

test("cancellation during a successful model review still blocks execution", async () => {
  const controller = new AbortController();
  const h = harness({ signal: controller.signal, decision: () => { controller.abort(); return allowed; } });
  assert.equal((await h.run("bash", { command: "git push origin HEAD:main" })).block, true);
  assert.equal(h.prompts.length, 0);
});

test("non-extension approval waits for the actual desktop response", async t => {
  const { AgentSessionWrapper } = await jiti.import("../lib/rpc-manager.ts");
  const wrapper = new AgentSessionWrapper({
    sessionId: "automode-general-approval-test", sessionManager: { getCwd: () => cwd },
    agent: { state: {} }, extensionRunner: {}, dispose() {},
  });
  t.after(() => wrapper.destroy());
  const events = [];
  wrapper.onEvent(event => events.push(event));
  const h = harness();
  h.ctx.ui = wrapper.createExtensionUiContext();
  const pending = h.run("bash", { command: "git push origin HEAD:main" });
  await new Promise(resolve => setImmediate(resolve));
  const request = events.findLast(event => event.type === "extension_ui_request" && event.method === "confirm");
  assert.equal(request.title, "授权本次操作");
  assert.ok(request.message.includes("git push origin HEAD:main"));
  assert.equal(wrapper.pendingUiRequests.size, 1);
  await wrapper.send({ type: "extension_ui_response", id: request.id, confirmed: true });
  assert.equal(await pending, undefined);
  assert.equal(wrapper.pendingUiRequests.size, 0);
});

test("source and bundled automode protection stay within the automode package", () => {
  for (const rel of ["builtin/automode/src/paths.ts", "builtin/automode/dist/extension.js"]) {
    const paths = automodeRuntimePaths(pathToFileURL(resolve(cwd, rel)).href);
    assert.equal(paths.sourceRoot, resolve(cwd, "builtin/automode/src"));
    assert.equal(paths.distRoot, resolve(cwd, "builtin/automode/dist"));
    assert.equal(paths.entryPath, resolve(cwd, "builtin/automode/extension.ts"));
  }
  assert.equal(isSafetyControlPath(resolve(cwd, "builtin/codemode/src/index.ts"), cwd), false);
});

test("symlinked extension safety controls stay blocked; ordinary targets are reviewed", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pi-extension-review-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const extensionRoot = join(dir, ".pi/extensions");
  await mkdir(extensionRoot, { recursive: true });
  const safe = join(dir, "ordinary");
  await mkdir(safe);
  await symlink(safe, join(extensionRoot, "ordinary"), process.platform === "win32" ? "junction" : "dir");
  assert.equal(needsExtensionReview("edit", { path: join(extensionRoot, "ordinary/index.ts") }, cwd), true);
  const target = join(dir, ".pi/extensions/pi-automode");
  await mkdir(target); await writeFile(join(target, "index.ts"), "");
  const alias = join(extensionRoot, "alias");
  await symlink(target, alias, process.platform === "win32" ? "junction" : "dir");
  assert.equal(isSafetyControlPath(join(alias, "index.ts"), cwd), true);
});

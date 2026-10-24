import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const native = await jiti.import("../builtin/pi-subagents/plugin/src/settings.ts");
const { compileJsonSchema } = await jiti.import("../builtin/pi-subagents/plugin/src/json-schema.ts");
const display = await jiti.import("./subagent-display.ts");
const runtime = await jiti.import("./subagent-runtime-settings.ts");

test("Workflow directory and dedicated UI modules are absent", () => {
  for (const path of ["workflow", "ui/workflow-card.ts", "ui/workflow-dialog.ts", "ui/workflow-menu.ts"]) {
    assert.equal(existsSync(new URL(`../builtin/pi-subagents/plugin/src/${path}`, import.meta.url)), false, path);
  }
});

test("structured output validates ordinary plain schemas after migration", () => {
  const result = compileJsonSchema({ type: "object", required: ["ok"], properties: { ok: { type: "boolean" } }, additionalProperties: false });
  assert.equal(result.ok, true);
  assert.equal(result.compiled.check({ ok: true }), true);
  assert.equal(typeof result.compiled.check({ ok: "yes" }), "string");
  assert.equal(compileJsonSchema({ type: "array" }).ok, false);
});

test("legacy tool classification is read-only and retired results remain visible", () => {
  assert.deepEqual(display.nativeSubagentToolNames([
    { name: "SubagentWorkflow", sourceInfo: { path: "<inline:pi-subagents>" } },
    { name: "Agent", sourceInfo: { path: "<inline:pi-subagents>" } },
  ]), ["Agent"]);
  assert.equal(display.isSubagentControlBlock({ type: "toolCall", toolName: "SubagentWorkflow", toolCallId: "old", displayOrigin: "pi-subagents" }), true);
  assert.equal(display.isSubagentInternalMessage({ role: "custom", customType: "subagent-notification", details: { displayOrigin: "pi-subagents", id: "wf_abcdef", resultPreview: "old result" } }), false);
});

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-workflow-removal-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, "project"), global = join(root, "global");
  await mkdir(join(cwd, ".pi"), { recursive: true });
  await mkdir(global);
  const path = join(cwd, ".pi", "subagents.json");
  return { cwd, global, path };
}

test("retired settings are ignored and preserved when Desktop edits supported settings", async t => {
  const f = await fixture(t);
  const original = { workflowsEnabled: true, unknown: { keep: [1, null] } };
  await writeFile(f.path, JSON.stringify(original));
  const current = runtime.readSubagentRuntimeSettings(f.cwd, "project", f.global);
  assert.equal(Object.hasOwn(current.effective, "workflowsEnabled"), false);
  assert.equal(Object.hasOwn(native.loadSettings(f.cwd), "workflowsEnabled"), false);
  assert.throws(() => runtime.writeSubagentRuntimeSettings(f.cwd, "project", { workflowsEnabled: false }, f.global), /Unknown runtime setting/);
  runtime.writeSubagentRuntimeSettings(f.cwd, "project", { graceTurns: 8 }, f.global);
  assert.deepEqual(JSON.parse(await readFile(f.path, "utf8")), { ...original, graceTurns: 8 });
});

test("native saves preserve unknown keys, retain no-op bytes and never overwrite malformed documents", async t => {
  const f = await fixture(t);
  const original = { workflowsEnabled: false, custom: { keep: true }, graceTurns: 8 };
  const before = JSON.stringify(original);
  await writeFile(f.path, before);
  assert.equal(native.saveSettings({ graceTurns: 8 }, f.cwd), true);
  assert.equal(await readFile(f.path, "utf8"), before);
  assert.equal(native.saveSettings({ graceTurns: 9 }, f.cwd), true);
  assert.deepEqual(JSON.parse(await readFile(f.path, "utf8")), { ...original, graceTurns: 9 });
  assert.equal(native.saveSettings({ graceTurns: undefined }, f.cwd), true);
  const after = JSON.parse(await readFile(f.path, "utf8"));
  assert.equal(Object.hasOwn(after, "graceTurns"), false);
  assert.equal(after.workflowsEnabled, false);
  for (const malformed of ["{bad", "[]", "null"]) {
    await writeFile(f.path, malformed);
    assert.equal(native.saveSettings({ graceTurns: 5 }, f.cwd), false);
    assert.equal(await readFile(f.path, "utf8"), malformed);
  }
});

test("complete runtime snapshots save only actual changes and preserve future inheritance", async t => {
  const f = await fixture(t);
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = f.global;
  t.after(() => {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  });
  const original = { workflowsEnabled: true, custom: { keep: true } };
  await writeFile(f.path, JSON.stringify(original));
  const baseline = { showCost: false, showModel: false, maxConcurrent: 10, graceTurns: 5, widgetMode: "background" };
  const first = { ...baseline, graceTurns: 6 };
  assert.deepEqual(native.settingsChanges(baseline, first), { graceTurns: 6 });
  const events = [];
  assert.equal(native.saveAndEmitChanged(first, "changed", (event, payload) => events.push({ event, payload }), f.cwd, baseline).level, "info");
  assert.deepEqual(JSON.parse(await readFile(f.path, "utf8")), { ...original, graceTurns: 6 });
  assert.deepEqual(events[0].payload.settings, first, "lifecycle events retain the complete runtime snapshot");
  await writeFile(join(f.global, "subagents.json"), JSON.stringify({ showCost: true, maxConcurrent: 42 }));
  assert.equal(native.loadSettings(f.cwd).showCost, true);
  const second = { ...first, graceTurns: 7 };
  assert.equal(native.saveAndEmitChanged(second, "changed again", () => {}, f.cwd, first).level, "info");
  const document = JSON.parse(await readFile(f.path, "utf8"));
  assert.deepEqual(document, { ...original, graceTurns: 7 });
  assert.equal(native.loadSettings(f.cwd).maxConcurrent, 42, "unrelated saves do not pin stale runtime values");
  assert.deepEqual(native.settingsChanges({ fallbackSubagent: "work" }, {}), { fallbackSubagent: undefined });
});

test("ordinary Agent consumers no longer import the retired directory", async () => {
  for (const name of ["index.ts", "nested-tools.ts", "agent-runner.ts", "agent-manager.ts", "structured-output.ts", "result-protocol.ts"]) {
    const text = await readFile(new URL(`../builtin/pi-subagents/plugin/src/${name}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /from\s+["\x27]\.\/workflow\//, name);
  }
});

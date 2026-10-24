import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { createCodemodeExtension } from "@earendil-works/pi-coding-agent";

const { default: officialCodemode } = await createJiti(import.meta.url).import("./extension.ts");
function register(factory) {
  const tools = [];
  factory({ registerTool: tool => tools.push(tool), getSettings: () => ({ codemode: { mode: "only" } }) });
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, "codemode");
  return tools[0];
}
const rules = ["默认优先使用 codemode 编排工具调用", "Promise.allSettled", "不要为提高调用次数而机械包装单个调用"];
function checkRules(description) {
  for (const rule of rules) {
    assert.ok(description.includes(rule), rule);
    assert.equal(description.split(rule).length - 1, 1, "each preference occurs exactly once");
  }
}
test("official codemode owns one SDK tool and preserves its schema, exposure and execution contract", () => {
  const original = register(createCodemodeExtension({ mode: "on" }));
  const tool = register(officialCodemode);
  checkRules(tool.description);
  assert.ok(tool.description.endsWith(original.description));
  for (const key of ["parameters", "exposure", "defaultActive", "promptSnippet", "promptGuidelines", "constrainedSampling"]) {
    assert.deepEqual(tool[key], original[key], key);
  }
  assert.equal(typeof tool.execute, "function");
  assert.equal(tool.execute.toString(), original.execute.toString());
});
test("dynamic loadout keeps all preference rules and SDK descriptions without hiding direct tools", () => {
  const tool = register(officialCodemode);
  const original = register(createCodemodeExtension({ mode: "on" }));
  const read = { name: "read", description: "Read a fixture", parameters: { type: "object", properties: {} } };
  const loadout = {
    declared: [tool, read], callable: [read], registered: [tool, read],
    getExposure: () => "direct", getNamespace: () => undefined, getPromptGuidelines: () => [],
  };
  const baseline = original.prepareLoadout(loadout);
  for (let i = 0; i < 2; i++) {
    const changes = tool.prepareLoadout(loadout);
    checkRules(changes.descriptions.codemode);
    assert.ok(changes.descriptions.codemode.endsWith(baseline.descriptions.codemode));
    assert.equal(changes.descriptions.read, baseline.descriptions.read);
    assert.deepEqual(changes.hiddenDeclarations, [], "official mode remains on, regardless of legacy setting");
  }
});

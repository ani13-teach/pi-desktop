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
const rules = [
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
function checkRules(description) {
  for (const rule of rules) {
    assert.ok(description.includes(rule), rule);
    assert.equal(description.split(rule).length - 1, 1, "each preference occurs exactly once");
  }
}
test("official codemode owns one SDK tool and preserves its schema, exposure and execution contract", () => {
  const original = register(createCodemodeExtension({ mode: "on" }));
  const tool = register(officialCodemode);
  const guidelines = tool.promptGuidelines.join("\n");
  checkRules(guidelines);
  assert.deepEqual(tool.promptGuidelines.slice(0, original.promptGuidelines.length), original.promptGuidelines);
  assert.deepEqual(tool.promptGuidelines.slice(original.promptGuidelines.length), rules);
  assert.equal(new Set(tool.promptGuidelines).size, tool.promptGuidelines.length);
  assert.equal(tool.promptGuidelines.filter((rule) => rule.includes("必须通过 codemode")).length, 1);
  assert.equal(tool.description, original.description);
  for (const key of ["parameters", "exposure", "defaultActive", "promptSnippet", "constrainedSampling"]) {
    assert.deepEqual(tool[key], original[key], key);
  }
  assert.equal(typeof tool.execute, "function");
  assert.equal(tool.execute.toString(), original.execute.toString());
});
test("dynamic loadout keeps SDK descriptions unchanged and rules only in tool guidelines", () => {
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
    checkRules(tool.promptGuidelines.join("\n"));
    assert.deepEqual(changes.descriptions, baseline.descriptions);
    for (const rule of rules) assert.ok(!changes.descriptions.codemode.includes(rule), rule);
    assert.deepEqual(changes.hiddenDeclarations, [], "official mode remains on, regardless of legacy setting");
  }
});

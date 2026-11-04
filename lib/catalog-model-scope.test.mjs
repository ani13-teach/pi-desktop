import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createJiti } from "jiti";
import { resolveModelScopeWithDiagnostics } from "@earendil-works/pi-coding-agent";

const jiti = createJiti(import.meta.url);
const { resolveCatalogPatterns } = await jiti.import("./auth-model-settings.ts");
const sdkResolve = (patterns, catalog) => resolveModelScopeWithDiagnostics(patterns, {
  getAvailable: async () => catalog,
});
const model = (provider, id, name = id) => ({ provider, id, name });
const catalog = [
  model("anthropic", "claude-sonnet"),
  model("anthropic", "claude-sonnet-20260101"),
  model("openrouter", "anthropic/claude-sonnet"),
  model("gateway", "anthropic/claude-sonnet"),
  model("openai", "gpt-example"),
  model("OPENAI", "gpt-case"),
  model("local", ".hidden"),
  model("local", "folder/.hidden"),
  model("local", "[0.2]glm"),
  model("local", "0glm"),
  model("local", "literal*"),
  model("local", "literal-extra"),
  model("local", "question?"),
  model("local", "model:exacto"),
  model("local", "model:high"),
  model("local", "model"),
  model("本地", "中文模型"),
];

async function assertEquivalent(patterns, models = catalog) {
  const expected = await sdkResolve(patterns, models);
  const actual = await resolveCatalogPatterns(patterns, models);
  assert.deepEqual(actual, expected, JSON.stringify(patterns));
  for (const scoped of actual.scopedModels) assert.ok(models.includes(scoped.model));
}

const cases = [
  [], ["*"], ["**"], ["anthropic/*"], ["ANTHROPIC/*:high"],
  ["anthropic/*", "*:high"], ["*:off", "anthropic/*:max"],
  ["anthropic/*:low", "openrouter/*:high", "claude"],
  ["anthropic/*:minimal", "anthropic/*:medium", "anthropic/*:xhigh"],
  ["local/[0.2]glm"], ["local/literal*"], ["local/question?"],
  ["literal*"], ["question?:max"], [" local / [0.2]glm :high"],
  ["local/model:high", "local/model:exacto", "local/model:wrong"],
  ["local/*:wrong", "local/*:HIGH", "local/*:high "],
  ["missing/*", "no-such-model:wrong", "missing"],
  ["*sonnet*", "gpt"], ["{anthropic,openai}/*"],
  ["@(anthropic|openai)/*"], ["!(local)/*"], ["!anthropic/*"],
  ["#comment*"], ["local/\\[0.2\\]glm"], ["local/[abc"],
  ["local/.*", "local/**", "本地/*"], [" OPENAI/* "],
  ["", " ", "*:bogus", "*:high", "missing:low"],
];
for (const patterns of cases) {
  test(`catalog scope matches SDK for ${JSON.stringify(patterns)}`, () => assertEquivalent(patterns));
}

test("literal wildcard IDs retain exact-match precedence, including duplicates and ambiguity", async () => {
  for (const models of [
    [...catalog, model("remote", "[0.2]glm")],
    [...catalog, model("local", "[0.2]glm", "Duplicate")],
    [model("a/b", "literal*"), model("a", "b/literal*"), model("a", "b/literal-extra")],
  ]) {
    await assertEquivalent(["[0.2]glm", "local/[0.2]glm", "a/b/literal*", "literal*", "*"], models);
  }
});

test("deduplication keeps the first object and thinking level without reference-key collisions", async () => {
  const models = [
    model("a/b", "c"), model("a", "b/c"),
    model("a", "same"), model("a", "same", "Duplicate"),
    model("A", "same"), model("a", "SAME"),
    model("a\u0000b", "c"), model("a", "b\u0000c"),
  ];
  await assertEquivalent(["**:low", "*:high", "a/*:max", "same:off"], models);
});

test("empty catalogs and oversized patterns have the same results and errors as SDK", async () => {
  const oversized = "x".repeat(65537) + "*";
  await assertEquivalent(["*", "missing:wrong", oversized], []);
  await assert.rejects(sdkResolve([oversized], catalog), /pattern is too long/);
  await assert.rejects(resolveCatalogPatterns([oversized], catalog), /pattern is too long/);
});

test("generated overlapping rules match SDK model order, pins and diagnostics", async () => {
  const patterns = [
    "*", "**", "a/*", "B/*", "a/*:off", "b/*:max", "*:low", "**:high",
    "*claude*", "a/[ab]*", "[ab]/*", "{a,b}/*", "!a/*", "#*", "a/?",
    "same", "same:medium", "missing:wrong", "model:exacto", "a/ [0.2]glm",
  ];
  const models = [
    model("a", "same"), model("b", "same"), model("a", "alpha"), model("b", "beta"),
    model("gateway", "a/alpha"), model("a", "[0.2]glm"), model("a", "0glm"),
    model("b", "model:exacto"), model("b", "model"), model("a", ".private"),
  ];
  for (let i = 0; i < patterns.length; i++) {
    for (let j = 0; j < patterns.length; j++) {
      await assertEquivalent([patterns[i], patterns[j], patterns[(i + j) % patterns.length]], models);
    }
  }
});

test("catalog matching does not retain results across calls or mutate inputs", async () => {
  const patterns = Object.freeze(["a/*:high", "missing"]);
  const models = Object.freeze([Object.freeze(model("a", "first"))]);
  await assertEquivalent(patterns, models);
  await assertEquivalent(patterns, [model("a", "second")]);
  await assertEquivalent(["a/*:low"], models);
});

test("the compiled matcher uses the same minimatch version as the SDK", () => {
  const require = createRequire(import.meta.url);
  const sdkRequire = createRequire(import.meta.resolve("@earendil-works/pi-coding-agent"));
  const installed = JSON.parse(readFileSync(require.resolve("minimatch/package.json"), "utf8"));
  const sdkInstalled = JSON.parse(readFileSync(sdkRequire.resolve("minimatch/package.json"), "utf8"));
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(installed.version, sdkInstalled.version);
  assert.equal(manifest.dependencies.minimatch, installed.version);
});

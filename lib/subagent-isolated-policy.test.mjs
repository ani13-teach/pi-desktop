import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createOfficialPluginFixture } from "../tests/helpers/official-plugin-fixture.mjs";

const official = await createOfficialPluginFixture({ entryPoints: ["lib/subagent-core/resource-policy.ts", "builtin/pi-subagents/plugin/src/index.ts"] });
test.after(() => official.dispose());
const { resolveAgentExtensionLoading: resolve, parseExtSelectors, formatToolsSuffix } = official.backend;

test("isolated loading selects names and configured paths, never treats selector names as paths", async () => {
  const cwd = join(official.root, "project");
  const selected = join(cwd, "external", "src", "index.ts");
  const unrelated = join(cwd, "unrelated", "src", "index.ts");
  for (const [directory, name] of [[join(cwd, "external"), "@fixture/selected"], [join(cwd, "unrelated"), "@fixture/unrelated"]]) {
    await mkdir(join(directory, "src"), { recursive: true });
    await writeFile(join(directory, "package.json"), JSON.stringify({ name, pi: { extensions: ["./src/index.ts"] } }));
    await writeFile(join(directory, "src", "index.ts"), "export default function() {}\n");
  }
  assert.deepEqual(resolve({ extensions: [selected, unrelated, "*"], excludeExtensions: ["selected"], extSelectors: ["ext:SELECTED/tool", "ext:codemode"] }, true, cwd), {
    extensions: ["selected", "codemode", selected],
  });
  assert.deepEqual(resolve({ extensions: true, extSelectors: [] }, true, cwd), { extensions: false });
  assert.deepEqual(resolve({ extensions: false, extSelectors: ["ext:codemode"] }, true, cwd), { extensions: ["codemode"] });
  const config = { extensions: ["other", unrelated], excludeExtensions: ["codemode"], extSelectors: ["ext:codemode"] };
  assert.deepEqual(resolve(config, false, cwd), { extensions: config.extensions, excludeExtensions: config.excludeExtensions });
  assert.deepEqual(config.extSelectors, ["ext:codemode"], "resolution does not mutate saved user settings");
});

test("bare selectors do not undo precise tool narrowing", () => {
  const result = parseExtSelectors(["ext:Foo", "ext:foo/allowed", "ext:foo/second", "ext:bar"]);
  assert.deepEqual([...result.extNames], ["foo", "bar"]);
  assert.deepEqual([...result.narrowing.get("foo")], ["allowed", "second"]);
  assert.equal(result.narrowing.has("bar"), false);
});

test("capability suffix does not label isolated extension-only agents as tool-less", () => {
  const base = { builtinToolNames: [], isolated: true, extensions: false };
  assert.equal(formatToolsSuffix(base), "none");
  assert.equal(formatToolsSuffix({ ...base, extSelectors: ["ext:codemode"] }), "no built-ins, extension tools only");
  assert.equal(formatToolsSuffix({ ...base, extensions: true }), "none");
  assert.equal(formatToolsSuffix({ ...base, builtinToolNames: ["read"], extSelectors: ["ext:codemode"] }), "read");
  assert.equal(formatToolsSuffix({ builtinToolNames: [], extensions: false, extSelectors: ["ext:codemode"] }), "none");
  assert.equal(formatToolsSuffix({ builtinToolNames: [], extensions: true }), "no built-ins, extension tools only");
});

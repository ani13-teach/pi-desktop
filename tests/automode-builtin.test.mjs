/**
 * The rule that decides which copy of auto mode survives.
 *
 * Two copies would register the same commands and the same `automode_inspect`
 * tool twice and run two classifiers, so the copy compiled into this build wins
 * and an installed plugin copy is dropped. Pre-import filtering is exercised
 * separately in automode-loader.test.mjs; these cases cover defensive cleanup.
 *
 * Run with: node --experimental-strip-types --test tests/automode-builtin.test.mjs
 */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const sharedRoot = fileURLToPath(new URL("../local-plugins/pi-shared-extensions/", import.meta.url));
const { isSafetyControlPath, automodeRuntimePaths } = await import("../local-plugins/pi-shared-extensions/src/automode/paths.ts");
const { deterministicHardDeny } = await import("../local-plugins/pi-shared-extensions/src/automode/hard-deny.ts");
const { PI_GLOBAL_SETTINGS, HOME } = await import("../local-plugins/pi-shared-extensions/src/automode/constants.ts");

const { BUILTIN_AUTOMODE_PATH, preferBuiltinAutomode } = await import("../lib/automode-builtin.ts");

const INLINE = BUILTIN_AUTOMODE_PATH;
const GLOBAL_COPY = "C:/Users/jch/.pi/agent/extensions/pi-automode/extensions/index.ts";
const PROJECT_COPY = "C:/work/repo/.pi/extensions/pi-automode/extensions/index.ts";
const UNRELATED = "C:/Users/jch/.pi/agent/extensions/pi-usage-monitor/index.ts";

function extension(path) {
  return { path, tools: new Map([["automode_inspect", {}]]) };
}

function result(extensions, errors = []) {
  return { extensions, errors, runtime: {} };
}

test("keeps the built-in copy and drops an installed plugin copy", () => {
  const base = result(
    [extension(GLOBAL_COPY), extension(INLINE)],
    [{ path: INLINE, error: `Tool "automode_inspect" conflicts with ${GLOBAL_COPY}` }],
  );

  const out = preferBuiltinAutomode(base);

  assert.deepEqual(out.extensions.map((entry) => entry.path), [INLINE]);
  assert.deepEqual(out.errors, []);
});

test("drops a project-local copy too", () => {
  const out = preferBuiltinAutomode(result([extension(PROJECT_COPY), extension(INLINE)]));

  assert.deepEqual(out.extensions.map((entry) => entry.path), [INLINE]);
});

test("leaves unrelated extensions alone", () => {
  const out = preferBuiltinAutomode(result([extension(UNRELATED), extension(INLINE)]));

  assert.deepEqual(out.extensions.map((entry) => entry.path), [UNRELATED, INLINE]);
});

test("keeps the plugin copy when the built-in one is not loaded", () => {
  // A host that does not register the built-in must retain standalone behavior.
  const base = result([extension(GLOBAL_COPY)]);

  assert.equal(preferBuiltinAutomode(base), base);
});

test("a build without a duplicate is left untouched", () => {
  const base = result([extension(INLINE)], [{ path: "x", error: "kept" }]);

  assert.equal(preferBuiltinAutomode(base), base);
});

test("shared source, entries, bundles and historical config remain safety controls outside cwd", () => {
  const cwd = tmpdir();
  const targets = [
    join(sharedRoot, "src/automode/extension.ts"),
    join(sharedRoot, "src/automode/classifier.ts"),
    join(sharedRoot, "src/automode/config.ts"),
    join(sharedRoot, "entries/auto-mode.ts"),
    join(sharedRoot, "dist/auto-mode.js"),
    join(sharedRoot, "dist/chunks/policy.mjs"),
    join(HOME, ".pi/agent/extensions/pi-automode/extensions/auto-mode.ts"),
    ...PI_GLOBAL_SETTINGS,
  ];
  for (const path of targets) {
    assert.equal(isSafetyControlPath(path, cwd), true, path);
    for (const tool of ["write", "edit"]) {
      assert.match(deterministicHardDeny(tool, { path }, cwd), /safety-control/, path);
    }
  }
  assert.equal(isSafetyControlPath(join(sharedRoot, "src/ordinary.ts"), cwd), false);
  assert.deepEqual(PI_GLOBAL_SETTINGS, [resolve(HOME, ".pi/agent/extensions/pi-automode/config.json")]);
  const paths = automodeRuntimePaths(pathToFileURL(join(sharedRoot, "src/automode/extension.ts")).href);
  assert.equal(paths.entryPath, join(sharedRoot, "entries/auto-mode.ts"));
});

test("bundled import.meta.url protects installed source, entry, bundle and chunks", async t => {
  const root = await mkdtemp(join(tmpdir(), "pi-shared-automode-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const outfile = join(root, "dist/guard.mjs");
  await mkdir(dirname(outfile), { recursive: true });
  await build({ entryPoints: [join(sharedRoot, "src/automode/paths.ts")], outfile,
    bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  const bundled = await import(pathToFileURL(outfile).href);
  for (const path of [outfile, join(root, "dist/chunks/runtime.mjs"),
    join(root, "src/automode/config.ts"), join(root, "entries/auto-mode.ts")]) {
    assert.equal(bundled.isSafetyControlPath(path, tmpdir()), true, path);
  }
  assert.equal(bundled.isSafetyControlPath(join(root, "src/ordinary.ts"), tmpdir()), false);
});

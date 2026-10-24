import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { constants } from "node:fs";
import { access, copyFile, mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const stage = await mkdtemp(join(tmpdir(), "pi-subagent-decoupled-"));
const paths = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0").filter(Boolean).filter(path =>
    (!path.startsWith("builtin/pi-subagents/") || path.startsWith("builtin/pi-subagents/plugin/")) && !path.startsWith(".pi/") && !path.startsWith(".tmp"));
async function exists(path) {
  try { await access(path, constants.F_OK); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}
function run(args) {
  const result = spawnSync(process.execPath, args, { cwd: stage, env: { ...process.env, PI_OFFLINE: "1" }, stdio: "inherit" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, "Command failed: node " + args.join(" "));
}
try {
  for (const path of new Set(paths)) {
    const source = join(root, path), target = join(stage, path);
    if (!await exists(source)) continue;
    await mkdir(dirname(target), { recursive: true });
    await copyFile(source, target);
  }
  await symlink(join(root, "node_modules"), join(stage, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  assert.equal(await exists(join(stage, "builtin", "pi-subagents", "src")), false);
  run(["node_modules/typescript/bin/tsc", "--noEmit"]);
  run(["scripts/build-desktop.mjs"]);
  const map = JSON.parse(await readFile(join(stage, "dist/main/backend.mjs.map"), "utf8"));
  assert.deepEqual(map.sources.filter(source => /builtin[/\\\\]pi-subagents|local-plugins[/\\\\]pi-subagents/.test(source)), []);
  assert.equal(await exists(join(stage, "dist/main/pi-subagents.mjs")), false);
  const pluginDir = join(stage, "dist/main/builtin/pi-subagents");
  for (const path of ["extension.ts", "package.json", "LICENSE", "src/index.ts", "src/core/settings.ts", "scripts/build.mjs", "dist/runtime.json"]) {
    assert.equal(await exists(join(pluginDir, path)), true, path);
  }
  const revision = JSON.parse(await readFile(join(pluginDir, "dist/runtime.json"), "utf8"));
  assert.equal(await exists(join(pluginDir, "dist", revision.module)), true);
  const pkg = JSON.parse(await readFile(join(stage, "package.json"), "utf8"));
  assert.ok(pkg.build.asarUnpack.includes("dist/main/builtin/**/*"));
  run(["scripts/test-subagent-plugin.mjs"]);
  run(["tests/subagent-runtime-ipc.mjs"]);
  console.log("PASS decoupled build, SDK suites and IPC without vendored subagent root sources");
} finally {
  await rm(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

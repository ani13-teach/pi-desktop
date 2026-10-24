import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url);
const { checkPluginUpdates, isPluginSourceCheckable } = await jiti.import("./plugin-updates.ts");
function fixture(t) {
  const base = process.platform === "win32" ? join(process.env.PUBLIC ?? join(dirname(homedir()), "Public"), "Documents") : tmpdir();
  const root = mkdtempSync(join(base, "pi-plugin-update-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const agentDir = join(root, "agent"), cwd = join(root, "project");
  mkdirSync(agentDir); mkdirSync(cwd);
  const pkg = (name, scope = "user", version = "1.0.0") => {
    const path = join(scope === "project" ? join(cwd, ".pi") : agentDir, "npm/node_modules", name);
    mkdirSync(path, { recursive: true }); writeFileSync(join(path, "package.json"), JSON.stringify({ name, version }));
    return { source: "npm:" + name, scope, installedPath: path };
  };
  return { root, agentDir, cwd, pkg };
}
test("only real npm kind can check, retaining exact-version pin semantics", () => {
  assert.equal(isPluginSourceCheckable("npm:pkg@1.2.3", "npm"), false);
  for (const source of ["npm:pkg@^1.2", "npm:pkg@~2", "npm:pkg@latest"]) assert.equal(isPluginSourceCheckable(source, "npm"), true);
  for (const kind of ["local", "official"]) {
    assert.equal(isPluginSourceCheckable("npm:pkg", kind), false);
    assert.equal(isPluginSourceCheckable("git:github.com/user/repo", kind), false);
  }
  assert.equal(isPluginSourceCheckable("git:github.com/user/repo", "npm"), false);
  assert.equal(isPluginSourceCheckable("npm:pkg"), false);
});
test("single-plugin check runs only its own remote command", async t => {
  const f = fixture(t); const first = f.pkg("first"), second = f.pkg("second");
  const checked = [];
  const results = await checkPluginUpdates(f.cwd, { source: first.source, scope: "global" }, {
    agentDir: f.agentDir, packages: [first, second],
    runCommand: async (_command, args) => { checked.push(args[1]); return JSON.stringify("1.0.0"); },
  });
  assert.deepEqual(checked, ["first"]); assert.equal(results[0].state, "up-to-date");
});
test("missing npm and source-prefix spoofing never run commands; full check excludes them", async t => {
  const f = fixture(t);
  const spoof = join(f.root, "outside"); mkdirSync(spoof);
  const packages = [{ source: "npm:missing", scope: "user" }, { source: "npm:spoof", scope: "user", installedPath: spoof }];
  const options = { agentDir: f.agentDir, packages, runCommand: async () => { throw new Error("must not execute"); } };
  assert.deepEqual(await checkPluginUpdates(f.cwd, undefined, options), []);
  const result = await checkPluginUpdates(f.cwd, { source: "npm:missing", scope: "global" }, options);
  assert.equal(result[0].state, "unsupported");
});
test("managed path checks use the trusted package name, keep original identity and respect offline", async t => {
  const f = fixture(t); const pkg = f.pkg("@fixture/path-check");
  pkg.source = pkg.installedPath;
  const commands = [];
  const options = { agentDir: f.agentDir, packages: [pkg], runCommand: async (_command, args) => { commands.push(args); return JSON.stringify("1.1.0"); } };
  let results = await checkPluginUpdates(f.cwd, { source: pkg.source, scope: "global" }, options);
  assert.equal(results[0].state, "update-available"); assert.equal(results[0].source, pkg.source);
  assert.equal(results[0].type, "npm"); assert.equal(results[0].displayName, "@fixture/path-check");
  assert.deepEqual(commands, [["view", "@fixture/path-check", "version", "--json"]]);
  const offline = process.env.PI_OFFLINE;
  try {
    process.env.PI_OFFLINE = "1"; commands.length = 0;
    results = await checkPluginUpdates(f.cwd, { source: pkg.source, scope: "global" }, options);
    assert.equal(results[0].state, "error"); assert.match(results[0].message, /PI_OFFLINE/);
    assert.equal(results[0].type, "npm"); assert.equal(results[0].displayName, "@fixture/path-check");
    assert.deepEqual(commands, []);
  } finally { if (offline === undefined) delete process.env.PI_OFFLINE; else process.env.PI_OFFLINE = offline; }
});
test("failed registry commands report errors without claiming no updates", async t => {
  const f = fixture(t);
  const results = await checkPluginUpdates(f.cwd, undefined, { agentDir: f.agentDir, packages: [f.pkg("failed")],
    runCommand: async () => { throw new Error("registry unavailable"); },
  });
  assert.equal(results[0].state, "error"); assert.equal(results[0].message, "registry unavailable");
});
test("ranges use selected semver constraint, scopes are isolated, pinned checks never query", async t => {
  const f = fixture(t);
  const range = { ...f.pkg("range", "user", "1.2.0"), source: "npm:range@^1.2" };
  const stable = { ...f.pkg("stable", "project", "2.0.0"), source: "npm:stable@latest" };
  const pinned = { ...f.pkg("pinned"), source: "npm:pinned@1.0.0" };
  const queried = [];
  const options = { agentDir: f.agentDir, packages: [range, stable, pinned],
    runCommand: async (_command, args) => { queried.push(args[1]); return args[1] === "range@^1.2" ? JSON.stringify(["1.2.0", "1.3.0", "2.0.0"]) : JSON.stringify("2.0.0"); },
  };
  const results = await checkPluginUpdates(f.cwd, undefined, options);
  assert.deepEqual(results.map(r => r.state), ["update-available", "up-to-date", "unsupported"]);
  assert.deepEqual(queried, ["range@^1.2", "stable@latest"]);
  queried.length = 0;
  assert.deepEqual(await checkPluginUpdates(f.cwd, { source: range.source, scope: "project" }, options), []);
  assert.deepEqual(queried, []);
});

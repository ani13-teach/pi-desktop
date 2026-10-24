import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

// Keep SDK ancestor discovery away from the real user's .pi directory.
const tempBase = process.platform === "win32"
  ? join(process.env.PUBLIC ?? join(dirname(homedir()), "Public"), "Documents")
  : tmpdir();
const root = await mkdtemp(join(tempBase, "pi-desktop-plugin-route-"));
const agentDir = join(root, "agent");
const cwd = join(root, "project");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
await mkdir(join(agentDir, "extensions"), { recursive: true });
await mkdir(cwd);
await writeFile(join(agentDir, "extensions", "rtk.ts"), "export default () => {};\n");

const jiti = createJiti(import.meta.url, {
  alias: {
    "@": process.cwd(),
    "next/server": join(process.cwd(), "desktop/shims/next-server.ts"),
  },
});
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");
const { trustProject } = await jiti.import("../../../lib/project-trust.ts");
const { DefaultPackageManager, SettingsManager } = await jiti.import("@earendil-works/pi-coding-agent");
const { GET, POST } = await jiti.import("./route.ts");
allowFileRoot(cwd);

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  await rm(root, { recursive: true, force: true });
});

test("lists auto-discovered top-level extensions", async () => {
  const response = await GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(cwd)}`));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.packages.filter(pkg => pkg.kind !== "official"), []);
  assert.deepEqual(body.npmRoots, [join(agentDir, "npm"), join(cwd, ".pi", "npm")]);
  assert.deepEqual(body.standaloneExtensions, [{
    kind: "extension",
    name: "rtk",
    path: join(agentDir, "extensions", "rtk.ts"),
    relativePath: join("extensions", "rtk.ts"),
    scope: "global",
    enabled: true,
  }]);
  assert.equal(body.totals.extensions, 1 + body.packages.filter(pkg => pkg.kind === "official" && pkg.status === "loaded").reduce((n, pkg) => n + pkg.counts.extensions, 0));
});

test("trusted projects expose their managed npm directory", async () => {
  const trustedCwd = join(root, "trusted-project");
  await mkdir(trustedCwd);
  allowFileRoot(trustedCwd);
  await trustProject(trustedCwd);
  const response = await GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(trustedCwd)}`));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).npmRoots, [join(agentDir, "npm"), join(trustedCwd, ".pi", "npm")]);
});

test("removes existing local declaration without deleting its files", async () => {
  const source = join("local", "existing-plugin");
  const packageDir = join(agentDir, source);
  await mkdir(packageDir, { recursive: true });
  await writeFile(join(packageDir, "package.json"), JSON.stringify({ name: "existing-plugin" }));
  await seedPackages([source]);
  assert.equal((await removePackage(source)).status, 200);
  assert.deepEqual((await readSettings()).packages, []);
  assert.equal(JSON.parse(await readFile(join(packageDir, "package.json"), "utf8")).name, "existing-plugin");
});

test("removes an absolute local source", async () => {
  const source = join(root, "missing-absolute-plugin");
  await seedPackages([source]);
  assert.equal((await removePackage(source)).status, 200);
  assert.deepEqual((await readSettings()).packages, []);
});

test("unknown, wrong-scope and repeated removals report not found", async (t) => {
  const source = "local/deleted-plugin";
  await seedPackages([source]);
  const calls = [];
  t.mock.method(DefaultPackageManager.prototype, "remove", async (...args) => { calls.push(args); });
  assert.equal((await removePackage("local/unknown-plugin")).status, 404);
  assert.equal((await removePackage(source, "project")).status, 404);
  assert.deepEqual(calls, []);
  assert.deepEqual((await readSettings()).packages, [source]);
  assert.equal((await removePackage(source)).status, 200);
  assert.equal((await removePackage(source)).status, 404);
  assert.equal(calls.length, 0);
});

for (const source of ["npm:test-plugin@1.0.0"]) {
  test(`uninstall failures preserve declaration (${source})`, async (t) => {
    await seedPackages([disabled(source)]);
    t.mock.method(DefaultPackageManager.prototype, "remove", async (input, options) => {
      assert.equal(input, source);
      assert.deepEqual(options, { local: false });
      throw new Error("Synthetic uninstall failure");
    });
    const response = await removePackage(source);
    assert.equal(response.status, 500);
    assert.match((await response.json()).error, /Synthetic uninstall failure/);
    assert.deepEqual((await readSettings()).packages, [disabled(source)]);
  });

  test(`successful uninstall precedes declaration removal (${source})`, async (t) => {
    await seedPackages([disabled(source)]);
    let called = false;
    t.mock.method(DefaultPackageManager.prototype, "remove", async (input, options) => {
      assert.equal(input, source);
      assert.deepEqual(options, { local: false });
      assert.deepEqual((await readSettings()).packages, [disabled(source)]);
      called = true;
    });
    const response = await removePackage(source);
    assert.equal(response.status, 200);
    assert.equal(called, true);
    assert.deepEqual((await readSettings()).packages, []);
  });
}

test("waits for settings flush before returning the refreshed list", async (t) => {
  const source = "local/deleted-plugin";
  await seedPackages([source]);
  const original = SettingsManager.prototype.flush;
  let flushed = false;
  t.mock.method(SettingsManager.prototype, "flush", async function () {
    await new Promise((resolve) => setTimeout(resolve, 25));
    await original.call(this);
    assert.deepEqual((await readSettings()).packages, []);
    flushed = true;
  });
  const response = await removePackage(source);
  assert.equal(response.status, 200);
  assert.equal(flushed, true);
  assert.deepEqual((await response.json()).packages.filter(pkg => pkg.kind !== "official"), []);
});

test("settings persistence errors are not reported as success", async (t) => {
  await seedPackages(["local/deleted-plugin"]);
  let reads = 0;
  t.mock.method(SettingsManager.prototype, "drainErrors", () => ++reads === 1 ? [] : [{
    scope: "global", error: new Error("Synthetic persistence failure"),
  }]);
  const response = await removePackage("local/deleted-plugin");
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /Synthetic persistence failure/);
});

for (const scope of ["global", "project"]) {
  test(`unrelated corrupt settings do not fail ${scope} removal`, async () => {
    const source = "local/deleted-plugin";
    await seedPackages(scope === "global" ? [source] : [], scope === "project" ? [source] : []);
    const otherScope = scope === "global" ? "project" : "global";
    await writeFile(settingsPath(otherScope), "not valid JSON");
    assert.equal((await removePackage(source, scope)).status, 200);
    assert.deepEqual((await readSettings(scope)).packages, []);
    assert.equal(await readFile(settingsPath(otherScope), "utf8"), "not valid JSON");
  });

  test(`corrupt ${scope} settings prevent uninstall`, async (t) => {
    await seedPackages([], []);
    await writeFile(settingsPath(scope), "not valid JSON");
    let called = false;
    t.mock.method(DefaultPackageManager.prototype, "remove", async () => { called = true; });
    assert.equal((await removePackage("npm:test-plugin", scope)).status, 500);
    assert.equal(called, false);
    assert.equal(await readFile(settingsPath(scope), "utf8"), "not valid JSON");
  });
}

test("untrusted project declarations cannot be removed", async () => {
  await seedPackages([], ["local/deleted-plugin"]);
  await rm(join(agentDir, "trust.json"), { force: true });
  const listing = await GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(cwd)}`));
  assert.equal(listing.status, 200);
  assert.deepEqual((await listing.json()).npmRoots, [join(agentDir, "npm")]);
  const response = await removePackage("local/deleted-plugin", "project");
  assert.equal(response.status, 403);
  assert.deepEqual((await readSettings("project")).packages, ["local/deleted-plugin"]);
});

const disabled = (source) => ({ source, extensions: [], skills: [], prompts: [], themes: [] });
const settingsPath = (scope) => join(scope === "project" ? join(cwd, ".pi") : agentDir, "settings.json");

async function seedPackages(globalPackages, projectPackages = []) {
  await mkdir(join(cwd, ".pi"), { recursive: true });
  await writeFile(settingsPath("global"), JSON.stringify({ packages: globalPackages, theme: "dark" }));
  await writeFile(settingsPath("project"), JSON.stringify({ packages: projectPackages }));
  trustProject(cwd, agentDir);
  for (const [scope, packages] of [["global", globalPackages], ["project", projectPackages]]) {
    for (const entry of packages) {
      const source = typeof entry === "string" ? entry : entry.source;
      if (!source.startsWith("npm:")) continue;
      const name = source.slice(4).replace(/(?<!^)@[^@]*$/, "");
      const dir = join(scope === "global" ? agentDir : join(cwd, ".pi"), "npm", "node_modules", name);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0", pi: { extensions: [] } }));
    }
  }
}

async function readSettings(scope = "global") {
  return JSON.parse(await readFile(settingsPath(scope), "utf8"));
}

function removePackage(source, scope = "global") {
  return POST(new Request("http://localhost/api/plugins", {
    method: "POST",
    headers: { host: "localhost", "content-type": "application/json" },
    body: JSON.stringify({ action: "remove", source, scope, cwd }),
  }));
}

for (const scope of ["global", "project"]) {
  for (const filtered of [false, true]) {
    test(`removes missing relative local package (${scope}, ${filtered ? "disabled object" : "string"})`, async () => {
      const source = join("local", "extensions", "deleted-plugin");
      const entry = filtered ? disabled(source) : source;
      const retained = disabled("local/retained-plugin");
      await seedPackages(
        scope === "global" ? [entry, retained] : [entry],
        scope === "project" ? [entry, retained] : [entry],
      );
      const response = await removePackage(source, scope);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.packages.some((pkg) => pkg.source === source && pkg.scope === scope), false);
      assert.deepEqual((await readSettings(scope)).packages, [retained]);
      assert.deepEqual((await readSettings(scope === "global" ? "project" : "global")).packages, [entry]);
      assert.equal((await readSettings()).theme, "dark");
      const refreshed = await GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(cwd)}`));
      assert.equal((await refreshed.json()).packages.some((pkg) => pkg.source === source && pkg.scope === scope), false);
    });
  }
}

function mutatePackage(action, source, scope) {
  return POST(new Request("http://localhost/api/plugins", {
    method: "POST", headers: { host: "localhost", "content-type": "application/json" },
    body: JSON.stringify({ action, source, cwd, ...(scope === undefined ? {} : { scope }) }),
  }));
}

for (const scope of [undefined, "project"]) {
  const label = scope ?? "omitted (global)";
  test(`npm install targets ${label} scope without installing anything`, async (t) => {
    await seedPackages([], []);
    const calls = [];
    t.mock.method(DefaultPackageManager.prototype, "installAndPersist", async (...args) => calls.push(args));
    const response = await mutatePackage("install", "npm:api-scope-test", scope);
    assert.equal(response.status, 200);
    assert.deepEqual(calls, [["npm:api-scope-test", { local: scope === "project" }]]);
  });

  test(`npm remove targets ${label} scope and preserves the other declaration`, async (t) => {
    const source = "npm:api-scope-test";
    await seedPackages([source], [source]);
    const calls = [];
    t.mock.method(DefaultPackageManager.prototype, "remove", async (...args) => calls.push(args));
    const response = await mutatePackage("remove", source, scope);
    assert.equal(response.status, 200);
    assert.deepEqual(calls, [[source, { local: scope === "project" }]]);
    const target = scope ?? "global", other = target === "global" ? "project" : "global";
    assert.deepEqual((await readSettings(target)).packages, []);
    assert.deepEqual((await readSettings(other)).packages, [source]);
  });

  for (const source of ["npm:api-scope-test", undefined]) {
    test(`npm ${source ? "named" : "all"} update targets only ${label} scope`, async (t) => {
      const configured = "npm:api-scope-test";
      await seedPackages([configured], [configured]);
      const beforeGlobal = await readFile(settingsPath("global"), "utf8");
      const beforeProject = await readFile(settingsPath("project"), "utf8");
      const batches = [];
      t.mock.method(DefaultPackageManager.prototype, "updateConfiguredSources", async (sources) => batches.push(sources));
      const response = await mutatePackage("update", source, scope);
      assert.equal(response.status, 200);
      assert.equal(await readFile(settingsPath("global"), "utf8"), beforeGlobal);
      assert.equal(await readFile(settingsPath("project"), "utf8"), beforeProject);
      assert.deepEqual(batches.flat(), [{ source: configured, scope: scope === "project" ? "project" : "user" }]);
    });
  }
}

for (const action of ["install", "update", "remove"]) {
  test(`explicit project npm ${action} requires trust before invoking package mutations`, async (t) => {
    const source = "npm:api-scope-test";
    await seedPackages([source], [source]);
    await rm(join(agentDir, "trust.json"), { force: true });
    const beforeGlobal = await readFile(settingsPath("global"), "utf8");
    const beforeProject = await readFile(settingsPath("project"), "utf8");
    const calls = [];
    for (const method of ["installAndPersist", "remove", "updateConfiguredSources"]) {
      t.mock.method(DefaultPackageManager.prototype, method, async (...args) => calls.push({ method, args }));
    }
    assert.equal((await mutatePackage(action, source, "project")).status, 403);
    assert.deepEqual(calls, []);
    assert.equal(await readFile(settingsPath("global"), "utf8"), beforeGlobal);
    assert.equal(await readFile(settingsPath("project"), "utf8"), beforeProject);
  });
}

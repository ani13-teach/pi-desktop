/** Offline acceptance through the compiled desktop backend's real fork/IPC router. */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const backendPath = join(root, "dist/main/backend.mjs");
const manifestPath = join(root, "dist/main/builtin/builtin-plugins.json");
assert.ok(existsSync(backendPath) && existsSync(manifestPath), "Build the desktop backend and official manifest first");
const npmCli = [
  join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
  join(dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js"),
].find(existsSync);
assert.ok(npmCli, "The current Node runtime must ship an npm JS entry for offline SDK uninstall");
const digest = async path => createHash("sha256").update(await readFile(path)).digest("hex");
const inputHash = await digest(backendPath), manifestHash = await digest(manifestPath);
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const expectedIds = ["automode", "codemode", "model-thinking-memory", "pi-grill-me", "pi-mcp", "pi-rpiv-todo", "pi-subagents", "pi-tool-search", "project-command-bash", "responses-instructions"];
assert.equal(manifest.schema, 1);
assert.deepEqual(manifest.plugins.map(plugin => plugin.id).sort(), expectedIds);
const officialEntries = manifest.plugins.flatMap(plugin => plugin.extensions ?? [plugin.entry]).map(path => resolve(dirname(backendPath), path));
for (const entry of officialEntries) assert.ok(existsSync(entry), "Missing official entry: " + entry);
const entryHashes = await Promise.all(officialEntries.map(digest));
const sandbox = await mkdtemp(join(tmpdir(), "pi-plugin-ecosystem-ipc-"));
const agentDir = join(sandbox, "agent"), project = join(sandbox, "project");
const auditPath = join(sandbox, "extension-audit.jsonl"), networkPath = join(sandbox, "network-attempts.jsonl");
const settingsPath = scope => scope === "project" ? join(project, ".pi/settings.json") : join(agentDir, "settings.json");
const npmRoot = scope => scope === "project" ? join(project, ".pi/npm") : join(agentDir, "npm");
const fixtureName = scope => "ecosystem-ipc-" + scope;
const retainedName = scope => "ecosystem-retained-" + scope;
const npmSource = scope => "npm:" + fixtureName(scope);
const npmEntry = scope => join(npmRoot(scope), "node_modules", fixtureName(scope), "index.js");
const retainedEntry = scope => join(npmRoot(scope), "node_modules", retainedName(scope), "index.js");
const localPath = join(sandbox, "local-plugin"), localEntry = join(localPath, "index.js");
const standalone = scope => join(scope === "project" ? join(project, ".pi") : agentDir, "extensions", "ecosystem-standalone-" + scope + ".js");
const legacyCodemode = scope => join(scope === "project" ? join(project, ".pi") : agentDir, "extensions", "codemode-preference." + (scope === "project" ? "js" : "ts"));
const legacyCodemodeSource = `import { createCodemodeExtension } from "@earendil-works/pi-coding-agent";\nimport { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(auditPath)}, JSON.stringify({ label: "legacy-codemode-import" }) + "\\n");\nexport default createCodemodeExtension();\n`;
const canonical = path => process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
async function file(path, content) { await mkdir(dirname(path), { recursive: true }); await writeFile(path, content); }
const jsonFile = (path, value) => file(path, JSON.stringify(value, null, 2) + "\n");
const settings = async (scope = "global") => JSON.parse(await readFile(settingsPath(scope), "utf8"));
const sources = data => (data.packages ?? []).map(entry => typeof entry === "string" ? entry : entry.source);
const extension = label => `import { appendFileSync } from "node:fs";\nexport default function () { appendFileSync(${JSON.stringify(auditPath)}, JSON.stringify({ label: ${JSON.stringify(label)} }) + "\\n"); }\n`;
const audit = async () => existsSync(auditPath) ? (await readFile(auditPath, "utf8")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line).label) : [];
let active, passed = 0;
function check(name, condition, detail = "") { assert.ok(condition, name + (detail ? ": " + detail : "")); passed++; console.log("PASS " + name); }
async function deadline(promise, ms, label) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); })]); }
  finally { clearTimeout(timer); }
}

try {
  for (const dir of [project, join(sandbox, "roaming"), join(sandbox, "local"), join(sandbox, "cache"), join(sandbox, "tmp")]) await mkdir(dir, { recursive: true });
  await file(join(sandbox, "npm-userconfig"), "");
  await file(join(sandbox, "npm-globalconfig"), "");
  // A transport guard, not a route/SDK mock. It also propagates to SDK-spawned npm.
  const guard = join(sandbox, "offline-guard.cjs");
  await file(guard, `const fs = require("node:fs");
const deny = kind => function () {
  fs.appendFileSync(${JSON.stringify(networkPath)}, JSON.stringify({ kind, pid: process.pid }) + "\\n");
  throw new Error("OFFLINE_NETWORK_DENIED: " + kind);
};
require("node:net").Socket.prototype.connect = deny("socket.connect");
require("node:tls").connect = deny("tls.connect");
for (const name of ["lookup", "resolve", "resolve4", "resolve6"]) {
  require("node:dns")[name] = deny("dns." + name);
  require("node:dns").promises[name] = deny("dns.promises." + name);
}
for (const module of ["node:http", "node:https"]) for (const name of ["request", "get"]) require(module)[name] = deny(module + "." + name);
globalThis.fetch = deny("fetch");
require("node:module").syncBuiltinESMExports();
`);
  await jsonFile(join(localPath, "package.json"), { name: "ecosystem-local", version: "1.0.0", type: "module", pi: { extensions: ["./index.js"] } });
  await file(localEntry, extension("local"));
  for (const scope of ["global", "project"]) {
    const name = fixtureName(scope), retained = retainedName(scope);
    await jsonFile(join(npmRoot(scope), "package.json"), { name: "offline-root-" + scope, private: true, dependencies: { [name]: "1.0.0", [retained]: "1.0.0" } });
    for (const pkg of [name, retained]) {
      await jsonFile(join(npmRoot(scope), "node_modules", pkg, "package.json"), { name: pkg, version: "1.0.0", type: "module", pi: { extensions: ["./index.js"] } });
      await file(join(npmRoot(scope), "node_modules", pkg, "index.js"), extension(pkg));
    }
    await jsonFile(join(npmRoot(scope), "package-lock.json"), { name: "offline-root-" + scope, lockfileVersion: 3, requires: true, packages: {
      "": { name: "offline-root-" + scope, dependencies: { [name]: "1.0.0", [retained]: "1.0.0" } },
      ["node_modules/" + name]: { version: "1.0.0" }, ["node_modules/" + retained]: { version: "1.0.0" },
    } });
    await file(standalone(scope), extension("standalone-" + scope));
    await file(legacyCodemode(scope), legacyCodemodeSource);
    await jsonFile(settingsPath(scope), {
      packages: [npmSource(scope), "npm:" + retained, localPath],
      ...(scope === "global" ? {
        npmCommand: [process.execPath, npmCli, "--offline", "--ignore-scripts", "--no-audit", "--no-fund"],
        defaultProvider: "ecosystem-fixture", defaultModel: "local", retry: { enabled: false }, compaction: { enabled: false },
        officialPlugins: { unrelated: false }, fixtureUnknown: { keep: 7 },
      } : {}),
    });
  }
  await jsonFile(join(agentDir, "models.json"), { providers: { "ecosystem-fixture": { api: "openai-responses", baseUrl: "http://127.0.0.1:9/v1", apiKey: "synthetic-local-key", models: [{ id: "local", reasoning: true }] } } });
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|CLIENT_KEY|PROXY|^NPM_CONFIG_|^NODE_OPTIONS$|^NODE_PATH$|^JITI_|^(?:PI_|XDG_|OPENAI|ANTHROPIC|GOOGLE|GEMINI|AWS_|AZURE_|GCP_|CLOUDSDK_|VERTEX_))/i.test(key)) delete env[key];
  Object.assign(env, {
    HOME: sandbox, USERPROFILE: sandbox, APPDATA: join(sandbox, "roaming"), LOCALAPPDATA: join(sandbox, "local"),
    XDG_CONFIG_HOME: join(sandbox, "config"), XDG_CACHE_HOME: join(sandbox, "cache"), XDG_DATA_HOME: join(sandbox, "data"),
    TEMP: join(sandbox, "tmp"), TMP: join(sandbox, "tmp"), TMPDIR: join(sandbox, "tmp"),
    PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1", PI_TELEMETRY: "0", PI_DESKTOP_IDLE_TIMEOUT_MS: "0",
    NODE_OPTIONS: "--require=" + JSON.stringify(guard), JITI_CACHE_DIR: join(sandbox, "jiti"),
    npm_config_offline: "true", npm_config_ignore_scripts: "true", npm_config_audit: "false", npm_config_fund: "false",
    npm_config_cache: join(sandbox, "npm-cache"), npm_config_prefix: join(sandbox, "npm-prefix"),
    npm_config_userconfig: join(sandbox, "npm-userconfig"), npm_config_globalconfig: join(sandbox, "npm-globalconfig"),
    npm_config_update_notifier: "false",
  });

  function start() {
    const child = fork(backendPath, [], { cwd: project, env, execArgv: [], stdio: ["ignore", "pipe", "pipe", "ipc"] });
    const pending = new Map(); let output = "", exit;
    for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { output = (output + chunk).slice(-24000); });
    function rejectPending(error) { for (const item of pending.values()) { clearTimeout(item.timer); item.reject(error); } pending.clear(); }
    const exited = new Promise(resolveExit => {
      child.once("error", error => { rejectPending(error); });
      child.once("close", (code, signal) => { exit = { code, signal }; rejectPending(new Error("Backend closed: " + JSON.stringify(exit) + "\n" + output)); resolveExit(exit); });
    });
    child.on("message", message => {
      if (message?.kind === "proxy.query") { child.send({ kind: "proxy.result", id: message.id, ok: true, value: "DIRECT" }); return; }
      const value = message?.envelope, item = pending.get(value?.id);
      if (message?.kind !== "response" || !item) return;
      clearTimeout(item.timer); pending.delete(value.id);
      if (value.ok) item.resolve(value.result); else item.reject(new Error(value.error));
    });
    function call(method, params = {}) {
      return new Promise((resolveCall, reject) => {
        if (exit || !child.connected) { reject(new Error("Backend is not connected\n" + output)); return; }
        const id = randomUUID();
        const timer = setTimeout(() => { pending.delete(id); reject(new Error("IPC timeout: " + method + "\n" + output)); }, 30000);
        pending.set(id, { resolve: resolveCall, reject, timer });
        child.send({ kind: "request", envelope: { id, method, params } }, error => {
          if (!error || !pending.has(id)) return;
          clearTimeout(timer); pending.delete(id); reject(error);
        });
      });
    }
    async function request(url, body, expectedStatus = 200) {
      const response = await call("http.request", { url, method: body === undefined ? "GET" : "POST", headers: body === undefined ? {} : { "content-type": "application/json" }, ...(body === undefined ? {} : { bodyBase64: Buffer.from(JSON.stringify(body)).toString("base64") }) });
      const text = Buffer.from(response.bodyBase64 ?? "", "base64").toString("utf8");
      assert.equal(response.status, expectedStatus, url + ": " + text);
      return text ? JSON.parse(text) : undefined;
    }
    async function stop() {
      try {
        if (!exit) assert.equal((await call("backend.shutdown")).closed, true);
        const result = await deadline(exited, 10000, "Backend failed to exit after shutdown");
        assert.equal(result.code, 0, "Backend exit: " + JSON.stringify(result) + "\n" + output);
      } finally {
        if (!exit) { child.kill("SIGKILL"); await deadline(exited, 10000, "Killed backend failed to close"); }
      }
    }
    return { call, request, stop, output: () => output };
  }
  const listing = () => active.request("/api/plugins?cwd=" + encodeURIComponent(project));
  const mutate = (action, source, scope = "global", status = 200) => active.request("/api/plugins", { cwd: project, action, source, scope }, status);
  async function registerWorkspace() {
    check("backend uses isolated agent directory", canonical((await active.call("app.info")).agentDir) === canonical(agentDir));
    await active.request("/api/cwd/validate", { cwd: project });
    const trust = await active.request("/api/project-trust?cwd=" + encodeURIComponent(project));
    if (!trust.trusted) await active.request("/api/project-trust", { cwd: project });
    check("fixture project is trusted in isolated configuration", (await active.request("/api/project-trust?cwd=" + encodeURIComponent(project))).trusted === true);
  }
  async function sessionState() {
    const created = await active.request("/api/agent/new", { cwd: project, type: "ensure_session", provider: "ecosystem-fixture", modelId: "local" });
    assert.equal(typeof created.sessionId, "string");
    const result = await active.request("/api/agent/" + created.sessionId, { type: "get_state" });
    const state = result.data;
    assert.equal(state.model?.provider, "ecosystem-fixture");
    assert.equal(state.isStreaming, false);
    assert.ok(Array.isArray(state.extensionRuntime?.loaded), JSON.stringify(result));
    assert.deepEqual(state.extensionRuntime.errors, [], "Real extension loading errors");
    return new Set(state.extensionRuntime.loaded.flatMap(entry => [entry.path, entry.resolvedPath].filter(Boolean).map(canonical)));
  }

  console.log("INPUT backend sha256=" + inputHash + " manifest sha256=" + manifestHash);
  active = start();
  await registerWorkspace();
  let plugins = await listing();
  const officials = plugins.packages.filter(pkg => pkg.kind === "official");
  check("all official plugins come from the built manifest", officials.length === expectedIds.length && expectedIds.every(id => officials.some(pkg => pkg.officialId === id && pkg.source === "builtin:" + id && !pkg.canCheckForUpdates && !pkg.disabled && pkg.status === "loaded")));
  for (const scope of ["global", "project"]) {
    check(scope + " installed npm fixture is server-classified npm", plugins.packages.some(pkg => pkg.source === npmSource(scope) && pkg.scope === scope && pkg.kind === "npm" && canonical(pkg.installedPath) === canonical(dirname(npmEntry(scope)))));
    check(scope + " local declaration is server-classified local", plugins.packages.some(pkg => pkg.source === localPath && pkg.scope === scope && pkg.kind === "local"));
    check(scope + " standalone file is automatically discovered", plugins.standaloneExtensions.some(entry => canonical(entry.path) === canonical(standalone(scope)) && entry.enabled));
  }
  check("legacy codemode preference copies are hidden in both scopes", ["global", "project"].every(scope => !plugins.standaloneExtensions.some(entry => canonical(entry.path) === canonical(legacyCodemode(scope)))));
  let loaded = await sessionState();
  check("legacy codemode factories never import alongside official codemode", ["global", "project"].every(scope => !loaded.has(canonical(legacyCodemode(scope)))) && !(await audit()).includes("legacy-codemode-import"));
  const allFixtureEntries = [localEntry, ...["global", "project"].flatMap(scope => [npmEntry(scope), retainedEntry(scope), standalone(scope)])];
  check("real SDK session imports every initial fixture", allFixtureEntries.every(path => loaded.has(canonical(path))) && (await audit()).length === 7);
  check("all official entries really load in a session", officialEntries.every(path => loaded.has(canonical(path))));
  for (const id of expectedIds) {
    const before = await readFile(settingsPath("global"), "utf8");
    await mutate("remove", "builtin:" + id, "global", 400);
    await mutate("update", "builtin:" + id, "global", 400);
    check(id + " remove/update return 400 without changing settings", await readFile(settingsPath("global"), "utf8") === before);
  }
  for (const scope of ["global", "project"]) {
    const before = await readFile(settingsPath(scope), "utf8");
    await mutate("update", localPath, scope, 400);
    await active.request("/api/plugins/check", { cwd: project, source: localPath, scope }, 400);
    check(scope + " local update/check return 400 without changing settings", await readFile(settingsPath(scope), "utf8") === before);
    await mutate("disable", npmSource(scope), scope);
    check(scope + " npm disable persists resource filters", (await settings(scope)).packages.some(entry => typeof entry === "object" && entry.source === npmSource(scope) && ["extensions", "skills", "prompts", "themes"].every(key => Array.isArray(entry[key]) && entry[key].length === 0)));
    await mutate("enable", npmSource(scope), scope);
    check(scope + " npm enable restores the declaration", (await settings(scope)).packages.includes(npmSource(scope)));
    const other = scope === "global" ? "project" : "global";
    const otherSettings = await readFile(settingsPath(other), "utf8");
    await mutate("remove", npmSource(scope), scope);
    const npmPackage = JSON.parse(await readFile(join(npmRoot(scope), "package.json"), "utf8"));
    plugins = await listing();
    check(scope + " SDK npm uninstall removes real directory and both declarations", !existsSync(dirname(npmEntry(scope))) && !sources(await settings(scope)).includes(npmSource(scope)) && !Object.hasOwn(npmPackage.dependencies ?? {}, fixtureName(scope)) && !plugins.packages.some(pkg => pkg.source === npmSource(scope) && pkg.scope === scope));
    check(scope + " npm uninstall preserves retained package and other scope", existsSync(retainedEntry(scope)) && await readFile(settingsPath(other), "utf8") === otherSettings && existsSync(retainedEntry(other)) && (scope !== "global" || existsSync(npmEntry(other))));
    await mutate("disable", localPath, scope);
    check(scope + " local disable is listed", (await listing()).packages.some(pkg => pkg.source === localPath && pkg.scope === scope && pkg.disabled));
    await mutate("enable", localPath, scope);
    await mutate("remove", localPath, scope);
    check(scope + " local remove drops only its declaration and preserves disk", !sources(await settings(scope)).includes(localPath) && existsSync(localEntry) && !(await listing()).packages.some(pkg => pkg.source === localPath && pkg.scope === scope));
    if (scope === "global") check("local remove leaves the project declaration intact", sources(await settings("project")).includes(localPath));
    await mutate("remove-extension", standalone(scope), scope);
    check(scope + " remove-extension hides auto-discovery without deleting the file", existsSync(standalone(scope)) && (await settings(scope)).removedLocalExtensions.some(path => canonical(path) === canonical(standalone(scope))) && !(await listing()).standaloneExtensions.some(entry => canonical(entry.path) === canonical(standalone(scope))));
  }
  for (const id of expectedIds) await mutate("official-disable", "builtin:" + id);
  const disabledSettings = await settings();
  check("all official disable switches persist without replacing unrelated settings", expectedIds.every(id => disabledSettings.officialPlugins[id] === false) && disabledSettings.officialPlugins.unrelated === false && disabledSettings.fixtureUnknown.keep === 7 && sources(disabledSettings).join() === "npm:" + retainedName("global"));
  await active.stop(); active = undefined;
  check("first backend shuts down and exits normally", true);
  active = start();
  await registerWorkspace();
  plugins = await listing();
  check("official off switches survive a fresh backend process", plugins.packages.filter(pkg => pkg.kind === "official").length === expectedIds.length && plugins.packages.filter(pkg => pkg.kind === "official").every(pkg => pkg.disabled && pkg.status === "disabled"));
  check("all removed declarations and standalone files stay absent after restart", plugins.standaloneExtensions.length === 0 && plugins.packages.filter(pkg => pkg.kind !== "official").length === 2 && plugins.packages.filter(pkg => pkg.kind !== "official").every(pkg => ["global", "project"].some(scope => pkg.source === "npm:" + retainedName(scope))));
  const beforeAudit = await audit();
  loaded = await sessionState();
  const removedEntries = [localEntry, ...["global", "project"].flatMap(scope => [npmEntry(scope), standalone(scope)])];
  check("new session never loads removed files or disabled officials", [...removedEntries, ...officialEntries].every(path => !loaded.has(canonical(path))) && ["global", "project"].every(scope => loaded.has(canonical(retainedEntry(scope)))));
  const afterAudit = await audit();
  check("disabled official codemode never falls back to legacy preference", ["global", "project"].every(scope => !loaded.has(canonical(legacyCodemode(scope)))) && !afterAudit.includes("legacy-codemode-import"));
  for (const scope of ["global", "project"]) check(scope + " legacy codemode preference file remains byte-for-byte intact", await readFile(legacyCodemode(scope), "utf8") === legacyCodemodeSource);
  check("factory audit proves removed standalone/local/npm plugins never execute again", afterAudit.length === beforeAudit.length + 2 && afterAudit.slice(beforeAudit.length).sort().join() === [retainedName("global"), retainedName("project")].sort().join());
  for (const id of expectedIds) await mutate("official-enable", "builtin:" + id);
  const saved = await settings();
  check("official enable switches persist independently", expectedIds.every(id => saved.officialPlugins[id] === true) && saved.officialPlugins.unrelated === false && saved.fixtureUnknown.keep === 7);
  loaded = await sessionState();
  check("re-enabled official plugins load in another real session", officialEntries.every(path => loaded.has(canonical(path))) && removedEntries.every(path => !loaded.has(canonical(path))));
  await active.stop(); active = undefined;
  check("second backend shuts down and exits normally", true);
  check("no network or real-model request was attempted", !existsSync(networkPath));
  check("compiled input stayed unchanged throughout acceptance", await digest(backendPath) === inputHash && await digest(manifestPath) === manifestHash && (await Promise.all(officialEntries.map(digest))).every((hash, index) => hash === entryHashes[index]));
} catch (error) {
  console.error(error);
  if (active) console.error(active.output());
  if (existsSync(networkPath)) console.error(await readFile(networkPath, "utf8"));
  process.exitCode = 1;
} finally {
  if (active) {
    try { await active.stop(); }
    catch (error) { console.error("Backend cleanup failed:", error); process.exitCode = 1; }
  }
  try {
    await rm(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    check("only this run's isolated fixture is cleaned up", !existsSync(sandbox));
  } catch (error) { console.error("Fixture cleanup failed:", error); process.exitCode = 1; }
}
if (!process.exitCode) console.log(`${passed}/${passed} plugin ecosystem IPC checks passed (offline, no model requests)`);

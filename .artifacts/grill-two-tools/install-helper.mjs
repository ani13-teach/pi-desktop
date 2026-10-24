// lib/local-plugin-installation.ts
import { createHash, randomUUID as randomUUID2 } from "node:crypto";
import { cpSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync as renameSync2, rmSync } from "node:fs";
import { dirname as dirname2, isAbsolute, join as join2, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import lockfile from "proper-lockfile";
import { DefaultPackageManager, SettingsManager } from "@earendil-works/pi-coding-agent";

// lib/atomic-file.ts
import { randomUUID } from "crypto";
import { renameSync, unlinkSync, writeFileSync } from "fs";
import { basename, dirname, join } from "path";
function writePrivateFileAtomicSync(path, contents) {
  const dir = dirname(path);
  const tempPath = join(dir, `.${basename(path)}-${randomUUID()}.tmp`);
  let operationFailed = false;
  try {
    writeFileSync(tempPath, contents, {
      encoding: "utf8",
      flag: "wx",
      mode: 384,
      flush: true
    });
    renameSync(tempPath, path);
  } catch (error) {
    operationFailed = true;
    throw error;
  } finally {
    try {
      unlinkSync(tempPath);
    } catch (error) {
      if (error.code !== "ENOENT" && !operationFailed) {
        throw error;
      }
    }
  }
}

// lib/local-plugin-installation.ts
var stateName = ".local-plugin-installation.json";
var buildMarker = ".pi-local-plugin-build.json";
var legacyAliases = {
  "responses-instructions": ["responses-instructions"],
  "codemode-preference": ["codemode-preference"],
  "model-thinking-memory": ["model-thinking-memory"],
  "rpiv-todo": ["rpiv-todo", "pi-desktop-rpiv-todo"],
  "project-command-bash": ["project-command-bash", "pi-desktop-project-command-environment"],
  mcp: ["mcp"],
  codemode: ["codemode"],
  "tool-search": ["tool-search", "tool_search"],
  "pi-subagents": ["pi-subagents"]
};
var aliases = Object.values(legacyAliases).flat();
var record = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
var inside = (root, path) => {
  const rel = relative(root, path);
  return rel === "" || !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
};
var safeName = (name) => /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) && !["__proto__", "constructor", "prototype"].includes(name);
function present(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
function noLinks(root, path) {
  if (!inside(root, path)) throw new Error(`Local plugin path escapes controlled directory: ${path}`);
  let current = root;
  for (const part of ["", ...relative(root, path).split(sep).filter(Boolean)]) {
    current = part ? join2(current, part) : current;
    if (present(current) && lstatSync(current).isSymbolicLink()) throw new Error(`Local plugin symbolic link is not allowed: ${current}`);
  }
}
function json(path, optional = false) {
  if (!present(path) && optional) return {};
  const value = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  if (!record(value)) throw new Error(`Invalid local plugin configuration (expected object): ${path}`);
  return value;
}
function snapshot(root) {
  const result = /* @__PURE__ */ Object.create(null);
  let count = 0;
  const walk = (path, depth) => {
    if (++count > 3e4 || depth > 50) throw new Error(`Local plugin tree resource limit exceeded: ${root}`);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw new Error(`Local plugin symbolic link is not allowed: ${path}`);
    const key = relative(root, path).split(sep).join("/");
    if (stat.isDirectory()) {
      result[key] = `directory:${stat.mode & 511}`;
      for (const child of readdirSync(path).sort()) walk(join2(path, child), depth + 1);
    } else if (stat.isFile()) {
      result[key] = `${stat.mode & 511}:${createHash("sha256").update(readFileSync(path)).digest("hex")}`;
    } else throw new Error(`Unsupported local plugin file: ${path}`);
  };
  if (!lstatSync(root).isDirectory()) throw new Error(`Local plugin is not a real directory: ${root}`);
  walk(root, 0);
  return result;
}
var equal = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
function assertSnapshot(path, expected) {
  if (!equal(snapshot(path), expected)) throw new Error(`Local plugin conflict: local modifications detected; refusing to overwrite ${path}`);
}
function validSnapshot(v) {
  return record(v) && typeof v[""] === "string" && Object.entries(v).every(([key, value]) => typeof value === "string" && !isAbsolute(key) && !key.split(/[\\/]/).includes(".."));
}
function readState(agentDir) {
  const path = join2(agentDir, stateName);
  noLinks(agentDir, path);
  if (!present(path)) return { version: 1, initialized: false, installed: {} };
  const value = json(path);
  if (value.version !== 1 || typeof value.initialized !== "boolean" || !record(value.installed) || !Object.entries(value.installed).every(([name, item]) => safeName(name) && record(item) && validSnapshot(item.snapshot))) throw new Error(`Invalid local plugin installation record: ${path}`);
  if (value.transaction !== void 0) {
    const tx = value.transaction;
    if (!record(tx) || !["update", "remove"].includes(String(tx.kind)) || typeof tx.name !== "string" || !safeName(tx.name) || tx.kind === "update" && !Object.hasOwn(value.installed, tx.name) || typeof tx.backup !== "string" || !/^\.local-plugin-backup-[0-9a-f-]{36}$/.test(tx.backup) || !validSnapshot(tx.before) || tx.kind === "update" && (typeof tx.stage !== "string" || !/^\.local-plugin-stage-[0-9a-f-]{36}$/.test(tx.stage) || !validSnapshot(tx.after))) throw new Error(`Invalid local plugin transaction: ${path}`);
  }
  return value;
}
function save(agentDir, state) {
  noLinks(agentDir, join2(agentDir, stateName));
  writePrivateFileAtomicSync(join2(agentDir, stateName), JSON.stringify(state, null, 2) + "\n");
}
function manager(agentDir) {
  noLinks(agentDir, join2(agentDir, "settings.json"));
  json(join2(agentDir, "settings.json"), true);
  const settings = SettingsManager.create(agentDir, agentDir, { projectTrusted: false });
  const error = settings.drainErrors()[0];
  if (error) throw new Error(`Cannot read local plugin settings: ${error.error.message}`);
  const current = settings.getGlobalSettings();
  for (const kind of ["extensions", "skills", "prompts", "themes"]) {
    if (current[kind] !== void 0 && (!Array.isArray(current[kind]) || current[kind].some((item) => typeof item !== "string"))) throw new Error(`Invalid ${kind} in local plugin settings`);
  }
  if (current.packages !== void 0 && (!Array.isArray(current.packages) || current.packages.some((pkg) => !(typeof pkg === "string" || record(pkg) && typeof pkg.source === "string")))) throw new Error("Invalid packages in local plugin settings");
  for (const pkg of current.packages ?? []) if (typeof pkg !== "string") {
    for (const kind of ["extensions", "skills", "prompts", "themes"]) {
      if (pkg[kind] !== void 0 && (!Array.isArray(pkg[kind]) || pkg[kind].some((item) => typeof item !== "string"))) throw new Error(`Invalid package ${kind} in local plugin settings`);
    }
    if (pkg.autoload !== void 0 && typeof pkg.autoload !== "boolean") throw new Error("Invalid package autoload in local plugin settings");
  }
  return settings;
}
async function flush(settings) {
  await settings.flush();
  const error = settings.drainErrors()[0];
  if (error) throw new Error(`Cannot save local plugin settings: ${error.error.message}`);
}
function packageSource(pkg) {
  return typeof pkg === "string" ? pkg : pkg.source;
}
function localPath(source, agentDir) {
  if (/^(?:npm:|git:|https?:|ssh:|builtin:)/.test(source)) return;
  if (/^~[\\/]/.test(source)) source = join2(process.env.USERPROFILE ?? process.env.HOME ?? "", source.slice(2));
  return resolve(agentDir, source);
}
function sourceRoots(options) {
  const base = resolve(options.programRoot ?? dirname2(fileURLToPath(options.moduleUrl ?? import.meta.url)));
  const unpacked = base.replace(/([\\/])app\.asar([\\/]|$)/, "$1app.asar.unpacked$2");
  return [.../* @__PURE__ */ new Set([
    join2(unpacked, "local-plugins"),
    join2(unpacked, "dist", "main", "local-plugins"),
    join2(base, "..", "dist", "main", "local-plugins"),
    join2(base, "..", "local-plugins"),
    join2(base, "..", "..", "local-plugins")
  ])];
}
function gifts(options) {
  for (const root of sourceRoots(options)) {
    if (!present(root)) continue;
    noLinks(dirname2(root), root);
    const children = readdirSync(root).filter((name) => !name.startsWith("."));
    if (!children.length || children.some((name) => !safeName(name))) continue;
    if (children.some((name) => !present(join2(root, name, buildMarker)))) continue;
    return children.sort().map((name) => {
      const path = join2(root, name);
      noLinks(root, path);
      const tree = snapshot(path);
      const marker = json(join2(path, buildMarker));
      if (marker.builder !== "pi-local-plugins-v1" || marker.complete !== true) throw new Error(`Incomplete local plugin build: ${path}`);
      const manifest = json(join2(path, "package.json"));
      if (typeof manifest.name !== "string" || !record(manifest.pi)) throw new Error(`Invalid local plugin manifest: ${path}`);
      const desktop = manifest.pi.desktop;
      const entries = record(desktop) && Array.isArray(desktop.entries) ? desktop.entries : [];
      if (!entries.every((entry) => record(entry) && typeof entry.id === "string" && typeof entry.path === "string" && inside(path, resolve(path, entry.path)) && present(resolve(path, entry.path)))) throw new Error(`Invalid local plugin entries: ${path}`);
      return { name, path, snapshot: tree, entries };
    });
  }
  throw new Error("Local plugin installation source is missing or not independently built; build the application's local plugins first");
}
function legacyConfig(agentDir) {
  const subPath = join2(agentDir, "agents", "settings.json"), responsesPath = join2(agentDir, "extensions", "responses-instructions", "config.json");
  noLinks(agentDir, subPath);
  noLinks(agentDir, responsesPath);
  const sub = json(subPath, true), responses = json(responsesPath, true);
  if (sub.builtInEnabled !== void 0 && typeof sub.builtInEnabled !== "boolean" || responses.enabled !== void 0 && typeof responses.enabled !== "boolean" || responses.excludedProviders !== void 0 && (!Array.isArray(responses.excludedProviders) || responses.excludedProviders.some((v) => typeof v !== "string" || !v.trim()))) throw new Error("Invalid legacy local plugin configuration");
  return { subagents: sub.builtInEnabled !== false, responses: responses.enabled !== false };
}
function oldEntry(entry) {
  return entry.path.replace(/^\.\/dist\//, "./").replace(/\.js$/, ".ts");
}
async function migrate(options, sources) {
  const agentDir = options.agentDir, settings = manager(agentDir), global = settings.getGlobalSettings(), legacy = legacyConfig(agentDir);
  const resolved = await new DefaultPackageManager({
    cwd: agentDir,
    agentDir,
    builtinExtensions: aliases,
    settingsManager: SettingsManager.inMemory({ extensions: (global.extensions ?? []).filter((value) => /^[!+-]?builtin:/.test(value)) })
  }).resolve(async () => "skip");
  const enabled = (id) => (legacyAliases[id] ?? []).every((alias) => resolved.extensions.find((entry) => entry.path === `builtin:${alias}`)?.enabled !== false) && (id !== "pi-subagents" || legacy.subagents) && (id !== "responses-instructions" || legacy.responses);
  const replacements = /* @__PURE__ */ new Map();
  let packages = [...global.packages ?? []];
  for (const gift of sources) {
    const target = join2(agentDir, "local-plugins", gift.name);
    const candidates = /* @__PURE__ */ new Set([
      target,
      gift.path,
      ...sourceRoots(options).map((root) => join2(root, gift.name)),
      ...options.programRoot ? [join2(resolve(options.programRoot), "local-plugins", gift.name)] : []
    ]);
    for (const root of candidates) for (const entry of gift.entries) {
      replacements.set(resolve(root, entry.path), resolve(target, entry.path));
      replacements.set(resolve(root, oldEntry(entry)), resolve(target, entry.path));
    }
    let configured = false;
    packages = packages.map((pkg) => {
      const path = localPath(packageSource(pkg), agentDir);
      if (!path || !candidates.has(path)) return pkg;
      configured = true;
      if (typeof pkg === "string") return target;
      const extensions = pkg.extensions?.flatMap((filter) => {
        const prefix = /^[!+-]/.test(filter) ? filter[0] : "", clean = filter.slice(prefix.length);
        const aliasEntries = clean.startsWith("builtin:") ? gift.entries.filter((entry) => (legacyAliases[entry.id] ?? []).includes(clean.slice(8))) : [];
        if (aliasEntries.length) return aliasEntries.map((entry) => prefix + entry.path);
        for (const entry of gift.entries) {
          if (clean.replace(/^\.\//, "") === oldEntry(entry).replace(/^\.\//, "") || replacements.has(resolve(agentDir, clean))) {
            const replacement = replacements.get(resolve(agentDir, clean));
            return [prefix + (replacement ?? entry.path)];
          }
        }
        return [filter];
      });
      return { ...pkg, source: target, ...extensions ? { extensions } : {} };
    });
    if (!configured) packages.push(target);
    packages = packages.map((pkg) => {
      if (localPath(packageSource(pkg), agentDir) !== target) return pkg;
      const disabled = gift.entries.filter((entry) => !enabled(entry.id)).map((entry) => `-${entry.path}`);
      if (!disabled.length) return pkg;
      const original = typeof pkg === "string" ? { source: pkg } : pkg;
      if (original.extensions?.length === 0 || original.autoload === false) return pkg;
      return { ...original, extensions: [...original.extensions ?? ["**/*"], ...disabled] };
    });
  }
  const translated = [];
  const allEntries = sources.flatMap((gift) => gift.entries.map((entry) => ({ entry, path: resolve(agentDir, "local-plugins", gift.name, entry.path) })));
  for (const value of global.extensions ?? []) {
    const prefix = /^[!+-]/.test(value) ? value[0] : "", path = value.slice(prefix.length);
    if (path.startsWith("builtin:")) {
      const matches = allEntries.filter(({ entry }) => (legacyAliases[entry.id] ?? []).includes(path.slice(8)));
      if (matches.length) {
        translated.push(...matches.map((match) => `${prefix}${match.path}`));
        continue;
      }
    }
    translated.push(prefix + (replacements.get(resolve(agentDir, path)) ?? path));
  }
  const oldCopies = ["responses-instructions", "codemode-preference", "model-thinking-memory"].flatMap((id) => [join2(agentDir, "extensions", id), join2(agentDir, "extensions", `${id}.ts`), join2(agentDir, "extensions", `${id}.js`)]).filter((path) => present(path));
  const legacyEntries = oldCopies.length ? (await new DefaultPackageManager({ cwd: agentDir, agentDir, settingsManager: SettingsManager.inMemory({}) }).resolve(async () => "skip")).extensions.filter((entry) => oldCopies.some((path) => inside(path, entry.path))) : [];
  translated.push(...legacyEntries.map((entry) => `-${entry.path}`));
  settings.setPackages(packages);
  settings.setExtensionPaths([...new Set(translated)]);
  await flush(settings);
}
async function removeConfiguration(agentDir, target) {
  const settings = manager(agentDir), global = settings.getGlobalSettings();
  settings.setPackages((global.packages ?? []).filter((pkg) => localPath(packageSource(pkg), agentDir) !== target));
  settings.setExtensionPaths((global.extensions ?? []).filter((entry) => !inside(target, resolve(agentDir, entry.replace(/^[!+-]/, "")))));
  await flush(settings);
}
async function recover(agentDir, state) {
  const tx = state.transaction;
  if (!tx) return;
  const target = join2(agentDir, "local-plugins", tx.name), backup = join2(agentDir, tx.backup), stage = tx.stage ? join2(agentDir, tx.stage) : void 0;
  for (const path of [target, backup, ...stage ? [stage] : []]) noLinks(agentDir, path);
  if (tx.kind === "update") {
    if (present(backup)) assertSnapshot(backup, tx.before);
    if (present(target) && equal(snapshot(target), tx.after)) {
    } else {
      if (!stage || !present(stage)) throw new Error(`Interrupted local plugin update has no staged source: ${target}`);
      assertSnapshot(stage, tx.after);
      if (present(target)) {
        assertSnapshot(target, tx.before);
        if (present(backup)) throw new Error(`Local plugin update conflict: backup and target both exist: ${target}`);
        renameSync2(target, backup);
      } else if (!present(backup)) throw new Error(`Interrupted local plugin update lost its original directory: ${target}`);
      renameSync2(stage, target);
    }
    state.installed[tx.name] = { snapshot: tx.after };
  } else {
    if (present(target)) {
      assertSnapshot(target, tx.before);
      if (present(backup)) throw new Error(`Local plugin removal conflict: ${target}`);
      renameSync2(target, backup);
    }
    if (present(backup)) assertSnapshot(backup, tx.before);
    await removeConfiguration(agentDir, target);
    delete state.installed[tx.name];
  }
  if (present(backup)) rmSync(backup, { recursive: true });
  if (stage && present(stage)) {
    assertSnapshot(stage, tx.after);
    rmSync(stage, { recursive: true });
  }
  delete state.transaction;
  save(agentDir, state);
}
var pending = /* @__PURE__ */ new Map();
async function exclusive(options, fn) {
  const agentDir = resolve(options.agentDir);
  const previous = pending.get(agentDir) ?? Promise.resolve();
  const task = previous.catch(() => void 0).then(async () => {
    noLinks(agentDir, agentDir);
    mkdirSync(agentDir, { recursive: true });
    noLinks(agentDir, join2(agentDir, ".local-plugin-installation.lock"));
    const release = await lockfile.lock(agentDir, { realpath: false, lockfilePath: join2(agentDir, ".local-plugin-installation.lock"), retries: { retries: 40, minTimeout: 50, maxTimeout: 250 } });
    try {
      noLinks(agentDir, join2(agentDir, "local-plugins"));
      const state = readState(agentDir);
      await recover(agentDir, state);
      await fn(agentDir, state);
    } finally {
      await release();
    }
  });
  pending.set(agentDir, task);
  try {
    await task;
  } finally {
    if (pending.get(agentDir) === task) pending.delete(agentDir);
  }
}
async function ensureLocalPluginInstallation(options) {
  await exclusive(options, async (agentDir, state) => {
    if (state.initialized) return;
    const sources = gifts(options);
    manager(agentDir);
    legacyConfig(agentDir);
    for (const gift of sources) {
      const target = join2(agentDir, "local-plugins", gift.name);
      noLinks(agentDir, target);
      if (present(target)) {
        if (!Object.hasOwn(state.installed, gift.name)) throw new Error(`Local plugin directory conflict; refusing to overwrite existing user copy: ${target}`);
        assertSnapshot(target, state.installed[gift.name].snapshot);
      }
    }
    mkdirSync(join2(agentDir, "local-plugins"), { recursive: true });
    for (const gift of sources) {
      const target = join2(agentDir, "local-plugins", gift.name);
      if (present(target)) continue;
      const stage = join2(agentDir, `.local-plugin-stage-${randomUUID2()}`);
      try {
        cpSync(gift.path, stage, { recursive: true, errorOnExist: true, force: false, dereference: false });
        assertSnapshot(stage, gift.snapshot);
        state.installed[gift.name] = { snapshot: gift.snapshot };
        save(agentDir, state);
        noLinks(agentDir, target);
        if (present(target)) throw new Error(`Local plugin directory conflict: ${target}`);
        renameSync2(stage, target);
      } finally {
        if (present(stage)) rmSync(stage, { recursive: true });
      }
    }
    await migrate({ ...options, agentDir }, sources);
    state.initialized = true;
    save(agentDir, state);
  });
}
function owned(agentDir, state, path, allowUnmanaged = false) {
  const target = resolve(path), root = join2(agentDir, "local-plugins"), name = relative(root, target);
  if (!isAbsolute(path) || !safeName(name) || dirname2(target) !== root || !allowUnmanaged && !Object.hasOwn(state.installed, name) || !present(target)) throw new Error(`No managed local plugin update source for path: ${path}`);
  noLinks(agentDir, target);
  snapshot(target);
  return { name, target, installed: state.installed[name] ?? { snapshot: snapshot(target) } };
}
async function updateInstalledLocalPlugin(options, path) {
  await exclusive(options, async (agentDir, state) => {
    const item = owned(agentDir, state, path);
    assertSnapshot(item.target, item.installed.snapshot);
    const source = gifts(options).find((source2) => source2.name === item.name);
    if (!source) throw new Error(`No shipped local plugin update source for ${item.name}`);
    const stageName = `.local-plugin-stage-${randomUUID2()}`, stage = join2(agentDir, stageName);
    try {
      cpSync(source.path, stage, { recursive: true, errorOnExist: true, force: false, dereference: false });
      assertSnapshot(stage, source.snapshot);
      assertSnapshot(item.target, item.installed.snapshot);
      state.transaction = { kind: "update", name: item.name, stage: stageName, backup: `.local-plugin-backup-${randomUUID2()}`, before: item.installed.snapshot, after: source.snapshot };
      save(agentDir, state);
    } catch (error) {
      if (present(stage)) rmSync(stage, { recursive: true });
      throw error;
    }
    await recover(agentDir, state);
  });
}
async function removeInstalledLocalPlugin(options, path) {
  await exclusive(options, async (agentDir, state) => {
    const item = owned(agentDir, state, path, true);
    manager(agentDir);
    state.transaction = { kind: "remove", name: item.name, backup: `.local-plugin-backup-${randomUUID2()}`, before: snapshot(item.target) };
    save(agentDir, state);
    await recover(agentDir, state);
  });
}
export {
  ensureLocalPluginInstallation,
  removeInstalledLocalPlugin,
  updateInstalledLocalPlugin
};

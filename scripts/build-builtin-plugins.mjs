/** Build official Pi packages declared in builtin/<id> or builtin/<id>/plugin. */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildLocalPlugin, validateOutput } from "./build-local-plugins.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const marker = ".pi-local-plugin-build.json";
const manifestName = "builtin-plugins.json";
const inside = (parent, child) => {
  const rel = relative(parent, child);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
};

async function officialPackages(source) {
  const packages = [], ids = new Set();
  const realSource = await realpath(source);
  for (const dir of (await readdir(source, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if ((!dir.isDirectory() && !dir.isSymbolicLink()) || dir.name.startsWith(".")) continue;
    for (const path of [join(source, dir.name), join(source, dir.name, "plugin")]) {
      let manifest;
      try {
        manifest = JSON.parse(await readFile(join(path, "package.json"), "utf8"));
      } catch (error) {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") continue;
        throw error;
      }
      if (manifest.pi?.desktop?.official !== true) continue;
      if (!inside(realSource, await realpath(path))) throw new Error(`Official package escapes source: ${path}`);
      if (!/^[a-z0-9][a-z0-9._-]*$/i.test(dir.name)) throw new Error(`Invalid official plugin id: ${dir.name}`);
      const key = dir.name.toLowerCase();
      if (ids.has(key)) throw new Error(`Duplicate official plugin id: ${dir.name}`);
      ids.add(key);
      if (!Array.isArray(manifest.pi.extensions) || manifest.pi.extensions.length === 0) {
        throw new Error(`Official plugin ${path} declares no pi.extensions`);
      }
      const aliases = manifest.pi.desktop.aliases ?? [];
      if (!Array.isArray(aliases) || aliases.some(alias => typeof alias !== "string" || !alias.trim())) {
        throw new Error(`Invalid official plugin aliases: ${dir.name}`);
      }
      for (const entry of manifest.pi.extensions) {
        if (typeof entry !== "string" || !entry || isAbsolute(entry) || /^[A-Za-z]:|\\/.test(entry) || !inside(path, resolve(path, entry)) || resolve(path, entry) === path) {
          throw new Error(`Official plugin entry escapes source: ${entry}`);
        }
        if (!inside(await realpath(path), await realpath(resolve(path, entry)))) throw new Error(`Official plugin entry escapes source: ${entry}`);
      }
      packages.push({ id: dir.name, source: path });
    }
  }
  return packages;
}

async function removeStaleOutput(source, output, keep) {
  let existing = [];
  try {
    existing = await readdir(output, { withFileTypes: true });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return;
  }
  for (const dir of existing.filter(entry => entry.isDirectory() && !keep.includes(entry.name))) {
    const path = join(output, dir.name);
    let owned;
    try {
      owned = JSON.parse(await readFile(join(path, marker), "utf8"));
    } catch {}
    if (owned?.builder === "pi-local-plugins-v1") {
      await validateOutput(source, path);
      await rm(path, { recursive: true, force: true });
    }
  }
}

export async function buildBuiltinPlugins({ source = join(root, "builtin"), output = join(root, "dist", "main", "builtin") } = {}) {
  source = resolve(source);
  output = resolve(output);
  // Validate even empty inventories before removing stale output or writing files.
  await validateOutput(source, output);
  const packages = await officialPackages(source);
  for (const pkg of packages) {
    await validateOutput(source, join(output, pkg.id));
    await validateOutput(pkg.source, join(output, pkg.id));
  }
  await removeStaleOutput(source, output, packages.map(pkg => pkg.id));
  await mkdir(output, { recursive: true });
  const plugins = [];
  for (const pkg of packages) {
    const dir = join(output, pkg.id);
    const built = await buildLocalPlugin(pkg.source, dir);
    const extensions = built.pi.extensions.map(entry => relative(dirname(output), resolve(dir, entry)).split(sep).join("/"));
    plugins.push({
      id: pkg.id,
      name: built.pi?.desktop?.displayName ?? built.name,
      packageName: built.name,
      version: built.version,
      aliases: [...new Set([pkg.id, built.name, built.name.split("/").at(-1), ...(built.pi.desktop.aliases ?? [])])],
      extensions,
      entry: extensions[0],
      resources: { extensions: built.pi.extensions.length, skills: 0, prompts: 0, themes: 0 },
      defaultEnabled: built.pi?.desktop?.defaultEnabled !== false,
    });
  }
  plugins.sort((a, b) => a.id.localeCompare(b.id));
  const temporary = join(output, `.${manifestName}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify({ schema: 1, plugins }, null, 2)}\n`, { flag: "wx" });
    await rename(temporary, join(output, manifestName));
  } finally {
    await rm(temporary, { force: true });
  }
  return plugins;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(JSON.stringify(await buildBuiltinPlugins(), null, 2));
}

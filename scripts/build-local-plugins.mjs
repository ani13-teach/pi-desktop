import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const builtinSubagents = join(root, "builtin", "pi-subagents", "plugin");
const marker = ".pi-local-plugin-build.json";
const inside = (parent, child) => { const rel = relative(parent, child); return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel)); };
async function canonical(path) {
  try { return await realpath(path); }
  catch (error) { if (error.code !== "ENOENT") throw error; return join(await canonical(dirname(path)), relative(dirname(path), path)); }
}
export async function validateOutput(source, output) {
  const [src, dest] = await Promise.all([canonical(source), canonical(output)]);
  if (inside(src, dest) || inside(dest, src)) throw new Error("Build output must not overlap the source package directory.");
}
function packagePath(source, entry) {
  if (typeof entry !== "string" || !entry || isAbsolute(entry) || /^[A-Za-z]:|\\/.test(entry)) throw new Error(`Invalid package path: ${entry}`);
  const path = resolve(source, entry);
  if (!inside(source, path) || path === source) throw new Error(`Package path escapes source: ${entry}`);
  return path;
}
async function prepareOutput(output) {
  let files;
  try { files = await readdir(output); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (files?.length) {
    let owned;
    try { owned = JSON.parse(await readFile(join(output, marker), "utf8")); } catch {}
    if (owned?.builder !== "pi-local-plugins-v1") throw new Error(`Refusing to clean unowned build output: ${output}`);
    await rm(output, { recursive: true, force: true });
  }
  await mkdir(output, { recursive: true });
  await writeFile(join(output, marker), JSON.stringify({ builder: "pi-local-plugins-v1", complete: false }));
}

export async function buildLocalPlugin(source, output) {
  source = resolve(source); output = resolve(output);
  await validateOutput(source, output);
  const manifest = JSON.parse(await readFile(join(source, "package.json"), "utf8"));
  const extensions = manifest.pi?.extensions ?? [];
  const desktopEntries = manifest.pi?.desktop?.entries ?? [];
  const entries = [...new Set([...extensions, ...desktopEntries.map(entry => entry.path)])];
  // Validate declared paths, including symlinks, before touching output.
  for (const entry of entries) {
    const path = packagePath(source, entry);
    if (!inside(await realpath(source), await realpath(path))) throw new Error(`Package entry escapes source: ${entry}`);
  }
  const specialized = source === builtinSubagents && manifest.name === "@local/pi-desktop-subagents" && manifest.scripts?.build === "node scripts/build.mjs";
  await prepareOutput(output);
  const copyFilter = async path => {
    const parts = relative(source, path).split(sep);
    if (parts.some(part => ["node_modules", ".git", "test", "tests", ...(specialized ? ["dist"] : []), marker].includes(part) || part.startsWith(".tmp"))) return false;
    if (!inside(await realpath(source), await realpath(path))) throw new Error(`Package resource escapes source: ${path}`);
    return true;
  };
  await cp(source, output, { recursive: true, dereference: true, filter: copyFilter });
  if (specialized) {
    execFileSync(process.execPath, [join(root, "scripts", "sync-subagent-core.mjs"), "--check"], { cwd: root, stdio: "inherit" });
    const { buildSubagentFactory } = await import(pathToFileURL(join(source, "scripts", "build.mjs")).href);
    const outfile = join(output, "dist", "runtime.mjs");
    await buildSubagentFactory({ outfile });
    const hash = createHash("sha256").update(await readFile(outfile)).digest("hex");
    const module = `runtime.${hash}.mjs`;
    await cp(outfile, join(output, "dist", module));
    await writeFile(join(output, "dist", "runtime.json"), JSON.stringify({ module }) + "\n");
  } else if (entries.length) {
    const compiled = new Map(entries.map(entry => {
      const rel = relative(source, packagePath(source, entry)).split(sep).join("/");
      return [entry, `./dist/${rel.replace(/\.[^.\/]+$/, "")}.js`];
    }));
    if (new Set(compiled.values()).size !== compiled.size) throw new Error("Plugin entries have colliding build paths.");
    // Keep runtime-relative resources beside the mirrored compiled entry layout.
    await cp(source, join(output, "dist"), {
      recursive: true, dereference: true,
      filter: async path => await copyFilter(path) && path !== join(source, "package.json") && !/\.(?:ts|tsx|mts|cts)$/.test(path),
    });
    await build({
      absWorkingDir: source,
      entryPoints: entries.map(entry => packagePath(source, entry)),
      outbase: source, outdir: join(output, "dist"),
      bundle: true, platform: "node", format: "esm", target: "node24",
      external: ["@earendil-works/*", "typebox", "typebox/*"],
      banner: { js: 'import { createRequire as __localCreateRequire } from "node:module"; const require = __localCreateRequire(import.meta.url);' },
      logLevel: "info",
    });
    if (manifest.pi.extensions) manifest.pi.extensions = extensions.map(entry => compiled.get(entry));
    if (manifest.pi.desktop?.entries) manifest.pi.desktop.entries = desktopEntries.map(entry => ({ ...entry, path: compiled.get(entry.path) }));
  }
  if (manifest.pi.desktop?.entries) {
    manifest.pi.desktop.entries = manifest.pi.desktop.entries.map(({ legacyBuiltin, hostOwner, ...entry }) => entry);
  }
  delete manifest.scripts;
  await writeFile(join(output, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(join(output, marker), JSON.stringify({ builder: "pi-local-plugins-v1", complete: true }) + "\n");
  return manifest;
}

export async function buildLocalPlugins({ source = join(root, "local-plugins"), output = join(root, "dist", "main", "local-plugins") } = {}) {
  source = resolve(source); output = resolve(output);
  await validateOutput(source, output);
  const packages = [];
  for (const dir of (await readdir(source, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!dir.isDirectory() || dir.name.startsWith(".")) continue;
    let manifest;
    try { manifest = JSON.parse(await readFile(join(source, dir.name, "package.json"), "utf8")); }
    catch (error) { if (error.code === "ENOENT") continue; throw error; }
    if (!manifest.pi) continue;
    packages.push(dir.name);
  }
  // Only remove directories bearing this builder's ownership marker.
  let old = [];
  try { old = await readdir(output, { withFileTypes: true }); } catch (error) { if (error.code !== "ENOENT") throw error; }
  for (const dir of old.filter(dir => dir.isDirectory() && !packages.includes(dir.name))) {
    const path = join(output, dir.name);
    let owned;
    try { owned = JSON.parse(await readFile(join(path, marker), "utf8")); } catch {}
    if (owned?.builder === "pi-local-plugins-v1") { await validateOutput(source, path); await rm(path, { recursive: true, force: true }); }
  }
  for (const name of packages) await buildLocalPlugin(join(source, name), join(output, name));
  return packages;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await buildLocalPlugins({ output: process.argv[2], source: process.argv[3] });
}

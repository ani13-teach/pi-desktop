import { build } from "esbuild";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { builtinModules } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const builtins = new Set(builtinModules.flatMap(name => [name, `node:${name}`]));

/** Compile the entire mutable extension graph into a collectible lexical scope.
 * SDK ESM namespaces are shared; no ESM-only package is loaded with require().
 * Host-provided namespaces are injected by the standard Pi extension entry.
 */
export async function buildSubagentFactory({
  outfile,
  entryPoint = resolve(root, "src/index.ts"),
} = {}) {
  if (!outfile) throw new Error("Subagent factory outfile is required");
  const result = await build({
    absWorkingDir: root,
    entryPoints: [entryPoint],
    outfile,
    bundle: true,
    platform: "node",
    target: "node24",
    format: "cjs",
    write: false,
    splitting: false,
    metafile: true,
    external: ["@earendil-works/*", "typebox", "typebox/*"],
    define: { "import.meta.url": "__piSubagentModuleUrl" },
    logLevel: "silent",
  });
  const externals = [...new Set(Object.values(result.metafile.outputs)
    .flatMap(output => output.imports.filter(item => item.external).map(item => item.path)))].sort();
  const sdk = externals.filter(name => name.startsWith("@earendil-works/") || name === "typebox" || name.startsWith("typebox/"));
  for (const name of externals) {
    if (!sdk.includes(name) && !builtins.has(name)) throw new Error(`Unexpected subagent external: ${name}`);
  }
  const source = [
    '// Generated: import this URL once; call the factory once per activation.',
    'import { createRequire as __piCreateRequire } from "node:module";',
    'const __piSubagentModuleUrl = import.meta.url;',
    'const __piNodeRequire = __piCreateRequire(import.meta.url);',
    'export function createSubagentModule(sdkNamespaces) {',
    ...sdk.map(name => `if (!sdkNamespaces?.[${JSON.stringify(name)}]) throw new Error(${JSON.stringify(`Missing Pi SDK namespace: ${name}`)});`),
    'const module = { exports: {} };',
    'const exports = module.exports;',
    'const require = (name) => {',
    'switch (name) {',
    ...sdk.map(name => `case ${JSON.stringify(name)}: return sdkNamespaces[${JSON.stringify(name)}];`),
    'default: return __piNodeRequire(name);',
    '}',
    '};',
    result.outputFiles.find(file => file.path === resolve(outfile))?.text ?? result.outputFiles[0].text,
    'return module.exports;',
    '}',
    '',
  ].join("\n");
  await mkdir(dirname(outfile), { recursive: true });
  await writeFile(outfile, source);
  return { metafile: result.metafile, sdkExternals: sdk };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const outfile = resolve(root, "dist/runtime.mjs");
  await buildSubagentFactory({ outfile });
  const hash = createHash("sha256").update(await readFile(outfile)).digest("hex");
  const module = `runtime.${hash}.mjs`;
  await copyFile(outfile, resolve(root, "dist", module));
  await writeFile(resolve(root, "dist/runtime.json"), JSON.stringify({ module }) + "\n");
}

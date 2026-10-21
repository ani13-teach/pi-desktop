import { build } from "esbuild";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "local-plugins", "pi-shared-extensions");
const output = resolve(process.argv[2] ?? join(root, "dist", "main", "local-plugins", "pi-shared-extensions"));
if (output === source) throw new Error("Build output must differ from the source package.");
const manifest = JSON.parse(await readFile(join(source, "package.json"), "utf8"));
await mkdir(join(output, "dist"), { recursive: true });
await build({
  absWorkingDir: source,
  entryPoints: manifest.pi.extensions,
  outdir: join(output, "dist"),
  bundle: true, platform: "node", format: "esm", target: "node24",
  external: ["@earendil-works/*", "typebox"],
  banner: { js: 'import { createRequire as __sharedCreateRequire } from "node:module"; const require = __sharedCreateRequire(import.meta.url);' },
  logLevel: "info",
});
manifest.pi.extensions = manifest.pi.extensions.map(entry => entry.replace("./entries/", "./dist/").replace(/\.ts$/, ".js"));
delete manifest.scripts;
await writeFile(join(output, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
for (const [dir, names] of [["rpiv-todo", ["LICENSE"]], ["mcp", ["LICENSE", "SOURCE.md"]]]) {
  for (const name of names) {
    const destination = join(output, "licenses", dir, name);
    await mkdir(dirname(destination), { recursive: true });
    await cp(join(source, "src", dir, name), destination);
  }
}

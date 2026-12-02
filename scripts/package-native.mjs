import { cp, copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { basename, dirname, join, resolve, posix } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(process.argv[2] ?? join(root, "release", "rust-pi"));
const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const paths = new Set();
const queue = [""];
const resolvePackage = (from, name) => {
  let base = from;
  for (;;) {
    const candidate = posix.join(base, "node_modules", name);
    if (lock.packages[candidate]) return candidate;
    if (!base || base === ".") return null;
    base = posix.dirname(base);
  }
};
while (queue.length) {
  const from = queue.shift();
  const entry = lock.packages[from];
  for (const name of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) {
    const target = resolvePackage(from, name);
    if (!target || paths.has(target)) continue;
    try { await stat(join(root, target)); } catch { continue; }
    paths.add(target); queue.push(target);
  }
}
await mkdir(output, { recursive: true });
await copyFile(join(root, "native", "target", "release", "rust-pi.exe"), join(output, "Rust Pi.exe"));
const webviewLoader = join(root, "native", "target", "release", "WebView2Loader.dll");
try { await stat(webviewLoader); await copyFile(webviewLoader, join(output, "WebView2Loader.dll")); } catch (error) { if (error.code !== "ENOENT") throw error; }
await mkdir(join(output, "runtime"), { recursive: true });
await copyFile(process.execPath, join(output, "runtime", "node.exe"));
await copyFile(join(dirname(process.execPath), "LICENSE"), join(output, "runtime", "LICENSE"));
for (const launcher of ["npm.cmd", "npx.cmd"]) {
  await copyFile(join(dirname(process.execPath), launcher), join(output, "runtime", launcher));
}
await cp(join(root, "vendor", "npm-bundle"), join(output, "runtime", "node_modules"), { recursive: true });
await mkdir(join(output, "dist", "main"), { recursive: true });
await copyFile(join(root, "dist", "main", "backend.mjs"), join(output, "dist", "main", "backend.mjs"));
await cp(join(root, "dist", "main", "builtin"), join(output, "dist", "main", "builtin"), { recursive: true });
const rendererOutput=join(output,"dist","renderer");
await stat(join(root,"dist","renderer","index.html"));
await rm(rendererOutput,{recursive:true,force:true});
await cp(join(root, "dist", "renderer"), rendererOutput, { recursive: true });
for (const path of [...paths].sort()) {
  await cp(join(root, path), join(output, path), { recursive: true });
}
await copyFile(join(root, "LICENSE"), join(output, "LICENSE"));
await writeFile(join(output,"NOTICE"),(await readFile(join(root,"NOTICE"),"utf8")).replace(/^Pi Desktop — third-party notices/,"Rust Pi — third-party notices"));
await copyFile(join(root, "native", "vendor", "rune", "LICENSE"), join(output, "RUNE-LICENSE"));
await copyFile(join(root, "native", "vendor", "rune", "THIRD_PARTY_NOTICES.md"), join(output, "RUNE-THIRD-PARTY-NOTICES.md"));
const target = process.env.CARGO_BUILD_TARGET ?? /^host: (.+)$/m.exec(execFileSync("rustc", ["-vV"], { encoding: "utf8" }))?.[1];
if (!target) throw new Error("Unable to determine the native Cargo target");
const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--offline", "--locked", "--format-version=1", "--manifest-path", join(root,"native","Cargo.toml"), "--filter-platform", target], { encoding:"utf8", maxBuffer:32*1024*1024 }));
const included = new Set(metadata.resolve.nodes.map(node=>node.id));
const notices = [];
for (const pkg of metadata.packages.filter(pkg=>included.has(pkg.id)).sort((a,b)=>a.name.localeCompare(b.name))) {
  notices.push(`${pkg.name} ${pkg.version}\n${pkg.license ?? ""}\n${pkg.repository ?? ""}\n`);
  const source = dirname(pkg.manifest_path);
  const destination = join(output,"third-party","rust",`${pkg.name}-${pkg.version}`);
  const files = (await readdir(source,{withFileTypes:true})).filter(file=>file.isFile()&&/^(licen[cs]e|copying|notice|authors)([-_.]|$)/i.test(file.name)).map(file=>join(source,file.name));
  if(pkg.license_file) files.push(resolve(source,pkg.license_file));
  if (pkg.name.startsWith("webview2-com")) files.push(join(root, "native", "licenses", "webview2-bindings-LICENSE.txt"));
  if (pkg.name === "webview2-com-sys") for (const name of ["Microsoft-WebView2-LICENSE.txt", "Microsoft-WebView2-NOTICE.txt"]) files.push(join(root, "native", "licenses", name));
  if(files.length) await mkdir(destination,{recursive:true});
  for(const file of new Set(files)) await copyFile(file,join(destination,basename(file)));
}
await writeFile(join(output,"THIRD-PARTY-RUST.txt"),notices.join("\n"));
await mkdir(join(output,"third-party","rune-fonts"),{recursive:true});
for(const name of ["Inter-LICENSE.txt","IBMPlexMono-LICENSE.txt"]) await copyFile(join(root,"native","vendor","rune","crates","rune","assets",name),join(output,"third-party","rune-fonts",name));
await writeFile(join(output, "package.json"), JSON.stringify({ name: "rust-pi", version: manifest.version, private: true, type: "module" }, null, 2) + "\n");
console.log(output);

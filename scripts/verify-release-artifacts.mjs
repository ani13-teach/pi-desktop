import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { extractFile, listPackage } from "@electron/asar";
import { getPath7za } from "app-builder-lib/out/toolsets/7zip.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const output = resolve(root, process.argv[2] ?? "release/check");
const app = join(output, "win-unpacked");
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
const setupName = `Pi Desktop Setup ${version}.exe`;
const setup = join(output, setupName);
const payload = ["Pi Desktop.exe", "resources/app.asar", "resources/app.asar.unpacked/dist/main/backend.mjs", "node_modules/npm/bin/npm-cli.js"];
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

for (const relative of payload) {
  const file = join(app, relative);
  await access(file, constants.R_OK);
  assert.ok((await stat(file)).size > 0, `${file} is empty`);
}
assert.ok((await stat(setup)).size > 0, "Installer is empty");
assert.equal((await readFile(setup)).subarray(0, 2).toString(), "MZ", "Installer is not a Windows executable");

const asar = join(app, "resources", "app.asar");
const entries = new Set(listPackage(asar, { isPack: false }).map(path => path.replaceAll("\\", "/").replace(/^\/+/, "")));
const bundledPackage = JSON.parse(extractFile(asar, "package.json").toString("utf8"));
assert.equal(bundledPackage.version, version, "Packaged version differs from package.json");
for (const entry of ["dist/main/main.cjs", "dist/main/preload.cjs", "dist/main/tray-preload.cjs", "dist/renderer/index.html"]) {
  assert.ok(entries.has(entry), `resources/app.asar is missing ${entry}`);
}

async function filesIn(relative) {
  const files = [];
  for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
    const file = `${relative}/${entry.name}`;
    if (entry.isDirectory()) files.push(...await filesIn(file));
    else if (entry.isFile() && !file.endsWith(".map") && entry.name !== ".gitignore") files.push(file);
  }
  return files;
}
const builtFiles = await filesIn("dist");
for (const file of builtFiles) {
  assert.ok(entries.has(file), `Packaged app is missing ${file}`);
  const packed = extractFile(asar, file.split("/").join(sep));
  assert.equal(sha256(packed), sha256(await readFile(join(root, file))), `Packaged file differs from current build: ${file}`);
}

// Read the installer payload without registering an installation or touching the running app.
const sevenZip = await getPath7za();
const exec = promisify(execFile);
await exec(sevenZip, ["t", setup, "-bd"], { windowsHide: true, timeout: 120_000, maxBuffer: 2 * 1024 * 1024 });
const extracted = await mkdtemp(join(tmpdir(), "pi-installer-payload-"));
try {
  await exec(sevenZip, ["x", setup, `-o${extracted}`, "-y", "-bd", ...payload], { windowsHide: true, timeout: 120_000, maxBuffer: 2 * 1024 * 1024 });
  for (const relative of payload) {
    assert.equal(sha256(await readFile(join(extracted, relative))), sha256(await readFile(join(app, relative))), `Installer payload differs from win-unpacked: ${relative}`);
  }
} finally {
  await rm(extracted, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
}
console.log(`PASS release artifacts: ${setupName}, ${builtFiles.length} matching build files, archive integrity and ${payload.length} matching installer payload files`);

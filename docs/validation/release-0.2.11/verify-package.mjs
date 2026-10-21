/** Local artifact validation; no installation, upload or real credentials. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { homedir, tmpdir } from "node:os";
import * as asar from "@electron/asar";

const repo = process.cwd();
const out = resolve("docs/validation/release-0.2.11");
const release = resolve("release/latest-0.2.11-plugin-removal");
const installer = join(release, "Pi Desktop Setup 0.2.11.exe");
const binary = join(release, "win-unpacked", "Pi Desktop.exe");
const archive = join(dirname(binary), "resources/app.asar");
const hash = (data) => createHash("sha256").update(data).digest("hex");
const archivePath = (path) => path.replace(/\//g, sep);
const source = JSON.parse(readFileSync("package.json", "utf8"));
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const packed = JSON.parse(asar.extractFile(archive, "package.json").toString());
for (const version of [source.version, lock.version, lock.packages[""].version, packed.version]) assert.equal(version, "0.2.11");
const coreNames = ["pi-coding-agent", "pi-agent-core", "pi-ai", "pi-tui"];
for (const name of coreNames) {
  const spec = "@earendil-works/" + name;
  assert.equal(source.dependencies[spec], "1.1.0");
  assert.equal(packed.dependencies[spec], "1.1.0");
  const shipped = JSON.parse(readFileSync(join(dirname(binary), "resources/app.asar.unpacked/node_modules", spec, "package.json"), "utf8"));
  assert.equal(shipped.version, "1.1.0");
}
const localFiles = [];
function walk(path, prefix = "") {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const rel = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.isDirectory()) walk(join(path, entry.name), rel);
    else if (!entry.name.endsWith(".map")) localFiles.push("dist/" + rel);
  }
}
walk(join(repo, "dist"));
const archiveFiles = asar.listPackage(archive).map((p) => p.replace(/\\/g, "/").replace(/^\/+/, ""))
  .filter((p) => p.startsWith("dist/") && !p.endsWith(".map") && !asar.statFile(archive, archivePath(p)).files);
assert.deepEqual(archiveFiles.sort(), localFiles.sort(), "packed dist file set matches this build");
const integrity = localFiles.map((path) => {
  const sourceHash = hash(readFileSync(join(repo, path)));
  const shippedHash = hash(asar.extractFile(archive, archivePath(path)));
  assert.equal(shippedHash, sourceHash, path);
  return { path, sha256: sourceHash };
});
const backend = asar.extractFile(archive, archivePath("dist/main/backend.mjs")).toString();
assert.ok(backend.includes("Configured package not found in this scope"), "new removal branch is shipped");
assert.ok(backend.includes("settingsManager.drainErrors().find"), "scope-specific loading error handling is shipped");
const installerSha256 = hash(readFileSync(installer));
writeFileSync(installer + ".sha256", installerSha256 + "  " + installer.split(/[\\/]/).pop() + "\n");
function metadata(path) {
  const escaped = path.replace(/'/g, "''");
  const ps = "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);$p='" + escaped +
    "';$f=Get-Item -LiteralPath $p;$sig=Get-AuthenticodeSignature -LiteralPath $p;[pscustomobject]@{fileVersion=$f.VersionInfo.FileVersion;productVersion=$f.VersionInfo.ProductVersion;signatureStatus=[string]$sig.Status;sha256=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower();size=$f.Length}|ConvertTo-Json -Compress";
  return JSON.parse(execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }));
}
const installerMetadata = metadata(installer);
const binaryMetadata = metadata(binary);
assert.equal(installerMetadata.fileVersion, "0.2.11");
assert.ok(binaryMetadata.fileVersion.startsWith("0.2.11"));
assert.equal(installerMetadata.sha256, installerSha256);
writeFileSync(join(out, "package-integrity.json"), JSON.stringify({
  version: source.version, dependencies: coreNames.map((name) => ({ name, version: "1.1.0" })),
  installer, installerMetadata, binaryMetadata, fileCount: integrity.length, files: integrity,
}, null, 2) + "\n");
console.log("Artifact versions 0.2.11; " + integrity.length + " packed dist files match; SHA256=" + installerSha256);

const base = process.platform === "win32"
  ? join(process.env.PUBLIC ?? join(dirname(homedir()), "Public"), "Documents") : tmpdir();
const temp = mkdtempSync(join(base, "pi-0.2.11-package-validation-"));
const runs = [];
let failed = false;
try {
  for (const [name, command] of [
    ["codemode", [join(repo, "scripts/verify-packaged-codemode.mjs"), binary]],
    ["window", [join(repo, "scripts/smoke-window.mjs"), "--binary", binary, "--isolate", "--hold", "15000"]],
  ]) {
    const home = join(temp, name);
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|CLIENT_KEY|NPM_CONFIG_USERCONFIG|^(?:PI_|XDG_|NODE_PATH|OPENAI|ANTHROPIC|GOOGLE|GEMINI|AWS_|AZURE_|GCP_|CLOUDSDK_|VERTEX_))/i.test(key)) delete env[key];
    Object.assign(env, {
      HOME: home, USERPROFILE: home, APPDATA: join(home, "roaming"), LOCALAPPDATA: join(home, "local"),
      TEMP: join(home, "tmp"), TMP: join(home, "tmp"), PI_CODING_AGENT_DIR: join(home, "agent"),
      PI_DESKTOP_SMOKE_USERDATA: join(home, "profile"), PI_DESKTOP_SMOKE_WORKSPACE: join(home, "workspace"),
      PI_OFFLINE: "1", PI_TELEMETRY: "0",
    });
    for (const path of [home, env.APPDATA, env.LOCALAPPDATA, env.TEMP, env.PI_CODING_AGENT_DIR, env.PI_DESKTOP_SMOKE_USERDATA, env.PI_DESKTOP_SMOKE_WORKSPACE]) mkdirSync(path, { recursive: true });
    writeFileSync(join(env.PI_CODING_AGENT_DIR, "models.json"), JSON.stringify({ providers: { fixture: {
      api: "openai-completions", baseUrl: "http://127.0.0.1:1/v1", apiKey: "fixture-not-real",
      models: [{ id: "fixture", name: "Fixture", contextWindow: 128000, maxTokens: 4096 }],
    } } }));
    const startedAt = new Date().toISOString();
    const result = spawnSync(process.execPath, command, { cwd: home, env, encoding: "utf8", timeout: 240000 });
    writeFileSync(join(out, name + "-stdout.log"), result.stdout ?? "");
    writeFileSync(join(out, name + "-stderr.log"), result.stderr ?? "");
    if (name === "window") {
      const shots = join(home, ".tmp-shot");
      try {
        mkdirSync(join(out, "window-screenshots"), { recursive: true });
        for (const entry of readdirSync(shots)) {
          if (entry.endsWith(".png")) writeFileSync(join(out, "window-screenshots", entry), readFileSync(join(shots, entry)));
        }
      } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    const checks = /(\d+)\/(\d+) (?:window|packaged Code Mode) checks passed/.exec(result.stdout ?? "");
    runs.push({ name, command, startedAt, finishedAt: new Date().toISOString(), status: result.status,
      error: result.error?.message, passed: checks ? Number(checks[1]) : null, total: checks ? Number(checks[2]) : null });
    process.stdout.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    if (result.error || result.status !== 0) failed = true;
  }
} finally {
  writeFileSync(join(out, "runtime-results.json"), JSON.stringify({
    version: "0.2.11", installer, installerSha256, installerSize: statSync(installer).size, runs,
    limits: ["Installer not executed; not installed/uploaded/published", "No real provider call",
      "Network/process checks are one snapshot, not continuous capture"],
  }, null, 2) + "\n");
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
assert.equal(failed, false, "packaged runtime checks must pass");

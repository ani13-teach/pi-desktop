import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {patchNativeRune} from "./patch-native-rune.mjs";

export const RUNE_REV = "9d01cca8194c3d052bb04d4c7ef629382870223d";
export const RUNE_SHA256 = "0e9e74ee92a50498a4e5644b34eab50ff0850907fbeac03af667397fde395348";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const destination = join(root, "native", "vendor", "rune");
const marker = join(destination, ".pi-source-revision");
async function exists(path) { try { await access(path); return true; } catch { return false; } }

export async function prepareRune() {
  if (await exists(marker)) {
    if ((await readFile(marker, "utf8")).trim() !== RUNE_REV) throw new Error("Rune source revision mismatch");
    await patchNativeRune(destination);
    return;
  }
  if (await exists(join(destination, "Cargo.toml"))) {
    throw new Error("Rune source is missing its verified revision marker");
  }
  const temp = await mkdtemp(join(tmpdir(), "pi-rune-source-"));
  try {
    const archive = join(temp, "source.tar.gz");
    const cached = process.env.PI_RUNE_ARCHIVE;
    if (cached) {
      const { copyFile } = await import("node:fs/promises");
      await copyFile(cached, archive);
    } else {
      const result = spawnSync("curl.exe", ["-L", "--fail", "--retry", "2", "--max-time", "300", `https://codeload.github.com/anomalyco/rune/tar.gz/${RUNE_REV}`, "-o", archive], { stdio: "inherit" });
      if (result.status !== 0) throw new Error("Rune source download failed");
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(archive)) hash.update(chunk);
    if (hash.digest("hex") !== RUNE_SHA256) throw new Error("Rune source SHA256 mismatch");
    const result = spawnSync("tar.exe", ["-xzf", archive, "-C", temp], { stdio: "inherit" });
    if (result.status !== 0) throw new Error("Rune source extraction failed");
    await mkdir(dirname(destination), { recursive: true });
    await rename(join(temp, `rune-${RUNE_REV}`), destination);
    await writeFile(marker, RUNE_REV + "\n");
    await patchNativeRune(destination);
  } finally { await rm(temp, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await prepareRune();

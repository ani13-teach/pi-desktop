import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const source = fileURLToPath(new URL("../lib/subagent-core/", import.meta.url));
const target = fileURLToPath(new URL("../builtin/pi-subagents/plugin/src/core/", import.meta.url));
const check = process.argv.includes("--check");
const files = (await readdir(source)).filter(name => name.endsWith(".ts") || name === "LICENSE").sort();
let different = false;
for (const name of files) {
  const expected = await readFile(join(source, name));
  let actual;
  try { actual = await readFile(join(target, name)); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (actual?.equals(expected)) continue;
  if (check) {
    different = true;
    console.error(`Core snapshot differs: ${name}`);
  } else {
    await mkdir(target, { recursive: true });
    await writeFile(join(target, name), expected);
  }
}
if (check) {
  let existing = [];
  try { existing = await readdir(target); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  for (const name of existing.filter(name => !files.includes(name))) {
    different = true;
    console.error(`Unexpected core snapshot file: ${name}`);
  }
}
if (different) process.exitCode = 1;

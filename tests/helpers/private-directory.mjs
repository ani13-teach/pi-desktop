import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
const run = promisify(execFile);

export async function ensurePrivateDirectory(directory) {
  const state = await fs.lstat(directory);
  if (!state.isDirectory() || state.isSymbolicLink()) throw new Error("Test directory must be a real directory");
  if (process.platform !== "win32") {
    await fs.chmod(directory, 0o700);
    return;
  }
  const { stdout } = await run(join(process.env.SystemRoot ?? "C:/Windows", "System32", "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true });
  const sid = stdout.match(/S-1-5-(?:[0-9]+-)*[0-9]+/)?.[0];
  if (!sid) throw new Error("Cannot resolve the test directory owner");
  await run(join(process.env.SystemRoot ?? "C:/Windows", "System32", "icacls.exe"), [directory, "/inheritance:r", "/grant:r", "*" + sid + ":(OI)(CI)F"], { windowsHide: true });
}

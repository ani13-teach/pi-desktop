import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const child = spawn(process.execPath, ["--experimental-strip-types", "scripts/test-isolated.mjs", "desktop"], {
  cwd: root,
  stdio: "inherit",
});
child.once("error", error => { console.error(error); process.exitCode = 1; });
child.once("exit", code => { process.exitCode = code ?? 1; });

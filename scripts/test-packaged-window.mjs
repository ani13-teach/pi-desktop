import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const binaryArg = process.argv[2] ?? "release/check/win-unpacked/Pi Desktop.exe";
const binary = resolve(root, binaryArg);
const sandbox = await mkdtemp(join(tmpdir(), "pi-packaged-window-"));
const agent = join(sandbox, "agent");
const userData = join(sandbox, "profile");
for (const directory of [agent, userData, join(sandbox, "appdata"), join(sandbox, "localappdata")]) {
  await mkdir(directory, { recursive: true });
}
await writeFile(join(agent, "settings.json"), JSON.stringify({ packages: [], defaultProvider: "packaged-fixture", defaultModel: "local" }));
await writeFile(join(agent, "models.json"), JSON.stringify({ providers: {
  "packaged-fixture": {
    api: "openai-completions", baseUrl: "http://127.0.0.1:1/v1", apiKey: "fixture-only",
    models: [{ id: "local", name: "Local packaged check", contextWindow: 32768, maxTokens: 2048 }],
  },
} }));

const env = { ...process.env };
for (const key of Object.keys(env)) if (/API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|CLIENT_KEY|NPM_CONFIG_USERCONFIG|^(?:PI_|XDG_|OPENAI|ANTHROPIC|GOOGLE|GEMINI|AWS_|AZURE_|GCP_|CLOUDSDK_|VERTEX_)/i.test(key)) delete env[key];
Object.assign(env, {
  HOME: sandbox, USERPROFILE: sandbox, APPDATA: join(sandbox, "appdata"), LOCALAPPDATA: join(sandbox, "localappdata"),
  PI_CODING_AGENT_DIR: agent, PI_DESKTOP_SMOKE_USERDATA: userData, PI_OFFLINE: "1", PI_TELEMETRY: "0",
});
try {
  const child = spawn(process.execPath, [
    join(root, "scripts/smoke-window.mjs"), "--binary", binary, "--isolate", ...process.argv.slice(3),
  ], { cwd: sandbox, env, stdio: "inherit", windowsHide: true });
  const code = await new Promise((resolveCode, reject) => {
    child.once("error", reject);
    child.once("exit", code => resolveCode(code ?? 1));
  });
  if (code !== 0) process.exitCode = code;
} finally {
  await rm(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

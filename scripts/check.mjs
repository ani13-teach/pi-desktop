import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] ?? "quick";
if (!new Set(["quick", "release"]).has(mode)) throw new Error("Usage: node scripts/check.mjs [quick|release]");

function run(label, command, args, { cwd = root, env = process.env, shell = false } = {}) {
  console.log(`\n=== ${label} ===`);
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, env, shell, stdio: "inherit", windowsHide: true });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolveRun();
      else reject(new Error(`${label} failed${signal ? ` (${signal})` : ` (exit ${code})`}`));
    });
  });
}
const node = process.execPath;
const npmCli = process.env.npm_execpath ?? join(dirname(node), "node_modules", "npm", "bin", "npm-cli.js");
const command = (label, args, options) => run(label, node, args, options);
const npmRun = (label, script) => command(label, [npmCli, "run", script]);

async function withSandbox(label, callback) {
  const sandbox = await mkdtemp(join(tmpdir(), `pi-${label}-`));
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|CLIENT_KEY|NPM_CONFIG_USERCONFIG|^(?:PI_|XDG_|OPENAI|ANTHROPIC|GOOGLE|GEMINI|AWS_|AZURE_|GCP_|CLOUDSDK_|VERTEX_)/i.test(key)) delete env[key];
  const agent = join(sandbox, ".pi", "agent");
  Object.assign(env, {
    HOME: sandbox, USERPROFILE: sandbox, APPDATA: join(sandbox, "appdata"), LOCALAPPDATA: join(sandbox, "localappdata"),
    PI_CODING_AGENT_DIR: agent, TEMP: sandbox, TMP: sandbox, PI_OFFLINE: "1", PI_TELEMETRY: "0",
  });
  for (const dir of [env.APPDATA, env.LOCALAPPDATA, agent]) await mkdir(dir, { recursive: true });
  await writeFile(join(agent, "settings.json"), JSON.stringify({ packages: [], defaultProvider: "check-fixture", defaultModel: "local" }));
  await writeFile(join(agent, "models.json"), JSON.stringify({ providers: { "check-fixture": { api: "openai-completions", baseUrl: "http://127.0.0.1:1/v1", apiKey: "fixture-only", models: [{ id: "local", name: "Local check fixture", contextWindow: 32768, maxTokens: 2048 }] } } }));
  try { await callback(env); } finally { await rm(sandbox, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); }
}

await npmRun("TypeScript type check", "typecheck");
await command("Build desktop backend for IPC tests", ["scripts/build-desktop.mjs"]);
await withSandbox("check-backend-", async env => {
  env.PI_BACKEND_TEST_TEMP_TRUST = "1";
  await command("Real desktop backend IPC and route tests", ["tests/backend-ipc.mjs"], { env });
});
await command("Core Web, API, chat and backup tests", ["scripts/check-core.mjs"]);
await command("Desktop runtime tests", ["scripts/check-desktop.mjs"]);

if (mode === "quick") {
  console.log("\nPASS quick checks");
  process.exit(0);
}

await command("Isolated full Web and API suite", ["--experimental-strip-types", "scripts/test-isolated.mjs", "web"]);
await command("Desktop backup integration tests", ["--experimental-strip-types", "--test", "desktop/backup*.test.mjs"]);
await npmRun("Official plugin build tests", "test:official-build");
await withSandbox("check-safety-", async env => run("Auto mode safety tests", node, [npmCli, "run", "test:automode-safety"], { env }));
await withSandbox("check-resources-", async env => command("Resource API and backend lifecycle tests", ["--test", "app/api/agent/events-route.test.mjs", "app/api/agent/dormant-route.test.mjs"], { env }).then(() => command("Resource lifecycle IPC", ["tests/resource-lifecycle-ipc.mjs"], { env })));
await command("Model settings IPC", ["tests/models-config-sync.mjs"]);
await command("Window test harness self-check", ["scripts/smoke-window.mjs", "--selftest"]);
await withSandbox("check-native-", async env => command("Native module and SDK smoke test", ["tests/smoke.mjs"], { env }));
await withSandbox("check-auth-", async env => command("Authenticated model settings IPC suite", ["tests/auth-model-settings-ipc.mjs"], { env }));
await withSandbox("check-plugins-", async env => command("Plugin ecosystem IPC suite", ["tests/plugin-ecosystem-ipc.mjs"], { env }));
await command("MCP backend IPC suite", ["tests/mcp-backend-ipc.mjs"]);
await command("Additional desktop and script tests", ["--experimental-strip-types", "--test", "tests/cache-log-export.test.mjs", "tests/local-file-open.test.mjs", "tests/local-file-interactions.test.mjs", "tests/model-config-labels.test.mjs", "tests/rpiv-todo-builtin.test.mjs", "tests/smoke-model-labels.test.mjs", "tests/smoke-subagent-fixture.test.mjs", "tests/helpers/official-plugin-fixture.test.mjs", "scripts/build-subagent-factory.test.mjs", "scripts/source-manifest.test.mjs"]);
await npmRun("Complete desktop and UI build", "build");
await command("Backup settings browser interaction", ["scripts/test-backup-ui.mjs"]);
await command("Portable state backup browser interaction", ["scripts/test-state-backup-ui.mjs"]);
await command("MCP settings browser interaction", ["tests/mcp-settings-browser.mjs"]);
await command("Model settings browser interaction", ["tests/auth-model-settings-browser.mjs"]);
await command("Subagent settings browser interaction", ["tests/subagent-settings-browser.mjs"]);
await command("Development window startup and resource lifecycle", ["tests/resource-lifecycle-window.mjs"]);
await npmRun("Stage npm for the installer", "vendor:npm");
await command("Build Windows x64 installer without downloading Electron", ["node_modules/electron-builder/cli.js", "--win", "--x64", "--config.directories.output=release/check", "--config.electronDist=node_modules/electron/dist"]);
await command("Verify installer and packaged app contents", ["scripts/verify-release-artifacts.mjs"]);
await command("Tray and process shutdown regression against the new package", ["scripts/test-quit.mjs", "--binary", "release/check/win-unpacked/Pi Desktop.exe"]);
await command("Launch isolated packaged app and check its window and process tree", ["scripts/test-packaged-window.mjs"]);
await command("Verify packaged Code Mode runtime", ["scripts/verify-packaged-codemode.mjs", "release/check/win-unpacked/Pi Desktop.exe"]);
console.log("\nPASS release checks");

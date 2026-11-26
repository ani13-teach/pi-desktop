import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const files = [
  "scripts/check.test.mjs",
  "app/api/agent/events-route.test.mjs",
  "app/api/agent/dormant-route.test.mjs",
  "app/api/mcp/route.test.mjs",
  "app/api/subagents/settings/route.test.mjs",
  "components/ModelLabel.test.mjs",
  "components/ModelsConfig.test.mjs",
  "components/FileViewer.state.test.mjs",
  "components/BackupSettings.test.mjs",
  "hooks/useAgentSession.messages.test.mjs",
  "lib/codemode-settings.test.mjs",
  "lib/models-config-store.test.mjs",
  "lib/request-security.test.mjs",
  "lib/settings-navigation.test.mjs",
  "lib/subagent-settings.test.mjs",
  "lib/prompt-recovery.test.mjs",
  "tests/backup-preferences.test.mjs",
];
if (process.argv.includes("--list")) {
  console.log(files.join("\n"));
} else {
  const child = spawn(process.execPath, ["--experimental-strip-types", "--test", ...files], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "inherit",
  });
  child.once("error", error => { console.error(error); process.exitCode = 1; });
  child.once("exit", code => { process.exitCode = code ?? 1; });
}

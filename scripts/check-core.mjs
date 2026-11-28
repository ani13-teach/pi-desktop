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
  "lib/i18n/registry.test.mjs",
  "lib/i18n/user-message.test.mjs",
  "desktop/locale.test.mjs",
  "desktop/backup-request-priority.test.mjs",
  "tests/tray-theme.test.mjs",
  "lib/codemode-settings.test.mjs",
  "lib/models-config-store.test.mjs",
  "lib/request-security.test.mjs",
  "lib/settings-navigation.test.mjs",
  "lib/subagent-settings.test.mjs",
  "lib/prompt-recovery.test.mjs",
  "tests/backup-preferences.test.mjs",
  "lib/backup/portable-state.test.mjs",
  "lib/backup/state-repository.test.mjs",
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

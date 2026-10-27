import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
function run(args, env = process.env) {
  const result = spawnSync(process.execPath, args, { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(["scripts/sync-subagent-core.mjs", "--check"]);
run(["builtin/pi-subagents/plugin/scripts/build.mjs"]);
run(["--test", "builtin/pi-subagents/plugin/test/plugin.test.mjs"]);
const suites = ["lib/subagent-extension.test.mjs", "lib/subagent-coordination.test.mjs", "lib/subagent-capabilities.test.mjs"];
for (const provider of ["default", "plugin"]) {
  console.log("Provider: " + provider);
  run(["--test", ...suites], { ...process.env, PI_TEST_SUBAGENT_PROVIDER: provider });
}
run(["--test",
  "scripts/build-subagent-factory.test.mjs",
  "lib/subagent-guidance.test.mjs", "lib/subagent-task-coordination.test.mjs",
  "lib/subagent-workflow-removal.test.mjs", "lib/subagent-result-protocol.test.mjs",
  "lib/subagent-invocation.test.mjs", "lib/subagent-worktree-preservation.test.mjs", "lib/subagents.test.mjs", "lib/mention-clone.test.mjs",
  "lib/subagent-plugin-discovery.test.mjs", "lib/subagent-display.test.mjs",
  "lib/subagent-settings.test.mjs", "lib/subagent-runtime-settings.test.mjs",
  "components/AgentsConfig.test.mjs", "components/AgentSessionPanel.test.mjs",
  "components/SubagentRuntimeSettings.test.mjs", "components/SubagentSilence.test.mjs",
  "app/api/subagents/profiles/route.test.mjs", "app/api/subagents/runtime-settings/route.test.mjs",
  "app/api/subagents/runtime-route.test.mjs", "app/api/plugins/route.test.mjs",
]);

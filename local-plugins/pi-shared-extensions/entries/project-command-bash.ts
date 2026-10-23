import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { createProjectCommandBashFactory } from "../src/project-command-env";
import { sessionContext } from "../src/session-context";

export default function projectCommandBash(pi: ExtensionAPI) {
  const context = sessionContext(pi);
  return createProjectCommandBashFactory({ cwd: context.cwd, settings: context.settingsManager, agentBinDir: join(context.agentDir, "bin") })(pi);
}

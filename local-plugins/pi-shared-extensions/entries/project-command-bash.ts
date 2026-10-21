import { getAgentDir, SettingsManager, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createProjectCommandBashFactory } from "../src/project-command-env";

export default function projectCommandBash(pi: ExtensionAPI) {
  const cwd = process.cwd();
  return createProjectCommandBashFactory({ cwd, settings: SettingsManager.create(cwd, getAgentDir()) })(pi);
}

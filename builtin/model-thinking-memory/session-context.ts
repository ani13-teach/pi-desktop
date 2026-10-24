import { getAgentDir, SettingsManager, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

export function sessionContext(pi: ExtensionAPI) {
  const context: { cwd?: string; agentDir?: string; settingsManager?: SettingsManager; desktop?: boolean } = {};
  pi.events.emit("pi-desktop:session-context", context);
  const cwd = context.cwd ?? process.cwd();
  const agentDir = context.agentDir ?? getAgentDir();
  return { ...context, cwd, agentDir, settingsManager: context.settingsManager ?? SettingsManager.create(cwd, agentDir) };
}

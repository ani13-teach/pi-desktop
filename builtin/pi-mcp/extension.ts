import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerDesktopMcp } from "./src/desktop";
import { sessionContext } from "./session-context";

export default function (pi: ExtensionAPI) {
  const context = sessionContext(pi);
  return registerDesktopMcp(pi, context.cwd, context.settingsManager, context.agentDir);
}

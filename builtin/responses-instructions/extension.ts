import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import responsesInstructions from "./src/index.js";
import { sessionContext } from "./session-context";

export default function (pi: ExtensionAPI) {
  const context = sessionContext(pi);
  return responsesInstructions(pi, context.agentDir, { respectLegacyEnabled: false });
}

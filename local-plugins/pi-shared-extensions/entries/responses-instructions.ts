import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import responsesInstructions from "../src/session-extensions/responses-instructions/index.js";
import { sessionContext } from "../src/session-context";

export default function (pi: ExtensionAPI) {
  const context = sessionContext(pi);
  return responsesInstructions(pi, context.agentDir, { respectLegacyEnabled: false });
}

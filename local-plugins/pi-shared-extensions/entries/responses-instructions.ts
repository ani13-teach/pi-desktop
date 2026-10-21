import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import responsesInstructions from "../src/session-extensions/responses-instructions/index.js";

export default function (pi: ExtensionAPI) {
  return responsesInstructions(pi, getAgentDir());
}

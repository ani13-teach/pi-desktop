import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import modelThinkingMemory from "../src/session-extensions/model-thinking-memory.js";

export default function (pi: ExtensionAPI) {
  return modelThinkingMemory(pi, getAgentDir());
}

import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import modelThinkingMemory from "../src/session-extensions/model-thinking-memory.js";
import { sessionContext } from "../src/session-context";

export default function (pi: ExtensionAPI) {
  const context = sessionContext(pi);
  return modelThinkingMemory(pi, context.agentDir);
}

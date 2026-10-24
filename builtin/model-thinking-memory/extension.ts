import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import modelThinkingMemory from "./src/model-thinking-memory.js";
import { sessionContext } from "./session-context";

export default function (pi: ExtensionAPI) {
  const context = sessionContext(pi);
  return modelThinkingMemory(pi, context.agentDir);
}

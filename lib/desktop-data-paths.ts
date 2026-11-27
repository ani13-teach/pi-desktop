import { homedir } from "node:os";
import { join, resolve } from "node:path";

export function desktopAgentDir(): string {
  const configured = process.env.PI_CODING_AGENT_DIR;
  if (!configured) return join(homedir(), ".pi", "agent");
  if (configured === "~") return homedir();
  return resolve(configured.startsWith("~/") || configured.startsWith("~\\")
    ? join(homedir(), configured.slice(2)) : configured);
}

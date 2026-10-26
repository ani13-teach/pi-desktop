import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import lockfile from "proper-lockfile";
import { writePrivateFileAtomicSync } from "./atomic-file";

type DesktopModelReference = { provider: string; modelId: string };
const MODEL_DEFAULT_IDENTITY_FILE = "desktop-model-identity.json";

export function isConfirmedRpcModelDefault(agentDir: string, ref: DesktopModelReference): boolean {
  try {
    const saved = JSON.parse(readFileSync(join(agentDir, MODEL_DEFAULT_IDENTITY_FILE), "utf8"));
    return saved?.version === 1 && saved.provider === ref.provider && saved.modelId === ref.modelId;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return false;
    throw error;
  }
}

export async function confirmRpcModelDefault(agentDir: string, ref: DesktopModelReference): Promise<void> {
  mkdirSync(agentDir, { recursive: true, mode: 0o700 });
  const release = await lockfile.lock(agentDir, {
    lockfilePath: join(agentDir, ".desktop-model-identity.lock"),
    realpath: true,
    retries: { retries: 10, minTimeout: 10, maxTimeout: 100 },
  });
  try {
    writePrivateFileAtomicSync(join(agentDir, MODEL_DEFAULT_IDENTITY_FILE), JSON.stringify({ version: 1, ...ref }));
  } finally {
    await release();
  }
}


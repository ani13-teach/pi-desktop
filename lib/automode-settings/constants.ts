import { homedir } from "node:os";
import { resolve } from "node:path";

export const DEFAULT_MAX_USER_TRANSCRIPT_TOKENS = 4000;
export const DEFAULT_MAX_TOOL_TRANSCRIPT_TOKENS = 4000;
export const DEFAULT_CLASSIFIER_TIMEOUT_MS = 20_000;
export const MAX_CLASSIFIER_TIMEOUT_MS = 2_147_483_647;
export const DEFAULT_CLASSIFY_READ_ONLY_TOOLS = false;
export const DEFAULT_FAST_CLASSIFIER_MAX_TOKENS = 512;
export const DEFAULT_ALLOW_INSIDE_WORKING_DIRECTORY = false;
export const DEFAULT_DENIED_PATHS: string[] = [];
export const DEFAULT_LOG_CONFIG = { enabled: false, classifierIo: false };
export const PI_GLOBAL_SETTINGS = [resolve(process.env.PI_CODING_AGENT_DIR ?? resolve(homedir(), ".pi/agent"), "extensions/pi-automode/config.json")];
export const PI_PROJECT_LOCAL_SETTINGS = [".pi/automode.local.json"];
export const PI_PROJECT_SHARED_SETTINGS = [".pi/automode.json"];

export type McpExposure = "codemode" | "deferred" | "direct" | "hidden";
export interface McpServerState {
  name: string;
  source: string;
  scope: "global" | "project" | "extension";
  enabled: boolean;
  exposure: McpExposure;
  state: "starting" | "connecting" | "connected" | "disconnected" | "needs-auth" | "failed" | "closed" | "disabled";
  tools: Array<{ name: string; registeredName?: string; callable?: boolean; exposure: McpExposure }>;
  resourceCount: number;
  hasResources: boolean;
  resourcesCallable?: boolean;
  error?: string;
  lastCall?: { at: number; success: boolean };
}
export interface McpRuntimeSnapshot {
  generation: number;
  started: boolean;
  servers: McpServerState[];
  errors: string[];
  autoEnableCodemode: boolean;
}

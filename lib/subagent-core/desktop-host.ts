import type { Usage } from "@earendil-works/pi-ai";
import type { AgentSession, DefaultResourceLoader, ExtensionAPI, ExtensionContext, ResourceLoader } from "@earendil-works/pi-coding-agent";

// Derive loader options from the public SDK rather than private SDK subpaths.
export type DefaultResourceLoaderOptions = ConstructorParameters<typeof DefaultResourceLoader>[0];
export type ResourceLoaderReloadOptions = NonNullable<Parameters<DefaultResourceLoader["reload"]>[0]>;

export interface AgentResourcePolicy {
  tools: string[];
  extensions: true | string[] | false;
  excludeExtensions?: string[];
  skills: true | string[] | false;
  extSelectors?: string[];
  disallowedTools?: string[];
  allowedSubagents: false | "all" | string[];
  depth: number;
  maxSubagentDepth: number;
  configCwd: string;
}

export interface DesktopChildInfo {
  parentContext: ExtensionContext;
  agentId?: string;
  profile: string;
  description: string;
  task: string;
  configCwd: string;
  tools: string[];
  loadExtensions: boolean;
  loadSkills: boolean;
  systemPrompt: string;
  resourcePolicy?: AgentResourcePolicy;
}

/** Only the fields read by the Desktop host, not the executor's live record. */
export interface AgentRecordView {
  id: string;
  type: string;
  description: string;
  status: "queued" | "running" | "completed" | "steered" | "aborted" | "stopped" | "error";
  session?: Pick<AgentSession, "sessionId" | "sessionFile">;
  toolCallId?: string;
  blocking?: boolean;
  startedAt: number;
  completedAt?: number;
  result?: string;
  error?: string;
  worktree?: { path: string; branch: string };
  worktreeResult?: { hasChanges: boolean | null; branch?: string; path?: string; cleanupStatus: "removed" | "retained" | "missing"; error?: string };
}

export interface AgentManagerPort {
  listAgents(): readonly AgentRecordView[];
  getRecord(id: string): AgentRecordView | undefined;
  steer(id: string, message: string): boolean;
  abort(id: string): boolean;
  abortAll(): number;
  dispose(): Promise<void>;
}

export interface TaskAssignmentView {
  requestId: string;
  taskKey: string;
  owner: "subagent";
  scope: string[];
  deliverable: string;
  inputVersion?: string;
  required: boolean;
  runVersion: number;
  delivery: "pending" | "consumed" | "superseded" | "silent";
}

/** Preserve the executor's delivery envelope, including its assignment identity. */
export interface TaskDeliveryView {
  record: AgentRecordView;
  assignment: TaskAssignmentView;
  content: string;
}

export interface RequestCoordinatorPort {
  waitForRequest(signal?: AbortSignal): Promise<void>;
  deliveries(): readonly TaskDeliveryView[];
  consume(delivery: TaskDeliveryView): void;
  snapshot(): string;
  acceptedInput(): void;
}

export interface DesktopHost {
  readonly cwd: string;
  readonly maxConcurrent?: number;
  onManager(manager: AgentManagerPort): void;
  /** True only after synchronous durable accounting; false keeps legacy tool-result reporting. */
  recordUsage?(sessionId: string, source: { provider: string; model: string; usage: Usage }): boolean;
  installRequestCoordinator?(sessionId: string, coordinator: RequestCoordinatorPort): boolean;
  bindChild(session: AgentSession, info: DesktopChildInfo): Promise<void>;
  shutdownChild(session: AgentSession): Promise<void>;
  resourceLoaderOptions?(configCwd: string, options: DefaultResourceLoaderOptions, effectiveCwd?: string): DefaultResourceLoaderOptions | Promise<DefaultResourceLoaderOptions>;
  createResourceLoader?(options: DefaultResourceLoaderOptions): ResourceLoader;
  reloadOptions?(configCwd: string): ResourceLoaderReloadOptions;
}

export interface SubagentExecutorModule {
  default(pi: ExtensionAPI): void;
  configureDesktopHost(value?: DesktopHost): void;
  hasActiveWork(): boolean;
  shutdownSubagentModule(): Promise<void>;
  createRestoredSubagentTools(pi: ExtensionAPI, policy: AgentResourcePolicy, ownerId: string): {
    install(session: AgentSession): () => void;
    dispose(): void;
  };
}

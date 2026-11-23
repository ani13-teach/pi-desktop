import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import type { AgentSessionServices } from "@earendil-works/pi-coding-agent";
import type { ParamsOf, ResultOf } from "../shared/contract";
import type { McpSessionView } from "../lib/mcp-types";

type SessionSnapshot = ParamsOf<"backup.activate">["sessions"][number];
type CoreServices = Pick<AgentSessionServices, "modelRuntime" | "settingsManager" | "resourceLoader">;
interface RestoredSession {
  inner: unknown;
  waitUntilReady(): Promise<void>;
  getMcpSessionView(): McpSessionView;
  onEvent(listener: (event: { type: string }) => void): () => void;
}

export interface BackupRuntimeDependencies {
  cwd: string;
  loadServices(cwd: string): Promise<AgentSessionServices>;
  readAgents(cwd: string): unknown;
  invalidateModelsCache(): void;
  validateSession(snapshot: SessionSnapshot): Promise<boolean>;
  startSession(snapshot: SessionSnapshot): Promise<{ session: RestoredSession; realSessionId: string }>;
  checkMcp(sessionId: string): Promise<void>;
}

const CORE_FAILURE = "Restored model, credential or settings configuration could not be loaded.";

async function runtimeDependencies(): Promise<BackupRuntimeDependencies> {
  const [sdk, trust, agents, cache, rpc, mcp, filtering, models] = await Promise.all([
    import("@earendil-works/pi-coding-agent"), import("../lib/project-trust"),
    import("../lib/subagents"), import("../lib/models-cache"), import("../lib/rpc-manager"),
    import("../lib/mcp-runtime"), import("../lib/extension-loader-options"), import("../lib/desktop-model-runtime"),
  ]);
  return {
    cwd: process.cwd(),
    loadServices: async (cwd) => {
      const agentDir = sdk.getAgentDir();
      const settingsManager = sdk.SettingsManager.create(cwd, agentDir);
      return sdk.createAgentSessionServices({
        modelRuntime: await models.createDesktopModelRuntime({ agentDir }),
        cwd, agentDir, settingsManager,
        resourceLoaderOptions: await filtering.filteredSubagentLoaderOptions({ cwd, agentDir, settingsManager }, settingsManager),
        resourceLoaderReloadOptions: trust.projectTrustReloadOptions(cwd, agentDir),
      });
    },
    readAgents: agents.listSubagentProfiles,
    invalidateModelsCache: cache.invalidateModelsCache,
    validateSession: async (snapshot) => {
      // SessionManager.open creates a fresh session for missing/invalid files. Do
      // not let a recovery check accidentally create a conversation in its place.
      if (!(await stat(snapshot.sessionFile)).isFile() || !(await stat(snapshot.cwd)).isDirectory()) return false;
      const manager = sdk.SessionManager.open(snapshot.sessionFile);
      const header = manager.getHeader();
      return header?.id === snapshot.id && path.resolve(manager.getCwd()) === path.resolve(snapshot.cwd);
    },
    startSession: (snapshot) => rpc.startRpcSession(snapshot.id, snapshot.sessionFile, snapshot.cwd),
    checkMcp: async (id) => { await mcp.getDesktopMcpRuntime(id)?.check(5_000); },
  };
}

async function verifyCore(services: CoreServices): Promise<void> {
  try {
    services.settingsManager.getSettings();
    if (services.settingsManager.drainErrors().length || services.modelRuntime.getError()) throw new Error(CORE_FAILURE);
    // Enumerate the real credential store and model availability without issuing
    // a model request. An empty available set is valid on a signed-out install.
    await services.modelRuntime.listCredentials();
    await services.modelRuntime.getAvailable();
    if (services.modelRuntime.getError() || services.settingsManager.drainErrors().length) throw new Error(CORE_FAILURE);
  } catch {
    // SDK errors can contain config source text or credentials; never forward them.
    throw new Error(CORE_FAILURE);
  }
}

function collectResourceWarnings(services: CoreServices, warnings: Set<string>): void {
  try {
    const loader = services.resourceLoader;
    const extensions = loader.getExtensions();
    if (extensions.errors.length || extensions.warnings?.length) warnings.add("Some extensions could not be loaded cleanly.");
    if ([loader.getSkills(), loader.getPrompts(), loader.getThemes()].some(result => result.diagnostics.length)) {
      warnings.add("Some restored resources reported loading issues.");
    }
    loader.getAgentsFiles();
    loader.getSystemPrompt();
    loader.getAppendSystemPrompt();
  } catch {
    warnings.add("Some restored resource snapshots could not be inspected.");
  }
}

/** Runs only in the newly started backend, under the main process maintenance lock. */
export async function activateBackupRuntime(
  params: ParamsOf<"backup.activate">,
  dependencies?: BackupRuntimeDependencies,
): Promise<ResultOf<"backup.activate">> {
  if (!params || !Array.isArray(params.sessions) || params.sessions.some(session =>
    !session || typeof session.id !== "string" || !session.id.trim()
    || typeof session.sessionFile !== "string" || !path.isAbsolute(session.sessionFile)
    || typeof session.cwd !== "string" || !path.isAbsolute(session.cwd))) {
    throw new Error("Invalid persistent-session recovery snapshot.");
  }
  let deps: BackupRuntimeDependencies;
  try { deps = dependencies ?? await runtimeDependencies(); } catch { throw new Error(CORE_FAILURE); }
  const warnings = new Set<string>();
  let loginRequired = false, reopened = 0;
  const snapshots = [...new Map(params.sessions.map(session => [session.id, session])).values()];
  deps.invalidateModelsCache();
  // Load even when there is no conversation to reopen. No SessionManager,
  // bindExtensions or MCP connection is fabricated for an empty snapshot.
  for (const cwd of new Set([deps.cwd, ...snapshots.map(session => session.cwd)])) {
    let services: AgentSessionServices;
    try { services = await deps.loadServices(cwd); } catch { throw new Error(CORE_FAILURE); }
    await verifyCore(services);
    collectResourceWarnings(services, warnings);
    if (services.diagnostics.length) warnings.add("Some extensions reported configuration issues.");
    try { deps.readAgents(cwd); } catch { warnings.add("Some agent profiles could not be loaded."); }
  }
  for (const snapshot of snapshots) {
    let exists = false;
    try { exists = await deps.validateSession(snapshot); } catch { /* missing or invalid persisted history */ }
    if (!exists) { warnings.add("Some persistent sessions are unavailable and were not reopened."); continue; }
    let started: Awaited<ReturnType<BackupRuntimeDependencies["startSession"]>>;
    try { started = await deps.startSession(snapshot); } catch {
      warnings.add("Some persistent sessions could not be reopened.");
      continue;
    }
    const { session, realSessionId } = started;
    await verifyCore(session.inner as CoreServices);
    collectResourceWarnings(session.inner as CoreServices, warnings);
    const unsubscribe = session.onEvent(event => {
      if (event.type === "extension_error") warnings.add("Some extensions failed during session initialization.");
    });
    try {
      await session.waitUntilReady();
    } catch {
      warnings.add("Some persistent sessions failed extension initialization.");
      continue;
    } finally { unsubscribe(); }
    reopened++;
    try { await deps.checkMcp(realSessionId); } catch { warnings.add("Some MCP connections could not be verified."); }
    try {
      const view = session.getMcpSessionView();
      if (!view.snapshot) {
        if (view.provider !== "disabled") warnings.add("Some sessions do not expose a verifiable MCP connection state.");
        continue;
      }
      if (!view.snapshot.started) warnings.add("Some MCP runtimes have not started.");
      if (view.snapshot.errors.length) warnings.add("Some MCP servers reported configuration or connection issues.");
      const states = view.snapshot.servers.filter(server => server.enabled).map(server => server.state);
      if (states.includes("needs-auth")) { loginRequired = true; warnings.add("Some MCP servers require sign-in."); }
      if (states.some(state => ["failed", "disconnected", "closed"].includes(state))) warnings.add("Some MCP servers are offline.");
      if (states.some(state => state === "starting" || state === "connecting")) warnings.add("Some MCP servers are still connecting.");
    } catch { warnings.add("Some MCP connection states could not be inspected."); }
  }
  if (!reopened) warnings.add("No persistent idle sessions were reopened; MCP connections have not been verified.");
  // Drop any model response cached by extension startup before releasing the lock.
  deps.invalidateModelsCache();
  return { warnings: [...warnings], ...(loginRequired ? { loginRequired: true } : {}), generation: randomUUID() };
}

/** Cancellation closes a transport, not necessarily its handler or cleanup. */
export class BackupMaintenanceBarrier {
  private sealed = false;
  private readonly tasks = new Set<Promise<unknown>>();

  get busy(): boolean { return this.tasks.size > 0; }

  assertOpen(): void {
    if (this.sealed) throw new Error("Backend is closed for maintenance.");
  }

  seal(): void { this.sealed = true; }

  track<T>(operation: () => Promise<T>): Promise<T> {
    const task = operation();
    this.tasks.add(task);
    void task.then(() => this.tasks.delete(task), () => this.tasks.delete(task));
    return task;
  }

  quiesce(runtimeBusy: () => boolean): { busy: boolean } {
    // No await between checking real work and closing admission.
    if (runtimeBusy() || this.busy) return { busy: true };
    this.seal();
    return { busy: false };
  }

  async waitUntilSettled(): Promise<void> {
    while (this.tasks.size) await Promise.allSettled([...this.tasks]);
  }
}

export function backupRuntimeBusy(sessions: Iterable<{
  isRunning(): boolean;
  isBackgroundActive(): boolean;
  getMcpSessionView(): { busy: boolean };
}>, terminalCount: number, startingCount = 0): boolean {
  return terminalCount > 0 || startingCount > 0 || [...sessions].some(session =>
    session.isRunning() || session.isBackgroundActive() || session.getMcpSessionView().busy);
}

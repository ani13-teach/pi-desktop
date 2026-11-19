export interface AutomodePlugin {
  installed: boolean | null;
  enabled: boolean;
  paths: string[];
  error: string | null;
}

export interface AutomodeRuntime {
  runtimeActive?: boolean;
  extensionRuntime?: {
    loaded: Array<{ path: string; resolvedPath?: string }>;
    errors: Array<{ path: string; error: string }>;
  };
}

export type PluginStatus =
  | { kind: "loading" | "missing" | "disabled" | "pending" | "dormant" | "loaded" }
  | { kind: "error"; error: string };

const normalized = (path: string) => {
  const value = path.replaceAll("\\", "/");
  return /^[a-z]:/i.test(value) ? value.toLowerCase() : value;
};

export function automodePluginStatus(
  plugin: AutomodePlugin | null,
  runtime: AutomodeRuntime | null,
  runtimeError: string | null,
  sessionId: string | null,
): PluginStatus {
  if (!plugin) return { kind: "loading" };
  if (plugin.error) return { kind: "error", error: plugin.error };
  const paths = new Set(plugin.paths.map(normalized));
  const matches = (path: string) => paths.has(normalized(path));
  const failure = runtime?.extensionRuntime?.errors.find(entry => matches(entry.path));
  if (failure) return { kind: "error", error: failure.error };
  if (!plugin.installed) return { kind: "missing" };
  if (!plugin.enabled) return { kind: "disabled" };
  if (sessionId && runtimeError) return { kind: "error", error: runtimeError };
  if (sessionId && !runtime) return { kind: "loading" };
  if (sessionId && runtime?.runtimeActive === false) return { kind: "dormant" };
  const loaded = runtime?.extensionRuntime?.loaded.some(entry => matches(entry.path) || entry.resolvedPath && matches(entry.resolvedPath));
  return { kind: loaded ? "loaded" : "pending" };
}

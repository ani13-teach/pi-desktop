import { type LoadExtensionsResult } from "@earendil-works/pi-coding-agent";
import { canonicalExtensionPath, extensionCanonicalNames, parseExtensionsSpec } from "./subagent-core/resource-policy";

export const TOOL_SCOPE_GUARD_PATH = "<inline:pi-agent-tool-scope>";

/** Only security handlers are unconditional; ordinary inline capabilities obey settings. */
export function applyDesktopSessionExtensionPolicy(
  loaded: LoadExtensionsResult,
  policy?: (loaded: LoadExtensionsResult) => LoadExtensionsResult,
  ownerExtensionPaths: readonly string[] = [],
): LoadExtensionsResult {
  if (!policy) return loaded;
  const guards = loaded.extensions.filter(entry => entry.path === TOOL_SCOPE_GUARD_PATH || ownerExtensionPaths.includes(entry.path));
  const scoped = policy({ ...loaded, extensions: loaded.extensions.filter(entry => !guards.includes(entry)) });
  return { ...scoped, extensions: [...new Set([...scoped.extensions, ...guards])] };
}

export function createAgentExtensionPolicy(
  extensions: true | string[] | false,
  excludeExtensions: readonly string[] | undefined,
  cwd: string,
): (loaded: LoadExtensionsResult) => LoadExtensionsResult {
  const spec = Array.isArray(extensions) ? parseExtensionsSpec(extensions, cwd) : undefined;
  const all = extensions === true || spec?.wildcard === true;
  const excluded = parseExtensionsSpec([...(excludeExtensions ?? [])], cwd);
  const paths = new Set(spec?.paths);
  const excludedPaths = new Set(excluded.paths);
  return loaded => ({ ...loaded, extensions: loaded.extensions.filter(entry => {
    const names = extensionCanonicalNames(entry.path);
    const path = canonicalExtensionPath(entry.path);
    return !excludedPaths.has(path) && !names.some(name => excluded.names.has(name))
      && (all || paths.has(path) || names.some(name => spec?.names.has(name)));
  }) });
}

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { getModelType, type Api, type Model } from "@earendil-works/pi-ai";
import {
  resolveModelScopeWithDiagnostics,
  type ModelRuntime,
  type ResolveModelScopeResult,
  type ScopedModel,
} from "@earendil-works/pi-coding-agent";
import { Minimatch } from "minimatch";

const THINKING_LEVELS = new Set<ThinkingLevel>([
  "off", "minimal", "low", "medium", "high", "xhigh", "max",
]);

/** Compile each glob once per catalog read; leave literal and fuzzy resolution to the SDK. */
export async function resolveCatalogModelScope(
  patterns: readonly string[],
  catalog: readonly Model<Api>[],
): Promise<ResolveModelScopeResult> {
  const snapshot = { getAvailable: async () => catalog } as ModelRuntime;
  if (patterns.length === 0 || catalog.length === 0) {
    return resolveModelScopeWithDiagnostics([...patterns], snapshot);
  }

  const entries = catalog.map(model => ({
    model,
    fullId: `${model.provider}/${model.id}`,
    key: JSON.stringify([getModelType(model), model.provider, model.id]),
  }));
  const literalReferences = new Set(entries.flatMap(({ model, fullId }) => [
    fullId.toLowerCase(), model.id.toLowerCase(),
  ]));
  const result: ResolveModelScopeResult = { scopedModels: [], diagnostics: [] };
  const seen = new Set<string>();
  const append = (scoped: ScopedModel, key = JSON.stringify([
    getModelType(scoped.model), scoped.model.provider, scoped.model.id,
  ])) => {
    if (seen.has(key)) return;
    seen.add(key);
    result.scopedModels.push(scoped);
  };

  for (const pattern of patterns) {
    const isGlob = pattern.includes("*") || pattern.includes("?") || pattern.includes("[");
    let glob = pattern;
    let thinkingLevel: ThinkingLevel | undefined;
    if (isGlob) {
      const colon = pattern.lastIndexOf(":");
      const suffix = pattern.slice(colon + 1) as ThinkingLevel;
      if (colon !== -1 && THINKING_LEVELS.has(suffix)) {
        glob = pattern.slice(0, colon);
        thinkingLevel = suffix;
      }
    }

    // Literal IDs may themselves contain glob characters. The SDK decides exact
    // precedence and ambiguity, including whitespace around provider/id parts.
    const reference = glob.trim().toLowerCase();
    const slash = reference.indexOf("/");
    const separatedReference = slash === -1 ? reference
      : `${reference.slice(0, slash).trim()}/${reference.slice(slash + 1).trim()}`;
    if (!isGlob || literalReferences.has(reference) || literalReferences.has(separatedReference)) {
      const resolved = await resolveModelScopeWithDiagnostics([pattern], snapshot);
      for (const scoped of resolved.scopedModels) append(scoped);
      result.diagnostics.push(...resolved.diagnostics);
      continue;
    }

    const matcher = new Minimatch(glob, { nocase: true });
    let matched = false;
    for (const { model, fullId, key } of entries) {
      if (matcher.match(fullId) || matcher.match(model.id)) {
        matched = true;
        append({ model, thinkingLevel }, key);
      }
    }
    if (!matched) {
      result.diagnostics.push({
        type: "warning", code: "no-match",
        message: `No models match pattern "${pattern}"`, pattern,
      });
    }
  }
  return result;
}

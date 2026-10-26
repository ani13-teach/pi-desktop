import { createHash } from "node:crypto";
import { getBuiltinModels, getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";

export const CUSTOM_PROVIDER_PREFIX = "desktop-custom-";
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const builtins = new Set<string>(getBuiltinProviders());

export function legacyCustomProviderId(name: string): string {
  return `${CUSTOM_PROVIDER_PREFIX}legacy-${createHash("sha256").update(name).digest("hex").slice(0, 24)}`;
}

/** Explicit lists, including [], own an independent identity. Never migrate credentials. */
export function normalizeDesktopProviders(input: Record<string, unknown>): Record<string, unknown> {
  const config = structuredClone(input);
  if (!record(config.providers)) return config;
  const names = record(config.desktopProviderNames) ? { ...config.desktopProviderNames } : {};
  const aliases = record(config.desktopLegacyProviderAliases) ? { ...config.desktopLegacyProviderAliases } : {};
  const providers: Record<string, unknown> = {};
  for (const [oldId, value] of Object.entries(config.providers)) {
    if (!record(value) || !Array.isArray(value.models)) { providers[oldId] = value; continue; }
    let id = oldId;
    if (!id.startsWith(CUSTOM_PROVIDER_PREFIX)) {
      id = legacyCustomProviderId(oldId);
      // Deterministic disambiguation if a hand-written independent ID occupies the hash.
      while (Object.hasOwn(config.providers, id) || Object.hasOwn(providers, id)) id += "-legacy";
      aliases[oldId] = id;
      names[id] = oldId;
    }
    names[id] ??= id;
    const original = id === oldId ? Object.entries(aliases).find(([, target]) => target === id)?.[0] : oldId;
    const defaults = original && builtins.has(original) ? getBuiltinModels(original as Parameters<typeof getBuiltinModels>[0]) : [];
    const provider = { ...value };
    if (id !== oldId && builtins.has(oldId) && record(value.modelOverrides)) {
      providers[oldId] = { modelOverrides: value.modelOverrides };
      delete provider.modelOverrides;
    }
    // A custom endpoint must never opt into the built-in subscription adapter.
    delete provider.oauth;
    provider.models = value.models.map((model: unknown) => {
      if (!record(model)) return model;
      const base = defaults.find((m) => m.id === model.id) ?? defaults[0];
      return { ...(provider.api === undefined && model.api === undefined && base ? { api: base.api } : {}),
        ...(provider.baseUrl === undefined && model.baseUrl === undefined && base ? { baseUrl: base.baseUrl } : {}), ...model };
    });
    providers[id] = provider;
  }
  config.providers = providers;
  if (Object.keys(names).length) config.desktopProviderNames = names;
  if (Object.keys(aliases).length) config.desktopLegacyProviderAliases = aliases;
  // An old colliding selection cannot prove whether it meant subscription or custom.
  if (record(config.desktopModelSelections)) {
    for (const [oldId, target] of Object.entries(aliases)) {
      if (!builtins.has(oldId) && typeof target === "string" && Object.hasOwn(config.desktopModelSelections, oldId)) {
        config.desktopModelSelections[target] = config.desktopModelSelections[oldId];
        delete config.desktopModelSelections[oldId];
      }
    }
  }
  return config;
}

export function resolveDesktopModelReference(config: Record<string, unknown>, ref: { provider: string; modelId: string }, explicitIdentity = false) {
  if (explicitIdentity || ref.provider.startsWith(CUSTOM_PROVIDER_PREFIX)) return ref;
  const aliases = record(config.desktopLegacyProviderAliases) ? config.desktopLegacyProviderAliases : {};
  const target = aliases[ref.provider];
  if (typeof target !== "string") return ref;
  if (builtins.has(ref.provider)) throw new Error("Model provider identity is ambiguous. Select the built-in or custom model again.");
  return { ...ref, provider: target };
}

/** Only uniquely owned old provider qualifiers can be migrated without guessing. */
export function resolveDesktopModelPatterns(config: Record<string, unknown>, patterns: string[] | undefined): string[] | undefined {
  if (!patterns) return patterns;
  const aliases = record(config.desktopLegacyProviderAliases) ? config.desktopLegacyProviderAliases : {};
  return patterns.map(pattern => {
    const trimmed = pattern.trim();
    const slash = trimmed.indexOf("/");
    if (slash < 1) return pattern;
    const provider = trimmed.slice(0, slash);
    const target = aliases[provider];
    return !builtins.has(provider) && typeof target === "string" ? `${target}${trimmed.slice(slash)}` : pattern;
  });
}

export const MODEL_IDENTITY_ENTRY = "desktop-model-identity-v1";
export function hasDesktopSessionIdentity(entries: readonly unknown[], ref: { provider: string; modelId: string }): boolean {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!record(entry)) continue;
    if (entry.type === "model_change") return false;
    if (entry.type === "custom" && entry.customType === MODEL_IDENTITY_ENTRY && record(entry.data)) {
      return entry.data.provider === ref.provider && entry.data.modelId === ref.modelId;
    }
  }
  return false;
}

export function desktopProviderLabel(config: Record<string, unknown>, id: string): string {
  const name = record(config.desktopProviderNames) ? config.desktopProviderNames[id] : undefined;
  return typeof name === "string" ? name : id;
}

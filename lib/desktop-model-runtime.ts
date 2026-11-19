import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { getAgentDir, ModelRuntime, type CreateModelRuntimeOptions } from "@earendil-works/pi-coding-agent";
import type { Api, Model, StreamOptions } from "@earendil-works/pi-ai";
import { parseModelsConfigJson } from "./models-config-json";
import { getCacheDiagnostics } from "./cache-diagnostics";
import { writePrivateFileAtomicSync } from "./atomic-file";
import { normalizeDesktopProviders, resolveDesktopModelPatterns, resolveDesktopModelReference } from "./desktop-provider-config";
import { withProviderRequestBaseUrl } from "./provider-base-url";

type ConfiguredProvider = { baseUrl?: unknown; models?: { id: string; baseUrl?: unknown; desktopCacheRetention?: unknown }[] };

type ModelReference = { provider: string; modelId: string };
export type DesktopModelRuntime = ModelRuntime & {
  resolveDesktopModelReference(ref: ModelReference, explicitIdentity?: boolean): ModelReference;
  resolveDesktopModelPatterns(patterns: string[] | undefined): string[] | undefined;
};

export function readDesktopRuntimeConfig(path: string): Record<string, unknown> {
  try { return normalizeDesktopProviders(parseModelsConfigJson(readFileSync(path, "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { providers: {} };
    throw new Error("Model configuration could not be loaded; check models.json");
  }
}

/** Only SDK loading needs a file. Remove credential-bearing projections after each load. */
export async function createDesktopModelRuntime(options: CreateModelRuntimeOptions & { agentDir?: string; config?: Record<string, unknown> } = {}): Promise<DesktopModelRuntime> {
  const { agentDir = getAgentDir(), config, ...sdkOptions } = options;
  const sourcePath = sdkOptions.modelsPath === null ? null : sdkOptions.modelsPath ?? join(agentDir, "models.json");
  const dir = mkdtempSync(join(tmpdir(), `pi-desktop-model-runtime-${process.pid}-`));
  const modelsPath = join(dir, "models.json");
  let currentConfig: Record<string, unknown> = {};
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  const project = () => {
    currentConfig = config ? normalizeDesktopProviders(config) : sourcePath ? readDesktopRuntimeConfig(sourcePath) : { providers: {} };
    const providers = currentConfig.providers as Record<string, Record<string, unknown>> | undefined;
    const projected = Object.fromEntries(Object.entries(providers ?? {}).flatMap(([id, provider]) => {
      const p = { ...provider };
      if (Array.isArray(p.models)) p.models = p.models.map(({ desktopCacheRetention: _retention, ...model }) => model);
      if (!Array.isArray(p.models) || p.models.length) return [[id, p]];
      const { models: _models, ...rest } = p;
      return rest.modelOverrides ? [[id, rest]] : [];
    }));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writePrivateFileAtomicSync(modelsPath, JSON.stringify({ providers: projected }));
  };
  try {
    project();
    const runtime = await ModelRuntime.create({ ...sdkOptions,
      authPath: sdkOptions.authPath ?? join(agentDir, "auth.json"), modelsPath,
      modelsStorePath: sdkOptions.modelsStorePath ?? join(sourcePath ? dirname(sourcePath) : agentDir, "models-store.json"),
      allowModelNetwork: sdkOptions.allowModelNetwork ?? false,
    }) as DesktopModelRuntime;
    const getConfiguredProvider = (id: string) => {
      const providers = currentConfig.providers as Record<string, ConfiguredProvider> | undefined;
      return providers && Object.hasOwn(providers, id) ? providers[id] : undefined;
    };
    const requestModel = (model: Model<Api>) => {
      const provider = getConfiguredProvider(model.provider);
      const configuredBaseUrl = provider?.models?.find(entry => entry.id === model.id)?.baseUrl ?? provider?.baseUrl;
      return withProviderRequestBaseUrl(model, model.baseUrl === configuredBaseUrl);
    };
    const withCacheRetention = <T extends StreamOptions>(model: Model<Api>, requestOptions?: T): T | undefined => {
      if (model.api !== "anthropic-messages" || requestOptions?.cacheRetention === "none") return requestOptions;
      const retention = getConfiguredProvider(model.provider)?.models?.find(entry => entry.id === model.id)?.desktopCacheRetention;
      if (retention !== "short" && retention !== "long") return requestOptions;
      return { ...requestOptions, cacheRetention: retention } as T;
    };
    const diagnostics = getCacheDiagnostics(agentDir);
    const observeStream = <T extends StreamOptions>(model: Model<Api>, requestOptions: T | undefined, send: (options: T) => ReturnType<ModelRuntime["streamSimple"]>) => {
      const request = diagnostics.begin(model, withCacheRetention(model, requestOptions));
      try {
        const result = send(request.options);
        void result.result().then(message => request.finish(message), error => request.finish(undefined, error));
        return result;
      } catch (error) { request.finish(undefined, error); throw error; }
    };
    const stream = runtime.stream.bind(runtime);
    runtime.stream = (model, context, requestOptions) => observeStream(model, requestOptions, options => stream(requestModel(model), context, options));
    const streamSimple = runtime.streamSimple.bind(runtime);
    runtime.streamSimple = (model, context, requestOptions) => observeStream(model, requestOptions, options => streamSimple(requestModel(model), context, options));
    const streamDeferred = runtime.streamDeferred.bind(runtime);
    runtime.streamDeferred = (model, handle, options) => streamDeferred(requestModel(model), handle, options);
    const cancelDeferred = runtime.cancelDeferred.bind(runtime);
    runtime.cancelDeferred = (model, handle, options) => cancelDeferred(requestModel(model), handle, options);
    const refresh = runtime.refresh.bind(runtime);
    let refreshTail: Promise<unknown> = Promise.resolve();
    runtime.refresh = (refreshOptions) => {
      const pending = refreshTail.then(async () => {
        try { project(); return await refresh(refreshOptions); }
        finally { cleanup(); }
      });
      refreshTail = pending.catch(() => undefined);
      return pending;
    };
    runtime.resolveDesktopModelReference = (ref, explicitIdentity = false) => resolveDesktopModelReference(currentConfig, ref, explicitIdentity);
    runtime.resolveDesktopModelPatterns = patterns => resolveDesktopModelPatterns(currentConfig, patterns);
    const getError = runtime.getError.bind(runtime);
    runtime.getError = () => getError() ? "Model configuration could not be loaded; check models.json" : undefined;
    return runtime;
  } catch {
    throw new Error("Model configuration could not be loaded; check models.json");
  } finally {
    cleanup();
  }
}

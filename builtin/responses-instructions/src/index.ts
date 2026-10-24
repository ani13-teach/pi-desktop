import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadConfig, type Config } from "./config";
import { moveSystemPromptToInstructions } from "./transform";

type LoadedConfig = { ok: true; config: Config } | { ok: false; error: string };

interface Notifier {
  ui?: { notify?: (message: string, kind: "warning" | "error") => void };
}

export default function responsesInstructions(pi: ExtensionAPI, agentDir: string, options: { respectLegacyEnabled?: boolean } = {}) {
  const configPath = join(agentDir, "extensions", "responses-instructions", "config.json");
  let loaded = readConfig();
  const reported = new Set<string>();

  function readConfig(): LoadedConfig {
    try {
      return { ok: true, config: loadConfig(configPath) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  /** One notification per distinct code per session; never throws. */
  function report(ctx: unknown, code: string, message: string, kind: "warning" | "error"): void {
    if (reported.has(code)) return;
    reported.add(code);
    try {
      (ctx as Notifier).ui?.notify?.(message, kind);
    } catch {
      // A failed diagnostic must not affect the request.
    }
  }

  pi.on("session_start", () => {
    loaded = readConfig();
    reported.clear();
  });

  pi.on("before_provider_request", (event, ctx) => {
    if (!loaded.ok) {
      report(
        ctx,
        "config-error",
        `responses-instructions: 配置无效，已停用（${loaded.error}）`,
        "error",
      );
      return undefined;
    }

    let systemPrompt: string | undefined;
    try {
      systemPrompt = ctx.getSystemPrompt();
    } catch {
      systemPrompt = undefined;
    }

    const outcome = moveSystemPromptToInstructions(event.payload, {
      enabled: options.respectLegacyEnabled === false || loaded.config.enabled,
      excludedProviders: loaded.config.excludedProviders,
      api: ctx.model?.api,
      provider: ctx.model?.provider,
      systemPrompt,
    });

    if (outcome.kind === "moved") return outcome.payload;
    if (outcome.diagnostic) {
      report(ctx, outcome.code, `responses-instructions: ${outcome.diagnostic}`, "warning");
    }
    return undefined;
  });
}

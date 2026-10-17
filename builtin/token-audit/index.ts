import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { collectPayload, readJson, reconcileUsage, runWorker, writeJson } from "./core.ts";

type Pending = { directory: string; turn: number; attempts: number; localTokens: number; model: string | undefined };
export default function tokenAudit(pi: ExtensionAPI, tokenize: typeof runWorker = runWorker) {
  const worker = join(dirname(fileURLToPath(import.meta.url)), "worker.py");
  let agentActive = false;
  let turn = 0;
  let inTurn = false;
  let pending: Pending | undefined;
  const root = (ctx: ExtensionContext) => join(ctx.cwd, ".pi", "token-audit");
  const control = (ctx: ExtensionContext) => join(root(ctx), "control.json");
  const sessionId = (ctx: ExtensionContext) => ctx.sessionManager.getSessionId();
  const notify = (ctx: ExtensionContext, message: string, type: "info" | "error" = "info") => {
    if (ctx.hasUI) ctx.ui.notify(message, type);
  };

  pi.registerCommand("token-audit", {
    description: "本地 token 统计：next、off、status",
    handler: async (args, ctx) => {
      const action = args.trim() || "status";
      if (action === "next") {
        await writeJson(control(ctx), { session_id: sessionId(ctx), remaining: 1 });
        notify(ctx, "将统计本会话的下一次正常请求");
      } else if (action === "off") {
        const state = await readJson(control(ctx));
        if (state.session_id === sessionId(ctx)) await writeJson(control(ctx), { ...state, remaining: 0 });
        notify(ctx, "本地 token 统计已关闭");
      } else if (action === "status") {
        const state = await readJson(control(ctx));
        const armed = state.session_id === sessionId(ctx) && state.remaining === 1;
        notify(ctx, armed ? "等待本会话下一次正常请求" : "本地 token 统计未启用");
        if (typeof state.last_output === "string") notify(ctx, state.last_output);
      } else notify(ctx, "操作：/token-audit next、/token-audit off、/token-audit status", "error");
    },
  });
  pi.on("agent_start", () => { agentActive = true; });
  pi.on("turn_start", () => { turn += 1; inTurn = true; });
  pi.on("turn_end", () => { inTurn = false; });
  pi.on("agent_end", async (_event, ctx) => {
    agentActive = false;
    inTurn = false;
    if (pending) {
      await writeJson(join(pending.directory, "usage.json"), { association: "unmatched", request_attempts: pending.attempts });
      pending = undefined;
      notify(ctx, "token 明细已保存，用量未能关联");
    }
  });
  pi.on("before_provider_request", async (event, ctx) => {
    // Cache warming and compaction outside a conversational turn are not captured.
    if (!agentActive || !inTurn) return;
    if (pending) {
      if (pending.turn === turn) pending.attempts += 1;
      return;
    }
    const state = await readJson(control(ctx));
    if (state.remaining !== 1 || state.session_id !== sessionId(ctx)) return;
    const id = randomUUID();
    const directory = join(root(ctx), sessionId(ctx).replace(/[^a-zA-Z0-9_-]/g, "_"), id);
    const { blocks, excluded } = collectPayload(event.payload);
    if (!blocks.length) {
      await writeJson(control(ctx), { ...state, remaining: 0 });
      notify(ctx, "当前请求格式未识别，未生成 token 明细", "error");
      return;
    }
    // Claim the one-shot before awaiting Python so sibling events cannot capture twice.
    const current: Pending = { directory, turn, attempts: 1, localTokens: 0, model: ctx.model?.id };
    pending = current;
    try {
      await writeJson(control(ctx), { ...state, remaining: 0, last_output: directory });
      const result = await tokenize(worker, directory, {
        version: 1, audit_id: id, session_id: sessionId(ctx),
        model: { id: ctx.model?.id, provider: ctx.model?.provider },
        encoding: "o200k_base", capture_stage: "extension_before_provider_request",
        blocks, excluded,
      }, ctx.signal);
      current.localTokens = result.local_field_tokens;
    } catch {
      pending = undefined;
      notify(ctx, "token 统计失败，请检查本地 Python、tiktoken 和词表缓存", "error");
    }
    // Always return undefined: never replace or mutate the provider payload.
  });
  pi.on("message_end", async (event, ctx) => {
    if (event.message.role !== "assistant" || !pending) return;
    const current = pending;
    pending = undefined;
    const matched = current.turn === turn && current.attempts === 1
      && (!current.model || event.message.model === current.model);
    await writeJson(join(current.directory, "usage.json"), {
      association: matched ? "single_request_turn" : "ambiguous",
      request_attempts: current.attempts,
      response_id: event.message.responseId,
      stop_reason: event.message.stopReason,
      ...(matched ? reconcileUsage(event.message.usage, current.localTokens) : {}),
    });
    notify(ctx, "token 明细已保存：" + current.directory);
  });
  pi.on("session_shutdown", async () => {
    agentActive = false;
    inTurn = false;
    if (pending) {
      await writeJson(join(pending.directory, "usage.json"), { association: "unmatched", reason: "session_shutdown", request_attempts: pending.attempts });
      pending = undefined;
    }
  });
}

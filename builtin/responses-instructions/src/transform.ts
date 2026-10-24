/**
 * Pure request transform: move Pi's system prompt from the leading
 * developer/system message of `input` to the top-level `instructions` field.
 *
 * No Pi imports here so the rules stay testable in isolation.
 */

export const OPENAI_RESPONSES_API = "openai-responses";

/** Matches pi-ai's sanitizeSurrogates(): drops unpaired UTF-16 surrogates. */
export function sanitizeSurrogates(text: string): string {
  return text.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    "",
  );
}

export interface TransformOptions {
  enabled: boolean;
  excludedProviders: readonly string[];
  api: string | undefined;
  provider: string | undefined;
  /** Pi's current system prompt (ctx.getSystemPrompt()). */
  systemPrompt: string | undefined;
}

export type SkipCode =
  | "disabled"
  | "api-mismatch"
  | "provider-unknown"
  | "excluded"
  | "payload-not-object"
  | "input-not-array"
  | "input-too-short"
  | "instructions-present"
  | "instructions-unexpected-type"
  | "first-message-not-system"
  | "system-content-not-string"
  | "system-message-empty"
  | "pi-system-prompt-unavailable"
  | "system-prompt-mismatch";

/**
 * Anomaly text for cases where the request does not look like a Pi
 * openai-responses payload. Normal skips (disabled/excluded/api-mismatch/
 * instructions-present) carry no diagnostic. Messages never include prompt or
 * conversation text.
 */
const DIAGNOSTICS: Partial<Record<SkipCode, string>> = {
  "provider-unknown": "无法确定提供方，未改动请求。",
  "payload-not-object": "请求体不是对象，未改动请求。",
  "input-not-array": "请求体缺少 input 数组，未改动请求。",
  "input-too-short": "input 只有系统消息，未改动请求。",
  "instructions-unexpected-type": "顶层 instructions 类型异常，未改动请求。",
  "first-message-not-system": "input 首条不是 developer/system 消息，未改动请求（远端可能补入默认模板）。",
  "system-content-not-string": "系统消息内容不是字符串，未改动请求。",
  "system-message-empty": "系统消息为空，未改动请求。",
  "pi-system-prompt-unavailable": "读不到 Pi 系统提示词，未改动请求。",
  "system-prompt-mismatch": "首条系统消息与当前 Pi 系统提示词不一致，未改动请求（可能来自其他扩展或历史格式）。",
};

export interface MovedResult {
  kind: "moved";
  /** New payload object; the input payload is never mutated. */
  payload: Record<string, unknown>;
  instructionsLength: number;
}

export interface SkippedResult {
  kind: "skipped";
  code: SkipCode;
  diagnostic?: string;
}

export type TransformOutcome = MovedResult | SkippedResult;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function skip(code: SkipCode): SkippedResult {
  const diagnostic = DIAGNOSTICS[code];
  return diagnostic === undefined ? { kind: "skipped", code } : { kind: "skipped", code, diagnostic };
}

export function moveSystemPromptToInstructions(
  payload: unknown,
  options: TransformOptions,
): TransformOutcome {
  if (!options.enabled) return skip("disabled");
  if (options.api !== OPENAI_RESPONSES_API) return skip("api-mismatch");
  if (typeof options.provider !== "string" || options.provider.length === 0) {
    return skip("provider-unknown");
  }
  if (options.excludedProviders.includes(options.provider)) return skip("excluded");

  if (!isPlainObject(payload)) return skip("payload-not-object");

  const current = payload.instructions;
  if (typeof current === "string" && current.trim() !== "") return skip("instructions-present");
  if (current !== undefined && current !== null && typeof current !== "string") {
    return skip("instructions-unexpected-type");
  }

  const input = payload.input;
  if (!Array.isArray(input)) return skip("input-not-array");

  const first = input[0];
  if (!isPlainObject(first)) return skip("first-message-not-system");
  if (first.role !== "developer" && first.role !== "system") {
    return skip("first-message-not-system");
  }

  const content = first.content;
  if (typeof content !== "string") return skip("system-content-not-string");
  if (content.trim() === "") return skip("system-message-empty");
  if (input.length < 2) return skip("input-too-short");

  const expected = options.systemPrompt;
  if (typeof expected !== "string" || expected.trim() === "") {
    return skip("pi-system-prompt-unavailable");
  }
  if (sanitizeSurrogates(content) !== sanitizeSurrogates(expected)) {
    return skip("system-prompt-mismatch");
  }

  return {
    kind: "moved",
    payload: { ...payload, instructions: content, input: input.slice(1) },
    instructionsLength: content.length,
  };
}

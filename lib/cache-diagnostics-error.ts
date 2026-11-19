import { createHash } from "node:crypto";

type Json = Record<string, any>;
export type FailurePhase = "request-setup" | "waiting-response" | "reading-response";
const object = (value: unknown): Json => value && typeof value === "object" ? value as Json : {};
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const CODE_CATEGORIES: Record<string, string> = {
  UNAUTHENTICATED: "authentication", PERMISSION_DENIED: "authentication", INVALID_API_KEY: "authentication", INVALID_X_API_KEY: "authentication", AUTHENTICATION_ERROR: "authentication", INSUFFICIENT_PERMISSIONS: "authentication",
  RESOURCE_EXHAUSTED: "rate-limit", RATE_LIMIT_EXCEEDED: "rate-limit", RATE_LIMIT_ERROR: "rate-limit", INSUFFICIENT_QUOTA: "rate-limit", QUOTA_EXCEEDED: "rate-limit", TOO_MANY_REQUESTS: "rate-limit",
  INVALID_ARGUMENT: "parameters", INVALID_REQUEST_ERROR: "parameters", BAD_REQUEST: "parameters", CONTEXT_LENGTH_EXCEEDED: "parameters", MODEL_NOT_FOUND: "parameters", NOT_FOUND: "parameters", FAILED_PRECONDITION: "parameters",
  INTERNAL: "service", INTERNAL_ERROR: "service", SERVER_ERROR: "service", UNAVAILABLE: "service", OVERLOADED_ERROR: "service", SERVICE_UNAVAILABLE: "service",
  DEADLINE_EXCEEDED: "timeout", ETIMEDOUT: "timeout", UND_ERR_CONNECT_TIMEOUT: "timeout", UND_ERR_HEADERS_TIMEOUT: "timeout", UND_ERR_BODY_TIMEOUT: "timeout",
  CANCELLED: "cancelled", ABORT_ERR: "cancelled", ECONNRESET: "network", ECONNREFUSED: "network", ENOTFOUND: "network", EAI_AGAIN: "network",
};
const ERROR_NAMES = new Set(["Error", "TypeError", "AbortError", "TimeoutError", "APIError", "APIConnectionError", "APIConnectionTimeoutError", "AuthenticationError", "PermissionDeniedError", "RateLimitError", "BadRequestError", "InternalServerError", "ServerError", "ClientError"]);
const statusNumber = (value: unknown): number | undefined => typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599 ? value : undefined;

// Provider messages may contain credentials, request bodies or user text. Only
// allowlisted identifiers, HTTP statuses and hashes leave this function.
export function describeFailure(error: unknown, context: { phase: FailurePhase; httpStatus?: number; aborted?: boolean; abortReason?: unknown; stopReason?: string }) {
  const value = object(error);
  const text = typeof error === "string" ? error : typeof value.message === "string" ? value.message : "";
  const message = text.slice(0, 16000);
  let parsed: Json = {};
  const jsonStart = message.indexOf("{");
  if (jsonStart >= 0) {
    try { parsed = object(JSON.parse(message.slice(jsonStart))); } catch { /* SDK messages can contain non-JSON suffixes. */ }
  }
  const detail = object(value.error), parsedDetail = object(parsed.error), cause = object(value.cause);
  const statusMatch = message.match(/^(?:HTTP\s+|[A-Za-z][A-Za-z ]{0,50}\s*\()?([45]\d{2})(?=[\s:)]|$)/i);
  const httpStatus = statusNumber(value.statusCode) ?? statusNumber(value.status) ?? statusNumber(value.$metadata?.httpStatusCode)
    ?? statusNumber(value.$response?.statusCode) ?? statusNumber(context.httpStatus) ?? statusNumber(parsedDetail.code) ?? statusNumber(parsed.code)
    ?? (statusMatch ? statusNumber(Number(statusMatch[1])) : undefined);
  const rawCodes = [value.code, value.type, detail.code, detail.status, detail.type, parsedDetail.status, parsedDetail.code, parsedDetail.type, parsed.status, parsed.code, cause.code].filter((code): code is string => typeof code === "string");
  const knownCode = rawCodes.map(code => code.toUpperCase()).find(code => Object.hasOwn(CODE_CATEGORIES, code));
  const name = typeof value.name === "string" && ERROR_NAMES.has(value.name) ? value.name : undefined;
  const abortReason = object(context.abortReason);
  const abortText = typeof abortReason.message === "string" ? abortReason.message.slice(0, 1000) : "";
  const signalTimedOut = context.aborted && (abortReason.name === "TimeoutError" || /timed?\s*out|timeout|deadline exceeded/i.test(abortText));
  let category = "unknown", basis = "unclassified";
  if (signalTimedOut) { category = "timeout"; basis = "signal-timeout"; }
  else if (context.aborted || context.stopReason === "aborted") { category = "cancelled"; basis = "signal"; }
  else if (name === "TimeoutError" || name === "APIConnectionTimeoutError" || (knownCode && CODE_CATEGORIES[knownCode] === "timeout")) { category = "timeout"; basis = "code"; }
  else if (name === "AbortError" || (knownCode && CODE_CATEGORIES[knownCode] === "cancelled")) { category = "cancelled"; basis = "code"; }
  else if (httpStatus === 408 || httpStatus === 504) { category = "timeout"; basis = "http-status"; }
  else if (httpStatus === 401 || httpStatus === 403) { category = "authentication"; basis = "http-status"; }
  else if (httpStatus === 429) { category = "rate-limit"; basis = "http-status"; }
  else if (httpStatus !== undefined && httpStatus >= 500) { category = "service"; basis = "http-status"; }
  else if (knownCode) { category = CODE_CATEGORIES[knownCode]; basis = "code"; }
  else if (httpStatus !== undefined && [400, 404, 405, 413, 415, 422].includes(httpStatus)) { category = "parameters"; basis = "http-status"; }
  else {
    const matches: Array<[string, RegExp]> = [
      ["timeout", /timed?\s*out|timeout|deadline exceeded/i],
      ["authentication", /invalid (?:api[ -]?)?key|api[ -]?key[^\n]{0,40}(?:invalid|expired)|unauthenticated|unauthorized|permission denied|no api key/i],
      ["rate-limit", /rate.?limit|quota exceeded|resource.exhausted|too many requests/i],
      ["parameters", /invalid.argument|invalid.request|context.length.exceeded|unsupported parameter|custom fetch is not supported/i],
      ["service", /service unavailable|internal server error|server overloaded/i],
      ["network", /fetch failed|connection reset|connection refused|ENOTFOUND|ECONNRESET|ECONNREFUSED/i],
    ];
    const match = matches.find(([, pattern]) => pattern.test(message));
    if (match) { category = match[0]; basis = "message-pattern"; }
  }
  return { category, basis, phase: context.phase, httpStatus: httpStatus ?? null, errorName: name ?? null,
    errorCode: knownCode ?? null, errorCodeSha256: rawCodes.length ? digest(rawCodes[0]) : null,
    messageSha256: text ? digest(text) : null };
}

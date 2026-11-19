import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url);
const { describeFailure } = await jiti.import("./cache-diagnostics-error.ts");

test("classifies structured HTTP, SDK and formatted Google failures without returning error text", () => {
  const cases = [
    [{ status: 401 }, "authentication", 401],
    [{ statusCode: 403 }, "authentication", 403],
    [{ status: 429 }, "rate-limit", 429],
    [{ status: 503 }, "service", 503],
    [{ status: 504 }, "timeout", 504],
    [{ status: 422 }, "parameters", 422],
    [{ code: "ETIMEDOUT" }, "timeout", null],
    [{ name: "TimeoutError" }, "timeout", null],
    [{ name: "AbortError" }, "cancelled", null],
    [{ cause: { code: "ECONNRESET" } }, "network", null],
    ['{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"private user input"}}', "rate-limit", 429],
    ['Google error (403): {"error":{"status":"PERMISSION_DENIED","message":"private user input"}}', "authentication", 403],
    ["400 status code: private request", "parameters", 400],
    ["No API key for provider: private-provider", "authentication", null],
    ["Custom fetch is not supported by the Google Generative AI adapter", "parameters", null],
    ["unknown private failure", "unknown", null],
  ];
  for (const [input, category, httpStatus] of cases) {
    const result = describeFailure(input, { phase: "waiting-response" });
    assert.equal(result.category, category, JSON.stringify(input));
    assert.equal(result.httpStatus, httpStatus, JSON.stringify(input));
    assert.equal(result.phase, "waiting-response");
    assert.equal(JSON.stringify(result).includes("private"), false);
  }
});

test("unknown identifiers and credential-bearing messages are represented only by hashes", () => {
  const error = Object.assign(new Error("https://user:password@example.invalid/v1?key=private-key sk-private Bearer token private user input"), { name: "private-user-content", code: "private-api-key" });
  const result = describeFailure(error, { phase: "reading-response", httpStatus: 200 });
  assert.equal(result.errorName, null);
  assert.equal(result.errorCode, null);
  assert.match(result.errorCodeSha256, /^[a-f0-9]{64}$/);
  assert.match(result.messageSha256, /^[a-f0-9]{64}$/);
  for (const secret of ["private", "password", "example.invalid", "Bearer", "token"]) assert.equal(JSON.stringify(result).includes(secret), false);
});

test("explicit cancellation and structured statuses take precedence over message patterns", () => {
  assert.equal(describeFailure({ status: 503, message: "invalid api key" }, { phase: "reading-response" }).category, "service");
  assert.equal(describeFailure('{"error":{"code":403}}', { phase: "reading-response", httpStatus: 429 }).httpStatus, 429);
  assert.equal(describeFailure({ error: { type: "rate_limit_error" } }, { phase: "reading-response", httpStatus: 200 }).errorCode, "RATE_LIMIT_ERROR");
  assert.equal(describeFailure({ status: 503 }, { phase: "reading-response", aborted: true }).category, "cancelled");
  assert.equal(describeFailure(undefined, { phase: "request-setup", stopReason: "aborted" }).category, "cancelled");
  assert.equal(describeFailure({ status: "429", message: "unrecognized failure" }, { phase: "waiting-response" }).httpStatus, null);
});

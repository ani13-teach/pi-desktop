import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url);
const { localizeUserMessage, stripRemoteError } = await jiti.import("./user-message.ts");
const { getLocalePlugin, getSupportedLocales } = await jiti.import("./registry.ts");
const message = (locale, key) => getLocalePlugin(locale).messages["message." + key];

test("IPC errors follow all three interface languages", () => {
  for (const locale of getSupportedLocales()) {
    for (const [raw, key] of [
      ["Error invoking remote method 'pi-desktop:invoke': Error: TypeError: Failed to fetch", "network"],
      ["ENOSPC: write", "diskFull"], ["EACCES: file", "forbidden"],
      ["Cleanup is temporarily unavailable", "cleanupUnavailable"],
    ]) assert.equal(localizeUserMessage(new Error(raw), locale), message(locale, key));
  }
  assert.equal(stripRemoteError(new Error("Error invoking remote method 'pi-desktop:invoke': Error: ENOSPC")), "ENOSPC");
});

test("known messages can switch languages after the error was stored", () => {
  for (const from of getSupportedLocales()) for (const to of getSupportedLocales()) {
    assert.equal(localizeUserMessage(message(from, "network"), to), message(to, "network"));
  }
  assert.equal(localizeUserMessage("Session renamed to Work project", "zh-TW"), "工作階段已重新命名為 Work project");
});

test("unknown application errors use a localized fallback without leaking payloads", () => {
  for (const locale of getSupportedLocales()) {
    assert.equal(localizeUserMessage("SYNTHETIC_SECRET=abc", locale), message(locale, "operationFailed"));
    assert.equal(localizeUserMessage(undefined, locale), message(locale, "operationFailed"));
    assert.equal(localizeUserMessage("HTTP 418", locale), message(locale, "http").replace("{status}", "418"));
    assert.equal(localizeUserMessage("HTTP 401", locale), message(locale, "unauthorized"));
  }
});

test("third-party diagnostics retain their original payload while app messages translate", () => {
  const external = "Compaction failed: OpenAI API error (403): <html>request forbidden</html>";
  for (const locale of getSupportedLocales()) {
    assert.equal(localizeUserMessage(external, locale, "message.operationFailed", true), external);
    assert.equal(localizeUserMessage("Task is busy", locale, "message.operationFailed", true), message(locale, "taskBusy"));
  }
  assert.equal(localizeUserMessage("backend exited (code 1)", "zh-TW"), "背景程序已結束（結束碼 1）");
});

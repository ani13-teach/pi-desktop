import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url);
const { localizeUserMessage, backupCancellation, stripRemoteError } = await jiti.import("./user-message.ts");
const { getLocalePlugin, getSupportedLocales } = await jiti.import("./registry.ts");
const message = (locale, key) => getLocalePlugin(locale).messages["message." + key];

test("IPC errors and backup cancellation follow all three interface languages", () => {
  for (const locale of getSupportedLocales()) {
    for (const [raw, key] of [
      ["Error invoking remote method 'pi-desktop:backup-state-sync': Error: Another backup operation is in progress", "backupBusy"],
      ["BACKUP_BUSY", "backupBusy"], ["BACKUP_SUPERSEDED", "backupSuperseded"], ["BACKUP_CANCELLED", "backupCancelled"],
      ["Backup operation cancelled", "backupCancelled"], ["备份操作已取消。", "backupCancelled"],
      ["Recovery required: secret detail", "recoveryRequired"], ["GitHub 检查失败，请确认 GitHub CLI 已登录且有仓库权限。", "github"],
      ["TypeError: Failed to fetch", "network"], ["ENOSPC: write", "diskFull"], ["EACCES: file", "forbidden"],
    ]) assert.equal(localizeUserMessage(new Error(raw), locale), message(locale, key), locale + ": " + raw);
  }
  assert.equal(stripRemoteError(new Error("Error invoking remote method 'pi-desktop:backup-state-sync': Error: BACKUP_SUPERSEDED")), "BACKUP_SUPERSEDED");
  assert.equal(backupCancellation("BACKUP_SUPERSEDED"), "superseded");
  assert.equal(backupCancellation("备份操作已取消。"), "cancelled");
  assert.equal(backupCancellation("Git failed"), null);
});

test("known messages can switch languages after the error was stored", () => {
  for (const from of getSupportedLocales()) for (const to of getSupportedLocales()) {
    const raw = message(from, "github");
    assert.equal(localizeUserMessage(raw, to), message(to, "github"));
  }
  assert.equal(localizeUserMessage("已导出 42 个状态文件。", "en"), "Exported 42 state files.");
  assert.equal(localizeUserMessage("Session renamed to Work project", "zh-TW"), "工作階段已重新命名為 Work project");
  assert.equal(localizeUserMessage("本机版本 9.9.9，备份要求 1.2.3；保留本机插件。", "en"), "Local version 9.9.9; backup requires 1.2.3. The local plugin was kept.");
});

test("sensitive check locators survive translation without exposing a payload", () => {
  const locator = "manifest/state.json（$.manifest.resources[3].relativePath）";
  for (const locale of getSupportedLocales()) {
    const translated = localizeUserMessage("敏感内容检查未通过：" + locator, locale, "backup.state.failure");
    assert.ok(translated.includes(locator));
    assert.notEqual(translated, getLocalePlugin(locale).messages["backup.state.failure"]);
  }
});

test("state manifest errors keep their specific cause in every interface language", () => {
  for (const locale of getSupportedLocales()) for (const key of ['stateManifestInvalid', 'stateBindingsLimit', 'stateBindingLabel', 'stateSecretsLimit', 'backupProxyLookup', 'backupProxyUnsupported']) {
    const raw = message('zh-CN', key);
    const translated = localizeUserMessage(new Error("Error invoking remote method 'pi-desktop:backup-state-sync': Error: " + raw), locale, 'backup.state.failure');
    assert.equal(translated, message(locale, key));
    assert.notEqual(translated, getLocalePlugin(locale).messages['backup.state.failure']);
    assert.equal(localizeUserMessage(translated, locale, 'backup.state.failure'), translated);
  }
});

test("unknown application errors use a localized fallback without leaking payloads", () => {
  for (const locale of getSupportedLocales()) {
    assert.equal(localizeUserMessage("SYNTHETIC_SECRET=abc", locale), message(locale, "operationFailed"));
    assert.equal(localizeUserMessage("raw vendor failure", locale, "backup.state.failure"), getLocalePlugin(locale).messages["backup.state.failure"]);
    assert.equal(localizeUserMessage(undefined, locale), message(locale, "operationFailed"));
    assert.equal(localizeUserMessage("HTTP 418", locale), message(locale, "http").replace("{status}", "418"));
    assert.equal(localizeUserMessage("HTTP 401", locale), message(locale, "unauthorized"));
  }
});

test("third-party diagnostics retain their original payload while app messages still translate", () => {
  const external = "Compaction failed: OpenAI API error (403): <html>request forbidden</html>";
  for (const locale of getSupportedLocales()) {
    assert.equal(localizeUserMessage(external, locale, "message.operationFailed", true), external);
    assert.equal(localizeUserMessage("BACKUP_CANCELLED", locale, "message.operationFailed", true), message(locale, "backupCancelled"));
  }
  assert.equal(localizeUserMessage("backend exited (code 1)", "zh-TW"), "背景程序已結束（結束碼 1）");
});

test("all runtime recovery warnings have specific translations", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../../desktop/backup-runtime.ts", import.meta.url), "utf8");
  const warnings = [...source.matchAll(/warnings\.add\("([^"\n]+)"\)/g)].map(match => match[1]);
  assert.ok(warnings.length > 10);
  for (const locale of getSupportedLocales()) for (const warning of warnings) {
    const translated = localizeUserMessage(warning, locale, "message.warning");
    assert.notEqual(translated, message(locale, "warning"), warning);
    if (locale !== "en") assert.notEqual(translated, warning, locale + ": " + warning);
  }
});

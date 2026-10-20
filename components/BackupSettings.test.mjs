import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { backupMessages } from "../lib/i18n/messages/backup.ts";
import { build } from "esbuild";

const source = readFileSync(new URL("./BackupSettings.tsx", import.meta.url), "utf8");
const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const compiled = await build({ stdin: { contents: source + '\nexport { validPassword, validResult, mergeExtensionResults }; export { I18nProvider } from "@/hooks/useI18n";', loader: "tsx", resolveDir: root + "/components" }, absWorkingDir: root, alias: { "@": root }, bundle: true, platform: "node", format: "cjs", external: ["react", "react-dom"], write: false, jsx: "automatic", logLevel: "silent" });
const module = { exports: {} };
new Function("require", "module", "exports", compiled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const { validPassword, validResult, mergeExtensionResults, BackupSettings, I18nProvider } = module.exports;

test("creation collects internally and sends only the two passwords and operation ID", () => {
  const create = source.slice(source.indexOf("const createBackup ="), source.indexOf("const selectArchive ="));
  assert.match(create, /backupCreate\(\{ password: exportPassword, confirmPassword, operationId: operation.id \}\)/);
  assert.doesNotMatch(source, /backupSelectProjects|backupScan|backupExport|backupSelectMappingTarget|BackupDecision|configurationConsent|acknowledgeWarnings|readBackupUiState/);
  for (const password of ["", "1234567", "a".repeat(1025)]) assert.equal(validPassword(password), false);
  for (const password of ["12345678", "a".repeat(1024)]) assert.equal(validPassword(password), true);
});

test("initial view has only creation fields and file selection, not risk or resource controls", () => {
  const previous = globalThis.window;
  globalThis.window = { piDesktop: {} };
  try {
    const html = renderToStaticMarkup(React.createElement(I18nProvider, null, React.createElement(BackupSettings)));
    assert.equal((html.match(/type="password"/g) ?? []).length, 2);
    assert.equal((html.match(/<section /g) ?? []).length, 2);
    assert.doesNotMatch(html, /type="checkbox"|type="radio"|<details|backup-resource|backup-mappings|backup-mode|backup-progress/);
    assert.match(html, /Agents.*MCP.*Prompts/);
    assert.match(html, /config-button-primary/);
    assert.match(html, /Restore from file/);
  } finally { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; }
});

test("restore requires an authenticated preview and sends explicit full or merge mode, not password or decisions", () => {
  assert.ok(source.indexOf('kind: "select"') < source.indexOf('kind: "unlock"'));
  const restore = source.slice(source.indexOf("const restoreBackup ="), source.indexOf("const retryExtension ="));
  assert.match(restore, /inspection\.preview\.summary\?\.complete !== true/);
  assert.match(restore, /backupRestore\(\{ token: inspection.token, mode, operationId: operation.id, planFingerprint: inspection.preview.fingerprint \}\)/);
  assert.doesNotMatch(restore, /password:|decisions|configurationConsent/);
  assert.match(source, /restoreBackup\("full"\)/);
  assert.match(source, /restoreBackup\("merge"\)/);
  assert.match(source, /summary\?\.complete !== true && <p[^>]*backup-legacy/);
  assert.doesNotMatch(source, /preview\.resources|preview\.roots|extraFiles|restoreScope|backup-consent/);
});

test("API results, not progress events or committed alone, drive outcome and runtime verification", () => {
  const complete = { restored: 4, skipped: 2, deferred: 1, warnings: [], committed: true };
  assert.equal(validResult(complete), true);
  for (const patch of [{ restored: -1 }, { skipped: 1.5 }, { deferred: undefined }, { warnings: null }]) assert.equal(validResult({ ...complete, ...patch }), false);
  const listener = source.slice(source.indexOf("const unsubscribe ="), source.indexOf("return () =>"));
  assert.doesNotMatch(listener, /setResult|runtimeVerified|committed/);
  assert.match(source, /progress\?\.phase === "done" \? "backup.finishing"/);
  assert.match(source, /details\?\.runtimeVerified === true/);
  assert.match(source, /details\?\.runtimeVerified === false/);
  assert.doesNotMatch(source, /backup\.restartHint|backup\.reinstallHint/);
  for (const field of ["unavailable", "loginRequired", "restartRequired", "deleted"]) assert.ok(source.includes("details?." + field));
});

test("checkpoint list loads on entry and rollback uses real IDs from list or restore result", () => {
  for (const call of ["backupListCheckpoints()", "backupRollback({ id, operationId: operation.id })", "rollbackBackup(checkpointId)", "rollbackBackup(details.rollbackId!)"]) assert.ok(source.includes(call));
  assert.match(source, /void loadCheckpoints\(\(\) => active && mounted.current\)/);
  assert.match(source, /checkpoints\.map\(\(checkpoint\)/);
  assert.match(source, /value=\{checkpoint.id\}/);
});

test("cancel isolates read-only late responses but never discards a write result", () => {
  const cancel = source.slice(source.indexOf("const cancel ="), source.indexOf("const preview ="));
  assert.match(cancel, /const readOnly = operation.kind === "select" \|\| operation.kind === "unlock"/);
  assert.match(cancel, /if \(readOnly\) \{ operation.invalidated = true/);
  assert.match(cancel, /const tokens = readOnly \? \[\.\.\.ownedTokens.current\] : \[\]/);
  assert.doesNotMatch(cancel, /operation\.cancelled|setResult\(/);
  assert.match(cancel, /if \(readOnly\) \{[\s\S]*setNotice\(t\("backup.cancelled"\)\)/);
  assert.match(source, /\["commit", "reload", "done"\]\.includes/);
  assert.match(source, /disabled=\{cancelling \|\| committing\}/);
  for (const key of ["ownedTokens", "ownedOperation", "unsubscribe?.()", "adoptToken", "clearPasswords()"] ) assert.ok(source.includes(key));
  assert.doesNotMatch(source, /localStorage\.setItem|console\.log/);
});

test("layout preserves current settings canvas and bounded long text without modifying the modal", () => {
  const css = readFileSync(new URL("../renderer/backup-settings.css", import.meta.url), "utf8");
  assert.match(css, /\.backup-content\s*\{[^}]*overflow: auto/s);
  assert.match(css, /\.backup-action-bar\s*\{[^}]*flex-shrink: 0/);
  assert.match(css, /\.backup-filename\s*\{[^}]*text-overflow: ellipsis/);
  assert.match(source, /className="backup-filename" title=\{inspection.name\}/);
  assert.match(css, /height: 40px/);
  assert.match(css, /@container \(max-width: 560px\)/);
  assert.match(css, /background: var\(--bg-panel\)/);
  assert.doesNotMatch(css, /settings-modal|settings-dialog|width:\s*(?:400|450|500)px/);
});

test("all active backup translations exist in each locale, including checkpoint/reload progress", () => {
  const keys = new Set([...source.matchAll(/["'](backup\.[\w.]+)["']/g)].map(match => match[1]));
  for (const locale of ["en", "zh-CN", "zh-TW"]) {
    const messages = backupMessages(locale);
    for (const key of keys) assert.ok(messages[key], locale + ": " + key);
    for (const phase of ["scan", "export", "verify", "plan", "checkpoint", "stage", "commit", "reload", "rollback", "done"]) assert.ok(messages["backup.phase." + phase]);
  }
  assert.equal(backupMessages("zh-CN")["backup.restore"], "恢复备份");
  assert.equal(backupMessages("zh-CN")["backup.merge"], "合并导入");
});

test("extension responses validate identities and status before showing installation results", () => {
  const complete = { restored: 4, skipped: 2, deferred: 1, warnings: [], committed: true };
  const item = { id: "ext-1", name: "@scope/plugin", status: "failed", retryable: true };
  assert.equal(validResult({ ...complete, extensionTaskId: "task-1", extensions: [item] }), true);
  for (const extensions of [null, [null], [{ ...item, id: "" }], [{ ...item, name: 7 }], [{ ...item, status: "success" }], [{ ...item, retryable: "yes" }], [item, item]]) {
    assert.equal(validResult({ ...complete, extensions }), false);
  }
  for (const extensionTaskId of [null, "", 7, "x".repeat(129)]) assert.equal(validResult({ ...complete, extensionTaskId }), false);
});

test("single extension retry preserves base restore counts and other extension outcomes", () => {
  const previous = { restored: 8, skipped: 1, deferred: 2, warnings: ["base warning"], committed: true, rollbackId: "base-checkpoint", extensionTaskId: "task",
    extensions: [{ id: "a", name: "existing", status: "skipped" }, { id: "b", name: "missing", status: "failed", retryable: true }] };
  const updated = mergeExtensionResults(previous, { restored: 0, skipped: 0, deferred: 0, warnings: ["base warning"], runtimeVerified: true,
    extensions: [{ id: "b", name: "missing", status: "installed", retryable: false }] });
  assert.equal(updated.restored, 8);
  assert.equal(updated.skipped, 1);
  assert.equal(updated.deferred, 2);
  assert.equal(updated.rollbackId, "base-checkpoint");
  assert.equal(updated.extensionTaskId, "task");
  assert.deepEqual(updated.extensions.map(item => item.status), ["skipped", "installed"]);
  assert.deepEqual(updated.warnings, ["base warning"]);
  assert.equal(previous.extensions[1].status, "failed");
  const retry = source.slice(source.indexOf("const retryExtension ="), source.indexOf("const rollbackBackup ="));
  assert.match(retry, /backupRetryExtensions\(\{ taskId: previous.details.extensionTaskId, extensionIds: \[id\], operationId: operation.id \}\)/);
  assert.doesNotMatch(retry, /password:|source:|path:/);
  assert.match(source, /if \(kind !== "retryExtensions"\) setResult\(null\)/);
  assert.match(source, /aria-label=\{t\("backup.extensionRetryName"/);
});

test("component bundles for browser without Node filesystem", async () => {
  await build({ absWorkingDir: root, entryPoints: [root + "/components/BackupSettings.tsx"], alias: { "@": root }, bundle: true, platform: "browser", format: "esm", write: false, jsx: "automatic", logLevel: "silent" });
});

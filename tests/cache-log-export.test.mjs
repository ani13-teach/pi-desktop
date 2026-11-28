import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { transformSync } from "esbuild";
import { userMessages } from "../lib/i18n/messages/user-messages.ts";

const source = await readFile(new URL("../desktop/main.ts", import.meta.url), "utf8");
const start = source.indexOf("let cacheExportBusy = false;");
const end = source.indexOf("ipcMain.handle(DESKTOP_CHANNEL.backupStateStatus", start);
assert.ok(start > 0 && end > start);
const handlerSource = transformSync(source.slice(start, end), { loader: "ts", format: "esm" }).code;
function fixture() {
  let handler;
  const calls = [];
  const frame = { url: "pi-app://app/index.html" };
  const contents = { mainFrame: frame };
  const event = { sender: contents, senderFrame: frame };
  const state = { selected: { canceled: false, filePath: "C:/synthetic-only/cache.jsonl" }, fail: false, finish: null };
  vm.runInNewContext(handlerSource, {
    ipcMain: { handle(_channel, h) { handler = h; } }, DESKTOP_CHANNEL: { exportCacheLog: "cache" },
    mainWindow: { webContents: contents }, APP_ORIGIN: "pi-app://app", isSameOrigin: (url, origin) => new URL(url).origin === new URL(origin).origin && url.startsWith(origin + "/"),
    backupBusy: false, backupRecoveryBlocked: false, backupBooted: true,
    nativeMessage: key => userMessages("en")["message." + key],
    dialog: { async showSaveDialog(_window, options) { calls.push({ type: "dialog", options }); return state.selected; } },
    backend: { running: true, async request(method, params) { calls.push({ type: "request", method, params }); if (state.finish) await state.finish; if (state.fail) throw Error("disk full"); return { events: 9, bytes: 1234 }; } },
  });
  return { event, calls, state, call: e => handler(e ?? event) };
}

test("native save dialog owns the destination and returns the actual written file", async () => {
  const f = fixture(), result = await f.call();
  assert.equal(result.cancelled, false); assert.equal(result.events, 9); assert.equal(result.filePath, "C:/synthetic-only/cache.jsonl");
  assert.equal(f.calls[0].type, "dialog"); assert.match(f.calls[0].options.defaultPath, /^pi-cache-.*\.jsonl$/);
  assert.equal(f.calls[1].method, "cache.export"); assert.equal(f.calls[1].params.filePath, result.filePath);
});
test("cancelling never writes a file and foreign frames cannot export", async () => {
  const f = fixture(); f.state.selected = { canceled: true };
  assert.equal((await f.call()).cancelled, true); assert.equal(f.calls.length, 1);
  await assert.rejects(f.call({ sender: {}, senderFrame: {} }), /Only the main app window/);
  await assert.rejects(f.call({ ...f.event, senderFrame: { url: "https://untrusted.invalid" } }), /Only the main app window/);
});
test("export errors release the busy lock and simultaneous exports are rejected", async () => {
  const f = fixture(); f.state.fail = true;
  await assert.rejects(f.call(), /disk full/); f.state.fail = false;
  let release; f.state.finish = new Promise(resolve => { release = resolve; });
  const pending = f.call(); await Promise.resolve();
  await assert.rejects(f.call(), /日志导出暂不可用/); release();
  assert.equal((await pending).cancelled, false);
  assert.equal((await f.call()).cancelled, false);
});
test("renderer generic IPC cannot choose an export path", () => {
  assert.match(source, /if \(String\(method\)\.startsWith\("cache\."\)\) throw new Error/);
});

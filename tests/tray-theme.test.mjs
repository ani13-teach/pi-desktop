import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { build, transform } from "esbuild";
import { isThemePreference, THEME_OPTIONS } from "../lib/theme.ts";

async function preload(path, extra = {}) {
  const result = await build({ entryPoints: [path], bundle: true, write: false,
    platform: "node", format: "cjs", external: ["electron"] });
  const events = {}, ipc = {}, actions = {}, sent = [];
  const root = { lang: "en", dataset: {}, classList: { toggle(name, value) { root[name] = value; } } };
  const observers = {}, elements = {};
  const context = {
    require: () => ({ contextBridge: { exposeInMainWorld() {} }, ipcRenderer: {
      on(name, callback) { ipc[name] = callback; }, send(...args) { sent.push(args); },
    } }),
    process: { argv: ["electron", "--pi-tray-theme=light"], env: {} },
    window: { addEventListener(name, callback) { events[name] = callback; } },
    document: { documentElement: root, getElementById(id) {
      return elements[id] ??= { textContent: "", addEventListener(name, callback) { actions[id + ":" + name] = callback; } };
    } },
    navigator: { languages: ["en-US"] },
    localStorage: { getItem: key => key === "pi-theme" ? "auto" : null },
    MutationObserver: class { constructor(callback) { this.callback = callback; } observe(target, options) {
      assert.equal(target, root);
      assert.equal(options.attributeFilter.length, 1);
      observers[options.attributeFilter[0]] = this.callback;
    } },
    ...extra,
  };
  vm.runInNewContext(result.outputFiles[0].text, context);
  return { events, ipc, actions, sent, root, context, elements, changed: (attribute = "data-theme") => observers[attribute]() };
}

test("preload publishes saved language and follows document language changes", async () => {
  const f = await preload("desktop/preload.ts", { localStorage: { getItem: key => key === "pi-locale" ? "zh-TW" : "auto" } });
  f.events.DOMContentLoaded();
  assert.deepEqual(f.sent.at(-1), ["pi-desktop:locale", "zh-TW"]);
  for (const locale of ["en", "zh-CN", "zh-TW"]) {
    f.root.lang = locale; f.changed("lang");
    assert.deepEqual(f.sent.at(-1), ["pi-desktop:locale", locale]);
  }
});

test("tray language changes without altering action channels", async () => {
  const f = await preload("desktop/tray-preload.ts", { process: { argv: ["electron", "--pi-tray-theme=light", "--pi-locale=zh-TW"], env: {} } });
  f.context.document.documentElement = null;
  f.ipc["pi-desktop:locale"]({}, "zh-CN");
  f.context.document.documentElement = f.root;
  f.events.DOMContentLoaded();
  assert.equal(f.root.lang, "zh-CN");
  assert.equal(f.elements["open-main"].textContent, "打开 Pi Desktop");
  f.ipc["pi-desktop:locale"]({}, "en");
  assert.equal(f.elements["quit-app"].textContent, "Quit");
  f.ipc["pi-desktop:locale"]({}, "zh-TW");
  assert.equal(f.elements["tray-status"].textContent, "Pi Desktop 正在背景執行");
  f.ipc["pi-desktop:locale"]({}, "unsupported");
  assert.equal(f.root.lang, "zh-TW");
});

test("main preload publishes saved preference on startup and each theme change", async () => {
  let preference = "rose";
  const f = await preload("desktop/preload.ts", { localStorage: { getItem: key => key === "pi-theme" ? preference : "en" } });
  f.events.DOMContentLoaded();
  assert.deepEqual(f.sent.pop(), ["pi-desktop:locale", "en"]);
  assert.deepEqual(f.sent.pop(), ["pi-desktop:tray-theme", "rose"]);
  for (const option of THEME_OPTIONS) {
    preference = option.id;
    f.changed();
    assert.deepEqual(f.sent.pop(), ["pi-desktop:tray-theme", preference]);
  }
  preference = "invalid";
  f.changed();
  assert.deepEqual(f.sent.pop(), ["pi-desktop:tray-theme", "auto"]);
  f.context.localStorage.getItem = () => { throw Error("Blocked"); };
  f.changed();
  assert.deepEqual(f.sent.pop(), ["pi-desktop:tray-theme", "auto"]);
});

test("tray preload restores the first palette, accepts only known palettes and keeps both actions", async () => {
  const f = await preload("desktop/tray-preload.ts");
  f.events.DOMContentLoaded();
  assert.equal(f.root.dataset.theme, "light");
  for (const theme of ["dark", "mist", "rose", "pine", "light"]) {
    f.ipc["pi-desktop:tray-theme"]({}, theme);
    assert.equal(f.root.dataset.theme, theme);
    assert.equal(f.root.dark, theme === "dark" || theme === "pine");
  }
  for (const invalid of ["auto", "invalid", {}, null]) {
    f.ipc["pi-desktop:tray-theme"]({}, invalid);
    assert.equal(f.root.dataset.theme, "light");
  }
  f.actions["open-main:click"]();
  f.actions["quit-app:click"]();
  assert.deepEqual(f.sent, [["pi-desktop:tray-action", "open"], ["pi-desktop:tray-action", "quit"]]);
});

test("tray preload retains updates received before the document is ready", async () => {
  const f = await preload("desktop/tray-preload.ts");
  f.context.document.documentElement = null;
  f.ipc["pi-desktop:tray-theme"]({}, "pine");
  f.context.document.documentElement = f.root;
  f.events.DOMContentLoaded();
  assert.equal(f.root.dataset.theme, "pine");
});

test("main accepts only its top-level renderer and retains preferences through sleep and system changes", async () => {
  const source = await readFile("desktop/main.ts", "utf8");
  const section = source.slice(source.indexOf('const trayThemeChannel ='), source.indexOf('type TraySnapshot ='));
  const { code } = await transform(section + "\nglobalThis.fixture = { resolvedTrayTheme };", { loader: "ts" });
  const events = {}, nativeEvents = {}, sent = [];
  const frame = {};
  const contents = { mainFrame: frame, getURL: () => "pi-app://app/index.html" };
  const context = { isThemePreference, quitting: false, mainWindow: { webContents: contents },
    trayWindow: { isDestroyed: () => false, webContents: { send: (...args) => sent.push(args) } },
    APP_ORIGIN: "pi-app://app", isSameOrigin: (url, origin) => url.startsWith(origin + "/"),
    ipcMain: { on: (name, callback) => { events[name] = callback; } },
    nativeTheme: { shouldUseDarkColors: false, on: (name, callback) => { nativeEvents[name] = callback; } },
  };
  vm.runInNewContext(code, context);
  const event = { sender: contents, senderFrame: frame };
  const change = preference => events["pi-desktop:tray-theme"](event, preference);
  change("rose");
  assert.equal(context.fixture.resolvedTrayTheme(), "rose");
  for (const bad of [{ sender: {}, senderFrame: frame }, { sender: contents, senderFrame: {} }]) {
    events["pi-desktop:tray-theme"](bad, "dark");
    assert.equal(context.fixture.resolvedTrayTheme(), "rose");
  }
  change("unknown");
  assert.equal(context.fixture.resolvedTrayTheme(), "rose");
  context.mainWindow = null;
  context.nativeTheme.shouldUseDarkColors = true;
  nativeEvents.updated();
  assert.equal(sent.at(-1)[1], "rose");
  context.mainWindow = { webContents: contents };
  change("auto");
  context.mainWindow = null;
  nativeEvents.updated();
  assert.equal(sent.at(-1)[1], "dark");
  context.nativeTheme.shouldUseDarkColors = false;
  nativeEvents.updated();
  assert.equal(sent.at(-1)[1], "light");
});

test("main and tray consume the same palette stylesheet without hard-coded tray colors", async () => {
  const [globals, tray, palettes] = await Promise.all(["app/globals.css", "public/tray.html", "public/theme.css"].map(path => readFile(path, "utf8")));
  assert.ok(globals.includes('@import "../public/theme.css"'));
  assert.ok(tray.includes('href="theme.css"'));
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(tray), false);
  for (const { id } of THEME_OPTIONS.filter(option => option.id !== "auto")) {
    assert.ok(palettes.includes('[data-theme="' + id + '"]'));
  }
});

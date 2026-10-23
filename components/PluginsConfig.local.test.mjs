import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { transform } from "esbuild";

const source = await readFile(new URL("./PluginsConfig.tsx", import.meta.url), "utf8");
const helper = source.slice(source.indexOf("function normalizedPath"), source.indexOf("function LocalStatusLine"));
const { code } = await transform(helper, { loader: "ts", format: "esm" });
const { isLocalPluginPath, isNpmPluginPath, localEntryRuntime } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

test("dedup uses path boundaries, Windows casing and separators without hiding unrelated npm/git", () => {
 const plugins = [{path:"C:/Users/Agent/plugins/widget"}, {path:"/opt/plugins/example"}];
 for (const value of [String.raw`C:\Users\Agent\plugins\widget`, "c:/users/agent/plugins/widget/entry.ts", "/opt/plugins/example", "/opt/plugins/example/entry.ts"]) assert.equal(isLocalPluginPath(value, plugins), true, value);
 for (const value of [undefined, "npm:widget", "git:https://host/widget", "C:/Users/Agent/plugins/widget-extra/entry.ts", "/opt/plugins/Example", "/opt/plugins/example-other"]) assert.equal(isLocalPluginPath(value, plugins), false, value);
});

test("npm grouping uses managed directory boundaries, never source prefixes or scope", () => {
 const roots = ["C:/Users/Agent/npm", "C:/project/.pi/npm", "/home/agent/npm"];
 for (const value of [String.raw`C:\Users\Agent\npm\node_modules\widget`, "c:/users/AGENT/npm/node_modules/@scope/widget", "C:/project/.pi/npm/node_modules/widget", "/home/agent/npm/node_modules/widget"]) assert.equal(isNpmPluginPath(value, roots), true, value);
 for (const value of [undefined, "", "npm:widget", "git:https://host/widget", "C:/Users/Agent/local/widget", "C:/Users/Agent/local/npm/widget", "C:/Users/Agent/npm-other/widget", "C:/project/.pi/local-plugins/widget", "/home/agent/Npm/widget", "/other/npm/node_modules/widget"]) assert.equal(isNpmPluginPath(value, roots), false, value);
 assert.equal(isNpmPluginPath("C:/Users/Agent/npm/node_modules/widget", []), false);
});

test("runtime matches actual entry files and never infers loaded from configuration", () => {
 const path = "C:/plugins/widget/entry.ts";
 assert.equal(localEntryRuntime(path, null).status, "runtimeUnknown");
 assert.equal(localEntryRuntime(path, { loaded: [], errors: [] }).status, "notLoaded");
 assert.equal(localEntryRuntime(path, { loaded: [{path:"C:/alias.ts",resolvedPath:"c:/PLUGINS/widget/entry.ts"}], errors:[] }).status, "loaded");
 assert.equal(localEntryRuntime(path, { loaded: [{path:"C:/plugins/widget/other.ts"}], errors:[] }).status, "notLoaded");
 assert.deepEqual(localEntryRuntime(path, { loaded: [], errors:[{path,error:"loader failed"}] }), {status:"loadFailed",error:"loader failed"});
});

test("every local catalog label is translated", async () => {
 for (const locale of ["en", "zh-CN", "zh-TW"]) {
  const text = await readFile(new URL("../lib/i18n/messages/" + locale + ".ts", import.meta.url), "utf8");
  for (const key of ["user", "npm", "project", "enabled", "disabled", "pendingReload", "failed", "settings", "details", "entryCount", "package", "version", "location", "entryPath", "packageToggle", "entryToggle"]) assert.ok(text.includes('"plugins.local.' + key + '":'), locale + ":" + key);
 }
});

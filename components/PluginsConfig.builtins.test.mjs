import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

test("ordinary plugin labels exist in every locale", async () => {
  for (const locale of ["en", "zh-CN", "zh-TW"]) {
    const messages = await readFile(new URL("../lib/i18n/messages/" + locale + ".ts", import.meta.url), "utf8");
    for (const key of ["plugins.excludedProviders",
      ...["responses-instructions", "codemode-preference", "model-thinking-memory"].flatMap(id => ["plugins.entry." + id, "plugins.entry." + id + ".description"])]) {
      assert.ok(messages.includes(JSON.stringify(key) + ":"), locale + ": " + key);
    }
  }
});

test("PluginsConfig bundles for browser using ordinary plugin endpoints", async () => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("./PluginsConfig.tsx", import.meta.url))],
    bundle: true, platform: "browser", format: "esm", write: false,
    jsx: "automatic", alias: { "@": fileURLToPath(new URL("..", import.meta.url)) },
  });
  const bundle = result.outputFiles[0].text;
  assert.ok(bundle.includes("/api/plugins/options"));
  assert.ok(bundle.includes("/api/plugins/local"));
  assert.ok(!bundle.includes("/api/plugins/builtins"));
  assert.ok(!bundle.includes("readDesktopBuiltinSettings"));
  assert.ok(!bundle.includes("DefaultPackageManager"));
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { build, transform } from "esbuild";
import { fileURLToPath } from "node:url";

const source = await readFile(new URL("./PluginsConfig.tsx", import.meta.url), "utf8");
const helper = source.slice(source.indexOf("export function isDesktopBuiltinCopy"), source.indexOf("function builtinKey"));
const { code } = await transform(helper, { loader: "ts", format: "esm" });
const { isDesktopBuiltinCopy } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

test("legacy builtin copies are hidden by exact basename, including Windows and index entries", () => {
  for (const id of ["responses-instructions", "codemode-preference", "model-thinking-memory"]) {
    for (const path of [`/agent/extensions/${id}.ts`, `C:\\agent\\extensions\\${id}.js`,
      `/agent/extensions/${id}/index.ts`, `C:\\agent\\extensions\\${id}\\index.js`, `builtin:${id}`]) {
      assert.equal(isDesktopBuiltinCopy(path), true, path);
    }
    for (const path of [`/agent/extensions/custom-${id}.ts`, `/agent/extensions/${id}/other.ts`,
      `/agent/extensions/${id}.tsx`, `/agent/extensions/${id}-extra/index.ts`]) {
      assert.equal(isDesktopBuiltinCopy(path), false, path);
    }
  }
});

test("builtin detail reuses catalog controls and has no package mutation actions", () => {
  const detail = source.slice(source.indexOf("function BuiltinExtensionDetail"), source.indexOf("function resourceSummary"));
  assert.match(detail, /ConfigDetailStack className="catalog-detail-stack"/);
  assert.match(detail, /ConfigSwitch checked=\{builtin.enabled\}/);
  assert.match(detail, /htmlFor="builtin-excluded-providers"/);
  assert.match(detail, /textarea id="builtin-excluded-providers"/);
  assert.match(detail, /width: "100%"/);
  assert.doesNotMatch(detail, /onAction|updatePackage|removePackage|i18n\.remove|i18n\.update/);
  assert.match(source, /builtinReloadPending && sessionId/);
  assert.match(source, /if \(!await reloadSession\(\)\) return/);
  assert.match(source, /setBuiltins\(next.builtins\)/);
  assert.match(source, /fetch\("\/api\/plugins\/builtins"/);
});

test("all builtin UI labels exist in every bundled locale", async () => {
  for (const locale of ["en", "zh-CN", "zh-TW"]) {
    const messages = await readFile(new URL(`../lib/i18n/messages/${locale}.ts`, import.meta.url), "utf8");
    for (const key of ["plugins.builtins", "plugins.excludedProviders",
      ...["responses-instructions", "codemode-preference", "model-thinking-memory"].flatMap((id) => [`plugins.builtin.${id}`, `plugins.builtin.${id}.description`])]) {
      assert.ok(messages.includes(JSON.stringify(key) + ":"), `${locale}: ${key}`);
    }
  }
});

test("PluginsConfig bundles for browser without server settings/SDK implementation", async () => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("./PluginsConfig.tsx", import.meta.url))],
    bundle: true, platform: "browser", format: "esm", write: false,
    jsx: "automatic", alias: { "@": fileURLToPath(new URL("..", import.meta.url)) },
  });
  const bundle = result.outputFiles[0].text;
  assert.ok(bundle.includes("/api/plugins/builtins"));
  assert.ok(!bundle.includes("readDesktopBuiltinSettings"));
  assert.ok(!bundle.includes("DefaultPackageManager"));
});

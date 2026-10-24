import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import test from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const source = await readFile(new URL("./PluginsConfig.tsx", import.meta.url), "utf8");

test("plugins use only the ordinary package APIs and retain runtime and reload feedback", async () => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("./PluginsConfig.tsx", import.meta.url))],
    bundle: true, platform: "browser", format: "esm", write: false,
    jsx: "automatic", alias: { "@": fileURLToPath(new URL("..", import.meta.url)) },
  });
  const bundle = result.outputFiles[0].text;
  assert.match(bundle, /\/api\/plugins\?cwd=/);
  assert.match(bundle, /\/api\/plugins\/check/);
  assert.doesNotMatch(bundle, /\/api\/plugins\/(?:local|options|builtins)/);
  assert.doesNotMatch(source, /localData|localentry:|isLocalPluginPath|isNpmPluginPath|excludedProviders/);
  assert.match(source, /const packages = useMemo\(\(\) => data\?\.packages \?\? \[\]/);
  assert.match(source, /const standaloneExtensions = useMemo\(\(\) => data\?\.standaloneExtensions \?\? \[\]/);
  assert.match(source, /runtime\.errors\.map/);
  assert.match(source, /type: "get_state"/);
  assert.match(source, /type: "reload"/);
  assert.match(source, /onOpenSettings\?: \(page: string\) => void/);
  assert.doesNotMatch(bundle, /DefaultPackageManager|readDesktopBuiltinSettings/);
});

test("dedicated catalog and options endpoints are absent", async () => {
  for (const path of ["../app/api/plugins/local/route.ts", "../app/api/plugins/options/route.ts"]) {
    await assert.rejects(access(new URL(path, import.meta.url)), { code: "ENOENT" });
  }
});

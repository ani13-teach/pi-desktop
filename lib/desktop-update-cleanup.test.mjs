import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const readSource = (path) => readFile(new URL(path, root), "utf8");
const obsoleteUpdateReferences = /NewSessionUpdateLink|AppUpdateResponse|appUpdate\.releaseNotes|PI_(?:WEB|DESKTOP)_SKIP_VERSION_CHECK|(?:@\/lib\/|\/api\/)app-update/i;

async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(new URL(directory, root), { withFileTypes: true })) {
    const path = `${directory}${entry.name}`;
    if (entry.isDirectory()) files.push(...await sourceFiles(`${path}/`));
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && path !== "services/routes.gen.ts") files.push(path);
  }
  return files;
}

test("new-session footer has local version labels without the upstream update request or link", async () => {
  const source = await readSource("components/ChatWindow.tsx");
  assert.doesNotMatch(source, obsoleteUpdateReferences);
  assert.doesNotMatch(source, /agegr\/pi-web|@agegr(?:%2F|\/)pi-web/i);
  const footer = source.slice(source.indexOf('<div className="relative shrink-0">'));
  assert.match(footer, /\{isEmptyNew && \(/);
  assert.match(footer, /pi-desktop <span[^>]*>v\{process\.env\.NEXT_PUBLIC_APP_VERSION/);
  assert.match(footer, /pi <span[^>]*>v\{process\.env\.NEXT_PUBLIC_PI_VERSION/);
  assert.match(footer, /\{chatInputElement\}/);
  assert.match(footer, /<ExtensionStatusBar/);
});

test("obsolete update endpoint, release helper and their old tests are removed", async () => {
  for (const path of ["app/api/app-update/route.ts", "lib/app-update.ts", "lib/app-update.test.mjs"]) {
    await assert.rejects(access(new URL(path, root)), { code: "ENOENT" }, path);
  }
});

test("runtime sources and launch fixtures have no orphan update types, translations or skip flags", async () => {
  const paths = (await Promise.all(
    ["app/", "components/", "hooks/", "lib/", "desktop/", "renderer/", "services/"].map(sourceFiles),
  )).flat();
  paths.push("tests/subagent-runtime-ipc.mjs");

  for (const path of paths) {
    assert.doesNotMatch(await readSource(path), obsoleteUpdateReferences, path);
  }
});

test("shared update translations remain available to skill and plugin settings", async () => {
  for (const locale of ["en", "zh-CN", "zh-TW"]) {
    const source = await readSource(`lib/i18n/messages/${locale}.ts`);
    assert.match(source, /"i18n\.updateAvailable":\s*"[^"\n]+"/, locale);
    assert.doesNotMatch(source, /"appUpdate\.releaseNotes"/, locale);
  }
  for (const path of ["components/SkillsConfig.tsx", "components/PluginsConfig.tsx"]) {
    assert.match(await readSource(path), /t\("i18n\.updateAvailable"\)/, path);
  }
});

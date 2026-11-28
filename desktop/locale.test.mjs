import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
const { isLocale, readDesktopLocale, writeDesktopLocale } = await createJiti(import.meta.url).import("./locale.ts");

test("native language preferences persist and fall back to the system language", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "pi-locale-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, "preferences", "locale.json");
  assert.equal(await readDesktopLocale(file, ["zh-Hant"]), "zh-TW");
  for (const locale of ["en", "zh-CN", "zh-TW"]) {
    assert.equal(isLocale(locale), true);
    await writeDesktopLocale(file, locale);
    assert.equal(await readDesktopLocale(file, ["fr-FR"]), locale);
    assert.deepEqual(await fs.readdir(path.dirname(file)), ["locale.json"]);
  }
  await fs.writeFile(file, '"invalid"');
  assert.equal(await readDesktopLocale(file, ["zh-CN"]), "zh-CN");
  await fs.writeFile(file, "not-json");
  assert.equal(await readDesktopLocale(file, ["en-US"]), "en");
  for (const value of ["invalid", {}, null, 1]) assert.equal(isLocale(value), false);
});

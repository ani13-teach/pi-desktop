import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
const { readSubagentSettings, writeSubagentMaxConcurrent, getSubagentSettingsPath } = await createJiti(import.meta.url).import("./subagent-settings.ts");

test("subagent settings expose concurrency only; obsolete enable state is inert", async t => {
  const root = await mkdtemp(join(tmpdir(), "pi-subagent-settings-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = getSubagentSettingsPath(root);
  assert.deepEqual(readSubagentSettings(path), { maxConcurrent: 10 });
  await mkdir(join(root, "agents"));
  await writeFile(path, JSON.stringify({ builtInEnabled: false, custom: 3 }));
  assert.deepEqual(readSubagentSettings(path), { maxConcurrent: 10 });
  assert.deepEqual(writeSubagentMaxConcurrent(6, path), { maxConcurrent: 6 });
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), { builtInEnabled: false, custom: 3, version: 1, maxConcurrent: 6 });
  for (const invalid of [0, 33, 1.5, NaN]) assert.throws(() => writeSubagentMaxConcurrent(invalid, path));
});
test("damaged settings are not overwritten", async t => {
  const root = await mkdtemp(join(tmpdir(), "pi-subagent-settings-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "settings.json");
  await writeFile(path, "{");
  assert.throws(() => readSubagentSettings(path));
  assert.throws(() => writeSubagentMaxConcurrent(6, path));
  assert.equal(await readFile(path, "utf8"), "{");
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { generatedRedirectOutput } from "./generated-output.ts";

const diagnostic = "INFO: Could not find files for the given pattern(s).\r\n";
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "generated-output-"));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const nul = path.join(base, "NUL");
  await fs.writeFile(nul, diagnostic);
  return {base, nul};
}
test("generated diagnostic recognition requires both NUL leaves, safe parents and non-asset paths", async t => {
  const {base, nul} = await fixture(t);
  assert.ok(await generatedRedirectOutput(nul, "extensions/tool/NUL"));
  assert.equal(await generatedRedirectOutput(nul, "extensions/tool/output"), null);
  const ordinary = path.join(base, "output"); await fs.writeFile(ordinary, diagnostic);
  assert.equal(await generatedRedirectOutput(ordinary, "extensions/tool/NUL"), null);
  for (const parent of ["assets", "references", "fixtures", "examples", "ASSETS"])
    assert.equal(await generatedRedirectOutput(nul, `extensions/tool/${parent}/NUL`), null);
  for (const relative of ["extensions/CON/NUL", "extensions/../NUL", "/absolute/NUL", "extensions/bad./NUL"])
    await assert.rejects(generatedRedirectOutput(nul, relative), /Invalid relative backup path/);
});
for (const content of ["", "meaningful data", diagnostic + "data", "信息:\n用提供的模式无法找到文件。", " ".repeat(8193)])
  test(`unknown or non-single-line NUL is not excluded: ${JSON.stringify(content.slice(0, 30))}`, async t => {
    const {nul} = await fixture(t); await fs.writeFile(nul, content);
    assert.equal(await generatedRedirectOutput(nul, "extensions/tool/NUL"), null);
    assert.equal(await fs.readFile(nul, "utf8"), content);
  });
test("directory and linked NUL are not classified as generated files", async t => {
  const {base, nul} = await fixture(t);
  await fs.rm(nul); await fs.mkdir(nul);
  assert.equal(await generatedRedirectOutput(nul, "extensions/tool/NUL"), null);
  await fs.rmdir(nul); await fs.writeFile(nul, diagnostic);
  const lstat = fs.lstat;
  fs.lstat = async (file, ...args) => {
    const state = await lstat(file, ...args);
    return file === nul ? Object.assign(Object.create(state), {isSymbolicLink: () => true}) : state;
  };
  t.after(() => { fs.lstat = lstat; });
  assert.equal(await generatedRedirectOutput(nul, "extensions/tool/NUL"), null);
  assert.equal(await fs.readFile(nul, "utf8"), diagnostic);
});

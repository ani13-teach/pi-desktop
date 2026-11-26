import assert from "node:assert/strict";
import test from "node:test";
import { createDeferredModule } from "./deferred-module.ts";

test("concurrent consumers share an import and later consumers reuse its value", async () => {
  let resolve, calls = 0;
  const module = createDeferredModule(() => { calls++; return new Promise(done => { resolve = done; }); });
  assert.equal(module.peek(), undefined);
  const first = module.load();
  assert.equal(module.load(), first);
  assert.equal(calls, 1);
  const value = { component: "ready" };
  resolve(value);
  assert.equal(await first, value);
  assert.equal(module.peek(), value);
  assert.equal(await module.load(), value);
  assert.equal(calls, 1);
});

test("a failed import can be attempted again without caching the rejection", async () => {
  let calls = 0;
  const module = createDeferredModule(async () => {
    if (++calls === 1) throw new Error("unavailable");
    return "ready";
  });
  await assert.rejects(module.load(), /unavailable/);
  assert.equal(module.peek(), undefined);
  assert.equal(await module.load(), "ready");
  assert.equal(calls, 2);
});

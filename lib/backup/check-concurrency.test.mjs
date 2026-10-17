import assert from "node:assert/strict";
import test from "node:test";
import { mapChecks, checkConcurrency, DEFAULT_CHECK_CONCURRENCY } from "./check-concurrency.ts";

const turn = () => new Promise(resolve => setImmediate(resolve));

test("checks default to ten reads and reject unbounded concurrency", () => {
  assert.equal(DEFAULT_CHECK_CONCURRENCY, 10);
  assert.equal(checkConcurrency(), 10);
  for (const value of [0, -1, 1.5, 33, Infinity, NaN]) assert.throws(() => checkConcurrency(value), /1\.\.32/);
});

for (const limit of [1, 10, 16]) test(`checks run at most ${limit} reads and retain input order`, async () => {
  let active = 0, peak = 0;
  const input = Array.from({ length: 48 }, (_, i) => i);
  const result = await mapChecks(input, limit, async i => {
    active++;
    peak = Math.max(peak, active);
    try {
      for (let n = 0; n <= (48 - i) % 4; n++) await turn();
      return i * 2;
    } finally { active--; }
  });
  assert.deepEqual(result, input.map(i => i * 2));
  assert.equal(peak, limit);
  assert.equal(active, 0);
});

test("failed checks stop scheduling and drain in-flight work before returning", async () => {
  const failure = new Error("read failed");
  let active = 0, started = 0;
  await assert.rejects(mapChecks(Array.from({ length: 50 }, (_, i) => i), 10, async i => {
    started++; active++;
    try {
      if (i === 0) throw failure;
      await turn(); await turn();
    } finally { active--; }
  }), error => error === failure);
  assert.equal(active, 0);
  assert.equal(started, 10);
});

test("cancelled checks stop scheduling and drain in-flight work", async () => {
  const controller = new AbortController();
  let active = 0, started = 0;
  await assert.rejects(mapChecks(Array.from({ length: 50 }, (_, i) => i), 10, async i => {
    started++; active++;
    try {
      await turn();
      if (i === 0) controller.abort(new Error("cancel checks"));
      await turn();
    } finally { active--; }
  }, controller.signal), /cancel checks/);
  assert.equal(active, 0);
  assert.equal(started, 10);
  await assert.rejects(mapChecks([1], 10, async () => { throw new Error("must not run"); }, controller.signal), /cancel checks/);
});

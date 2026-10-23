import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { IncrementalTokenRate } = await jiti.import("./incremental-token-rate.ts");

test("excludes tokens already present when observation begins", () => {
  const rate = new IncrementalTokenRate(700, 0);
  assert.equal(rate.sample(762, 2100).toFixed(1), "29.5");
});

test("uses the same observation interval for token growth and elapsed time", () => {
  const rate = new IncrementalTokenRate(100, 1000);
  assert.equal(rate.sample(130, 2000), 30);
  assert.equal(rate.sample(160, 3000), 30);
  assert.equal(rate.sample(190, 4000), 30);
});

test("waits for both new tokens and a sufficient observation interval", () => {
  const rate = new IncrementalTokenRate(700, 1000);
  assert.equal(rate.sample(700, 2000), null);
  assert.equal(rate.sample(700, 4000), null);
  const fresh = new IncrementalTokenRate(0, 1000);
  assert.equal(fresh.sample(10, 1000), null);
  assert.equal(fresh.sample(15, 1500), null);
  assert.equal(fresh.sample(30, 2000), 30);
});

test("includes idle time instead of reporting continued generation during a pause", () => {
  const rate = new IncrementalTokenRate(700, 1000);
  assert.equal(rate.sample(760, 3000), 30);
  assert.equal(rate.sample(760, 5000), 15);
});

test("resets when tokens roll back even if they remain above the original baseline", () => {
  const rate = new IncrementalTokenRate(700, 0);
  assert.equal(rate.sample(800, 2000), 50);
  assert.equal(rate.sample(750, 3000), null);
  assert.equal(rate.sample(780, 4000), 30);
});

test("a newly observed stream does not reuse the previous baseline", () => {
  const first = new IncrementalTokenRate(0, 0);
  assert.equal(first.sample(700, 10000), 70);
  const resumed = new IncrementalTokenRate(700, 10000);
  assert.equal(resumed.sample(700, 11000), null);
  assert.equal(resumed.sample(760, 12000), 30);
});

test("keeps fractional token estimates without rounding the delta", () => {
  const rate = new IncrementalTokenRate(700.25, 0);
  assert.equal(rate.sample(700.5, 1000), 0.25);
});

test("resets after a clock rollback", () => {
  const rate = new IncrementalTokenRate(700, 1000);
  assert.equal(rate.sample(720, 900), null);
  assert.equal(rate.sample(750, 1900), 30);
});

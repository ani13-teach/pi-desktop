import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const { IncrementalTokenRate, observedTokenRate } = await createJiti(import.meta.url).import("./incremental-token-rate.ts");

test("waits 800 ms from the first observed token", () => {
  const rate = new IncrementalTokenRate(1, 5000);
  assert.equal(rate.sample(8, 5700), null);
  assert.equal(rate.sample(9, 5800), 10);
});

test("excludes tokens already present at the initial observation", () => {
  const rate = new IncrementalTokenRate(700, 0);
  assert.equal(rate.sample(730, 1000), 30);
});

test("300 ms refreshes do not turn 1.2 seconds of output into one second", () => {
  const rate = new IncrementalTokenRate(0, 0);
  for (let tick = 1; tick <= 10000; tick++) {
    const actual = rate.sample(tick * 9, tick * 300);
    if (tick < 3) assert.equal(actual, null);
    else assert.ok(Math.abs(actual - 30) < 1e-8, `tick ${tick}: ${actual}`);
  }
  assert.ok(rate.points.length <= 11);
});

test("interpolates only the fraction of a chunk interval inside the window", () => {
  const rate = new IncrementalTokenRate(0, 0);
  rate.observe(100, 1000);
  rate.observe(200, 2000);
  rate.observe(300, 3000);
  assert.equal(rate.rate(3000), 100);
  assert.equal(rate.rate(3500), 80);
});

test("uses exact irregular observation times", () => {
  const rate = new IncrementalTokenRate(0, 0);
  for (const time of [111, 950, 1370, 2011, 2987, 3103, 4501]) {
    rate.observe(time * 0.04, time);
    if (time >= 800) assert.ok(Math.abs(rate.rate(time) - 40) < 1e-8);
  }
});

test("display refreshes never create or move token observations", () => {
  const rate = new IncrementalTokenRate(0, 0);
  rate.observe(40, 1000);
  const before = rate.points;
  assert.equal(rate.rate(1100), 400 / 11);
  assert.equal(rate.rate(1500), 80 / 3);
  assert.deepEqual(rate.points, before);
});

test("reports zero after 1.5 seconds without output and stays zero", () => {
  const rate = new IncrementalTokenRate(0, 0);
  rate.observe(40, 1000);
  assert.equal(rate.rate(2499) > 0, true);
  assert.equal(rate.rate(2500), 0);
  assert.equal(rate.rate(100000), 0);
});

test("new output after a long pause uses recent history rather than the lifetime average", () => {
  const rate = new IncrementalTokenRate(0, 0);
  rate.observe(100, 1000);
  rate.observe(100, 10000);
  rate.observe(110, 10300);
  assert.equal(rate.rate(10300), 4);
  for (let time = 10600; time <= 13600; time += 300) rate.observe(110 + (time - 10300) / 30, time);
  assert.ok(Math.abs(rate.rate(13600) - 100 / 3) < 1e-8);
});

test("resets when the count rolls back or time goes backwards", () => {
  for (const [tokens, time] of [[10, 2000], [60, 900]]) {
    const rate = new IncrementalTokenRate(0, 0);
    rate.observe(50, 1000);
    assert.equal(rate.sample(tokens, time), null);
    assert.equal(rate.sample(tokens + 20, time + 1000), 20);
  }
});

test("combines observations at the same instant without dividing by zero", () => {
  const rate = new IncrementalTokenRate(0, 0);
  rate.observe(10, 1000);
  rate.observe(15, 1000);
  assert.equal(rate.rate(1000), 15);
  assert.equal(rate.points.length, 2);
});

test("keeps fractional estimates and does not round increments", () => {
  const rate = new IncrementalTokenRate(700.25, 0);
  assert.equal(rate.sample(700.5, 1000), 0.25);
});

test("a reconnected observation history has no initial burst", () => {
  const rate = new IncrementalTokenRate(700, 10000);
  rate.observe(730, 11000);
  const history = rate.points;
  assert.equal(observedTokenRate(history, 10000, 11000, 11000), 30);
  assert.equal(observedTokenRate(history, 10000, 11000, 12500), 0);
});

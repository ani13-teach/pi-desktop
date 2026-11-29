import assert from "node:assert/strict";
import test from "node:test";
import { BackendTaskBarrier, runtimeResourcesBusy } from "./backend-lifecycle.ts";

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

test("closing admission does not discard work still releasing resources", async () => {
  const barrier = new BackendTaskBarrier();
  const pending = deferred();
  const work = barrier.track(() => pending.promise);
  assert.equal(barrier.busy, true);
  barrier.seal();
  assert.throws(() => barrier.assertOpen(), /shutting down/);
  let settled = false;
  const closing = barrier.waitUntilSettled().then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  pending.resolve();
  await work;
  await closing;
  assert.equal(barrier.busy, false);
});

test("failed tasks release tracking without leaving an unhandled rejection", async () => {
  const barrier = new BackendTaskBarrier();
  await assert.rejects(barrier.track(async () => { throw new Error("fixture failure"); }), /fixture failure/);
  await barrier.waitUntilSettled();
  assert.equal(barrier.busy, false);
});

test("runtime status includes sessions, background tasks, tools, terminals and starting sessions", () => {
  const session = { isRunning: () => false, isBackgroundActive: () => false, getMcpSessionView: () => ({ busy: false }) };
  assert.equal(runtimeResourcesBusy([session], 0, 0), false);
  assert.equal(runtimeResourcesBusy([session], 1, 0), true);
  assert.equal(runtimeResourcesBusy([session], 0, 1), true);
  for (const override of [
    { isRunning: () => true }, { isBackgroundActive: () => true }, { getMcpSessionView: () => ({ busy: true }) },
  ]) assert.equal(runtimeResourcesBusy([{ ...session, ...override }], 0, 0), true);
});

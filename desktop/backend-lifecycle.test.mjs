import assert from "node:assert/strict";
import test from "node:test";
import { BackendTaskBarrier, isPassiveEventRead, runtimeResourcesBusy } from "./backend-lifecycle.ts";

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

test("passive event reads permit idle windows but remain in full shutdown draining", async () => {
  const barrier = new BackendTaskBarrier();
  const pending = deferred();
  const read = barrier.track(() => pending.promise, "passive");
  assert.equal(barrier.busy, false);
  const mutation = deferred();
  const work = barrier.track(() => mutation.promise);
  assert.equal(barrier.busy, true);
  mutation.resolve(); await work;
  assert.equal(barrier.busy, false);
  barrier.seal();
  let settled = false;
  const closing = barrier.waitUntilSettled().then(() => { settled = true; });
  await Promise.resolve(); assert.equal(settled, false);
  pending.resolve(); await read; await closing;
  assert.equal(settled, true);
});

test("only non-mutating event streams count as passive reads", () => {
  for (const url of ["/api/agent/a/events?nativeContext=1", "/api/terminal/a/events", "/api/files/C%3A%2Ffile.txt?type=watch"]) assert.equal(isPassiveEventRead({ eventStream: true, mutating: false, url }), true);
  for (const entry of [undefined, { mutating: false }, { eventStream: false, mutating: false, url: "/api/agent/a/events" }, { eventStream: true, mutating: true, url: "/api/agent/a/events" }, { eventStream: true, mutating: false }, ...["/api/auth/login/provider", "/api/skills/install", "/api/files/file.txt?type=text", "/api/unknown/events", "http://["].map(url => ({ eventStream: true, mutating: false, url }))]) assert.equal(isPassiveEventRead(entry), false);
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

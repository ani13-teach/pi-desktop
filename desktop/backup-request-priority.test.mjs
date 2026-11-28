import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const code = await build({ entryPoints: ["desktop/backup-controller.ts"], bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent" });
const { BackupController } = await import("data:text/javascript;base64," + Buffer.from(code.outputFiles[0].text).toString("base64"));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const settle = promise => promise.then(value => ({ value }), error => ({ error }));

function fixture(t) {
  const controller = new BackupController({ progress() {} });
  t.after(() => controller.release(1));
  return controller;
}

test("latest backup waits for cancelled work to finish cleanup", async t => {
  const controller = fixture(t), started = deferred(), cleanup = deferred();
  const events = [];
  const first = settle(controller.run(1, "first", async ({ signal }) => {
    started.resolve(signal);
    await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
    events.push("cancelled");
    await cleanup.promise;
    events.push("cleaned");
    signal.throwIfAborted();
  }, true));
  const signal = await started.promise;
  const latest = controller.run(1, "latest", async () => { events.push("latest"); return "ok"; }, true);
  assert.equal(signal.aborted, true);
  await Promise.resolve();
  assert.deepEqual(events, ["cancelled"]);
  cleanup.resolve();
  assert.match((await first).error.message, /BACKUP_SUPERSEDED/);
  assert.equal(await latest, "ok");
  assert.deepEqual(events, ["cancelled", "cleaned", "latest"]);
  assert.equal(controller.operations.size, 0);
});

test("rapid requests skip superseded queued work, including across windows", async t => {
  const controller = fixture(t), started = deferred(), cleanup = deferred();
  const first = settle(controller.run(1, "first", async ({ signal }) => {
    started.resolve(); await cleanup.promise; signal.throwIfAborted();
  }, true));
  await started.promise;
  let middleRan = false;
  const middle = settle(controller.run(2, "middle", async () => { middleRan = true; }, true));
  const latest = controller.run(1, "latest", async () => "latest", true);
  cleanup.resolve();
  assert.match((await first).error.message, /BACKUP_SUPERSEDED/);
  assert.match((await middle).error.message, /BACKUP_SUPERSEDED/);
  assert.equal(await latest, "latest");
  assert.equal(middleRan, false);
});

test("invalid or duplicate requests do not cancel a valid backup", async t => {
  const controller = fixture(t), started = deferred(), release = deferred();
  const active = controller.run(1, "active", async ({ signal }) => { started.resolve(signal); await release.promise; return signal.aborted; }, true);
  const signal = await started.promise;
  for (const id of ["", null, "x".repeat(129), "active"]) await assert.rejects(controller.run(1, id, async () => {}, true), /BACKUP_INVALID_OPERATION/);
  assert.equal(signal.aborted, false);
  release.resolve(); assert.equal(await active, false);
});

test("backup replacement never interrupts restore or configuration work", async t => {
  const controller = fixture(t), started = deferred(), release = deferred();
  const restore = controller.run(1, "restore", async ({ signal }) => { started.resolve(signal); await release.promise; return signal.aborted; });
  const signal = await started.promise;
  await assert.rejects(controller.run(1, "backup", async () => {}, true), /BACKUP_BUSY/);
  assert.equal(signal.aborted, false);
  release.resolve(); assert.equal(await restore, false);
});

test("navigation and cancel can stop the latest waiting backup", async t => {
  for (const cancel of [c => c.release(2), c => c.cancel(2, { operationId: "waiting" })]) {
    const controller = fixture(t), started = deferred(), release = deferred();
    const first = settle(controller.run(1, "first", async ({ signal }) => { started.resolve(); await release.promise; signal.throwIfAborted(); }, true));
    await started.promise;
    const waiting = settle(controller.run(2, "waiting", async () => assert.fail("cancelled request ran"), true));
    await cancel(controller); release.resolve(); await first;
    assert.match((await waiting).error.message, /BACKUP_CANCELLED/);
    assert.equal(controller.operations.size, 0);
  }
});

test("a recovery failure prevents queued replacement work", async t => {
  const controller = fixture(t), started = deferred(), release = deferred();
  const first = settle(controller.run(1, "first", async () => { started.resolve(); await release.promise; throw Error("Recovery required: unsafe cleanup"); }, true));
  await started.promise;
  const replacement = settle(controller.run(1, "new", async () => assert.fail("unsafe replacement ran"), true));
  release.resolve();
  assert.match((await first).error.message, /Recovery required/);
  assert.match((await replacement).error.message, /Recovery required/);
  assert.equal(controller.operations.size, 0);
});

test("create, export and state sync endpoints request replacement", async t => {
  const controller = fixture(t), calls = [];
  controller.run = async (_owner, id, _work, replaceable) => { calls.push({ id, replaceable }); };
  await controller.create(1, { operationId: "create", password: "test-password", confirmPassword: "test-password" });
  await controller.stateSync(1, { operationId: "sync" });
  await controller.stateExport(1, { operationId: "state-export", password: "test-password", confirmPassword: "test-password" });
  controller.scans.set("scan", { owner: 1, expires: Date.now() + 60000 });
  await controller.export(1, { token: "scan", operationId: "export", password: "test-password", confirmPassword: "test-password" });
  assert.deepEqual(calls, ["create", "sync", "state-export", "export"].map(id => ({ id, replaceable: true })));
});

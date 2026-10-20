import assert from "node:assert/strict";
import test from "node:test";
import { withBackupTiming, timeBackupPhase } from "./timing.ts";

test("timings aggregate repeated stages without retaining operation data", async () => {
  let report;
  const value = await withBackupTiming(async () => {
    await timeBackupPhase("journal.save", async () => "private contents");
    await timeBackupPhase("journal.save", async () => "private path");
    return 42;
  }, result => { report = result; });
  assert.equal(value, 42);
  assert.equal(report.status, "ok");
  assert.equal(report.phases["journal.save"].count, 2);
  assert.equal(report.phases["journal.save"].failures, 0);
  assert.ok(report.elapsedMs >= 0);
  assert.ok(report.phases["journal.save"].elapsedMs >= 0);
  assert.ok(!JSON.stringify(report).includes("private"));
});

test("failed stages preserve the original error even if the report sink throws", async () => {
  const error = new Error("fixture failure");
  let report;
  await assert.rejects(withBackupTiming(
    () => timeBackupPhase("file.copy", async () => { throw error; }),
    value => { report = value; throw new Error("broken diagnostic sink"); },
  ), value => value === error);
  assert.equal(report.status, "failed");
  assert.equal(report.phases["file.copy"].failures, 1);
  assert.equal(await withBackupTiming(async () => "committed", () => { throw error; }), "committed");
});

test("concurrent and nested operations keep their timing contexts separate", async () => {
  const reports = [];
  await Promise.all([
    withBackupTiming(async () => {
      await timeBackupPhase("export.scan", async () => {});
      await withBackupTiming(() => timeBackupPhase("restore.apply", async () => {}), value => reports.push(["inner", value]));
    }, value => reports.push(["outer", value])),
    withBackupTiming(() => timeBackupPhase("backend.stop", async () => {}), value => reports.push(["parallel", value])),
  ]);
  const contexts = Object.fromEntries(reports);
  assert.deepEqual(Object.keys(contexts.inner.phases), ["restore.apply"]);
  assert.deepEqual(Object.keys(contexts.outer.phases), ["export.scan"]);
  assert.deepEqual(Object.keys(contexts.parallel.phases), ["backend.stop"]);
});

test("stage timing is transparent outside a measured operation", async () => {
  assert.equal(await timeBackupPhase("export.scan", async () => 7), 7);
  const error = new Error("fixture");
  await assert.rejects(timeBackupPhase("export.scan", async () => { throw error; }), value => value === error);
});

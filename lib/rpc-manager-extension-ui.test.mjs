import assert from "node:assert/strict";
import test from "node:test";
import { AgentSession } from "@earendil-works/pi-coding-agent";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

function setup(t, handler = async () => {}) {
  let ui;
  const errors = [];
  const inner = {
    sessionId: "extension-ui-test",
    isStreaming: false, isCompacting: false, isBashRunning: false, isIdle: true,
    sessionManager: { getCwd: () => "/tmp" },
    agent: { state: {}, abort() {} },
    abortRetry() {}, abortCompaction() {}, abortBranchSummary() {}, dispose() {},
    // Use the SDK's actual command dispatch and idle-agent abort paths.
    prompt: AgentSession.prototype.prompt,
    _tryExecuteExtensionCommand: AgentSession.prototype._tryExecuteExtensionCommand,
    abort: AgentSession.prototype.abort,
    waitForIdle: AgentSession.prototype.waitForIdle,
    _extensionRunner: {
      getCommand: () => ({ handler: () => handler(ui) }),
      createCommandContext: () => ({}),
      emitError: (error) => errors.push(error),
    },
    extensionRunner: {},
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  ui = wrapper.createExtensionUiContext();
  const events = [];
  wrapper.onEvent((event) => events.push(event));
  return { wrapper, ui, events, errors };
}

for (const method of ["select", "confirm", "input", "editor", "custom"]) {
  test(`Stop unwinds a command waiting on ${method} and closes its UI`, async (t) => {
    let continued = false;
    let disposed = 0;
    const { wrapper, events, errors } = setup(t, async (ui) => {
      if (method === "custom") {
        await ui.custom(() => ({ render: () => ["Choose"], dispose: () => { disposed += 1; } }));
      } else {
        await ui[method]("Choose", method === "select" ? ["A", "B"] : "Details");
      }
      continued = true;
    });
    const sending = wrapper.send({ type: "prompt", message: "/choose" });
    await nextTurn();
    const request = events.find((event) => event.method === method);
    assert.ok(request);
    assert.equal(wrapper.isRunning(), true);

    await wrapper.send({ type: "abort" });
    await sending;
    await nextTurn();
    assert.equal(continued, false);
    assert.equal(wrapper.isRunning(), false);
    assert.equal(wrapper.pendingUiRequests.size, 0);
    assert.equal(wrapper.pendingUiResponses.size, 0);
    assert.equal(wrapper.activeCustomUis.size, 0);
    assert.equal(errors.length, 1);
    assert.match(errors[0].error, /cancelled by Stop/);
    assert.ok(events.some((event) => event.id === request.id && (event.type === "extension_ui_closed" || event.closed)));
    assert.ok(events.some((event) => event.type === "prompt_done"));
    assert.equal(disposed, method === "custom" ? 1 : 0);
    const replay = [];
    wrapper.onEvent((event) => replay.push(event))();
    assert.equal(replay.some((event) => event.id === request.id), false);

    // A later explicit command can ask again; answering still resumes it.
    const nextSending = wrapper.send({ type: "prompt", message: "/choose" });
    await nextTurn();
    const nextRequest = events.findLast((event) => event.method === method && !event.closed);
    assert.notEqual(nextRequest.id, request.id);
    if (method === "custom") wrapper.closeCustomUi(nextRequest.id, "A");
    else await wrapper.send({ type: "extension_ui_response", id: nextRequest.id, value: "A", confirmed: true });
    await nextSending;
    assert.equal(continued, true);
  });
}

test("normal cancel and caller abort keep UI defaults and notify all subscribers", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const pending = ui.select("Choose", ["A"]);
  const request = events.at(-1);
  await wrapper.send({ type: "extension_ui_response", id: request.id, cancelled: true });
  assert.equal(await pending, undefined);
  assert.deepEqual(events.at(-1), { type: "extension_ui_closed", id: request.id });

  const controller = new AbortController();
  const confirm = ui.confirm("Confirm", "Continue?", { signal: controller.signal });
  controller.abort();
  assert.equal(await confirm, false);
  assert.equal(wrapper.pendingUiRequests.size, 0);
});

test("Stop cancels a custom UI factory that has not mounted yet", async (t) => {
  const { wrapper, ui, events } = setup(t);
  let finishFactory;
  let disposed = false;
  const pending = ui.custom(() => new Promise((resolve) => { finishFactory = resolve; }));
  const rejected = assert.rejects(pending, { name: "AbortError" });
  await nextTurn();
  await wrapper.send({ type: "abort" });
  await rejected;
  finishFactory({ render: () => ["Late panel"], dispose: () => { disposed = true; } });
  await nextTurn();
  assert.equal(disposed, true);
  assert.equal(events.some((event) => event.method === "custom"), false);
  assert.equal(wrapper.activeCustomUis.size, 0);
  await assert.rejects(ui.select("Reopen after Stop", ["A"]), { name: "AbortError" });
});

const grillFixture = () => ({
  kind: "pi-grill-me", version: 1, sessionId: "s", revision: "1", screen: "final-review",
  stages: [{ id: "review", title: "终审", status: "active" }],
  body: "完整 query、有效与失效答案、范围变更和边界", actions: [{ kind: "confirm", option: "确认并继续" }],
});

test("grill select forwards normalized metadata and rejects a forged response", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const grill = { ...grillFixture(), approved: true };
  const pending = ui.select("完整人工终审", ["确认并继续"], { grill, timeout: 5000 });
  const request = events.at(-1);
  assert.equal(request.grill.screen, "final-review");
  assert.equal(request.grill.body, grill.body);
  assert.equal("approved" in request.grill, false);
  assert.ok(request.expiresAt > Date.now());
  assert.deepEqual(await wrapper.send({ type: "extension_ui_response", id: request.id, value: "approved" }), { accepted: false });
  assert.equal(wrapper.pendingUiRequests.size, 1, "Invalid response must not consume the live dialog");
  assert.deepEqual(await wrapper.send({ type: "extension_ui_response", id: request.id, value: "确认并继续" }), { accepted: true });
  assert.equal(await pending, "确认并继续");
  assert.equal(wrapper.pendingUiRequests.size, 0);
  const valid = ui.select("完整人工终审", ["确认并继续"], { grill });
  await wrapper.send({ type: "extension_ui_response", id: events.at(-1).id, value: "确认并继续" });
  assert.equal(await valid, "确认并继续");
});

test("invalid grill falls back to unchanged generic select response semantics", async (t) => {
  const { wrapper, ui, events } = setup(t);
  for (const grill of [{ ...grillFixture(), version: 2 }, { ...grillFixture(), actions: [] }, undefined]) {
    const pending = ui.select("普通中文标题", ["A"], { grill });
    const request = events.at(-1);
    assert.equal("grill" in request, false);
    assert.equal(request.title, "普通中文标题");
    await wrapper.send({ type: "extension_ui_response", id: request.id, value: "legacy value" });
    assert.equal(await pending, "legacy value");
  }
});

test("grill cancel, caller abort and timeout use existing pending request lifecycle", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const controller = new AbortController();
  for (const close of ["cancel", "abort", "timeout"]) {
    const pending = ui.select("终审", ["确认并继续"], { grill: grillFixture(), ...(close === "timeout" ? { timeout: 10 } : {}), ...(close === "abort" ? { signal: controller.signal } : {}) });
    const request = events.at(-1);
    if (close === "cancel") await wrapper.send({ type: "extension_ui_response", id: request.id, cancelled: true });
    if (close === "abort") controller.abort();
    assert.equal(await pending, undefined);
    assert.equal(wrapper.pendingUiRequests.size, 0);
    assert.equal(wrapper.pendingUiResponses.size, 0);
    assert.ok(events.some((event) => event.type === "extension_ui_closed" && event.id === request.id));
  }
});

test("Stop unwinds native grill without allowing final confirmation", async (t) => {
  let continued = false;
  const { wrapper, events, errors } = setup(t, async (ui) => {
    await ui.select("完整人工终审", ["确认并继续"], { grill: grillFixture() });
    continued = true;
  });
  const sending = wrapper.send({ type: "prompt", message: "/choose" });
  await nextTurn();
  const request = events.find((event) => event.grill);
  assert.ok(request);
  await wrapper.send({ type: "abort" });
  await sending;
  await wrapper.send({ type: "extension_ui_response", id: request.id, value: "确认并继续" });
  assert.equal(continued, false);
  assert.equal(wrapper.pendingUiRequests.size, 0);
  assert.equal(wrapper.pendingUiResponses.size, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0].error, /cancelled by Stop/);
  assert.ok(events.some((event) => event.type === "extension_ui_closed" && event.id === request.id));
});

test("Stop before custom UI initialization does not invoke the factory", async (t) => {
  const { wrapper, ui } = setup(t);
  let invoked = false;
  const pending = ui.custom(() => { invoked = true; return { render: () => [] }; });
  const rejected = assert.rejects(pending, { name: "AbortError" });
  await wrapper.send({ type: "abort" });
  await rejected;
  assert.equal(invoked, false);
});

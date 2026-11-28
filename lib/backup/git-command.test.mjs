import assert from "node:assert/strict";
import test from "node:test";
import { createGitCommandRunner, backupCommandProxy } from "./git-command.ts";

test("backup network commands resolve the system proxy for the actual GitHub target", async () => {
  const urls = [];
  const lookup = async url => { urls.push(url); return "PROXY 127.0.0.1:7890; DIRECT"; };
  for (const args of [["fetch", "origin"], ["push", "origin", "HEAD:main"], ["ls-remote", "origin"]]) {
    const env = await backupCommandProxy("git", args, lookup, { NO_PROXY: "github.com" });
    assert.equal(env.HTTPS_PROXY, "http://127.0.0.1:7890");
    assert.equal(env.ALL_PROXY, env.HTTPS_PROXY);
    assert.equal(env.NO_PROXY, "");
  }
  assert.equal((await backupCommandProxy("gh", ["repo", "view", "fixture/state"], lookup, {})).https_proxy, "http://127.0.0.1:7890");
  assert.deepEqual(urls, ["https://github.com", "https://github.com", "https://github.com", "https://api.github.com"]);
  assert.deepEqual(await backupCommandProxy("git", ["status"], () => assert.fail("local command queried proxy"), {}), {});
});

test("explicit proxy environment wins and system DIRECT never falls through to a proxy", async () => {
  for (const key of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"])
    assert.deepEqual(await backupCommandProxy("git", ["push"], () => assert.fail("environment proxy was overridden"), { [key]: "http://explicit.test:8080" }), {});
  assert.deepEqual(await backupCommandProxy("git", ["push"], async () => "DIRECT; PROXY ignored.test:8080", {}), { NO_PROXY: "*", no_proxy: "*" });
  assert.equal((await backupCommandProxy("gh", [], async () => "HTTPS secure.test:8443", {})).HTTPS_PROXY, "https://secure.test:8443");
  assert.equal((await backupCommandProxy("git", ["fetch"], async () => "HTTP [::1]:7890", {})).HTTPS_PROXY, "http://[::1]:7890");
});

test("unsupported or failed proxy decisions stop without leaking proxy credentials", async () => {
  for (const value of ["", "SOCKS5 127.0.0.1:7890; DIRECT", "PROXY user:SYNTHETIC_SECRET@proxy.test:80", "PROXY proxy.test/path", "PROXY proxy.test:bad", "PROXY proxy.test?token=SYNTHETIC_SECRET"])
    await assert.rejects(backupCommandProxy("git", ["push"], async () => value, {}), error => error.message.includes("备份不支持当前系统代理类型") && !error.message.includes("SYNTHETIC_SECRET"));
  await assert.rejects(backupCommandProxy("gh", [], async () => { throw Error("SYNTHETIC_SECRET"); }, {}), error => error.message === "备份代理查询失败，请检查系统代理后重试。");
});

test("cancelling a proxy lookup never starts the Git command", async () => {
  const abort = new AbortController();
  const operation = backupCommandProxy("git", ["fetch"], () => new Promise(() => {}), {}, abort.signal);
  abort.abort(Error("BACKUP_CANCELLED"));
  await assert.rejects(operation, /BACKUP_CANCELLED/);
});

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

test("Git command cancellation waits for process-tree cleanup before returning", async () => {
  const abort = new AbortController(), entered = deferred(), release = deferred();
  const run = createGitCommandRunner(async (pid, _timeout, identity) => {
    assert.equal(identity.isCurrent(), true);
    entered.resolve(); await release.promise;
    process.kill(pid, "SIGKILL");
  });
  let settled = false;
  const operation = run(process.execPath, ["-e", "setInterval(()=>{},1000)"], process.cwd(), abort.signal).catch(error => { settled = true; return error; });
  abort.abort(new Error("BACKUP_SUPERSEDED"));
  await entered.promise; assert.equal(settled, false);
  release.resolve(); assert.match((await operation).message, /BACKUP_SUPERSEDED/);
});

test("failed cleanup blocks replacement and never exposes command output", async () => {
  const abort = new AbortController();
  const run = createGitCommandRunner(async () => { throw Error("SYNTHETIC_SECRET"); });
  const operation = run(process.execPath, ["-e", "setInterval(()=>{},1000)"], process.cwd(), abort.signal);
  abort.abort(new Error("BACKUP_SUPERSEDED"));
  await assert.rejects(operation, error => error.message.startsWith("Recovery required:") && !error.message.includes("SYNTHETIC_SECRET"));
});

test("normal command completion and pre-cancelled requests do not terminate a process", async () => {
  const run = createGitCommandRunner(async () => assert.fail("unexpected process termination"));
  assert.equal((await run(process.execPath, ["-e", "process.stdout.write('ok')"], process.cwd())).trim(), "ok");
  const abort = new AbortController(); abort.abort(new Error("BACKUP_CANCELLED"));
  await assert.rejects(run("nonexistent-command", [], process.cwd(), abort.signal), /BACKUP_CANCELLED/);
});

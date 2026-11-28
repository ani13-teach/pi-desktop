import { execFile } from "node:child_process";
import os from "node:os";
import { terminateProcessTree } from "../../desktop/process-tree.ts";

export type GitRunner = (command: string, args: string[], cwd: string, signal?: AbortSignal) => Promise<string>;

export type BackupProxyResolver = (url: string) => Promise<string>;

export async function backupCommandProxy(command: string, args: string[], lookup: BackupProxyResolver, env: NodeJS.ProcessEnv = process.env, signal?: AbortSignal): Promise<NodeJS.ProcessEnv> {
  signal?.throwIfAborted();
  if (["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"].some(key => env[key])) return {};
  const target = command === "gh" ? "https://api.github.com" : command === "git" && args.some(arg => ["fetch", "push", "ls-remote"].includes(arg)) ? "https://github.com" : undefined;
  if (!target) return {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  let decision: string;
  try {
    decision = await Promise.race([lookup(target), new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Proxy lookup timed out")), 10_000);
      onAbort = () => reject(signal?.reason);
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) onAbort();
    })]);
    signal?.throwIfAborted();
  } catch {
    signal?.throwIfAborted();
    throw new Error("备份代理查询失败，请检查系统代理后重试。");
  } finally { clearTimeout(timer); if (onAbort) signal?.removeEventListener("abort", onAbort); }
  const first = decision.split(";").map(item => item.trim()).find(Boolean);
  if (first?.toUpperCase() === "DIRECT") return { NO_PROXY: "*", no_proxy: "*" };
  const match = /^(PROXY|HTTP|HTTPS)\s+(\S+)$/i.exec(first ?? "");
  if (match) {
    try {
      const uri = new URL((match[1].toUpperCase() === "HTTPS" ? "https://" : "http://") + match[2]);
      if (uri.username || uri.password || uri.pathname !== "/" || uri.search || uri.hash || !uri.hostname) throw new Error();
      const proxy = uri.origin;
      return { HTTPS_PROXY: proxy, https_proxy: proxy, HTTP_PROXY: proxy, http_proxy: proxy, ALL_PROXY: proxy, all_proxy: proxy, NO_PROXY: "", no_proxy: "" };
    } catch { /* Reject malformed proxy decisions without exposing their contents. */ }
  }
  throw new Error("备份不支持当前系统代理类型，请使用 HTTP 或 HTTPS 代理。");
}

export function createGitCommandRunner(terminate: typeof terminateProcessTree = terminateProcessTree, lookup?: BackupProxyResolver): GitRunner {
  const execute = (command: string, args: string[], cwd: string, signal?: AbortSignal, proxy: NodeJS.ProcessEnv = {}): Promise<string> => new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const env: NodeJS.ProcessEnv = { ...process.env, ...proxy, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1", GCM_INTERACTIVE: "never" };
    for (const key of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG|EXEC_PATH)/.test(key)) delete env[key];
    env.GIT_CONFIG_NOSYSTEM = "1"; env.GIT_CONFIG_GLOBAL = process.platform === "win32" ? "NUL" : os.devNull;
    const failure = () => new Error(command === "gh" ? "GitHub 检查失败，请确认 GitHub CLI 已登录且有仓库权限。" : "Git 操作失败，请检查网络、GitHub 登录和仓库权限；未强制覆盖远端。");
    let stopping = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const detach = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); };
    const createdAfter = Date.now();
    const child = execFile(command, args, { cwd, env, windowsHide: true, maxBuffer: 16 * 1024 ** 2 }, (error, stdout) => {
      if (stopping) return;
      detach();
      if (error) reject(failure()); else resolve(stdout);
    });
    const createdBefore = Date.now();
    const closed = new Promise<void>(done => child.once("close", () => done()));
    const stop = () => {
      if (stopping) return;
      stopping = true;
      detach();
      void (async () => {
        if (child.pid !== undefined) await terminate(child.pid, 6000, {
          createdAfter, createdBefore, isCurrent: () => child.exitCode === null && child.signalCode === null,
        });
        let closeTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([closed, new Promise<never>((_resolve, fail) => {
            closeTimer = setTimeout(() => fail(new Error("Backup process did not close")), 1000);
          })]);
        } finally { clearTimeout(closeTimer); }
      })().then(() => reject(signal?.aborted ? signal.reason : failure()), () => {
        try { child.kill("SIGKILL"); } catch { /* Keep the recovery failure. */ }
        reject(new Error("Recovery required: 备份进程未能安全停止，请重启应用。"));
      });
    };
    const abort = () => stop();
    timer = setTimeout(stop, 120_000);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) stop();
  });
  return lookup ? async (command, args, cwd, signal) => execute(command, args, cwd, signal, await backupCommandProxy(command, args, lookup, process.env, signal)) : execute;
}

export const runGitCommand = createGitCommandRunner();

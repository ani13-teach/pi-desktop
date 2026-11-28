import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { runGitCommand, type GitRunner } from "./git-command.ts";
export { runGitCommand, type GitRunner } from "./git-command.ts";
import { STATE_LIMITS, stateFileLimit, validStateFile, validateStateFiles, readStateDirectory, packState, unpackState, type StateFiles } from "./portable-state.ts";
import { checkParents, protect, verifyPrivate } from "./platform.ts";
import { ensureStateDirectory } from "./state-directory.ts";
export function validateRepository(repository: unknown): string {
  if (typeof repository !== "string" || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository.split("/").some(p => p === "." || p === "..")) throw new Error("仓库请填写 owner/name。");
  return repository;
}
export class StateRepository {
  private branch = "main";
  readonly directory: string;
  readonly repository: string;
  private runner: GitRunner;
  constructor(directory: string, repository: string, runner: GitRunner = runGitCommand) { validateRepository(repository); this.directory = directory; this.repository = repository; this.runner = runner; }
  private async git(args: string[], signal?: AbortSignal) {
    return this.runner("git", ["-c", "core.hooksPath=" + path.join(this.directory, ".git", "disabled-hooks"), "-c", "core.fsmonitor=false", "-c", "core.autocrlf=false", "-c", "core.attributesFile=", "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", ...args], this.directory, signal);
  }
  async verifyPrivate(signal?: AbortSignal): Promise<void> {
    const info = JSON.parse(await this.runner("gh", ["repo", "view", this.repository, "--json", "nameWithOwner,visibility,isEmpty,defaultBranchRef"], this.directory, signal));
    if (info.visibility !== "PRIVATE" || info.nameWithOwner?.toLowerCase() !== this.repository.toLowerCase()) throw new Error("备份仅允许使用已确认的私有 GitHub 仓库。");
    this.branch = info.defaultBranchRef?.name || "main";
    if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,128}$/.test(this.branch) || this.branch.includes("..") || this.branch.includes("//")) throw new Error("仓库分支名称不受支持。");
  }
  private async hasHead(): Promise<boolean> { try { await this.git(["rev-parse", "--verify", "HEAD"]); return true; } catch { return false; } }
  private async ancestor(a: string, b: string): Promise<boolean> { try { await this.git(["merge-base", "--is-ancestor", a, b]); return true; } catch { return false; } }
  private async validateTree(ref: string, signal?: AbortSignal): Promise<void> {
    const raw = await this.git(["ls-tree", "-r", "-l", "-z", ref], signal); let total = 0, count = 0;
    for (const record of raw.split("\0").filter(Boolean)) {
      const match = /^(100644|100755) blob [a-f0-9]+\s+(\d+)\t(.+)$/.exec(record);
      if (!match || !validStateFile(match[3]) || Number(match[2]) > stateFileLimit(match[3]) || (total += Number(match[2])) > STATE_LIMITS.total || ++count > STATE_LIMITS.files) throw new Error("远端仓库包含不支持的文件、链接或超大数据，已停止读取。");
    }
  }
  async open(signal?: AbortSignal): Promise<StateFiles> {
    await checkParents(path.dirname(this.directory), true); await ensureStateDirectory(this.directory);
    await this.verifyPrivate(signal);
    const dotgit = path.join(this.directory, ".git"), state = await fs.lstat(dotgit).catch(error => { if (error.code === "ENOENT") return null; throw error; });
    if (state && (!state.isDirectory() || state.isSymbolicLink())) throw new Error("本机备份工作目录不安全。");
    const remote = "https://github.com/" + this.repository + ".git";
    if (!state) { await this.git(["init", "--template=", "-b", this.branch], signal); await this.git(["remote", "add", "origin", remote], signal); }
    if ((await this.git(["remote", "get-url", "origin"], signal)).trim() !== remote) throw new Error("本机备份工作目录指向其他仓库。");
    await checkParents(dotgit); await protect(dotgit, true);
    await this.finishPending(signal);
    if ((await this.git(["status", "--porcelain", "--untracked-files=all"], signal)).trim()) throw new Error("本机备份目录有未完成的修改，请保留目录并处理后重试。");
    const refs = await this.git(["ls-remote", "--heads", "origin", "refs/heads/" + this.branch], signal);
    if (!refs.trim()) {
      const head = await this.hasHead(); let initiallyEmpty = false;
      try { initiallyEmpty = (await this.git(["config", "--local", "--get", "piState.emptyOrigin"], signal)).trim() === "true"; } catch { /* No successful initial open has been recorded. */ }
      if (head && !initiallyEmpty) throw new Error("远端备份分支已消失，已停止上传。");
      await this.git(["config", "--local", "piState.emptyOrigin", "true"], signal);
      if (head) { await this.validateTree("HEAD", signal); return readStateDirectory(this.directory); }
      return new Map();
    }
    await this.git(["config", "--local", "piState.emptyOrigin", "false"], signal);
    await this.git(["fetch", "--no-tags", "origin", "refs/heads/" + this.branch], signal); await this.validateTree("FETCH_HEAD", signal);
    if (!await this.hasHead()) await this.git(["checkout", "-B", this.branch, "FETCH_HEAD"], signal);
    else {
      const head = (await this.git(["rev-parse", "HEAD"], signal)).trim(), remoteHead = (await this.git(["rev-parse", "FETCH_HEAD"], signal)).trim();
      if (head !== remoteHead) {
        if (await this.ancestor("HEAD", "FETCH_HEAD")) await this.git(["merge", "--ff-only", "--no-edit", "FETCH_HEAD"], signal);
        else if (!await this.ancestor("FETCH_HEAD", "HEAD")) throw new Error("本机与远端备份发生冲突，已停止同步，未覆盖任何一方。");
      }
    }
    await this.validateTree("HEAD", signal);
    return readStateDirectory(this.directory);
  }
  private async finishPending(signal?: AbortSignal): Promise<void> {
    const pending = this.directory + ".pending", stat = await fs.lstat(pending).catch(error => { if (error.code === "ENOENT") return null; throw error; });
    if (!stat) return;
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > STATE_LIMITS.total * 1.5) throw new Error("本机未完成的备份记录不安全。");
    await verifyPrivate(pending); const files = unpackState(await fs.readFile(pending)), previous = await readStateDirectory(this.directory, true);
    for (const [name, bytes] of files) {
      signal?.throwIfAborted(); const target = path.join(this.directory, name); await checkParents(path.dirname(target), true); await fs.mkdir(path.dirname(target), { recursive: true });
      const existing = await fs.lstat(target).catch(error => { if (error.code === "ENOENT") return null; throw error; });
      if (existing?.isSymbolicLink() || existing && !existing.isFile()) throw new Error("备份目标文件不安全。");
      await fs.writeFile(target, bytes, { mode: 0o600 });
    }
    for (const name of previous.keys()) if (!files.has(name)) await fs.unlink(path.join(this.directory, name));
    await this.git(["add", "--all", "--", "VERSION", "manifest", "state", "secrets.enc"], signal);
    if ((await this.git(["diff", "--cached", "--name-only"], signal)).trim()) await this.git(["-c", "user.name=Pi Desktop", "-c", "user.email=backup@users.noreply.github.com", "-c", "commit.gpgsign=false", "commit", "-m", "backup: " + new Date().toISOString()], signal);
    await fs.unlink(pending);
  }
  async publish(files: StateFiles, signal?: AbortSignal): Promise<{ changed: boolean; commit: string }> {
    validateStateFiles(files); await this.verifyPrivate(signal);
    await checkParents(this.directory);
    const previous = await readStateDirectory(this.directory);
    signal?.throwIfAborted();
    const changed = previous.size !== files.size || [...files].some(([name, bytes]) => !previous.get(name)?.equals(bytes));
    if (changed) {
      const pending = this.directory + ".pending", temporary = pending + "." + randomUUID() + ".tmp";
      try { await fs.writeFile(temporary, packState(files), { flag: "wx", mode: 0o600 }); await protect(temporary); await fs.rename(temporary, pending); }
      finally { await fs.rm(temporary, { force: true }); }
      await this.finishPending(signal);
    }
    await this.git(["push", "origin", "HEAD:refs/heads/" + this.branch], signal);
    const commit = (await this.git(["rev-parse", "HEAD"], signal)).trim();
    const remote = (await this.git(["ls-remote", "--heads", "origin", "refs/heads/" + this.branch], signal)).split(/\s/)[0];
    if (remote !== commit) throw new Error("远端版本核对失败，请重新检查同步状态。");
    await this.git(["config", "--local", "piState.emptyOrigin", "false"], signal);
    return { changed, commit };
  }
}

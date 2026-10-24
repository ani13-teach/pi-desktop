import { randomUUID, createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

export const ENTRY = 'grill-me/state';
export type Status = 'open' | 'paused' | 'settled' | 'archived' | 'cancelled';
export interface Question {
  id: string;
  question: string;
  options: string[];
  recommendation: string;
  recommendationReason?: string;
  prerequisites: string[];
  answer?: string;
  answeredAt?: number;
}
export interface Snapshot {
  schema: 1;
  id: string;
  revision: string;
  owner: { sessionId: string; workspace: string };
  query: string;
  reason: string;
  status: Status;
  questions: Question[];
  createdAt: number;
  updatedAt: number;
  boundary?: string;
  boundaryHash?: string;
  approvedAt?: number;
  confirmation?: 'scope-review' | 'required';
  approvalKind?: 'scope-review' | 'boundary-confirm';
  decisionHash?: string;
}
export interface View {
  owner: Snapshot['owner'];
  token: string;
  snapshot?: Snapshot;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const locks = new Map<string, Promise<void>>();
export async function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prior = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const tail = prior.then(() => gate);
  locks.set(key, tail);
  await prior;
  try { return await fn(); } finally {
    release();
    if (locks.get(key) === tail) locks.delete(key);
  }
}
export function text(value: unknown, name: string, max = 8000): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(`${name} 必须是非空文本，最多 ${max} 字符。`);
  }
  return value.trim();
}
export function active(s?: Snapshot): boolean { return s?.status === 'open' || s?.status === 'paused'; }
export function requireOpen(s?: Snapshot): Snapshot {
  if (!s || s.status !== 'open') throw new Error('需要进行中的澄清；暂停时请用户使用 /grill-resume。');
  return s;
}
export function frontier(s: Snapshot): Question[] {
  if (s.status !== 'open') return [];
  const answered = new Set(s.questions.filter(q => q.answer !== undefined).map(q => q.id));
  return s.questions.filter(q => q.answer === undefined && q.prerequisites.every(id => answered.has(id)));
}
export function putQuestion(s: Snapshot, input: Omit<Question, 'answer' | 'answeredAt'>): Snapshot {
  requireOpen(s);
  const id = text(input.id, 'question_id', 80);
  const question = text(input.question, 'question', 1500);
  if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 8) throw new Error('选项须有 2–8 个。');
  const options = input.options.map(o => text(o, 'option', 500));
  if (new Set(options).size !== options.length) throw new Error('选项不能重复。');
  const recommendation = text(input.recommendation, 'recommendation', 500);
  if (recommendation !== options[0]) throw new Error('推荐选项必须是首个选项。');
  const prerequisites = input.prerequisites.map(p => text(p, 'prerequisite', 80));
  if (new Set(prerequisites).size !== prerequisites.length) throw new Error('前置问题不能重复。');
  if (s.questions.find(q => q.id === id)?.answer !== undefined) throw new Error('已答问题已冻结。');
  for (const p of prerequisites) {
    if (p === id || !s.questions.some(q => q.id === p)) throw new Error('前置问题必须已存在且不能是自身。');
  }
  const q: Question = { id, question, options, recommendation, prerequisites };
  if (input.recommendationReason !== undefined) q.recommendationReason = text(input.recommendationReason, 'recommendation_reason', 1000);
  const questions = s.questions.some(q => q.id === id) ? s.questions.map(old => old.id === id ? q : old) : [...s.questions, q];
  if (questions.length > 64) throw new Error('单次澄清最多 64 个问题。');
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (key: string): void => {
    if (visiting.has(key)) throw new Error('问题依赖不能成环。');
    if (visited.has(key)) return;
    visiting.add(key);
    for (const p of questions.find(q => q.id === key)!.prerequisites) visit(p);
    visiting.delete(key);
    visited.add(key);
  };
  questions.forEach(q => visit(q.id));
  return { ...s, questions };
}
export function recordAnswer(s: Snapshot, id: string, answer: string): Snapshot {
  requireOpen(s);
  if (!frontier(s).some(q => q.id === id)) throw new Error('仅可回答前置条件已满足的未答问题。');
  const clean = text(answer, '用户答案', 4000);
  return { ...s, questions: s.questions.map(q => q.id === id ? { ...q, answer: clean, answeredAt: Date.now() } : q) };
}
export function boundaryHash(boundary: string): string { return createHash('sha256').update(boundary).digest('hex'); }
export function decisionBoundary(s: Snapshot): string {
  return `当前需求：\n${s.query}\n\n累计问答：\n${s.questions.map((q, i) => `${i + 1}. ${q.question}\n答：${q.answer ?? '未答'}`).join('\n\n') || '无问题'}`;
}
export function decisionHash(s: Snapshot): string {
  return boundaryHash(JSON.stringify([s.query, s.questions.map(q => [q.id, q.question, q.options,
    q.recommendation, q.recommendationReason ?? null, q.prerequisites, q.answer ?? null])]));
}
export function reopen(s: Snapshot): Snapshot {
  const { boundary: _boundary, boundaryHash: _hash, approvedAt: _at, approvalKind: _kind, decisionHash: _decision, ...rest } = s;
  return { ...rest, status: 'open', confirmation: 'required' };
}
export function validateSnapshot(value: unknown): Snapshot {
  if (!value || typeof value !== 'object') throw new Error('澄清快照损坏。');
  const s = value as Snapshot;
  if (s.schema !== 1 || !uuid.test(s.id) || !uuid.test(s.revision)
    || !s.owner || typeof s.owner.sessionId !== 'string' || typeof s.owner.workspace !== 'string'
    || !['open', 'paused', 'settled', 'archived', 'cancelled'].includes(s.status)
    || !Array.isArray(s.questions) || s.questions.length > 64
    || !Number.isFinite(s.createdAt) || !Number.isFinite(s.updatedAt)) throw new Error('澄清快照格式无效。');
  text(s.query, 'query'); text(s.reason, 'reason', 2000);
  if (s.confirmation !== undefined && !['scope-review', 'required'].includes(s.confirmation)) throw new Error('确认模式无效。');
  if (s.approvalKind !== undefined && !['scope-review', 'boundary-confirm'].includes(s.approvalKind)) throw new Error('批准类型无效。');
  if ((s.approvalKind === undefined) !== (s.decisionHash === undefined)) throw new Error('批准绑定无效。');
  if (s.decisionHash !== undefined && s.decisionHash !== decisionHash(s)) throw new Error('批准问答内容已变化。');
  const ids = new Set<string>();
  for (const q of s.questions) {
    text(q.id, 'question_id', 80); text(q.question, 'question', 1500);
    if (ids.has(q.id) || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 8
      || new Set(q.options).size !== q.options.length || q.recommendation !== q.options[0]
      || !Array.isArray(q.prerequisites) || new Set(q.prerequisites).size !== q.prerequisites.length) throw new Error('问题快照无效。');
    q.options.forEach(o => text(o, 'option', 500));
    if (q.recommendationReason !== undefined) text(q.recommendationReason, 'recommendation_reason', 1000);
    if (q.answer !== undefined) {
      text(q.answer, 'answer', 4000);
      if (!Number.isFinite(q.answeredAt)) throw new Error('答案缺少时间。');
    }
    ids.add(q.id);
  }
  const seen = new Set<string>(); const stack = new Set<string>();
  const check = (id: string): void => {
    if (stack.has(id)) throw new Error('快照存在依赖环。');
    if (seen.has(id)) return;
    stack.add(id);
    const q = s.questions.find(q => q.id === id)!;
    for (const p of q.prerequisites) {
      if (!ids.has(p)) throw new Error('快照存在未知依赖。');
      if (q.answer !== undefined && s.questions.find(q => q.id === p)?.answer === undefined) throw new Error('快照答案依赖未满足。');
      check(p);
    }
    stack.delete(id); seen.add(id);
  };
  ids.forEach(check);
  if (s.status === 'settled' || s.status === 'archived') {
    text(s.boundary, 'boundary', 12000);
    if (s.questions.some(q => q.answer === undefined) || !Number.isFinite(s.approvedAt)
      || s.boundaryHash !== boundaryHash(s.boundary!)) throw new Error('批准记录无效。');
    if (s.approvalKind === 'scope-review' && (s.confirmation !== 'scope-review' || s.boundary !== decisionBoundary(s))) throw new Error('范围判断批准无效。');
  }
  return structuredClone(s);
}
export function readView(ctx: ExtensionContext): View {
  const owner = { sessionId: ctx.sessionManager.getSessionId(), workspace: resolve(ctx.cwd) };
  const branch = ctx.sessionManager.getBranch();
  const entry = [...branch].reverse().find(e => e.type === 'custom' && e.customType === ENTRY);
  const token = JSON.stringify([owner, branch.at(-1)?.id ?? null, entry?.id ?? null]);
  if (!entry || entry.type !== 'custom') return { owner, token };
  const s = validateSnapshot(entry.data);
  if (s.owner.workspace !== owner.workspace) throw new Error('澄清快照不属于当前工作目录。');
  // Forks inherit branch entries, but acquire their own owner before the next write.
  if (s.owner.sessionId !== owner.sessionId) s.owner = owner;
  return { owner, token, snapshot: s };
}
export function newSnapshot(view: View, query: string, reason: string): Snapshot {
  const now = Date.now();
  return { schema: 1, id: randomUUID(), revision: randomUUID(), owner: view.owner,
    query: text(query, 'query'), reason: text(reason, 'reason', 2000), status: 'open', confirmation: 'scope-review', questions: [], createdAt: now, updatedAt: now };
}
async function safeDirectory(path: string): Promise<void> {
  try { await mkdir(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const stat = await lstat(path);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('拒绝符号链接或非目录状态路径。');
}
function contained(parent: string, child: string): boolean {
  const diff = relative(parent, child);
  return diff !== '' && diff !== '..' && !diff.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) && !isAbsolute(diff);
}
export async function writeMirror(snapshot: Snapshot): Promise<string> {
  if (!uuid.test(snapshot.revision)) throw new Error('状态路径标识无效。');
  const workspace = await realpath(snapshot.owner.workspace);
  const root = join(workspace, '.grill-me');
  await safeDirectory(root);
  if (!contained(workspace, await realpath(root))) throw new Error('状态目录超出工作目录。');
  // Each revision has a new directory: old branches never share a mutable disk file.
  const folder = join(root, snapshot.revision);
  await mkdir(folder, { mode: 0o700 });
  const target = join(folder, 'session.json');
  const temporary = join(folder, `${randomUUID()}.tmp`);
  let created = false;
  try {
    if (!(await lstat(folder)).isDirectory() || (await lstat(folder)).isSymbolicLink()
      || !contained(root, await realpath(folder))) throw new Error('状态目录不安全。');
    const handle = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0), 0o600);
    created = true;
    try { await handle.writeFile(`${JSON.stringify(snapshot)}\n`, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    if ((await lstat(root)).isSymbolicLink() || (await lstat(folder)).isSymbolicLink()
      || dirname(await realpath(folder)) !== await realpath(root)) throw new Error('状态目录发生变化。');
    await rename(temporary, target);
    created = false;
    return target;
  } finally { if (created) await unlink(temporary).catch(() => undefined); }
}
export async function commit(pi: ExtensionAPI, ctx: ExtensionContext, expected: View, next: Snapshot): Promise<View> {
  return serial(JSON.stringify(expected.owner), async () => {
    const actual = readView(ctx);
    if (actual.token !== expected.token || actual.snapshot?.revision !== expected.snapshot?.revision) throw new Error('澄清分支或版本已变化，未保存本次操作。');
    const snapshot = validateSnapshot({ ...next, owner: actual.owner, revision: randomUUID(), updatedAt: Date.now() });
    // Append first: even a failed mirror leaves the authoritative execution guard in place.
    pi.appendEntry(ENTRY, snapshot);
    await writeMirror(snapshot);
    const saved = readView(ctx);
    if (JSON.stringify(saved.owner) !== JSON.stringify(actual.owner) || saved.snapshot?.revision !== snapshot.revision) {
      throw new Error('保存期间会话或分支变化；状态已写入原分支，本次操作未在当前分支完成。');
    }
    return saved;
  });
}
export function summary(s?: Snapshot): unknown {
  if (!s) return { status: 'none' };
  return {
    session_id: s.id, revision: s.revision, status: s.status, query: s.query,
    questions: s.questions.map(q => ({ id: q.id, question: q.question, options: q.options,
      recommendation: q.recommendation, recommendation_reason: q.recommendationReason,
      prerequisites: q.prerequisites, answer: q.answer })),
    frontier: frontier(s).map(q => q.id), remaining: s.questions.filter(q => q.answer === undefined).length,
    boundary: s.boundary, approved_at: s.approvedAt, confirmation: s.confirmation ?? 'required',
    detail_tool: 'grill_clarify({mode:"status"}) 只读完整状态；未答题用 grill_clarify 批量提问并自动推进。已答后由真实人工范围判断，或用 grill_confirm 确认完整边界；暂停须 /grill-resume。',
  };
}

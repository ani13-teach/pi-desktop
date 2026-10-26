import { randomUUID, createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { GRILL_TASK_STATUS_KEY, type GrillTaskStatus } from './ui-wire.ts';

export const ENTRY = 'grill-me/state';
export interface Checkpoint {
  screen: 'question' | 'stage-review' | 'final-review';
  questionId?: string; stageId?: string; editTarget?: string;
  boundary?: string; confirmation?: 'scope-review' | 'required';
}
export interface Feedback { text: string; screen: 'stage-review' | 'final-review'; stageId?: string; createdAt: number }
export type Status = 'open' | 'paused' | 'settled' | 'archived' | 'cancelled';
export interface Condition { questionId: string; op: 'eq' | 'oneOf'; values: string[] }
export interface Stage { id: string; title: string; questionsComplete: boolean; reviewed?: boolean }
export interface Question {
  id: string;
  question: string;
  options: string[];
  recommendation: string;
  recommendationReason?: string;
  prerequisites: string[];
  answer?: string;
  answeredAt?: number;
  answerKind?: 'option' | 'custom';
  stageId?: string;
  when?: Condition[];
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
  flowVersion?: 2;
  stages?: Stage[];
  requirementsComplete?: boolean;
  scopeChanges?: string[];
  checkpoint?: Checkpoint;
  feedback?: Feedback[];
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
  if (!s || s.status !== 'open') throw new Error('需要进行中的澄清；暂停时请用户通过界面继续，或明确说恢复任务。');
  return s;
}
export function frontier(s: Snapshot): Question[] {
  if (s.status !== 'open') return [];
  const states = branchStates(s);
  const stage = s.stages?.find(item => !item.reviewed);
  return s.questions.filter(q => q.answer === undefined && states[q.id] === 'active'
    && (!s.stages?.length || q.stageId === stage?.id)
    && q.prerequisites.every(id => states[id] === 'inactive' || s.questions.find(p => p.id === id)?.answer !== undefined));
}
export function putQuestion(s: Snapshot, input: Omit<Question, 'answer' | 'answeredAt'>): Snapshot {
  requireOpen(s);
  const id = text(input.id, 'question_id', 80);
  const question = text(input.question, 'question', 1500);
  if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 8) throw new Error('选项须有 2–8 个。');
  const options = input.options.map(o => text(o, 'option', 500));
  if (new Set(options).size !== options.length) throw new Error('选项不能重复。');
  const recommendation = text(input.recommendation, 'recommendation', 500);
  if (!options.includes(recommendation)) throw new Error('recommendation 必须与 options 中某一项文字一致，可位于任意位置。');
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
export function recordAnswer(s: Snapshot, id: string, answer: string, answerKind: 'option' | 'custom' = 'custom'): Snapshot {
  requireOpen(s);
  if (!frontier(s).some(q => q.id === id)) throw new Error('仅可回答前置条件已满足的未答问题。');
  const clean = text(answer, '用户答案', 4000);
  if (answerKind === 'option' && !s.questions.find(q => q.id === id)!.options.includes(clean)) throw new Error('答案不是本题选项。');
  return { ...s, checkpoint: undefined, questions: s.questions.map(q => q.id === id ? { ...q, answer: clean, answeredAt: Date.now(), answerKind } : q) };
}
export function boundaryHash(boundary: string): string { return createHash('sha256').update(boundary).digest('hex'); }
export function decisionBoundary(s: Snapshot): string {
  if (s.flowVersion === 2) {
    const states = branchStates(s);
    return `当前需求：\n${s.query}\n\n累计问答：\n${s.questions.map((q, i) => `${i + 1}. ${q.question}\n${states[q.id] === 'inactive' ? 'inactive：条件不匹配或上游分支不适用，本题不适用' : `答：${q.answer ?? '未答'}${states[q.id] === 'pending' ? '（条件尚待判定）' : ''}`}`).join('\n\n') || '无问题'}\n\n范围变更：\n${s.scopeChanges?.join('\n\n') || '无'}`;
  }
  return `当前需求：\n${s.query}\n\n累计问答：\n${s.questions.map((q, i) => `${i + 1}. ${q.question}\n答：${q.answer ?? '未答'}`).join('\n\n') || '无问题'}`;
}
export function decisionHash(s: Snapshot): string {
  const base = s.flowVersion === 2 ? boundaryHash(JSON.stringify([2, s.query, s.stages ?? [], s.requirementsComplete ?? false,
    s.scopeChanges ?? [], s.questions.map(q => [q.id, q.question, q.options, q.recommendation, q.recommendationReason ?? null,
      q.prerequisites, q.stageId ?? null, q.when ?? [], q.answer ?? null, q.answerKind ?? null])]))
    : boundaryHash(JSON.stringify([s.query, s.questions.map(q => [q.id, q.question, q.options,
      q.recommendation, q.recommendationReason ?? null, q.prerequisites, q.answer ?? null])]));
  return s.feedback?.length ? boundaryHash(JSON.stringify([base, s.feedback])) : base;
}
export function reopen(s: Snapshot): Snapshot {
  const { boundary: _boundary, boundaryHash: _hash, approvedAt: _at, approvalKind: _kind, decisionHash: _decision, checkpoint: _checkpoint, ...rest } = s;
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
  if (s.flowVersion !== undefined && s.flowVersion !== 2) throw new Error('流程版本无效。');
  if (s.flowVersion === 2) validateFlow(s);
  if (s.checkpoint !== undefined) {
    const c = s.checkpoint;
    if (!c || typeof c !== 'object' || Array.isArray(c)
      || Object.keys(c).some(k => !['screen', 'questionId', 'stageId', 'editTarget', 'boundary', 'confirmation'].includes(k))
      || !['question', 'stage-review', 'final-review'].includes(c.screen)) throw new Error('恢复位置无效。');
    if (c.stageId !== undefined && !s.stages?.some(stage => stage.id === c.stageId)) throw new Error('恢复阶段无效。');
    if (c.editTarget !== undefined && (c.screen !== 'question' || c.editTarget !== c.questionId)) throw new Error('恢复修改目标无效。');
    if (c.screen === 'question') {
      const q = s.questions.find(q => q.id === c.questionId);
      if (!q || q.answer !== undefined || q.stageId !== c.stageId || c.boundary !== undefined || c.confirmation !== undefined
        || !frontier({ ...s, status: 'open', ...(c.editTarget && q.stageId ? { stages: s.stages?.filter(stage => stage.id === q.stageId).map(stage => ({ ...stage, reviewed: false })) } : {}) }).some(item => item.id === q.id)) throw new Error('恢复问题无效。');
    } else if (c.questionId !== undefined || c.editTarget !== undefined) throw new Error('恢复位置不应包含问题。');
    if (c.screen === 'stage-review') {
      const stage = s.stages?.find(stage => !stage.reviewed);
      const states = branchStates(s);
      if (!c.stageId || stage?.id !== c.stageId || !stage.questionsComplete || c.boundary !== undefined || c.confirmation !== undefined
        || s.questions.some(q => q.stageId === c.stageId && (states[q.id] === 'pending' || (states[q.id] === 'active' && q.answer === undefined)))) throw new Error('恢复回顾无效。');
    }
    if (c.screen === 'final-review') {
      text(c.boundary, '恢复边界', Number.MAX_SAFE_INTEGER);
      if (!['scope-review', 'required'].includes(c.confirmation!) || c.confirmation !== (s.confirmation ?? 'required') || c.stageId !== undefined
        || !readyForFinal(s) || (c.confirmation === 'scope-review' && c.boundary !== decisionBoundary(s))) throw new Error('恢复确认无效。');
    }
    if (!active(s)) throw new Error('终态不应保留恢复位置。');
  }
  if (s.feedback !== undefined) {
    if (!Array.isArray(s.feedback) || s.feedback.length > 64) throw new Error('反馈记录无效。');
    for (const f of s.feedback) {
      if (!f || typeof f !== 'object' || Object.keys(f).some(k => !['text', 'screen', 'stageId', 'createdAt'].includes(k))
        || !['stage-review', 'final-review'].includes(f.screen) || !Number.isFinite(f.createdAt)
        || (f.stageId !== undefined && !s.stages?.some(stage => stage.id === f.stageId))) throw new Error('反馈记录无效。');
      text(f.text, '用户反馈', 4000);
    }
  }
  const ids = new Set<string>();
  for (const q of s.questions) {
    text(q.id, 'question_id', 80); text(q.question, 'question', 1500);
    if (ids.has(q.id) || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 8
      || new Set(q.options).size !== q.options.length || !q.options.includes(q.recommendation)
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
      if (q.answer !== undefined && s.questions.find(q => q.id === p)?.answer === undefined
        && !(s.flowVersion === 2 && branchStates(s)[p] === 'inactive')) throw new Error('快照答案依赖未满足。');
      check(p);
    }
    stack.delete(id); seen.add(id);
  };
  ids.forEach(check);
  if (s.status === 'settled' || s.status === 'archived') {
    text(s.boundary, 'boundary', s.flowVersion === 2 ? Number.MAX_SAFE_INTEGER : 12000);
    if (!readyForFinal(s) || !Number.isFinite(s.approvedAt)
      || s.boundaryHash !== boundaryHash(s.boundary!)) throw new Error('批准记录无效。');
    if (s.approvalKind === 'scope-review' && (s.confirmation !== 'scope-review' || s.boundary !== decisionBoundary(s))) throw new Error('范围判断批准无效。');
  }
  return structuredClone(s);
}
export function branchStates(s: Snapshot): Record<string, 'active' | 'inactive' | 'pending'> {
  const result: Record<string, 'active' | 'inactive' | 'pending'> = Object.create(null);
  const visiting = new Set<string>();
  const evaluate = (id: string): 'active' | 'inactive' | 'pending' => {
    if (result[id]) return result[id];
    if (visiting.has(id)) throw new Error('问题依赖不能成环。');
    const q = s.questions.find(q => q.id === id);
    if (!q) throw new Error('快照存在未知依赖。');
    visiting.add(id);
    let pending = false; let inactive = false;
    for (const dep of q.prerequisites) {
      const state = evaluate(dep);
      if (state === 'inactive') inactive = true;
      if (state === 'pending') pending = true;
    }
    for (const condition of q.when ?? []) {
      const state = evaluate(condition.questionId);
      const source = s.questions.find(q => q.id === condition.questionId)!;
      if (state === 'inactive') inactive = true;
      else if (state === 'pending' || source.answer === undefined || source.answerKind !== 'option') pending = true;
      else if (!condition.values.includes(source.answer)) inactive = true;
    }
    visiting.delete(id);
    return result[id] = inactive ? 'inactive' : pending ? 'pending' : 'active';
  };
  s.questions.forEach(q => evaluate(q.id));
  return result;
}
export function readyForFinal(s: Snapshot): boolean {
  const states = branchStates(s);
  return (s.flowVersion !== 2 || s.requirementsComplete !== false)
    && (!s.stages?.length || (s.requirementsComplete === true && s.stages.every(stage => stage.questionsComplete)))
    && s.questions.every(q => states[q.id] === 'inactive' || (states[q.id] === 'active' && q.answer !== undefined));
}
export function validateFlow(s: Snapshot): void {
  if (s.requirementsComplete !== undefined && typeof s.requirementsComplete !== 'boolean') throw new Error('requirements_complete 须为布尔值。');
  if (s.scopeChanges !== undefined) {
    if (!Array.isArray(s.scopeChanges)) throw new Error('范围变更无效。');
    s.scopeChanges.forEach(change => text(change, 'scope_change', 2000));
  }
  if (s.stages !== undefined && (!Array.isArray(s.stages) || s.stages.length > 32)) throw new Error('最多 32 个阶段。');
  const stages = s.stages ?? [];
  const ids = new Set<string>();
  for (const stage of stages) {
    text(stage.id, 'stage_id', 80); text(stage.title, '阶段标题', 80);
    if (ids.has(stage.id) || typeof stage.questionsComplete !== 'boolean' || (stage.reviewed !== undefined && typeof stage.reviewed !== 'boolean')) throw new Error('阶段格式无效。');
    ids.add(stage.id);
  }
  for (const q of s.questions) {
    if (stages.length && !ids.has(q.stageId!)) throw new Error('有 stages 时每题必须归属有效阶段。');
    if (!stages.length && q.stageId !== undefined) throw new Error('stage_id 必须引用已声明阶段。');
    if (q.answerKind !== undefined && !['option', 'custom'].includes(q.answerKind)) throw new Error('答案来源无效。');
    if (q.answerKind !== undefined && q.answer === undefined) throw new Error('答案来源缺少答案。');
    if (q.answerKind === 'option' && !q.options.includes(q.answer!)) throw new Error('选项答案无效。');
    if (q.when !== undefined && !Array.isArray(q.when)) throw new Error('when 必须是数组。');
    for (const c of q.when ?? []) {
      const source = s.questions.find(p => p.id === c.questionId);
      if (!source || !['eq', 'oneOf'].includes(c.op) || !Array.isArray(c.values) || !c.values.length
        || (c.op === 'eq' && c.values.length !== 1) || new Set(c.values).size !== c.values.length
        || c.values.some(v => !source.options.includes(v)) || !q.prerequisites.includes(c.questionId)) throw new Error('条件必须引用真实选项并纳入依赖。');
    }
    for (const id of q.prerequisites) {
      const source = s.questions.find(p => p.id === id);
      if (!source) throw new Error('快照存在未知依赖。');
      if (stages.length && stages.findIndex(stage => stage.id === source.stageId) > stages.findIndex(stage => stage.id === q.stageId)) throw new Error('不能依赖未来阶段。');
    }
  }
  branchStates(s);
}
export function editAnswer(s: Snapshot, id: string): Snapshot {
  requireOpen(s);
  if (!s.questions.some(q => q.id === id && q.answer !== undefined)) throw new Error('只能修改已答问题。');
  const affected = new Set([id]);
  let size = 0;
  while (size !== affected.size) {
    size = affected.size;
    s.questions.forEach(q => { if (q.prerequisites.some(p => affected.has(p))) affected.add(q.id); });
  }
  const stages = new Set(s.questions.filter(q => affected.has(q.id)).map(q => q.stageId));
  return { ...reopen(s), flowVersion: 2, questions: s.questions.map(q => {
    if (!affected.has(q.id)) return q;
    const { answer: _a, answeredAt: _at, answerKind: _kind, ...rest } = q;
    return rest;
  }), stages: s.stages?.map(stage => stages.has(stage.id) ? { ...stage, reviewed: false } : stage) };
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
    const appended = readView(ctx);
    if (JSON.stringify(appended.owner) !== JSON.stringify(actual.owner)
      || appended.snapshot?.id !== snapshot.id || appended.snapshot.revision !== snapshot.revision) {
      throw new Error('保存期间会话或分支变化；状态已写入原分支，本次操作未在当前分支完成。');
    }
    publishTaskStatus(ctx, appended.snapshot);
    await writeMirror(snapshot);
    const saved = readView(ctx);
    if (saved.token !== appended.token || JSON.stringify(saved.owner) !== JSON.stringify(actual.owner)
      || saved.snapshot?.id !== snapshot.id || saved.snapshot.revision !== snapshot.revision) {
      throw new Error('保存期间会话或分支变化；状态已写入原分支，本次操作未在当前分支完成。');
    }
    return saved;
  });
}
export function publishTaskStatus(ctx: ExtensionContext, s?: Snapshot): void {
  const status: GrillTaskStatus | undefined = active(s) ? { kind: GRILL_TASK_STATUS_KEY, version: 1,
    sessionId: s!.id, revision: s!.revision, status: s!.status as 'open' | 'paused', title: s!.query,
    ...(s!.feedback?.length ? { hasFeedback: true } : {}) } : undefined;
  ctx.ui?.setStatus?.(GRILL_TASK_STATUS_KEY, status ? JSON.stringify(status) : undefined);
}
export function summary(s?: Snapshot): unknown {
  if (!s) return { status: 'none' };
  return {
    session_id: s.id, revision: s.revision, status: s.status, query: s.query,
    questions: s.questions.map(q => ({ id: q.id, question: q.question, options: q.options,
      recommendation: q.recommendation, recommendation_reason: q.recommendationReason,
      prerequisites: q.prerequisites, answer: q.answer, answer_kind: q.answerKind, stage_id: q.stageId,
      when: q.when?.map(c => ({ question_id: c.questionId, op: c.op, values: c.values })) })),
    frontier: frontier(s).map(q => q.id), remaining: s.questions.filter(q => branchStates(s)[q.id] !== 'inactive' && q.answer === undefined).length,
    stages: s.stages, requirements_complete: s.requirementsComplete, scope_changes: s.scopeChanges,
    branch_states: branchStates(s), checkpoint: s.checkpoint, feedback: s.feedback,
    boundary: s.boundary, approved_at: s.approvedAt, confirmation: s.confirmation ?? 'required',
    detail_tool: 'grill_clarify({mode:"status"}) 只读完整状态；未答题用 grill_clarify 批量提问并自动推进。已答后由真实人工范围判断，或用 grill_confirm 确认完整边界；暂停可正常讨论及只读查事实，不得推进或实施；用户可在界面继续/结束，或明确说恢复任务。',
  };
}

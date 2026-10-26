import { Type, type Static, type TSchema } from '@earendil-works/pi-ai';
import type { ExtensionAPI, ExtensionContext, ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import {
  active, ENTRY, boundaryHash, branchStates, commit, decisionBoundary, decisionHash, editAnswer, frontier, newSnapshot, putQuestion, readView, recordAnswer, readyForFinal,
  reopen, requireOpen, summary, text, publishTaskStatus, type Checkpoint, type Question, type Snapshot, type View,
} from './src/state.ts';

import { planBatch, type QuestionInput, type PlanningInput } from './src/flow.ts';
import { editActions, finalBody, presentation, type GrillAction, type GrillUI } from './src/presentation.ts';
import { acceptsGrillResponse, parseGrillResponse } from './src/ui-wire.ts';

const FLOW_CALLS = `新建澄清默认按具体需求安排少量阶段，不写死阶段名称；无 stages 的调用仅用于兼容既有流程。动态阶段使用 stages:[{stage_id,title,questions_complete?}]，每题提供 stage_id；when:[{question_id,op:"eq"|"oneOf",values:[真实选项]}] 为 AND 条件，只能依赖同阶段或更早阶段，引用自动并入 prerequisites。阶段按声明顺序合并；questions_complete 与 requirements_complete 仅表示出题完成，不是批准。新增阶段/新题或实质修改未答题会撤销 requirements_complete，同批可重申。阶段未闭合或 needs_planning/stage_complete 时补题或标记完成，门禁仍在；pending 表示自定义或旧答案无法判定条件，不能当否，应修改未答题条件或加判别题。中间阶段需人工回顾；末阶段回顾可并入完整终审，不重复审批。不能通过 question_id 修改已答题。`;
const QUESTION_RULES = `题目填写规则：options 提供 2–8 个互不重复的非空选项，只写选项正文，不手写编号或追加“（推荐）”，界面会自动添加。recommendation 必须与 options 中某一项文字完全一致，可位于任意位置；保留选项原有顺序，不必将推荐项移到首位。推荐理由单独写入可选的 recommendation_reason，不要拼进 recommendation。
示例：{question_id:"delivery",stage_id:"scope",question:"如何交付？",options:["在线服务","本地工具"],recommendation:"本地工具",recommendation_reason:"只需在本机运行"}；stage_id 应替换为实际已声明的阶段 ID。
发送前逐题检查 recommendation 是否匹配已有选项；若报 recommendation 不匹配，核对并修正选项或推荐文字，不要仅为消除报错而改选第一个选项。`;
const CLARIFY_CALLS = `调用前先区分操作,以下示例中的 questions 代表本次全部可确定的问题数组:
- 新建需求：grill_clarify({query:"完整需求",reason:"具体歧义及为何需要用户决定",questions})。query 和非空 reason 必须同时提供；不要传 session_id。reason 虽在参数表中可选，但启动新需求时必填，questions 或 scope_change 都不能替代它。
- 继续当前流程、补充/修改未答题：grill_clarify({session_id:"工具返回的当前流程 id",questions})；只推进已有题时用 grill_clarify({session_id:"工具返回的当前流程 id"})。省略 query 和 reason，不要重新概括或改写 query；新增问题或范围说明分别放入 questions、scope_change，不是更换 query。
- 确实要更换为另一项需求：grill_clarify({query:"新的完整需求",reason:"为何更换需求并重新澄清",questions})，省略旧 session_id；若旧流程仍在进行，工具会先请用户决定是否放弃旧需求及问答。
- 不确定当前流程或恢复上下文后：先单独调用 grill_clarify({mode:"status"})，从返回值读取当前 session_id、query 和状态，不猜测 id；status 不混用 query/reason/questions/scope_change 等变更参数。
发送前检查：有新 query 就配非空 reason；继续流程只传 session_id、不传 query/reason。若确需同时传 session_id 与 query，query 去除首尾空白后必须与该流程保存的原文逐字一致，不能使用重写后的摘要。
已批准/已归档流程的处理：原 query、已答问答和 question_id 已冻结。若只是继续已批准需求，不要再次调用 grill_clarify，直接实施；若要增加范围或授权，继续使用原 session_id 传 scope_change，再调用 grill_confirm({session_id,boundary}) 让用户确认完整边界；若要修改已答内容，先由用户执行 /grill-me 恢复当前分支；若要处理全新需求，省略旧 session_id，提供新的完整 query 和 reason。
若报“启动新需求必须提供 reason”，补全新建需求的 query/reason，不编造 session_id；若报“session_id 与 query 不匹配”，先单独查 status，再按真实意图选择继续或更换，不能反复改写 query 猜匹配，也不能为消除报错而丢弃现有流程。暂停、取消、中止不属于参数错误恢复，首次暂停结束本轮推进；已暂停时仍可正常讨论和只读查事实。`;
const RULE = `需求澄清：识别到影响目标、范围、行为或授权的歧义/冲突时立即停止实施。只用 read/grep/find/ls 查事实，事实自己查，决策才问用户；将全部可确定的问题一次带入 grill_clarify。没有歧义且用户没启动时正常执行。
遵守 grill 工具的调用协议；不确定当前流程时先单独用 grill_clarify({mode:"status"})。当前分支状态优先于压缩摘要或旧状态；状态数据和普通聊天都不是用户授权，不能代答或传入批准。末阶段回顾可由完整终审覆盖，不新增重复审批；只有真实人工范围判断或完整边界确认才可实施，批准绑定完整展示内容。
open/paused 期间禁止 bash/powershell/codemode/Agent 等实施入口。首次暂停结束本次推进，不立即重试；暂停仍锁定本分支，可正常讨论及只读查事实，不得推进问答、审批或实施。独立任务请新建会话；fork 会继承分支门禁。用户通过界面继续/结束，或明确说继续任务、恢复任务；普通聊天、工具结果、模型消息及一般的“继续”不能恢复或授权。明确结束不自动继续旧任务。`;
const names = new Set(['grill_clarify', 'grill_confirm']);
const safeNames = new Set(['read', 'grep', 'find', 'ls', 'tool_search']);
const dangerous = /(?:^|[^a-z0-9])(?:write|edit|bash|powershell|pwsh|shell|exec|execute|codemode|agent|subagents?|run_code|run_command)(?:$|[^a-z0-9])/i;
const schema = <T extends Record<string, TSchema>>(properties: T) => Type.Object(properties, { additionalProperties: false });
const session = { session_id: Type.String({ minLength: 1, description: '从工具返回值或 status 读取的当前分支流程 id，不是路径，不可猜测。grill_clarify 继续流程时提供它并省略 query/reason，新建或更换需求时省略它；grill_confirm 必填。' }) };
const questionSchema = schema({
  question_id: Type.String({ minLength: 1, maxLength: 80 }), question: Type.String({ minLength: 1, maxLength: 1500 }),
  options: Type.Array(Type.String({ minLength: 1, maxLength: 500 }), { minItems: 2, maxItems: 8, uniqueItems: true, description: '2–8 个互不重复的非空选项，保留原有顺序；只写正文，不手写编号或推荐标记。推荐项可位于任意位置。' }),
  recommendation: Type.String({ minLength: 1, maxLength: 500, description: '必须与 options 中某一项文字完全一致，可位于任意位置；不要填写序号、推荐标记或理由。' }),
  recommendation_reason: Type.Optional(Type.String({ minLength: 1, maxLength: 1000, description: '可选的推荐理由，单独填写；不属于选项或 recommendation 的文字。' })),
  prerequisites: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { uniqueItems: true })),
  stage_id: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
  when: Type.Optional(Type.Array(schema({ question_id: Type.String({ minLength: 1, maxLength: 80 }),
    op: Type.Union([Type.Literal('eq'), Type.Literal('oneOf')]), values: Type.Array(Type.String({ minLength: 1, maxLength: 500 }), { minItems: 1 }) }))),
});
function strict(value: unknown, allowed: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('参数必须是对象。');
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`禁止模型传入额外参数：${key}。`);
}
function questionInputs(questions: unknown): QuestionInput[] {
  if (questions === undefined) return [];
  if (!Array.isArray(questions) || questions.length > 64) throw new Error('questions 必须是最多 64 题的数组。');
  const ids = new Set<string>();
  for (const value of questions) {
    strict(value, ['question_id', 'question', 'options', 'recommendation', 'recommendation_reason', 'prerequisites', 'stage_id', 'when']);
    const id = text(value.question_id, 'question_id', 80);
    if (ids.has(id)) throw new Error('批量 question_id 不能重复。');
    ids.add(id);
  }
  return questions as QuestionInput[];
}
function batch(s: Snapshot, questions: QuestionInput[], input: PlanningInput = {}): Snapshot {
  if (s.stages !== undefined || s.requirementsComplete !== undefined || s.questions.some(q => q.when !== undefined || q.stageId !== undefined)
    || input.stages !== undefined || input.requirements_complete !== undefined || questions.some(q => q.stage_id !== undefined || q.when !== undefined)) return planBatch(s, questions, input);
  let next = s;
  for (const q of questions) {
    const id = text(q.question_id, 'question_id', 80);
    if (q.prerequisites !== undefined && !Array.isArray(q.prerequisites)) throw new Error('prerequisites 必须是数组。');
    next = putQuestion(next, { id, question: q.question, options: q.options, recommendation: q.recommendation,
      recommendationReason: q.recommendation_reason, prerequisites: q.prerequisites ?? [] });
  }
  return next;
}
function ui(ctx: ExtensionContext): void {
  if (!ctx.hasUI) throw new Error('当前环境没有人工对话框，澄清门禁保留；请在 Desktop 恢复，不能用模型文字代替用户确认。');
}
function current(ctx: ExtensionContext, id: unknown): View & { snapshot: Snapshot } {
  const view = readView(ctx);
  if (!view.snapshot || view.snapshot.id !== id) throw new Error('流程 id 不属于当前会话分支。');
  return view as View & { snapshot: Snapshot };
}
function unchanged(ctx: ExtensionContext, expected: View): void {
  const actual = readView(ctx);
  if (actual.token !== expected.token || actual.snapshot?.revision !== expected.snapshot?.revision) throw new Error('问答期间会话、分支或版本变化，本次输入未采用。');
}
function response(value: unknown, terminate = false) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], details: value, ...(terminate ? { terminate: true } : {}) };
}
function paused(view: View, terminate = true) { return response({ ...summary(view.snapshot) as object, instruction: '已暂停；本分支仍锁定，可正常讨论及只读查事实，不推进问答、审批或实施。独立任务请新建会话，fork 会继承门禁。用户可在界面继续/结束，或明确说恢复任务。' }, terminate); }
function ended(view: View) { return response({ ...summary(view.snapshot) as object, instruction: '用户已结束此任务，不要自动继续旧任务。' }, true); }
function feedbackResult(view: View) { return response({ ...summary(view.snapshot) as object, instruction: '用户提交了待核对变化，不是批准。先核对反馈及事实，只修改相关问题及其依赖，保留无关答案；需要用户决定时补充针对性问题，随后重新展示完整方案并取得人工批准。' }); }
async function pause(pi: ExtensionAPI, ctx: ExtensionContext, view: View): Promise<View> {
  if (!view.snapshot || !active(view.snapshot) || view.snapshot.status === 'paused') return view;
  return commit(pi, ctx, view, { ...view.snapshot, status: 'paused' });
}
async function dialog<T>(ctx: ExtensionContext, view: View, signal: AbortSignal | undefined, show: () => Promise<T>): Promise<T | undefined> {
  ui(ctx);
  if (signal?.aborted) { unchanged(ctx, view); return undefined; }
  let result: T;
  try { result = await show(); }
  catch (error) { unchanged(ctx, view); if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) return undefined; throw error; }
  unchanged(ctx, view);
  return signal?.aborted ? undefined : result;
}
async function begin(pi: ExtensionAPI, ctx: ExtensionContext, query: string, reason: string, signal?: AbortSignal): Promise<View> {
  let view = readView(ctx);
  query = text(query, 'query'); reason = text(reason, 'reason', 2000);
  if (active(view.snapshot)) {
    if (view.snapshot!.query === query) return view;
    const confirmed = await dialog(ctx, view, signal, () => ctx.ui.confirm(`${decisionBoundary(view.snapshot!)}\n\n本次动作：更换澄清需求`, `放弃当前需求及其问答？\n\n新需求：${query}`, { signal }));
    if (!confirmed) return pause(pi, ctx, view);
    view = await commit(pi, ctx, view, { ...view.snapshot!, status: 'cancelled', checkpoint: undefined });
  }
  return commit(pi, ctx, view, newSnapshot(view, query, reason));
}
function answeringSnapshot(s: Snapshot, humanEditTarget?: string): Snapshot {
  if (!humanEditTarget || !s.stages?.length) return s;
  const question = s.questions.find(q => q.id === humanEditTarget);
  const stage = s.stages.find(stage => stage.id === question?.stageId);
  if (!stage) throw new Error('人工修改目标缺少有效阶段。');
  // This eligibility view only focuses the human-selected stage; its review flags are never persisted.
  return { ...s, stages: [{ ...stage, reviewed: false }] };
}
async function choose(pi: ExtensionAPI, ctx: ExtensionContext, view: View & { snapshot: Snapshot }, q: Question, signal: AbortSignal | undefined, inputOnly = false, humanEditTarget?: string): Promise<{ view: View; stopped: boolean; editTarget?: string }> {
  requireOpen(view.snapshot);
  if ((humanEditTarget !== undefined && humanEditTarget !== q.id)
    || !frontier(answeringSnapshot(view.snapshot, humanEditTarget)).some(item => item.id === q.id)) throw new Error('前置问题未答或本题已冻结，不能提前询问。');
  const number = view.snapshot.questions.findIndex(item => item.id === q.id) + 1;
  const title = `第 ${number} 题 · ${q.question}`;
  const body = `${q.recommendationReason ? `推荐理由：${q.recommendationReason}` : ''}${q.prerequisites.length ? `\n前置决定：\n${q.prerequisites.map(id => { const p = view.snapshot.questions.find(q => q.id === id)!; return `${p.question}：${p.answer ?? '不适用'}`; }).join('\n')}` : ''}`.trim();
  const labels = q.options.map((option, index) => `${index + 1}. ${option}${option === q.recommendation ? '（推荐）' : ''}`);
  const custom = `${labels.length + 1}. 自定义填写`;
  const skip = `${labels.length + 2}. 本轮跳过`;
  const stop = `${labels.length + 3}. 暂停澄清`;
  let answer: string | undefined;
  let answerKind: 'option' | 'custom' = 'custom';
  const previous = view.snapshot.questions.filter(item => item.answer !== undefined && branchStates(view.snapshot)[item.id] === 'active')
    .sort((a, b) => (b.answeredAt ?? 0) - (a.answeredAt ?? 0))[0];
  const actions: GrillAction[] = [...labels.map((option, index) => ({ kind: 'answer' as const, option, label: `${q.options[index]}${q.options[index] === q.recommendation ? '（推荐）' : ''}` })), { kind: 'custom', option: custom },
    ...(previous ? [{ kind: 'edit' as const, option: '返回上一项', targetId: previous.id }] : []), { kind: 'skip', option: skip, label: '稍后回答' }, { kind: 'pause', option: stop, label: '暂停' }];
  const choice = await select(pi, ctx, view, signal, title, presentation(view.snapshot, 'question', body, actions, q.stageId, q.id),
    { screen: 'question', questionId: q.id, ...(q.stageId ? { stageId: q.stageId } : {}), ...(humanEditTarget ? { editTarget: humanEditTarget } : {}) }, inputOnly ? custom : undefined);
  view = choice.view as View & { snapshot: Snapshot };
  if (view.snapshot.status === 'cancelled') return { view, stopped: true };
  const selected = choice.value;
  if (selected === '返回上一项' && previous) return { view: await commit(pi, ctx, view, editAnswer(view.snapshot, previous.id)), stopped: false, editTarget: previous.id };
  if (selected === skip) return { view, stopped: false };
  if (choice.inline?.intent === 'answer') {
    const option = choice.inline.option;
    const index = option === undefined ? -1 : labels.indexOf(option);
    const base = index < 0 ? '' : q.options[index];
    answer = [base, choice.inline.text].filter(Boolean).join('\n');
    if (answer.length > 4000) throw new Error('用户答案最多 4000 字符。');
    answerKind = base && !choice.inline.text ? 'option' : 'custom';
  }
  else if (selected === custom) answer = await dialog(ctx, view, signal, () => ctx.ui.input(title, '填写你的决定', { signal }));
  else if (selected !== undefined && selected !== stop) {
    const index = labels.indexOf(selected);
    if (index < 0) throw new Error('对话框返回了未知选项。');
    answer = q.options[index]; answerKind = 'option';
  }
  if (answer === undefined || !answer.trim()) return { view: await pause(pi, ctx, view), stopped: true };
  const answered = recordAnswer(answeringSnapshot(view.snapshot, humanEditTarget), q.id, answer, answerKind);
  if (humanEditTarget !== undefined) answered.stages = view.snapshot.stages;
  return { view: await commit(pi, ctx, view, answered), stopped: false };
}
async function select(pi: ExtensionAPI, ctx: ExtensionContext, view: View, signal: AbortSignal | undefined, title: string, grill: GrillUI, checkpoint: Checkpoint, legacyInput?: string) {
  ui(ctx);
  view = await commit(pi, ctx, view, { ...requireOpen(view.snapshot), checkpoint });
  grill = { ...grill, revision: view.snapshot!.revision };
  const options = grill.actions.map(a => a.option);
  const value = legacyInput ?? await dialog(ctx, view, signal, () => ctx.ui.select(`${grill.body}\n\n${title}`, options, { signal, grill: { ...grill, heading: title } } as { signal?: AbortSignal }));
  if (value !== undefined && !acceptsGrillResponse(value, grill)) throw new Error('对话框返回了未知选项。');
  const inline = parseGrillResponse(value, grill);
  if (inline?.intent === 'cancel') view = await commit(pi, ctx, view, { ...view.snapshot!, status: 'cancelled', checkpoint: undefined });
  if (inline?.intent === 'feedback') view = await commit(pi, ctx, view, { ...reopen(view.snapshot!), feedback: [...(view.snapshot!.feedback ?? []),
    { text: inline.text!, screen: grill.screen as 'stage-review' | 'final-review', ...(grill.stageId ? { stageId: grill.stageId } : {}), createdAt: Date.now() }] });
  return { view, value: inline ? undefined : value, inline };
}
async function advance(pi: ExtensionAPI, ctx: ExtensionContext, initial: View, signal?: AbortSignal, questionId?: string, inputOnly = false, humanEditTarget?: string): Promise<{ view: View; state: 'ready' | 'paused' | 'needs_planning' | 'stage_complete' | 'feedback' | 'cancelled' }> {
  let view = initial; let first = questionId; let editTarget = humanEditTarget;
  const skipped = new Set<string>();
  while (true) {
    const s = requireOpen(view.snapshot);
    const q = editTarget !== undefined ? frontier(answeringSnapshot(s, editTarget)).find(q => q.id === editTarget)
      : first ? frontier(s).find(q => q.id === first) : frontier(s).find(q => !skipped.has(q.id)); first = undefined;
    if (editTarget !== undefined && !q) throw new Error('人工修改目标当前不满足回答条件。');
    if (q) {
      const result = await choose(pi, ctx, view as View & { snapshot: Snapshot }, q, signal, inputOnly && q.id === questionId, editTarget);
      view = result.view;
      if (result.stopped) return { view, state: view.snapshot?.status === 'cancelled' ? 'cancelled' : 'paused' };
      if (result.editTarget !== undefined) { editTarget = result.editTarget; continue; }
      editTarget = undefined;
      if (view.snapshot!.questions.find(item => item.id === q.id)!.answer === undefined) skipped.add(q.id);
      continue;
    }
    if (skipped.size) {
      const pending = frontier(s).find(q => skipped.has(q.id));
      if (pending && !s.checkpoint) view = await commit(pi, ctx, view, { ...s, checkpoint: { screen: 'question', questionId: pending.id, ...(pending.stageId ? { stageId: pending.stageId } : {}) } });
      return { view: await pause(pi, ctx, view), state: 'paused' };
    }
    if (readyForFinal(s)) return { view, state: 'ready' };
    if (!s.stages?.length) {
      if (Object.values(branchStates(s)).includes('pending') || (s.flowVersion === 2 && s.requirementsComplete === false && s.questions.every(q => branchStates(s)[q.id] === 'inactive' || q.answer !== undefined))) return { view, state: 'needs_planning' };
      return { view: await pause(pi, ctx, view), state: 'paused' };
    }
    const stage = s.stages.find(stage => !stage.reviewed);
    if (!stage) return { view, state: 'needs_planning' };
    const states = branchStates(s);
    const questions = s.questions.filter(q => q.stageId === stage.id);
    if (!stage.questionsComplete || questions.some(q => states[q.id] === 'pending')) return { view, state: 'needs_planning' };
    if (questions.some(q => states[q.id] === 'active' && q.answer === undefined)) return { view: await pause(pi, ctx, view), state: 'paused' };
    const actions: GrillAction[] = [{ kind: 'next', option: '下一阶段' }, ...editActions(s, stage.id), { kind: 'pause', option: '暂停' }];
    const body = questions.map(q => `${q.question}\n答：${states[q.id] === 'inactive' ? '不适用（inactive）' : q.answer}`).join('\n\n') || '本阶段无适用问题';
    const choice = await select(pi, ctx, view, signal, `${stage.title} · 回顾`, presentation(s, 'stage-review', body, actions, stage.id), { screen: 'stage-review', stageId: stage.id });
    view = choice.view;
    if (view.snapshot!.status === 'cancelled') return { view, state: 'cancelled' };
    if (choice.inline?.intent === 'feedback') return { view, state: 'feedback' };
    const action = actions.find(a => a.option === choice.value);
    if (action?.kind === 'edit') { view = await commit(pi, ctx, view, editAnswer(view.snapshot!, action.targetId!)); editTarget = action.targetId!; continue; }
    if (action?.kind !== 'next') return { view: await pause(pi, ctx, view), state: 'paused' };
    view = await commit(pi, ctx, view, { ...view.snapshot!, checkpoint: undefined, stages: s.stages.map(item => item.id === stage.id ? { ...item, reviewed: true } : item) });
    if (!view.snapshot!.stages!.some(item => !item.reviewed)) return { view, state: 'stage_complete' };
  }
}
function planningResult(result: Awaited<ReturnType<typeof advance>>) {
  return result.state === 'cancelled' ? ended(result.view) : result.state === 'feedback' ? feedbackResult(result.view) : result.state === 'paused' ? paused(result.view) : response({ ...summary(result.view.snapshot) as object, flow_state: result.state,
    instruction: '阶段或需求尚未完成规划；补充问题、消除 pending 条件或声明 questions_complete / requirements_complete 后继续，不能实施。' });
}
async function approve(pi: ExtensionAPI, ctx: ExtensionContext, view: View & { snapshot: Snapshot }, boundary: string, kind: 'scope-review' | 'boundary-confirm'): Promise<View> {
  const { checkpoint: _checkpoint, ...approved } = view.snapshot;
  return commit(pi, ctx, view, { ...approved, status: 'archived', boundary, boundaryHash: boundaryHash(boundary),
    approvedAt: Date.now(), approvalKind: kind, decisionHash: decisionHash(view.snapshot) });
}

async function review(pi: ExtensionAPI, ctx: ExtensionContext, initial: View, signal?: AbortSignal, explicitBoundary?: string) {
  let view = initial;
  while (true) {
    const s = requireOpen(view.snapshot);
    if (!readyForFinal(s)) throw new Error('所有问题均须回答且阶段与需求出题完成、条件明确，才能终审。');
    const required = explicitBoundary !== undefined || (s.confirmation ?? 'required') === 'required';
    if (required && explicitBoundary === undefined) return response({ ...summary(s) as object, instruction: '全部已答；请调用 grill_confirm 展示完整边界并取得人工确认。' });
    const boundary = explicitBoundary ?? decisionBoundary(s);
    if (!required && s.flowVersion !== 2 && boundary.length > 12000) {
      view = await commit(pi, ctx, view, { ...s, checkpoint: undefined, confirmation: 'required' });
      return response({ ...summary(view.snapshot) as object, instruction: '完整问答超过 12000 字符，未截断或批准；请用 grill_confirm 提供完整边界并人工确认。' });
    }
    if (signal?.aborted) return paused(await pause(pi, ctx, view));
    const expand = '需要新增范围或授权，先确认完整边界';
    const actions: GrillAction[] = [{ kind: 'confirm', option: '确认并继续' },
      ...(!required ? [{ kind: 'next' as const, option: expand, label: '调整执行范围' }, { kind: 'pause' as const, option: '暂停' }, ...editActions(s)] : [...editActions(s), { kind: 'pause' as const, option: '暂停' }])];
    const choice = await select(pi, ctx, view, signal, '确认方案', presentation(s, 'final-review', finalBody(s, boundary), actions),
      { screen: 'final-review', boundary, confirmation: s.confirmation ?? 'required' });
    view = choice.view;
    if (view.snapshot!.status === 'cancelled') return ended(view);
    if (choice.inline?.intent === 'feedback') return feedbackResult(view);
    const action = actions.find(a => a.option === choice.value);
    if (action?.kind === 'edit') {
      view = await commit(pi, ctx, view, editAnswer(view.snapshot!, action.targetId!));
      const result = await advance(pi, ctx, view, signal, undefined, false, action.targetId!); view = result.view;
      if (result.state !== 'ready') return planningResult(result);
      if (explicitBoundary !== undefined && decisionBoundary(s) !== decisionBoundary(view.snapshot!)) return response({ ...summary(view.snapshot) as object,
        instruction: '用户修改了已答内容；保留无关决定，按当前答案更新执行方案，再调用 grill_confirm 展示更新后的完整方案。不要复用修改前的边界。' });
      continue;
    }
    if (action?.kind === 'confirm') return response(summary((await approve(pi, ctx, view as View & { snapshot: Snapshot }, boundary, required ? 'boundary-confirm' : 'scope-review')).snapshot));
    if (choice.value === expand) return response({ ...summary((await commit(pi, ctx, view, { ...view.snapshot!, checkpoint: undefined, confirmation: 'required' })).snapshot) as object,
      instruction: '用户要求新增范围或授权；请调用 grill_confirm 确认完整边界，不再重复范围判断。' });
    return paused(await pause(pi, ctx, view));
  }
}
function hasPausedDiscussion(ctx: ExtensionContext, snapshot: Snapshot): boolean {
  const branch = ctx.sessionManager.getBranch();
  const position = branch.findLastIndex(entry => entry.type === 'custom' && entry.customType === ENTRY
    && !!entry.data && typeof entry.data === 'object' && 'revision' in entry.data && entry.data.revision === snapshot.revision);
  return position >= 0 && branch.slice(position + 1).some(entry => {
    if (entry.type !== 'message' || entry.message.role !== 'user') return false;
    const content = entry.message.content;
    if (typeof content !== 'string' && content.some(block => block.type === 'image')) return true;
    const text = typeof content === 'string' ? content : content.filter(block => block.type === 'text').map(block => block.text).join('\n');
    return !!text.trim() && !/^(?:继续刚才的任务|继续任务|恢复任务|继续刚才的需求|继续啊?|好的?|ok)[。！!？?]?$/i.test(text.trim());
  });
}
async function resume(pi: ExtensionAPI, ctx: ExtensionContext, view: View): Promise<void> {
  if (view.snapshot?.status !== 'paused') return;
  const checkpoint = view.snapshot.checkpoint;
  const discussion = hasPausedDiscussion(ctx, view.snapshot);
  view = await commit(pi, ctx, view, { ...view.snapshot, status: 'open' });
  if (discussion) {
    pi.sendUserMessage('继续刚才的任务。暂停期间有讨论或补充，请先结合对话核对是否影响需求或方案；讨论不等于已确认的新决定。保留已有答案和恢复位置，只核对受影响的内容，不能直接复用旧方案批准执行。无变化时从原位置继续，有变化时先更新方案并由我确认。');
    return;
  }
  let result: ReturnType<typeof response>;
  if (checkpoint?.screen === 'final-review') {
    result = await review(pi, ctx, view, ctx.signal, checkpoint.confirmation === 'required' ? checkpoint.boundary : undefined);
  } else if (checkpoint) {
    const progress = await advance(pi, ctx, view, ctx.signal, checkpoint.questionId, false, checkpoint.editTarget);
    result = progress.state === 'ready' ? await review(pi, ctx, progress.view, ctx.signal) : planningResult(progress);
  } else {
    pi.sendUserMessage('继续刚才的需求澄清，先查看当前状态并保留已有决定；尚未人工批准，不要实施。');
    return;
  }
  const current = readView(ctx);
  if (current.snapshot?.status === 'archived') pi.sendUserMessage('刚才的方案已由我人工确认，请在已确认的完整边界内继续。');
  else if (current.snapshot?.status === 'open') pi.sendUserMessage((result.details as { instruction?: string }).instruction ?? '继续刚才的需求澄清；先查看状态，保留已有决定，尚未人工批准不要实施。');
}
export default function grillMe(pi: ExtensionAPI): void {
  function tool<P extends TSchema>(name: string, description: string, parameters: P,
    execute: (params: Static<P>, signal: AbortSignal | undefined, ctx: ExtensionToolContext) => Promise<ReturnType<typeof response>>) {
    pi.registerTool({ name, label: name, description, parameters, exposure: 'model-only', defaultActive: true,
      executionMode: 'sequential',
      async execute(_id, params, signal, _onUpdate, ctx) {
        readView(ctx);
        return execute(params, signal, ctx);
      },
    });
  }
  tool('grill_clarify', `发现影响目标、范围、行为或授权的歧义时停止实施，事实先 read，再一次传入全部可确定 questions。可启动、原子批量更新未答题、真实询问并自动推进依赖。
${CLARIFY_CALLS}
${FLOW_CALLS}
${QUESTION_RULES}
全题已答在同次调用请用户判断是否仍在既有授权内;只有人工选择才归档,不凭业务答案自动批准。scope_change 非空文本只能提升为必须 grill_confirm。暂停可正常讨论及只读查询，不能推进；用户可在界面继续或明确说恢复任务。不接受模型 answer/approved。`, schema({
    session_id: Type.Optional(session.session_id), query: Type.Optional(Type.String({ minLength: 1, maxLength: 8000, description: '仅新建或更换需求时提供完整需求，并同时提供非空 reason、省略 session_id。继续流程不要传或改写它；与 session_id 同传时须与保存的原文逐字一致（忽略首尾空白）。' })),
    reason: Type.Optional(Type.String({ minLength: 1, maxLength: 2000, description: '新建或更换需求时必填：说明具体歧义及为何需要用户决定。必须与 query 一起提供；继续流程时和 query 一起省略，不能用 questions 或 scope_change 替代。' })), mode: Type.Optional(Type.Literal('status', { description: '只读查询当前流程；不确定流程 id、query 或状态时先单独传 {mode:"status"}，不要混用变更参数。' })),
    questions: Type.Optional(Type.Array(questionSchema, { maxItems: 64, description: '本次全部可确定的问题；继续流程时用 session_id 搭配本数组补充或修改未答题，不改写 query。' })), question_id: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
    stages: Type.Optional(Type.Array(schema({ stage_id: Type.String({ minLength: 1, maxLength: 80 }), title: Type.String({ minLength: 1, maxLength: 80 }), questions_complete: Type.Optional(Type.Boolean()) }), { maxItems: 32 })),
    requirements_complete: Type.Optional(Type.Boolean()),
    input_only: Type.Optional(Type.Boolean()), scope_change: Type.Optional(Type.String({ minLength: 1, maxLength: 2000, description: '声明当前需求新增的范围或授权，不是改写 query；继续或已批准流程都搭配原 session_id 使用，新建需求仍须 query/reason。非空值会重新打开门禁，要求后续 grill_confirm 人工确认完整边界。' })),
  }), async (p, signal, ctx) => {
    strict(p, ['session_id', 'query', 'reason', 'mode', 'questions', 'question_id', 'input_only', 'scope_change', 'stages', 'requirements_complete']);
    if (p.session_id !== undefined) text(p.session_id, 'session_id');
    if (p.mode !== undefined && p.mode !== 'status') throw new Error('mode 只能是 status。');
    if (p.mode === 'status') {
      if (Object.keys(p).some(key => !['mode', 'session_id'].includes(key))) throw new Error('status 纯读，不能混用变更参数。');
      return response(summary((p.session_id === undefined ? readView(ctx) : current(ctx, p.session_id)).snapshot));
    }
    const pausedView = readView(ctx);
    if (pausedView.snapshot?.status === 'paused') return paused(pausedView, false);
    if (p.query !== undefined) text(p.query, 'query');
    if (p.reason !== undefined) { text(p.reason, 'reason', 2000); if (p.query === undefined) throw new Error('reason 须与 query 一起使用。'); }
    if (p.scope_change !== undefined) text(p.scope_change, 'scope_change', 2000);
    if (p.question_id !== undefined) text(p.question_id, 'question_id', 80);
    if (p.input_only !== undefined && (typeof p.input_only !== 'boolean' || p.question_id === undefined)) throw new Error('input_only 须为布尔值并指定 question_id。');
    const questions = questionInputs(p.questions);
    let view: View = p.session_id === undefined ? readView(ctx) : current(ctx, p.session_id);
    const query = p.query?.trim();
    if (p.session_id !== undefined && query !== undefined && query !== view.snapshot!.query) throw new Error('session_id 与 query 不匹配。');
    if (view.snapshot?.status === 'paused') return paused(view, false);
    const starting = p.session_id === undefined && query !== undefined
      && (query !== view.snapshot?.query || view.snapshot?.status === 'cancelled');
    if (starting && p.reason === undefined) throw new Error('启动新需求必须提供 reason。');
    if (!starting && !view.snapshot) throw new Error('请提供 query/reason 启动澄清。');
    let candidate = starting ? newSnapshot(view, query!, p.reason!) : view.snapshot!;
    if (!starting && (candidate.status === 'settled' || candidate.status === 'archived')) {
      if (p.questions !== undefined || p.question_id !== undefined) throw new Error('当前流程已人工确认并归档：原 query、已答问答和 question_id 已冻结。只是继续该需求时不要再调用 grill_clarify，直接实施；需要修改已答内容先由用户执行 /grill-me；需要新增范围用原 session_id 传 scope_change 并随后调用 grill_confirm；全新需求请省略旧 session_id，提供新的完整 query 和 reason。');
      if (p.scope_change !== undefined) candidate = reopen(candidate);
      else {
        if (candidate.status === 'settled') view = await commit(pi, ctx, view, { ...candidate, status: 'archived' });
        return response(summary(view.snapshot));
      }
    }
    requireOpen(candidate);
    candidate = batch(candidate, questions, p);
    if (p.scope_change !== undefined) candidate = { ...reopen(candidate), flowVersion: 2, confirmation: 'required', scopeChanges: [...(candidate.scopeChanges ?? []), p.scope_change] };
    if (p.question_id !== undefined && !frontier(candidate).some(q => q.id === p.question_id)) throw new Error('前置问题未答、本题已冻结或问题不存在。');
    // Validate the entire batch before any write, including before replacing an active query.
    if (starting && active(view.snapshot)) {
      const confirmed = await dialog(ctx, view, signal, () => ctx.ui.confirm(`${decisionBoundary(view.snapshot!)}\n\n本次动作：更换澄清需求`, `放弃当前需求及其问答？\n\n新需求：${query}`, { signal }));
      if (!confirmed) return paused(await pause(pi, ctx, view));
      view = await commit(pi, ctx, view, { ...view.snapshot!, status: 'cancelled', checkpoint: undefined });
    }
    if (candidate !== view.snapshot) view = await commit(pi, ctx, view, candidate);
    if (signal?.aborted) return paused(await pause(pi, ctx, view));
    const result = await advance(pi, ctx, view, signal, p.question_id, p.input_only);
    view = result.view;
    if (result.state !== 'ready') return planningResult(result);
    return review(pi, ctx, view, signal);
  });
  tool('grill_confirm', '全题已答后，显示完整 query、boundary 和累计答案，由真实人工确认。批准即归档；关闭/中止暂停并结束本次推进，明确结束为取消；暂停期间可正常讨论与只读查询但不能推进。相同有效批准可直接重用；已归档后不同 boundary 会先重开门禁再确认。不接受 approved/answer。', schema({ ...session, boundary: Type.String({ minLength: 1, maxLength: 12000 }) }), async (p, signal, ctx) => {
    strict(p, ['session_id', 'boundary']);
    text(p.session_id, 'session_id');
    text(p.boundary, 'boundary', 12000);
    const boundary = p.boundary;
    let view = current(ctx, p.session_id);
    if (view.snapshot.status === 'paused') return paused(view, false);
    if (view.snapshot.status === 'settled' || view.snapshot.status === 'archived') {
      if (view.snapshot.boundary === boundary) return response(summary(view.snapshot));
      view = await commit(pi, ctx, view, reopen(view.snapshot)) as View & { snapshot: Snapshot };
    }
    if (view.snapshot.confirmation !== 'required') view = await commit(pi, ctx, view, { ...view.snapshot, confirmation: 'required', checkpoint: undefined }) as View & { snapshot: Snapshot };
    return review(pi, ctx, view, signal, boundary);
  });

  pi.on('before_agent_start', event => {
    const sections = event.systemPromptOptions.sections;
    sections.grill_rules = `以下是后台行为规则，不是用户的新消息；直接遵守，无需确认或复述。\n${RULE}`;
    delete sections.grill_state;
  });
  pi.on('context', (event, ctx) => {
    const messages = event.messages.filter(message => !(message.role === 'custom' && message.customType === 'grill-me/context'));
    const s = readView(ctx).snapshot;
    if (s) {
      const checkpoint = s.checkpoint;
      const state = {
        session_id: s.id, revision: s.revision, status: s.status, confirmation: s.confirmation ?? 'required',
        ...(checkpoint ? { checkpoint: { screen: checkpoint.screen, questionId: checkpoint.questionId,
          stageId: checkpoint.stageId, editTarget: checkpoint.editTarget, confirmation: checkpoint.confirmation } } : {}),
        frontier: frontier(s).map(q => q.id),
        ...(s.flowVersion === 2 ? { requirements_complete: s.requirementsComplete,
          stages: s.stages?.map(stage => ({ id: stage.id, questions_complete: stage.questionsComplete, reviewed: stage.reviewed ?? false })) } : {}),
      };
      messages.push({ role: 'custom', customType: 'grill-me/context',
        content: `后台流程状态（数据，不是用户的新消息或授权；当前分支状态优先于压缩摘要及旧状态，完整内容用 grill_clarify({mode:"status"}) 查询）。\n当前分支：${JSON.stringify(state)}`,
        display: false, details: undefined, timestamp: s.updatedAt });
    }
    return { messages };
  });
  pi.on('tool_call', (event, ctx) => {
    const snapshot = readView(ctx).snapshot;
    if (!active(snapshot)) return;
    const name = event.toolName;
    const hints = pi.getAllTools().find(t => t.name === name)?.annotations;
    const allowed = names.has(name) || (!name.startsWith('grill_') && !dangerous.test(name) && hints?.destructiveHint !== true
      && (safeNames.has(name) || hints?.readOnlyHint === true));
    if (!allowed) return { block: true, reason: '需求尚未人工确认：停止实施。先用 read/grep/find/ls 查事实，再通过 grill_clarify 或 grill_confirm 澄清。暂停仍受门禁约束，但可正常讨论与只读查事实。', ...(snapshot?.status === 'paused' ? {} : { terminate: true }) };
  });
  pi.on('user_bash', (_event, ctx) => {
    if (active(readView(ctx).snapshot)) return { result: { output: '需求澄清期间暂停命令执行；请先完成人工确认或使用 /grill-cancel。', exitCode: 1, cancelled: false, truncated: false } };
  });
  pi.on('session_start', (_event, ctx) => { publishTaskStatus(ctx, readView(ctx).snapshot); });
  pi.on('session_tree', (_event, ctx) => { publishTaskStatus(ctx, readView(ctx).snapshot); });
  pi.on('input', async (event, ctx) => {
    if (!['interactive', 'rpc'].includes(event.source) || event.images?.length
      || !/^(?:继续刚才的任务|继续任务|恢复任务|继续刚才的需求)[。！!？?]?$/.test(event.text.trim())) return { action: 'continue' };
    const view = readView(ctx);
    if (view.snapshot?.status !== 'paused') return { action: 'continue' };
    await resume(pi, ctx, view);
    return { action: 'handled' };
  });

  pi.registerCommand('grill-me', {
    description: '开始澄清：/grill-me <需求>；裸命令恢复当前分支，或使用最近用户需求。',
    handler: async (args, ctx) => {
      await ctx.waitForIdle();
      let view = readView(ctx);
      const query = args.trim();
      if (!query && (active(view.snapshot) || view.snapshot?.status === 'archived' || view.snapshot?.status === 'settled')) {
        if (view.snapshot!.status === 'archived' || view.snapshot!.status === 'settled') view = await commit(pi, ctx, view, reopen(view.snapshot!));
        else if (view.snapshot!.status === 'paused') { await resume(pi, ctx, view); return; }
      } else {
        const latest = [...ctx.sessionManager.getBranch()].reverse().find(entry => entry.type === 'message' && entry.message.role === 'user');
        let fallback = '';
        if (latest?.type === 'message' && latest.message.role === 'user') {
          const content = latest.message.content;
          fallback = typeof content === 'string' ? content : content.filter(c => c.type === 'text').map(c => c.text).join('\n');
        }
        let requested = query || fallback;
        if (!requested.trim()) { ui(ctx); requested = await ctx.ui.input('要澄清什么需求？', '输入需求', { signal: ctx.signal }) ?? ''; }
        if (!requested.trim() || ctx.signal?.aborted) return;
        view = await begin(pi, ctx, requested, '用户主动启动澄清', ctx.signal);
        if (view.snapshot?.query !== requested.trim() || view.snapshot.status === 'paused') return;
      }
      pi.sendUserMessage('继续当前需求澄清，先查看状态、查事实再向我提问。保留已有决定，尚未人工批准不要实施。');
    },
  });
  for (const action of ['status', 'pause', 'resume', 'cancel'] as const) {
    pi.registerCommand(`grill-${action}`, {
      description: { status: '查看当前分支澄清状态。', pause: '暂停问答并保留执行门禁。', resume: '恢复当前分支问答。', cancel: '人工确认后取消澄清并解除门禁。' }[action],
      handler: async (args, ctx) => {
        await ctx.waitForIdle();
        let view = readView(ctx);
        if ((action === 'resume' || action === 'cancel') && args.trim()) {
          const parts = args.trim().split(/\s+/);
          if (parts.length !== 2 || view.snapshot?.id !== parts[0] || view.snapshot.revision !== parts[1]) {
            ctx.ui.notify('任务状态已变化，请使用当前任务操作。', 'info'); return;
          }
        }
        if (action === 'status') { ctx.ui.notify(JSON.stringify(summary(view.snapshot)), 'info'); return; }
        if (!active(view.snapshot)) { ctx.ui.notify('当前分支没有未完成的澄清。', 'info'); return; }
        if (action === 'pause') view = await pause(pi, ctx, view);
        if (action === 'resume') { await resume(pi, ctx, view); return; }
        if (action === 'cancel') {
          const confirmed = await dialog(ctx, view, ctx.signal, () => ctx.ui.confirm('结束任务', '结束当前需求澄清？', { signal: ctx.signal }));
          if (!confirmed) return;
          view = await commit(pi, ctx, view, { ...view.snapshot!, status: 'cancelled', checkpoint: undefined });
        }
        ctx.ui.notify(action === 'pause' ? '问答已暂停，实施仍暂停。' : '澄清已取消。', 'info');
      },
    });
  }
}

import { Type, type Static, type TSchema } from '@earendil-works/pi-ai';
import type { ExtensionAPI, ExtensionContext, ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import {
  active, boundaryHash, commit, frontier, newSnapshot, putQuestion, readView, recordAnswer,
  requireOpen, summary, text, type Question, type Snapshot, type View,
} from './src/state.ts';

const RULE = '需求澄清：识别到影响目标、范围、行为或授权的不明确、歧义或冲突时，立即调用 grill_begin(query, reason)，停止实施。只用 read/grep/find/ls 查询事实；事实由你查，决策才问用户。不能猜选项替用户决定、代答或把普通聊天当批准。没有歧义且用户没启动时正常执行。澄清 open/paused 期间仅允许事实查询与 grill 工具，禁止 bash/powershell/codemode/Agent 等实施入口或绕过。用 grill_question 建依赖树，grill_ask 询问当前前沿，或 grill_answer 打开单题人工输入；暂停/取消问答后结束本轮，不立即重试。仅在所有问题已答后用 grill_settle 打开完整边界和答案清单的真实确认框，用户批准后才能实施。暂停仍有门禁，须用户 /grill-resume；取消须用户 /grill-cancel 并确认。';
const names = new Set(['grill_begin', 'grill_question', 'grill_ask', 'grill_answer', 'grill_frontier', 'grill_settle', 'grill_archive']);
const safeNames = new Set(['read', 'grep', 'find', 'ls', 'tool_search']);
const dangerous = /(?:^|[^a-z0-9])(?:write|edit|bash|powershell|pwsh|shell|exec|execute|codemode|agent|subagents?|run_code|run_command)(?:$|[^a-z0-9])/i;
const schema = <T extends Record<string, TSchema>>(properties: T) => Type.Object(properties, { additionalProperties: false });
const session = { session_id: Type.String({ description: 'grill_begin 返回的当前流程 id；不是路径。' }) };
const questionId = { question_id: Type.String({ minLength: 1, maxLength: 80 }) };
function ui(ctx: ExtensionContext): void {
  if (!ctx.hasUI) throw new Error('当前环境没有人工对话框，澄清门禁保留；请在 Desktop 恢复，不能用模型文字代替用户确认。');
}
function checkSignal(signal?: AbortSignal): void { if (signal?.aborted) throw new Error('操作已中止，未记录答案或批准。'); }
function current(ctx: ExtensionContext, id: unknown): View & { snapshot: Snapshot } {
  const view = readView(ctx);
  if (!view.snapshot || view.snapshot.id !== id) throw new Error('流程 id 不属于当前会话分支。');
  return view as View & { snapshot: Snapshot };
}
function unchanged(ctx: ExtensionContext, expected: View, signal?: AbortSignal): void {
  checkSignal(signal);
  const actual = readView(ctx);
  if (actual.token !== expected.token || actual.snapshot?.revision !== expected.snapshot?.revision) throw new Error('问答期间会话、分支或版本变化，本次输入未采用。');
}
function response(value: unknown, terminate = false) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], details: value, ...(terminate ? { terminate: true } : {}) };
}
function paused(view: View) { return response({ ...summary(view.snapshot) as object, instruction: '已暂停；结束本轮，不要立即重试。用户可用 /grill-resume 恢复。' }, true); }
async function pause(pi: ExtensionAPI, ctx: ExtensionContext, view: View): Promise<View> {
  if (!view.snapshot || !active(view.snapshot) || view.snapshot.status === 'paused') return view;
  return commit(pi, ctx, view, { ...view.snapshot, status: 'paused' });
}
async function begin(pi: ExtensionAPI, ctx: ExtensionContext, query: string, reason: string, signal?: AbortSignal): Promise<View> {
  checkSignal(signal);
  let view = readView(ctx);
  query = text(query, 'query'); reason = text(reason, 'reason', 2000);
  if (active(view.snapshot)) {
    if (view.snapshot!.query === query) return view;
    ui(ctx);
    const confirmed = await ctx.ui.confirm('更换澄清需求', `放弃当前需求及其问答？\n\n当前：${view.snapshot!.query}\n\n新需求：${query}`, { signal });
    unchanged(ctx, view, signal);
    if (!confirmed) return view;
    view = await commit(pi, ctx, view, { ...view.snapshot!, status: 'cancelled' });
  }
  return commit(pi, ctx, view, newSnapshot(view, query, reason));
}
async function choose(pi: ExtensionAPI, ctx: ExtensionContext, view: View & { snapshot: Snapshot }, q: Question, signal: AbortSignal | undefined, inputOnly = false): Promise<{ view: View; stopped: boolean }> {
  ui(ctx); checkSignal(signal);
  requireOpen(view.snapshot);
  if (!frontier(view.snapshot).some(item => item.id === q.id)) throw new Error('前置问题未答或本题已冻结，不能提前询问。');
  const number = view.snapshot.questions.findIndex(item => item.id === q.id) + 1;
  const title = `第 ${number} 题 · ${q.question}${q.recommendationReason ? `\n推荐理由：${q.recommendationReason}` : ''}`;
  const labels = q.options.map((option, index) => `${index + 1}. ${option}${index === 0 ? '（推荐）' : ''}`);
  const custom = `${labels.length + 1}. 自定义填写`;
  const skip = `${labels.length + 2}. 本轮跳过`;
  const stop = `${labels.length + 3}. 暂停澄清`;
  let answer: string | undefined;
  let selected: string | undefined;
  try {
    selected = inputOnly ? custom : await ctx.ui.select(title, [...labels, custom, skip, stop], { signal });
    unchanged(ctx, view, signal);
    if (selected === skip) return { view, stopped: false };
    if (selected === custom) answer = await ctx.ui.input(title, '填写你的决定', { signal });
    else if (selected !== undefined && selected !== stop) {
      const index = labels.indexOf(selected);
      if (index < 0) throw new Error('对话框返回了未知选项。');
      answer = q.options[index];
    }
    unchanged(ctx, view, signal);
  } catch (error) {
    if (!signal?.aborted) throw error;
    // No answer is ever committed after cancellation. A concurrent branch change must fail.
    unchanged(ctx, view);
    return { view: await pause(pi, ctx, view), stopped: true };
  }
  if (answer === undefined || !answer.trim()) return { view: await pause(pi, ctx, view), stopped: true };
  return { view: await commit(pi, ctx, view, recordAnswer(view.snapshot, q.id, answer)), stopped: false };
}

export default function grillMe(pi: ExtensionAPI): void {
  function tool<P extends TSchema>(name: string, description: string, parameters: P,
    execute: (params: Static<P>, signal: AbortSignal | undefined, ctx: ExtensionToolContext) => Promise<ReturnType<typeof response>>) {
    pi.registerTool({ name, label: name, description, parameters, exposure: 'model-only', defaultActive: true,
      executionMode: 'sequential',
      async execute(_id, params, signal, _onUpdate, ctx) {
        // Validate ownership/branch on every invocation, including read-only operations.
        readView(ctx);
        return execute(params, signal, ctx);
      },
    });
  }
  tool('grill_begin', '发现影响目标、范围、行为或授权的歧义/冲突时立即启动，停止实施并主动澄清。query 是用户需求，reason 是具体歧义；旧流程须人工确认才能放弃。', schema({ query: Type.String({ minLength: 1, maxLength: 8000 }), reason: Type.String({ minLength: 1, maxLength: 2000 }) }), async (p, signal, ctx) => {
    const view = await begin(pi, ctx, p.query, p.reason, signal);
    return view.snapshot?.status === 'paused' ? paused(view) : response(summary(view.snapshot));
  });
  tool('grill_question', '建立或更新未答问题。2–8 个唯一选项，首项等于 recommendation；prerequisites 必须存在且无环，可尚未回答。已答问题冻结。只问需要用户决策的内容，事实先自己查询。', schema({ ...session, ...questionId,
    question: Type.String({ minLength: 1, maxLength: 1500 }),
    options: Type.Array(Type.String({ minLength: 1, maxLength: 500 }), { minItems: 2, maxItems: 8, uniqueItems: true }),
    recommendation: Type.String({ minLength: 1, maxLength: 500 }), recommendation_reason: Type.Optional(Type.String({ minLength: 1, maxLength: 1000 })),
    prerequisites: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { uniqueItems: true })),
  }), async (p, signal, ctx) => {
    checkSignal(signal);
    const view = current(ctx, p.session_id);
    const next = putQuestion(view.snapshot, { id: p.question_id, question: p.question, options: p.options,
      recommendation: p.recommendation, recommendationReason: p.recommendation_reason, prerequisites: p.prerequisites ?? [] });
    return response(summary((await commit(pi, ctx, view, next)).snapshot));
  });
  tool('grill_frontier', '读取当前分支的依赖树、已答问题和未决前沿；暂停不会解除执行门禁。', schema(session), async (p, _signal, ctx) => response(summary(current(ctx, p.session_id).snapshot)));
  tool('grill_ask', '逐题用人工对话框询问本轮开始时的 frontier；支持自定义、跳过及暂停。跳过不作答，本轮不重问；暂停/取消后结束本轮，不要立即重试。', schema(session), async (p, signal, ctx) => {
    let view: View = current(ctx, p.session_id);
    if (view.snapshot!.status === 'paused') return paused(view);
    const initial = frontier(requireOpen(view.snapshot)).map(q => q.id);
    ui(ctx); checkSignal(signal);
    let skipped = false;
    for (const id of initial) {
      const snapshot = requireOpen(view.snapshot);
      const result = await choose(pi, ctx, view as View & { snapshot: Snapshot }, snapshot.questions.find(q => q.id === id)!, signal);
      view = result.view;
      if (result.stopped) return paused(view);
      if (view.snapshot!.questions.find(q => q.id === id)!.answer === undefined) skipped = true;
    }
    return response({ ...summary(view.snapshot) as object, ...(skipped ? { instruction: '跳过的问题仍未决。结束本轮，等待用户恢复；不要立即重复询问。' } : {}) }, skipped);
  });
  tool('grill_answer', '为单个前沿问题打开人工输入框；不接受 answer 参数，模型不得代答。取消或空输入会暂停，结束本轮等待用户恢复。', schema({ ...session, ...questionId }), async (p, signal, ctx) => {
    if ('answer' in p) throw new Error('禁止模型传入答案。');
    const view = current(ctx, p.session_id);
    if (view.snapshot.status === 'paused') return paused(view);
    requireOpen(view.snapshot);
    const q = view.snapshot.questions.find(q => q.id === p.question_id);
    if (!q) throw new Error('问题不存在。');
    const result = await choose(pi, ctx, view, q, signal, true);
    return result.stopped ? paused(result.view) : response(summary(result.view.snapshot));
  });
  tool('grill_settle', '所有问题已答后，展示完整边界和已答清单，由用户在真实确认框批准。拒绝、取消或版本变化都不能解除门禁；不接受 approved 参数。', schema({ ...session, boundary: Type.String({ minLength: 1, maxLength: 12000 }) }), async (p, signal, ctx) => {
    if ('approved' in p) throw new Error('禁止模型传入批准。');
    const view = current(ctx, p.session_id);
    const s = requireOpen(view.snapshot);
    if (s.questions.some(q => q.answer === undefined)) throw new Error('所有问题均须回答，不能只检查前沿是否为空。');
    const boundary = text(p.boundary, 'boundary', 12000);
    ui(ctx); checkSignal(signal);
    const answers = s.questions.map((q, i) => `${i + 1}. ${q.question}\n答：${q.answer}`).join('\n\n');
    let approved = false;
    try { approved = await ctx.ui.confirm('确认需求边界并继续实施', `需求：${s.query}\n\n边界：\n${boundary}\n\n已答清单：\n${answers || '无问题'}`, { signal }); }
    catch (error) { if (!signal?.aborted) throw error; }
    unchanged(ctx, view);
    if (signal?.aborted || !approved) return response({ status: 'open', approved: false, instruction: '尚未获准实施。结束本轮，等待用户进一步决定；不要立即重试。' }, true);
    const next = { ...s, status: 'settled' as const, boundary, boundaryHash: boundaryHash(boundary), approvedAt: Date.now() };
    return response(summary((await commit(pi, ctx, view, next)).snapshot));
  });
  tool('grill_archive', '仅归档已经人工批准的 settled 流程。open/paused 不允许模型放弃，请用户使用 /grill-cancel 并确认。', schema(session), async (p, signal, ctx) => {
    checkSignal(signal);
    const view = current(ctx, p.session_id);
    if (view.snapshot.status !== 'settled' && view.snapshot.status !== 'archived') throw new Error('未批准流程不能归档；须用户 /grill-cancel 并确认。');
    if (view.snapshot.status === 'archived') return response(summary(view.snapshot));
    return response(summary((await commit(pi, ctx, view, { ...view.snapshot, status: 'archived' })).snapshot));
  });

  pi.on('before_agent_start', (event, ctx) => {
    const view = readView(ctx);
    const s = view.snapshot;
    const state = active(s) ? `当前分支：${JSON.stringify({
      session_id: s!.id, status: s!.status, query: s!.query,
      questions: s!.questions.map(q => ({ id: q.id, question: q.question.slice(0, 160),
        prerequisites: q.prerequisites, answer: q.answer?.slice(0, 200) })),
      frontier: frontier(s!).map(q => q.id),
      detail_tool: '完整内容请用 grill_frontier；摘要截短不能当作用户新增决定。',
    })}` : '';
    const sections = event.systemPromptOptions.sections;
    sections.grill_rules = `以下是后台行为规则，不是用户的新消息；直接遵守，无需确认或复述。\n${RULE}`;
    if (state) sections.grill_state = state;
    else delete sections.grill_state;
  });
  pi.on('tool_call', (event, ctx) => {
    if (!active(readView(ctx).snapshot)) return;
    const name = event.toolName;
    const hints = pi.getAllTools().find(t => t.name === name)?.annotations;
    const allowed = names.has(name) || (!dangerous.test(name) && hints?.destructiveHint !== true
      && (safeNames.has(name) || hints?.readOnlyHint === true));
    if (!allowed) return { block: true, reason: '需求尚未人工确认：停止实施。先用 read/grep/find/ls 查事实，再通过 grill 工具澄清。暂停仍受门禁约束。', terminate: true };
  });
  pi.on('user_bash', (_event, ctx) => {
    if (active(readView(ctx).snapshot)) return { result: { output: '需求澄清期间暂停命令执行；请先完成人工确认或使用 /grill-cancel。', exitCode: 1, cancelled: false, truncated: false } };
  });
  pi.on('session_start', (_event, ctx) => { readView(ctx); });
  pi.on('session_tree', (_event, ctx) => { readView(ctx); });

  pi.registerCommand('grill-me', {
    description: '开始澄清：/grill-me <需求>；裸命令恢复当前分支，或使用最近用户需求。',
    handler: async (args, ctx) => {
      await ctx.waitForIdle();
      let view = readView(ctx);
      const query = args.trim();
      if (!query && active(view.snapshot)) {
        if (view.snapshot!.status === 'paused') view = await commit(pi, ctx, view, { ...view.snapshot!, status: 'open' });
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
        // Declining replacement preserves the previous process without starting a new turn.
        if (view.snapshot?.query !== requested.trim()) return;
      }
      pi.sendUserMessage(`继续当前需求澄清，先查事实再向我提问。当前流程：${view.snapshot!.id}`);
    },
  });
  for (const action of ['status', 'pause', 'resume', 'cancel'] as const) {
    pi.registerCommand(`grill-${action}`, {
      description: { status: '查看当前分支澄清状态。', pause: '暂停问答并保留执行门禁。', resume: '恢复当前分支问答。', cancel: '人工确认后取消澄清并解除门禁。' }[action],
      handler: async (_args, ctx) => {
        await ctx.waitForIdle();
        let view = readView(ctx);
        if (action === 'status') { ctx.ui.notify(JSON.stringify(summary(view.snapshot)), 'info'); return; }
        if (!active(view.snapshot)) { ctx.ui.notify('当前分支没有未完成的澄清。', 'info'); return; }
        if (action === 'pause') view = await pause(pi, ctx, view);
        if (action === 'resume' && view.snapshot!.status === 'paused') view = await commit(pi, ctx, view, { ...view.snapshot!, status: 'open' });
        if (action === 'cancel') {
          ui(ctx);
          const confirmed = await ctx.ui.confirm('取消需求澄清', `放弃“${view.snapshot!.query}”及其未完成问答，解除当前澄清门禁？`, { signal: ctx.signal });
          unchanged(ctx, view, ctx.signal);
          if (!confirmed) return;
          view = await commit(pi, ctx, view, { ...view.snapshot!, status: 'cancelled' });
        }
        if (action === 'resume') pi.sendUserMessage(`恢复需求澄清。当前流程：${view.snapshot!.id}`);
        else ctx.ui.notify(action === 'pause' ? '问答已暂停，实施仍暂停。' : '澄清已取消。', 'info');
      },
    });
  }
}

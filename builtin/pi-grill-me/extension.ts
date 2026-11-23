import { Type, type Static, type TSchema } from 'typebox';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { active, branchStates, commit, editAnswer, frontier, newSnapshot, publishTaskStatus, readView, recordAnswer, reopen, summary, text, type Snapshot, type View } from './src/state.ts';
import { planBatch, type QuestionInput } from './src/flow.ts';
import { presentation, type GrillAction } from './src/presentation.ts';
import { acceptsGrillResponse, parseGrillResponse } from './src/ui-wire.ts';

const RULE = `当推进任务遇到以下情况时，必须主动调用 \`grill_clarify\` 向真实用户提问，严禁自行盲目猜测：
1. 【需求模糊】：用户初始指令存在歧义、缺失关键参数，或有多种截然不同的实现路径需用户决策。
2. 【执行受阻】：执行中遇到无法自行解决的障碍（如：缺少权限/凭证、外部依赖报错且无法绕过、发现架构冲突等）。
3. 【高风险确认】：即将执行不可逆或高成本操作（如：删除核心数据、大面积重构）前。

执行规范：
- 提问质量：提问需简明扼要。若遇阻碍，需先说明已尝试的排查动作；若需决策，请提供推荐方案（如 A/B 选项）供用户快速选择。
- 暂停边界（重要）：调用后仅暂停强依赖于该答案的后续步骤（或仅挂起当前问答交互），不限制其他非受阻操作。你应当继续推进其他模块的探索、信息收集或独立任务。`;
const schema = <T extends Record<string, TSchema>>(properties: T) => Type.Object(properties, { additionalProperties: false });
const questionSchema = schema({
  question_id: Type.String({ minLength: 1, maxLength: 80 }), question: Type.String({ minLength: 1, maxLength: 1500 }),
  options: Type.Array(Type.String({ minLength: 1, maxLength: 500 }), { minItems: 2, maxItems: 8, description: '选项正文，不加编号或推荐标记。' }),
  recommendation: Type.String({ minLength: 1, maxLength: 500, description: '与某个选项文字完全一致。' }),
  recommendation_reason: Type.Optional(Type.String({ minLength: 1, maxLength: 1000, description: '推荐理由。' })),
  prerequisites: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }))),
  stage_id: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
  when: Type.Optional(Type.Array(schema({ question_id: Type.String({ minLength: 1, maxLength: 80 }),
    op: Type.Union([Type.Literal('eq'), Type.Literal('oneOf')]), values: Type.Array(Type.String({ minLength: 1, maxLength: 500 }), { minItems: 1 }) }))),
});
function strict(value: unknown, allowed: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('参数必须是对象。');
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`禁止模型传入额外参数：${key}。`);
}
type InputSchema = TSchema & { items?: InputSchema; properties?: Record<string, InputSchema>; required?: string[]; description?: string };
function nullableParameters<T extends TSchema>(value: T): T {
  const definition = value as InputSchema;
  const next = { ...definition };
  if (definition.items) next.items = nullableParameters(definition.items);
  if (definition.properties) {
    const required = new Set<string>(definition.required ?? []);
    next.properties = Object.fromEntries(Object.entries(definition.properties).map(([key, property]) => {
      const nested = nullableParameters(property);
      return [key, required.has(key) ? nested : Type.Optional(Type.Union([nested, Type.Null()],
        property.description ? { description: property.description } : {}))];
    }));
  }
  // prepareArguments removes optional nulls before the canonical input is used.
  return next as T;
}
function prepareInput<T extends TSchema>(value: unknown, parameters: T): Static<T> {
  const definition = parameters as InputSchema;
  strict(value, [...Object.keys(definition.properties ?? {}), 'session_id', 'mode']);
  if (Object.hasOwn(value, 'session_id') || Object.hasOwn(value, 'mode')) {
    throw new Error('grill_clarify 不再接收 session_id 或 mode。请删除这两个参数后重试，只传需求和问题；插件会使用当前分支的流程。查询状态请用户使用 /grill-status。');
  }
  const clean = (input: unknown, definition: InputSchema): unknown => {
    if (input === null) throw new Error("必填内容不能为 null。");
    const items = definition.items;
    if (Array.isArray(input) && items) return input.map(item => clean(item, items));
    if (!input || typeof input !== 'object' || Array.isArray(input) || !definition.properties) return input;
    const required = new Set<string>(definition.required ?? []);
    const properties = definition.properties;
    return Object.fromEntries(Object.entries(input).filter(([key, item]) =>
      item !== null || required.has(key) || !Object.hasOwn(properties, key))
      .map(([key, item]) => [key, properties[key] ? clean(item, properties[key]) : item]));
  };
  return clean(value, definition) as Static<T>;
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

function result(view: View, terminate = false) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(summary(view.snapshot)) }], details: summary(view.snapshot), ...(terminate ? { terminate: true } : {}) };
}
function unchanged(ctx: ExtensionContext, expected: View): void {
  const actual = readView(ctx);
  if (actual.token !== expected.token || actual.snapshot?.revision !== expected.snapshot?.revision) throw new Error('问答期间会话、分支或版本变化，本次输入未采用。');
}
function requireUI(ctx: ExtensionContext): void {
  if (!ctx.hasUI) throw new Error('当前环境没有人工对话框，无法收集用户答案。');
}
function open(s: Snapshot): Snapshot {
  const { confirmation: _confirmation, ...rest } = reopen(s);
  return rest;
}
async function pause(pi: ExtensionAPI, ctx: ExtensionContext, view: View): Promise<View> {
  if (!view.snapshot || !active(view.snapshot) || view.snapshot.status === 'paused') return view;
  return commit(pi, ctx, view, { ...view.snapshot, status: 'paused' });
}
async function ask(pi: ExtensionAPI, ctx: ExtensionContext, initial: View, signal?: AbortSignal, firstId?: string, inputOnly = false): Promise<ReturnType<typeof result>> {
  let view = initial;
  const skipped = new Set<string>();
  while (view.snapshot?.status === 'open') {
    const s = view.snapshot;
    const q = frontier(s).find(q => (!firstId || q.id === firstId) && !skipped.has(q.id));
    firstId = undefined;
    if (!q) {
      const states = branchStates(s);
      if (!s.questions.some(q => states[q.id] !== 'inactive' && q.answer === undefined)) {
        view = await commit(pi, ctx, view, { ...s, status: 'completed', checkpoint: undefined });
        return result(view);
      }
      // A custom answer can leave conditions undecided; never interpret it as a negative answer.
      if (!skipped.size) return result(view);
      return result(await pause(pi, ctx, view), true);
    }
    requireUI(ctx);
    if (signal?.aborted) return result(await pause(pi, ctx, view), true);
    view = await commit(pi, ctx, view, { ...s, checkpoint: { screen: 'question', questionId: q.id, ...(q.stageId ? { stageId: q.stageId } : {}) } });
    const labels = q.options.map((option, i) => `${i + 1}. ${option}${option === q.recommendation ? '（推荐）' : ''}`);
    const custom = `${labels.length + 1}. 自定义填写`, skip = `${labels.length + 2}. 本轮跳过`, stop = `${labels.length + 3}. 暂停澄清`;
    const previous = [...s.questions].filter(item => item.answer !== undefined && branchStates(s)[item.id] === 'active')
      .sort((a, b) => (b.answeredAt ?? 0) - (a.answeredAt ?? 0))[0];
    const actions: GrillAction[] = [...labels.map((option, i) => ({ kind: 'answer' as const, option, label: `${q.options[i]}${q.options[i] === q.recommendation ? '（推荐）' : ''}` })),
      { kind: 'custom', option: custom }, ...(previous ? [{ kind: 'edit' as const, option: '返回上一项', targetId: previous.id }] : []),
      { kind: 'skip', option: skip, label: '稍后回答' }, { kind: 'pause', option: stop, label: '暂停' }];
    const body = q.recommendationReason ? `推荐理由：${q.recommendationReason}` : '';
    const grill = presentation(view.snapshot!, 'question', body, actions, q.stageId, q.id);
    const title = `第 ${s.questions.findIndex(item => item.id === q.id) + 1} 题 · ${q.question}`;
    let selected: string | undefined;
    try {
      selected = inputOnly ? custom : await ctx.ui.select(`${body}\n\n${title}`, actions.map(a => a.option),
        { signal, grill: { ...grill, heading: title } } as { signal?: AbortSignal });
    } catch (error) {
      unchanged(ctx, view);
      if (!signal?.aborted && !(error instanceof Error && error.name === 'AbortError')) throw error;
    }
    inputOnly = false;
    unchanged(ctx, view);
    if (signal?.aborted) return result(await pause(pi, ctx, view), true);
    if (selected !== undefined && !acceptsGrillResponse(selected, grill)) throw new Error('对话框返回了未知选项。');
    const inline = parseGrillResponse(selected, grill);
    if (inline?.intent === 'cancel') return result(await commit(pi, ctx, view, { ...view.snapshot!, status: 'cancelled', checkpoint: undefined }), true);
    if (inline?.intent === 'pause' || selected === undefined || selected === stop) return result(await pause(pi, ctx, view), true);
    if (selected === skip) { skipped.add(q.id); continue; }
    if (selected === '返回上一项' && previous) {
      view = await commit(pi, ctx, view, open(editAnswer(view.snapshot!, previous.id))); skipped.clear(); continue;
    }
    let answer: string | undefined;
    let kind: 'option' | 'custom' = 'custom';
    if (inline?.intent === 'answer') {
      const index = inline.option === undefined ? -1 : labels.indexOf(inline.option);
      const base = index < 0 ? '' : q.options[index];
      answer = [base, inline.text].filter(Boolean).join('\n');
      kind = base && !inline.text ? 'option' : 'custom';
    } else if (selected === custom) {
      try { answer = await ctx.ui.input(title, '填写你的决定', { signal }); }
      catch (error) { unchanged(ctx, view); if (!signal?.aborted && !(error instanceof Error && error.name === 'AbortError')) throw error; }
      unchanged(ctx, view);
    } else {
      const index = labels.indexOf(selected);
      if (index < 0) throw new Error('对话框返回了未知选项。');
      answer = q.options[index]; kind = 'option';
    }
    if (signal?.aborted || !answer?.trim()) return result(await pause(pi, ctx, view), true);
    view = await commit(pi, ctx, view, recordAnswer(view.snapshot!, q.id, answer, kind));
  }
  return result(view);
}
async function resume(pi: ExtensionAPI, ctx: ExtensionContext, view: View): Promise<void> {
  if (view.snapshot?.status !== 'paused') return;
  view = await commit(pi, ctx, view, open(view.snapshot));
  const response = await ask(pi, ctx, view, ctx.signal);
  if (['open', 'completed'].includes(readView(ctx).snapshot?.status ?? '')) pi.sendUserMessage(`澄清结果：${response.content[0].text}`);
}
export default function grillMe(pi: ExtensionAPI): void {
  const parameters = schema({
    query: Type.Optional(Type.String({ minLength: 1, maxLength: 8000, description: '新建需求时填写；继续当前问答时省略，避免改写需求后启动另一流程。' })),
    reason: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
    questions: Type.Optional(Type.Array(questionSchema, { maxItems: 64 })),
    question_id: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })), input_only: Type.Optional(Type.Boolean({ description: '为 true 时直接填写答案，须同时指定 question_id；默认 false。' })),
    stages: Type.Optional(Type.Array(schema({ stage_id: Type.String({ minLength: 1, maxLength: 80 }), title: Type.String({ minLength: 1, maxLength: 80 }), questions_complete: Type.Optional(Type.Boolean()) }), { maxItems: 32 })),
    requirements_complete: Type.Optional(Type.Boolean()), scope_change: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
  });
  pi.registerTool({ name: 'grill_clarify', label: 'grill_clarify', exposure: 'model-only', defaultActive: true, executionMode: 'sequential',
    description: '向真实用户确认需求。能查到的事实先自己查，只问影响需求的关键问题；把全部已知问题一次放入 questions，没有问题就不调用。当前分支自动关联问答：新建时传 query 和 questions，继续时只传 questions。可选参数不用时省略或填 null。状态由用户通过 /grill-status 查看。题目间的依赖和条件用 prerequisites、when 表达。调用前无需另行征求同意。',
    parameters: nullableParameters(parameters),
    prepareArguments: args => prepareInput(args, parameters),
    async execute(_id, raw: Static<typeof parameters>, signal, _update, ctx) {
      const p = prepareInput(raw, parameters);
      let view = readView(ctx);
      const query = p.query === undefined ? undefined : text(p.query, 'query');
      const questions = questionInputs(p.questions);
      if (view.snapshot?.status === 'paused' && (!query || query === view.snapshot.query)) return result(view, true);
      if (p.input_only !== undefined && typeof p.input_only !== 'boolean') throw new Error('input_only 须为布尔值。');
      if (p.input_only && !p.question_id) throw new Error('input_only 为 true 时须指定 question_id。');
      if (p.question_id !== undefined) text(p.question_id, 'question_id', 80);
      if (p.reason !== undefined) text(p.reason, 'reason', 2000);
      if (p.scope_change !== undefined) text(p.scope_change, 'scope_change', 2000);
      const starting = !view.snapshot || (query !== undefined && (query !== view.snapshot.query || view.snapshot.status === 'cancelled'));
      if (!starting && view.snapshot?.status === 'cancelled') return result(view);
      if (!starting && view.snapshot?.status === 'completed' && !questions.length && !p.scope_change) return result(view);
      let candidate = starting ? newSnapshot(view, query ?? '需求澄清', p.reason ?? '澄清需求') : open(view.snapshot!);
      candidate = open(planBatch(candidate, questions, p));
      if (p.scope_change) candidate = { ...candidate, scopeChanges: [...(candidate.scopeChanges ?? []), p.scope_change] };
      if (p.question_id && !frontier(candidate).some(q => q.id === p.question_id)) throw new Error('前置问题未答、本题已答或问题不存在。');
      view = await commit(pi, ctx, view, candidate);
      return ask(pi, ctx, view, signal, p.question_id, p.input_only);
    },
  });
  pi.on('before_agent_start', event => {
    event.systemPromptOptions.sections.grill_rules = RULE;
    delete event.systemPromptOptions.sections.grill_state;
  });
  pi.on('session_start', (_event, ctx) => { publishTaskStatus(ctx, readView(ctx).snapshot); });
  pi.on('session_tree', (_event, ctx) => { publishTaskStatus(ctx, readView(ctx).snapshot); });
  pi.on('input', async (event, ctx) => {
    if (!['interactive', 'rpc'].includes(event.source) || event.images?.length
      || !/^(?:继续刚才的任务|继续任务|恢复任务|继续刚才的需求)[。！!？?]?$/.test(event.text.trim())
      || readView(ctx).snapshot?.status !== 'paused') return { action: 'continue' };
    await resume(pi, ctx, readView(ctx));
    return { action: 'handled' };
  });
  pi.registerCommand('grill-me', { description: '开始或继续需求问答。',
    handler: async (args, ctx) => {
      await ctx.waitForIdle();
      let view = readView(ctx);
      if (!args.trim() && view.snapshot?.status === 'paused') { await resume(pi, ctx, view); return; }
      if (args.trim()) view = await commit(pi, ctx, view, newSnapshot(view, args.trim(), '用户主动启动澄清'));
      pi.sendUserMessage(view.snapshot
        ? `请澄清以下需求，把需要我决定的关键问题一次提出。\n\n${view.snapshot.query}`
        : '请澄清当前需求，把需要我决定的关键问题一次提出。');
    },
  });
  for (const action of ['status', 'pause', 'resume', 'cancel'] as const) {
    pi.registerCommand(`grill-${action}`, { description: { status: '查看问答状态。', pause: '暂停问答。', resume: '继续问答。', cancel: '结束问答。' }[action],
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
        if (!active(view.snapshot)) { ctx.ui.notify('当前分支没有未完成的问答。', 'info'); return; }
        if (action === 'resume') { await resume(pi, ctx, view); return; }
        if (action === 'pause') view = await pause(pi, ctx, view);
        if (action === 'cancel') {
          requireUI(ctx);
          const confirmed = await ctx.ui.confirm('结束问答', '结束当前需求问答？', { signal: ctx.signal });
          unchanged(ctx, view);
          if (!confirmed || ctx.signal?.aborted) return;
          view = await commit(pi, ctx, view, { ...view.snapshot!, status: 'cancelled', checkpoint: undefined });
        }
        ctx.ui.notify(action === 'pause' ? '问答已暂停。' : '问答已结束。', 'info');
      },
    });
  }
}

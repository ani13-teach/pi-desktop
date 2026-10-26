import { putQuestion, reopen, text, validateSnapshot, type Snapshot, type Condition } from './state.ts';
export interface QuestionInput {
  question_id: string; question: string; options: string[]; recommendation: string;
  recommendation_reason?: string; prerequisites?: string[]; stage_id?: string;
  when?: { question_id: string; op: 'eq' | 'oneOf'; values: string[] }[];
}
export interface PlanningInput {
  stages?: { stage_id: string; title: string; questions_complete?: boolean }[];
  requirements_complete?: boolean;
}
export function planBatch(s: Snapshot, questions: QuestionInput[], input: PlanningInput): Snapshot {
  if (input.stages !== undefined && (!Array.isArray(input.stages) || input.stages.length > 32)) throw new Error('最多 32 个阶段。');
  if (input.requirements_complete !== undefined && typeof input.requirements_complete !== 'boolean') throw new Error('requirements_complete 须为布尔值。');
  let next: Snapshot = s.flowVersion === 2 ? { ...s } : { ...reopen(s), flowVersion: 2, confirmation: s.confirmation ?? 'required' };
  let changed = s.flowVersion !== 2;
  let added = false;
  const stages = [...(s.stages ?? [])];
  const ids = new Set<string>();
  for (const stage of input.stages ?? []) {
    if (!stage || Object.keys(stage).some(k => !['stage_id', 'title', 'questions_complete'].includes(k))) throw new Error('阶段参数无效。');
    const id = text(stage.stage_id, 'stage_id', 80); const title = text(stage.title, '阶段标题', 80);
    if (ids.has(id)) throw new Error('阶段 ID 不能重复。'); ids.add(id);
    if (stage.questions_complete !== undefined && typeof stage.questions_complete !== 'boolean') throw new Error('questions_complete 须为布尔值。');
    const index = stages.findIndex(item => item.id === id);
    if (index < 0) { stages.push({ id, title, questionsComplete: stage.questions_complete ?? false }); changed = true; added = true; }
    else {
      const old = stages[index];
      const complete = stage.questions_complete ?? old.questionsComplete;
      if (title !== old.title || complete !== old.questionsComplete) { stages[index] = { ...old, title, questionsComplete: complete, reviewed: false }; changed = true; }
    }
  }
  next = { ...next, stages };
  for (const input of questions) {
    const id = text(input.question_id, 'question_id', 80);
    const old = next.questions.find(q => q.id === id);
    if (old?.answer !== undefined) throw new Error('已答问题已冻结。');
    if (input.prerequisites !== undefined && !Array.isArray(input.prerequisites)) throw new Error('prerequisites 必须是数组。');
    const prerequisites = (input.prerequisites ?? []).map(p => text(p, 'prerequisite', 80));
    if (new Set(prerequisites).size !== prerequisites.length) throw new Error('前置问题不能重复。');
    if (input.when !== undefined && !Array.isArray(input.when)) throw new Error('when 必须是数组。');
    const when: Condition[] | undefined = input.when?.map(c => {
      if (!c || Object.keys(c).some(k => !['question_id', 'op', 'values'].includes(k)) || !Array.isArray(c.values)
        || (c.op === 'eq' && c.values.length !== 1)) throw new Error('条件格式无效。');
      return { questionId: text(c.question_id, 'when.question_id', 80), op: c.op, values: [...new Set(c.values.map(v => text(v, '条件值', 500)))] };
    });
    for (const c of when ?? []) if (!prerequisites.includes(c.questionId)) prerequisites.push(c.questionId);
    // Normalize local fields first; validate the complete dependency graph only after the entire batch is merged.
    const normalized = putQuestion({ ...next, questions: [] }, {
      id, question: input.question, options: input.options, recommendation: input.recommendation,
      recommendationReason: input.recommendation_reason, prerequisites: [],
    }).questions.at(-1)!;
    const q = { ...normalized, prerequisites, ...(input.stage_id !== undefined ? { stageId: text(input.stage_id, 'stage_id', 80) } : {}), ...(when !== undefined ? { when } : {}) };
    if (JSON.stringify(q) !== JSON.stringify(old)) {
      changed = true; added = true;
      next.questions = old ? next.questions.map(item => item.id === id ? q : item) : [...next.questions, q];
      next.stages = next.stages?.map(stage => stage.id === old?.stageId || stage.id === q.stageId ? { ...stage, reviewed: false } : stage);
    }
  }
  if (added) next.requirementsComplete = false;
  if (input.requirements_complete !== undefined) {
    if (next.requirementsComplete !== input.requirements_complete) changed = true;
    next.requirementsComplete = input.requirements_complete;
  }
  if (changed) next = { ...reopen(next), confirmation: next.confirmation ?? 'required' };
  const validated = validateSnapshot(next);
  return changed ? validated : s;
}

import { branchStates, decisionBoundary, type Snapshot } from './state.ts';
export interface GrillAction {
  kind: 'answer' | 'custom' | 'edit' | 'next' | 'confirm' | 'pause' | 'skip';
  option: string;
  targetId?: string;
  label?: string;
}
export interface GrillUI {
  kind: 'pi-grill-me'; version: 1; sessionId: string; revision: string;
  screen: 'question' | 'stage-review' | 'final-review';
  interaction?: 'inline-v1'; taskTitle?: string;
  sections?: { title: string; body: string }[];
  stages: { id: string; title: string; status: 'pending' | 'active' | 'complete' }[];
  stageId?: string; questionId?: string; heading?: string; body: string; actions: GrillAction[];
}
export function presentation(s: Snapshot, screen: GrillUI['screen'], body: string, actions: GrillAction[], stageId?: string, questionId?: string): GrillUI {
  if (new Set(actions.map(a => a.option)).size !== actions.length) throw new Error('人工操作标签不能重复。');
  const current = s.stages?.find(stage => !stage.reviewed)?.id;
  return { kind: 'pi-grill-me', version: 1, sessionId: s.id, revision: s.revision, screen, interaction: 'inline-v1', taskTitle: s.query,
    stages: (s.stages ?? []).map(stage => ({ id: stage.id, title: stage.title, status: stage.reviewed ? 'complete' : current === stage.id ? 'active' : 'pending' })),
    ...(stageId ? { stageId } : {}), ...(questionId ? { questionId } : {}), body, actions };
}
export function editActions(s: Snapshot, stageId?: string): GrillAction[] {
  const states = branchStates(s);
  return s.questions.filter(q => q.answer !== undefined && states[q.id] === 'active' && (!stageId || q.stageId === stageId))
    .map(q => ({ kind: 'edit', option: `修改 ${q.id}：${q.question}`, label: `修改：${q.question}`, targetId: q.id }));
}
export function finalBody(s: Snapshot, boundary: string): string {
  const decision = decisionBoundary(s);
  return `${decision}${s.feedback?.length ? `\n\n待核对反馈：\n${s.feedback.map(f => f.text).join('\n\n')}` : ''}${boundary === decision ? '' : `\n\n完整边界：\n${boundary}`}`;
}

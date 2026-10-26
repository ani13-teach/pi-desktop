export { GRILL_TASK_STATUS_KEY, parseGrillTaskStatus, encodeGrillResponse, parseGrillResponse, acceptsGrillResponse } from "../builtin/pi-grill-me/src/ui-wire.ts";
export type { GrillTaskStatus } from "../builtin/pi-grill-me/src/ui-wire.ts";

export type GrillActionKind = "answer" | "custom" | "edit" | "next" | "confirm" | "pause" | "skip";
export interface GrillUiMetadata {
  kind: "pi-grill-me";
  version: 1;
  sessionId: string;
  revision: string;
  screen: "question" | "stage-review" | "final-review";
  stages: { id: string; title: string; status: "pending" | "active" | "complete" }[];
  stageId?: string;
  questionId?: string;
  heading?: string;
  interaction?: "inline-v1";
  taskTitle?: string;
  sections?: { title: string; body: string }[];
  body: string;
  actions: { kind: GrillActionKind; option: string; targetId?: string; label?: string }[];
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const id = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 256;
const kinds: readonly unknown[] = ["answer", "custom", "edit", "next", "confirm", "pause", "skip"];

/** Copy only the display contract; invalid metadata retains the ordinary select path. */
export function normalizeGrillUi(value: unknown, options: readonly string[]): GrillUiMetadata | undefined {
  try {
    if (!record(value) || value.kind !== "pi-grill-me" || value.version !== 1 || !id(value.sessionId) || !id(value.revision)) return;
    if (!["question", "stage-review", "final-review"].includes(value.screen as string)) return;
    if (typeof value.body !== "string" || value.body.length > 1024 * 1024) return;
    if (value.heading !== undefined && (typeof value.heading !== "string" || !value.heading.trim() || value.heading.length > 4000)) return;
    if (!Array.isArray(value.stages) || value.stages.length > 32) return;
    const stages: GrillUiMetadata["stages"] = [];
    const stageIds = new Set<string>();
    for (const stage of value.stages) {
      if (!record(stage) || !id(stage.id) || stageIds.has(stage.id) || typeof stage.title !== "string" || !stage.title.trim() || stage.title.length > 80 || !["pending", "active", "complete"].includes(stage.status as string)) return;
      stageIds.add(stage.id);
      stages.push({ id: stage.id, title: stage.title, status: stage.status as GrillUiMetadata["stages"][number]["status"] });
    }
    if (value.stageId !== undefined && (!id(value.stageId) || !stageIds.has(value.stageId))) return;
    if (value.questionId !== undefined && !id(value.questionId)) return;
    if (!Array.isArray(value.actions) || !value.actions.length || value.actions.length > 80 || value.actions.length !== options.length) return;
    const actions: GrillUiMetadata["actions"] = [];
    const seen = new Set<string>();
    for (let index = 0; index < value.actions.length; index++) {
      const action = value.actions[index];
      if (!record(action) || !kinds.includes(action.kind) || typeof action.option !== "string" || !action.option.trim() || action.option !== options[index] || seen.has(action.option)) return;
      if (action.targetId !== undefined && !id(action.targetId)) return;
      if (action.kind === "edit" && !id(action.targetId)) return;
      if (action.label !== undefined && (typeof action.label !== "string" || !action.label.trim() || action.label.length > 1500)) return;
      seen.add(action.option);
      actions.push({ kind: action.kind as GrillActionKind, option: action.option, ...(action.targetId !== undefined ? { targetId: action.targetId as string } : {}),
        ...(action.label !== undefined ? { label: action.label as string } : {}) });
    }
    if (value.interaction !== undefined && value.interaction !== "inline-v1") return;
    if (value.taskTitle !== undefined && (typeof value.taskTitle !== "string" || !value.taskTitle.trim() || value.taskTitle.length > 8000)) return;
    let sections: GrillUiMetadata["sections"];
    if (value.sections !== undefined) {
      if (!Array.isArray(value.sections) || !value.sections.length || value.sections.length > 80) return;
      sections = [];
      for (const section of value.sections) {
        if (!record(section) || typeof section.title !== "string" || !section.title.trim() || section.title.length > 1500
          || typeof section.body !== "string" || section.body.length > 1024 * 1024) return;
        sections.push({ title: section.title, body: section.body });
      }
      if (sections.map(section => `${section.title}：\n${section.body}`).join("\n\n") !== value.body) return;
    }
    return {
      kind: "pi-grill-me", version: 1, sessionId: value.sessionId, revision: value.revision,
      screen: value.screen as GrillUiMetadata["screen"], stages,
      ...(value.stageId !== undefined ? { stageId: value.stageId as string } : {}),
      ...(value.questionId !== undefined ? { questionId: value.questionId as string } : {}),
      ...(value.heading !== undefined ? { heading: value.heading as string } : {}),
      ...(value.interaction === "inline-v1" ? { interaction: "inline-v1" as const } : {}),
      ...(value.taskTitle !== undefined ? { taskTitle: value.taskTitle as string } : {}),
      ...(sections ? { sections } : {}),
      body: value.body, actions,
    };
  } catch {
    return undefined;
  }
}

export function grillKeyboardIntent(key: string, composing: boolean): "cancel" | "previous" | "next" | "first" | "last" | "block-submit" | undefined {
  if (composing) return ["Enter", " ", "Escape"].includes(key) ? "block-submit" : undefined;
  if (key === "Escape") return "cancel";
  if (key === "Enter") return "block-submit";
  if (key === "ArrowDown" || key === "ArrowRight") return "next";
  if (key === "ArrowUp" || key === "ArrowLeft") return "previous";
  if (key === "Home") return "first";
  if (key === "End") return "last";
}

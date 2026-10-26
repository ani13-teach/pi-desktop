export const GRILL_TASK_STATUS_KEY = "pi-grill-me/task";
export const GRILL_RESPONSE_PREFIX = "pi-grill-response:";

export interface GrillTaskStatus {
  kind: "pi-grill-me/task";
  version: 1;
  sessionId: string;
  revision: string;
  status: "open" | "paused";
  title: string;
  hasFeedback?: boolean;
}
export interface GrillWireContext {
  sessionId: string;
  revision: string;
  screen: "question" | "stage-review" | "final-review";
  questionId?: string;
  interaction?: "inline-v1";
  actions: { kind: string; option: string }[];
}
export interface GrillInlineResponse {
  version: 1;
  sessionId: string;
  revision: string;
  screen: GrillWireContext["screen"];
  questionId?: string;
  intent: "answer" | "feedback" | "pause" | "cancel";
  option?: string;
  text?: string;
}
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const identifier = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 256;

export function parseGrillTaskStatus(value: unknown): GrillTaskStatus | undefined {
  try {
    const raw: unknown = typeof value === "string" ? JSON.parse(value) : value;
    if (!record(raw) || raw.kind !== GRILL_TASK_STATUS_KEY || raw.version !== 1 || !identifier(raw.sessionId) || !identifier(raw.revision)
      || !["open", "paused"].includes(raw.status as string) || typeof raw.title !== "string" || !raw.title.trim() || raw.title.length > 8000
      || (raw.hasFeedback !== undefined && typeof raw.hasFeedback !== "boolean")) return;
    return { kind: GRILL_TASK_STATUS_KEY, version: 1, sessionId: raw.sessionId, revision: raw.revision,
      status: raw.status as GrillTaskStatus["status"], title: raw.title,
      ...(raw.hasFeedback !== undefined ? { hasFeedback: raw.hasFeedback as boolean } : {}) };
  } catch { return; }
}

export function encodeGrillResponse(context: GrillWireContext, response: Pick<GrillInlineResponse, "intent" | "option" | "text">): string {
  return GRILL_RESPONSE_PREFIX + JSON.stringify({ version: 1, sessionId: context.sessionId, revision: context.revision,
    screen: context.screen, ...(context.questionId ? { questionId: context.questionId } : {}), ...response });
}

/** Only explicitly opted-in Grill dialogs accept structured answers; controls remain exact options. */
export function parseGrillResponse(value: unknown, context: GrillWireContext): GrillInlineResponse | undefined {
  if (context.interaction !== "inline-v1" || typeof value !== "string" || !value.startsWith(GRILL_RESPONSE_PREFIX) || value.length > 18000) return;
  try {
    const raw: unknown = JSON.parse(value.slice(GRILL_RESPONSE_PREFIX.length));
    if (!record(raw) || Object.keys(raw).some(key => !["version", "sessionId", "revision", "screen", "questionId", "intent", "option", "text"].includes(key))
      || raw.version !== 1 || raw.sessionId !== context.sessionId || raw.revision !== context.revision || raw.screen !== context.screen
      || raw.questionId !== context.questionId || !["answer", "feedback", "pause", "cancel"].includes(raw.intent as string)) return;
    if (raw.option !== undefined && (typeof raw.option !== "string" || !context.actions.some(a => a.kind === "answer" && a.option === raw.option))) return;
    if (raw.text !== undefined && (typeof raw.text !== "string" || raw.text.length > 4000)) return;
    const text = typeof raw.text === "string" ? raw.text.trim() : "";
    if (raw.intent === "answer" && (context.screen !== "question" || (!raw.option && !text))) return;
    if (raw.intent === "feedback" && (context.screen === "question" || !text || raw.option !== undefined)) return;
    if ((raw.intent === "pause" || raw.intent === "cancel") && (raw.option !== undefined || raw.text !== undefined)) return;
    if (raw.intent === "pause" && !context.actions.some(a => a.kind === "pause")) return;
    return { version: 1, sessionId: context.sessionId, revision: context.revision, screen: context.screen,
      ...(context.questionId ? { questionId: context.questionId } : {}), intent: raw.intent as GrillInlineResponse["intent"],
      ...(raw.option !== undefined ? { option: raw.option as string } : {}), ...(text ? { text } : {}) };
  } catch { return; }
}

export function acceptsGrillResponse(value: string, context: GrillWireContext): boolean {
  return context.actions.some(action => action.option === value) || parseGrillResponse(value, context) !== undefined;
}

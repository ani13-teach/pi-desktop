export interface GrillDraft { option?: string; text: string }
export interface GrillDraftCommand {
  type: "grill_draft";
  action: "read" | "write" | "clear";
  requestId: string;
  revision: string;
  clientId: string;
  editSeq: number;
  expectedStamp: string | null;
  draft?: GrillDraft;
}
export interface GrillDraftResult {
  stamp: string | null;
  conflict: boolean;
  current: GrillDraft;
}

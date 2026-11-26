"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useI18n } from "@/hooks/useI18n";
import { grillKeyboardIntent, type GrillUiMetadata } from "@/lib/grill-ui";
import { createGrillDraftClient, type GrillDraft } from "@/lib/grill-drafts";
import { encodeGrillResponse } from "@/builtin/pi-grill-me/src/ui-wire";
import type { ExtensionUiRequest } from "@/lib/types";

type SelectRequest = Extract<ExtensionUiRequest, { method: "select" }>;
type DisplayMetadata = Omit<GrillUiMetadata, "actions"> & {
  interaction?: "inline-v1";
  taskTitle?: string;
  sections?: { title: string; body: string }[];
  actions: (GrillUiMetadata["actions"][number] & { label?: string })[];
};
interface Props {
  request: SelectRequest;
  grill: DisplayMetadata;
  draftScope?: string;
  onRespond: (request: SelectRequest, response: { value: string } | { cancelled: true }) => void | boolean | Promise<void | boolean>;
}
const buttonStyle: CSSProperties = {
  border: "1px solid var(--border)", borderRadius: 7, padding: "8px 12px",
  background: "var(--bg-panel)", color: "var(--text)", cursor: "pointer",
  whiteSpace: "pre-wrap", overflowWrap: "anywhere", minWidth: 0, textAlign: "left", font: "inherit",
};
const primary: CSSProperties = { background: "var(--accent)", color: "var(--accent-contrast)" };
const prose: CSSProperties = { whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.7 };

export function GrillDialog(props: Props) {
  const { grill, request, draftScope } = props;
  return <GrillPanel key={JSON.stringify([draftScope, request.id, grill])} {...props} />;
}

function GrillPanel({ request, grill, onRespond, draftScope }: Props) {
  const { t } = useI18n();
  const inline = grill.interaction === "inline-v1";
  const question = grill.screen === "question";
  const [client] = useState(() => createGrillDraftClient(draftScope ?? "", request.id, grill.revision));
  const [draft, setDraft] = useState<GrillDraft>({ text: "" });
  const [loading, setLoading] = useState(true);
  const [saveError, setSaveError] = useState("");
  const [conflict, setConflict] = useState(false);
  const edited = useRef(false);
  const showSaveError = (error: unknown) => {
    if (!mounted.current) return;
    const collision = error instanceof Error && error.message === "conflict";
    setConflict(collision); setSaveError(t(collision ? "grill.draftConflict" : "grill.draftFailed"));
  };
  const [collapsed, setCollapsed] = useState(false);
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const inputId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const sent = useRef(false);
  const mounted = useRef(true);
  const answers = grill.actions.filter((action) => action.kind === "answer");
  const edits = grill.actions.filter((action) => action.kind === "edit");
  const controls = grill.actions.filter((action) => action.kind !== "answer" && action.kind !== "edit");
  const selected = answers.find((action) => action.option === draft.option);
  const heading = inline && !question ? t(grill.screen === "final-review" ? "grill.confirmPlan" : "grill.stageReview") : grill.heading ?? request.title;
  const screenLabel = t(question ? "grill.question" : grill.screen === "stage-review" ? "grill.stageReview" : "grill.finalReview");
  const hasText = !!draft.text.trim();
  const length = draft.text.length + (question ? selected?.option.length ?? 0 : 0);
  const expired = request.expiresAt !== undefined && now >= request.expiresAt;
  const exitBlocked = busy || expired;
  const blocked = exitBlocked || loading;
  const updateDraft = (next: GrillDraft) => {
    edited.current = true; setDraft(next); setError("");
    void client.save(next).then(() => { if (mounted.current) setSaveError(""); }, showSaveError);
  };
  useEffect(() => {
    let active = true;
    void client.load().then(value => { if (active && !edited.current) setDraft(value); }, error => { if (active) showSaveError(error); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; client.dispose(); };
  }, [client]);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { composing.current = false; dialog.current?.focus({ preventScroll: true }); }, [collapsed]);
  useEffect(() => {
    if (request.expiresAt === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const expiry = setTimeout(() => client.dispose(), Math.max(0, request.expiresAt - Date.now()));
    return () => { clearInterval(timer); clearTimeout(expiry); };
  }, [client, request.expiresAt]);

  const respond = async (response: { value: string } | { cancelled: true }, exit?: "pause" | "cancel") => {
    const exiting = exit !== undefined || "cancelled" in response;
    if ((!exiting && loading) || composing.current || sent.current || (request.expiresAt !== undefined && Date.now() >= request.expiresAt)) return;
    sent.current = true; setBusy(true); setError("");
    let stamp: string | null | undefined;
    try { stamp = await client.flush(); }
    catch (error) {
      showSaveError(error);
      if (!exiting) { sent.current = false; if (mounted.current) setBusy(false); return; }
    }
    try {
      const accepted = await onRespond(request, response);
      if (accepted === false) throw new Error("rejected");
      client.dispose();
      if (exit !== "pause" && stamp !== undefined) await client.clear(stamp).catch(showSaveError);
    } catch {
      sent.current = false;
      if (mounted.current) { setBusy(false); setError(t("grill.sendFailed")); }
    }
  };
  const intent = (value: "pause" | "cancel" | "feedback" | "answer") => {
    if ((value === "answer" || value === "feedback") && length > 4000) return;
    respond({ value: encodeGrillResponse(grill, { intent: value,
      ...(value === "answer" && selected ? { option: selected.option } : {}),
      ...((value === "answer" || value === "feedback") && hasText ? { text: draft.text } : {}) }) }, value === "pause" || value === "cancel" ? value : undefined);
  };
  const answer = () => {
    if (!selected && !hasText) return;
    if (inline && length > 4000) return;
    if (inline && hasText) intent("answer");
    else if (selected) respond({ value: selected.option });
  };
  const countdown = request.expiresAt === undefined ? null : <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("chat.extensionExpiresIn", { seconds: Math.max(0, Math.ceil((request.expiresAt - now) / 1000)) })}</span>;
  const button = (disabled = false): CSSProperties => ({ ...buttonStyle, opacity: disabled ? .45 : 1, cursor: disabled ? "default" : "pointer" });

  return <div data-grill-overlay onCompositionStartCapture={() => { composing.current = true; }} onCompositionEndCapture={() => { composing.current = false; }}
    onKeyDownCapture={(event) => {
      const isComposing = composing.current || event.nativeEvent.isComposing || event.keyCode === 229;
      const keyboardIntent = grillKeyboardIntent(event.key, isComposing);
      if (event.key === "Enter" && event.target instanceof HTMLTextAreaElement) return;
      if (keyboardIntent === "block-submit" || keyboardIntent === "cancel") {
        event.preventDefault(); event.stopPropagation();
        if (keyboardIntent === "cancel") { if (inline) setCollapsed(true); else respond({ cancelled: true }); }
        return;
      }
      if (event.key === "Tab" && dialog.current) {
        const focusable = Array.from(dialog.current.querySelectorAll<HTMLElement>("button:not(:disabled), textarea:not(:disabled), [tabindex='0']"));
        const first = focusable[0], last = focusable.at(-1);
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first?.focus(); }
      }
    }}
    style={{ position: "absolute", inset: 0, zIndex: 90, display: "flex", alignItems: collapsed ? "flex-start" : "center", justifyContent: "center", padding: "clamp(8px, 2vw, 20px)", pointerEvents: "none", fontFamily: "inherit", fontSize: 14 }}>
    {collapsed ? <button type="button" aria-expanded={false} onClick={() => setCollapsed(false)} style={{ ...buttonStyle, pointerEvents: "auto", width: "min(760px, 100%)" }}>
      Grill Me · {heading} · {t("chat.extensionExpand")} {countdown}
    </button> : <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-busy={loading || busy} aria-label={heading} data-grill-screen={grill.screen}
      style={{ pointerEvents: "auto", width: "min(760px, 100%)", maxHeight: "100%", minWidth: 0, display: "flex", flexDirection: "column", background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: "var(--dialog-radius, 12px)", boxShadow: "var(--dialog-shadow, 0 20px 60px rgba(0,0,0,.28))", overflow: "hidden", outline: "none" }}>
      <header style={{ flexShrink: 0, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "10px 14px", borderBottom: "1px solid var(--border)" }}>
        <span style={{ color: "var(--accent)", fontSize: 12, fontWeight: 600 }}>Grill Me</span>
        <span style={{ flex: 1, fontSize: 12, color: "var(--text-dim)" }}>{screenLabel}</span>{countdown}
        <button type="button" aria-label={t("chat.extensionCollapse")} aria-expanded={true} onClick={() => setCollapsed(true)} style={{ ...buttonStyle, padding: "4px 10px" }}>−</button>
      </header>
      <div data-grill-scroll tabIndex={0} style={{ overflowY: "auto", overflowX: "hidden", minHeight: 0, padding: "16px clamp(12px, 3vw, 22px)", flex: "1 1 auto" }}>
        {grill.stages.length === 1 ? <div data-grill-stage={grill.stages[0].status} style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 12, overflowWrap: "anywhere" }}>{grill.stages[0].title} · {t(`grill.${grill.stages[0].status}`)}</div> : <ol aria-label={screenLabel} style={{ display: "flex", flexWrap: "nowrap", overflowX: "auto", maxWidth: "100%", gap: "6px 18px", listStyle: "none", padding: "0 0 4px", margin: "0 0 16px" }}>
          {grill.stages.map((stage, index) => <li key={stage.id} data-grill-stage={stage.status} aria-current={stage.status === "active" ? "step" : undefined}
            style={{ flex: "0 0 auto", minWidth: 0, fontSize: 12, color: stage.status === "active" ? "var(--accent)" : "var(--text-dim)", whiteSpace: "nowrap" }}>
            {index + 1}. {stage.title} <span style={{ display: "block", fontSize: 11, marginTop: 2 }}>{t(`grill.${stage.status}`)}</span>
          </li>)}
        </ol>}
        {grill.taskTitle && <div title={grill.taskTitle} style={{ color: "var(--text-dim)", fontSize: 12, marginBottom: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{grill.taskTitle}</div>}
        <h2 style={{ ...prose, margin: "0 0 12px", fontSize: 20, fontWeight: 600, lineHeight: 1.4 }}>{heading}</h2>
        <div data-grill-body style={{ ...prose, marginBottom: 16 }}>
          {grill.sections?.length ? grill.sections.map((section, index) => <section key={index} style={{ marginBottom: 16 }}>
            <h3 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 600 }}>{section.title}</h3><div>{section.body}</div>
          </section>) : inline && !question ? grill.body.split("\n\n").map((paragraph, index) => {
            const newline = paragraph.indexOf("\n");
            const title = newline < 0 ? "" : paragraph.slice(0, newline);
            const isHeading = /^(?:当前需求|累计问答|范围变更|待核对反馈|完整边界)：$/.test(title);
            return <section key={index} style={{ marginBottom: 12 }}>
              {isHeading ? <><h3 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 600 }}>{title}</h3><div>{paragraph.slice(newline + 1)}</div></> : paragraph}
            </section>;
          }) : grill.body}
        </div>
        {answers.length > 0 && <div role="radiogroup" aria-label={heading} style={{ display: "grid", gap: 8 }} onKeyDown={(event) => {
          const keyIntent = grillKeyboardIntent(event.key, composing.current || event.nativeEvent.isComposing || event.keyCode === 229);
          if (blocked || !["next", "previous", "first", "last"].includes(keyIntent ?? "")) return;
          event.preventDefault(); event.stopPropagation();
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]"));
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          const next = keyIntent === "first" ? 0 : keyIntent === "last" ? buttons.length - 1 : (index + (keyIntent === "next" ? 1 : -1) + buttons.length) % buttons.length;
          updateDraft({ ...draft, option: answers[next].option }); buttons[next]?.focus(); buttons[next]?.scrollIntoView({ block: "nearest" });
        }}>
          {answers.map((action) => <button key={action.option} type="button" role="radio" disabled={blocked} aria-checked={selected?.option === action.option} onClick={() => updateDraft({ ...draft, option: action.option })}
            style={{ ...button(blocked), padding: "11px 12px", borderColor: selected?.option === action.option ? "var(--accent)" : "var(--border)", boxShadow: selected?.option === action.option ? "inset 0 0 0 1px var(--accent)" : undefined }}>
            <span aria-hidden="true" style={{ color: selected?.option === action.option ? "var(--accent)" : "var(--text-dim)", marginRight: 8 }}>{selected?.option === action.option ? "◉" : "○"}</span>{action.label ?? action.option}
          </button>)}
        </div>}
        {inline && <div style={{ marginTop: 16 }}>
          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
            <label htmlFor={inputId} style={{ flex: 1 }}>{t(question ? "grill.yourThoughts" : "grill.adjustments")}</label>
            {question && selected && <button type="button" disabled={blocked} onClick={() => updateDraft({ text: draft.text })} style={{ ...button(blocked), fontSize: 12, padding: "3px 6px" }}>{t("grill.clearSelection")}</button>}
          </div>
          <textarea id={inputId} value={draft.text} disabled={blocked} maxLength={4000} rows={3} onChange={event => updateDraft({ ...draft, text: event.target.value })}
            style={{ ...buttonStyle, ...prose, display: "block", width: "100%", resize: "vertical", minHeight: 78, maxHeight: "35vh", cursor: "text" }} />
          <div role={length > 4000 ? "alert" : undefined} style={{ fontSize: 11, color: length > 4000 ? "var(--error, #d9534f)" : "var(--text-dim)", textAlign: "right", marginTop: 4 }}>{length > 4000 ? t("grill.tooLong") : `${length} / 4000`}</div>
        </div>}
        {edits.length > 0 && <div data-grill-edits style={{ display: "grid", gap: 8, marginTop: 12 }}>{edits.map((action) => <button key={action.option} type="button" disabled={blocked || (inline && hasText)} data-grill-action="edit" onClick={() => respond({ value: action.option })} style={{ ...button(blocked || (inline && hasText)), color: "var(--accent)" }}>{action.label ?? action.option}</button>)}</div>}
      </div>
      <footer data-grill-footer style={{ flexShrink: 0, display: "flex", flexWrap: "wrap", gap: 8, padding: "10px 14px", borderTop: "1px solid var(--border)", background: "var(--bg-panel)", maxHeight: "45vh", overflowY: "auto" }}>
        {saveError && <div role="alert" style={{ width: "100%", color: "var(--error, #d9534f)" }}>
          {saveError} <button type="button" disabled={loading || busy} onClick={() => {
            setLoading(true);
            const operation = conflict ? client.load().then(value => { if (mounted.current) { edited.current = false; setDraft(value); } }) : client.retry();
            void operation.then(() => { if (mounted.current) { setSaveError(""); setConflict(false); } }, showSaveError)
              .finally(() => { if (mounted.current) setLoading(false); });
          }}>{t(conflict ? "grill.loadRemoteDraft" : "grill.retryDraft")}</button>
        </div>}
        {error && <div role="alert" style={{ width: "100%", color: "var(--error, #d9534f)", overflowWrap: "anywhere" }}>{error}</div>}
        {ending ? <>
          <span style={{ width: "100%" }}>{t("grill.endConfirm")}</span>
          <button type="button" data-grill-confirm-end disabled={exitBlocked} onClick={() => intent("cancel")} style={button(exitBlocked)}>{t("grill.endTask")}</button>
          <button type="button" disabled={blocked} onClick={() => setEnding(false)} style={button(blocked)}>{t("grill.keepTask")}</button>
        </> : <>
          {question && (answers.length > 0 || inline) && <button type="button" data-grill-submit-answer disabled={blocked || (!selected && !(inline && hasText)) || (inline && length > 4000)} onClick={answer}
            style={{ ...button(blocked || (!selected && !(inline && hasText)) || (inline && length > 4000)), ...primary, order: 3, marginLeft: "auto", flex: "0 1 auto" }}>{t("grill.next")}</button>}
          {inline && !question && hasText && <button type="button" data-grill-submit-feedback disabled={blocked || length > 4000} onClick={() => intent("feedback")} style={{ ...button(blocked || length > 4000), ...primary, order: 3, marginLeft: "auto", flex: "0 1 auto" }}>{t("grill.submitAdjustment")}</button>}
          {controls.map((action) => {
            if (inline && action.kind === "custom") return null;
            const disabled = action.kind === "pause" ? exitBlocked : blocked || (inline && hasText);
            if (inline && !question && hasText && (action.kind === "confirm" || action.kind === "next")) return null;
            return <button key={action.option} type="button" disabled={disabled} data-grill-action={action.kind}
              onClick={() => { if (inline && action.kind === "pause") intent("pause"); else respond({ value: action.option }, action.kind === "pause" ? "pause" : undefined); }}
              style={{ ...button(disabled), ...(action.kind === "confirm" || action.kind === "next" ? { ...primary, order: 3, marginLeft: "auto", flex: "0 1 auto" } : {}) }}>
              {inline && action.kind === "confirm" ? t(grill.screen === "final-review" ? "grill.confirmContinue" : "grill.confirmStage") : action.label ?? action.option}
            </button>;
          })}
          <button type="button" data-grill-end disabled={exitBlocked} onClick={() => { if (inline) setEnding(true); else respond({ cancelled: true }); }} style={button(exitBlocked)}>{t(inline ? "grill.endTask" : "chat.cancel")}</button>
        </>}
      </footer>
    </div>}
  </div>;
}

"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useI18n } from "@/hooks/useI18n";
import { grillKeyboardIntent, type GrillUiMetadata } from "@/lib/grill-ui";
import type { ExtensionUiRequest } from "@/lib/types";

type SelectRequest = Extract<ExtensionUiRequest, { method: "select" }>;
interface Props {
  request: SelectRequest;
  grill: GrillUiMetadata;
  onRespond: (request: SelectRequest, response: { value: string } | { cancelled: true }) => void;
}
const buttonStyle: CSSProperties = {
  border: "1px solid var(--border)", borderRadius: 8, padding: "10px 14px",
  background: "var(--bg-panel)", color: "var(--text)", cursor: "pointer",
  whiteSpace: "pre-wrap", overflowWrap: "anywhere", minWidth: 0, textAlign: "left", font: "inherit",
};

export function GrillDialog({ request, grill, onRespond }: Props) {
  const { t } = useI18n();
  const [state, setState] = useState<{ id: string; option?: string; collapsed: boolean }>({ id: request.id, collapsed: false });
  const current = state.id === request.id ? state : { id: request.id, collapsed: false, option: undefined };
  if (state.id !== request.id) setState(current);
  const [now, setNow] = useState(Date.now);
  const dialog = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const sent = useRef<string | undefined>(undefined);
  const answers = grill.actions.filter((action) => action.kind === "answer");
  const edits = grill.actions.filter((action) => action.kind === "edit");
  const controls = grill.actions.filter((action) => action.kind !== "answer" && action.kind !== "edit");
  const selected = answers.find((action) => action.option === current.option);
  const heading = grill.heading ?? request.title;
  const screenLabel = t(grill.screen === "question" ? "grill.question" : grill.screen === "stage-review" ? "grill.stageReview" : "grill.finalReview");

  useEffect(() => {
    composing.current = false;
    dialog.current?.focus({ preventScroll: true });
  }, [request.id, current.collapsed]);
  useEffect(() => {
    if (request.expiresAt === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [request.expiresAt]);

  const respond = (response: { value: string } | { cancelled: true }) => {
    if (composing.current || sent.current === request.id) return;
    if (request.expiresAt !== undefined && Date.now() >= request.expiresAt) return;
    if ("value" in response && !request.options.includes(response.value)) return;
    sent.current = request.id;
    onRespond(request, response);
  };
  const countdown = request.expiresAt === undefined ? null : <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("chat.extensionExpiresIn", { seconds: Math.max(0, Math.ceil((request.expiresAt - now) / 1000)) })}</span>;

  return <div
    data-grill-overlay
    onCompositionStartCapture={() => { composing.current = true; }}
    onCompositionEndCapture={() => { composing.current = false; }}
    onKeyDownCapture={(event) => {
      const intent = grillKeyboardIntent(event.key, composing.current || event.nativeEvent.isComposing || event.keyCode === 229);
      if (intent === "block-submit" || intent === "cancel") {
        event.preventDefault(); event.stopPropagation();
        if (intent === "cancel") respond({ cancelled: true });
        return;
      }
      if (event.key === "Tab" && dialog.current) {
        const focusable = Array.from(dialog.current.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex='0']"));
        const first = focusable[0], last = focusable.at(-1);
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }}
    style={{ position: "absolute", inset: 0, zIndex: 90, display: "flex", alignItems: current.collapsed ? "flex-start" : "center", justifyContent: "center", padding: "clamp(8px, 2vw, 20px)", pointerEvents: "none" }}
  >
    {current.collapsed ? <button type="button" aria-expanded={false} onClick={() => setState({ ...current, collapsed: false })} style={{ ...buttonStyle, pointerEvents: "auto", width: "min(760px, 100%)" }}>
      {t("chat.extensionPending")} · {heading} · {t("chat.extensionExpand")} {countdown}
    </button> : <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={heading} data-grill-screen={grill.screen}
      style={{ pointerEvents: "auto", width: "min(760px, 100%)", maxHeight: "100%", minWidth: 0, display: "flex", flexDirection: "column", background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: "0 20px 60px rgba(0,0,0,.28)", overflow: "hidden", outline: "none" }}>
      <header style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
        <strong style={{ color: "var(--accent)", flex: 1 }}>{screenLabel}</strong>{countdown}
        <button type="button" aria-label={t("chat.extensionCollapse")} aria-expanded={true} onClick={() => setState({ ...current, collapsed: true })} style={buttonStyle}>−</button>
      </header>
      <div data-grill-scroll tabIndex={0} style={{ overflowY: "auto", overflowX: "hidden", minHeight: 0, padding: "18px clamp(12px, 3vw, 24px)", flex: "1 1 auto" }}>
        <ol aria-label={screenLabel} style={{ display: "flex", flexWrap: "wrap", gap: "12px 18px", listStyle: "none", padding: 0, margin: "0 0 24px" }}>
          {grill.stages.map((stage, index) => <li key={stage.id} data-grill-stage={stage.status} aria-current={stage.status === "active" ? "step" : undefined} style={{ flex: "1 1 110px", minWidth: 0, color: stage.status === "pending" ? "var(--text-muted)" : "var(--text)", overflowWrap: "anywhere" }}>
            <span style={{ display: "inline-grid", placeItems: "center", width: 28, height: 28, borderRadius: "50%", marginRight: 8, background: stage.status === "pending" ? "var(--bg-panel)" : "var(--accent)", color: stage.status === "pending" ? "var(--text-muted)" : "var(--accent-contrast)" }}>{index + 1}</span>
            {stage.title}<span style={{ display: "block", marginTop: 5, fontSize: 11, color: "var(--text-dim)" }}>{t(`grill.${stage.status}`)}</span>
          </li>)}
        </ol>
        <h2 style={{ margin: "0 0 16px", fontSize: 22, lineHeight: 1.4, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{heading}</h2>
        <div data-grill-body style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.7, marginBottom: 20 }}>{grill.body}</div>
        {answers.length > 0 && <div role="radiogroup" aria-label={heading} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))", gap: 10 }} onKeyDown={(event) => {
          const intent = grillKeyboardIntent(event.key, composing.current || event.nativeEvent.isComposing);
          if (!["next", "previous", "first", "last"].includes(intent ?? "")) return;
          event.preventDefault(); event.stopPropagation();
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]"));
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          const next = intent === "first" ? 0 : intent === "last" ? buttons.length - 1 : (index + (intent === "next" ? 1 : -1) + buttons.length) % buttons.length;
          setState({ ...current, option: answers[next].option });
          buttons[next]?.focus(); buttons[next]?.scrollIntoView({ block: "nearest" });
        }}>
          {answers.map((action) => <button key={action.option} type="button" role="radio" aria-checked={selected?.option === action.option} onClick={() => setState({ ...current, option: action.option })} style={{ ...buttonStyle, padding: "14px 16px", borderColor: selected?.option === action.option ? "var(--accent)" : "var(--border)", boxShadow: selected?.option === action.option ? "inset 0 0 0 1px var(--accent)" : undefined }}>
            <span aria-hidden="true" style={{ color: selected?.option === action.option ? "var(--accent)" : "var(--text-dim)", marginRight: 10 }}>{selected?.option === action.option ? "◉" : "○"}</span>{action.option}
          </button>)}
        </div>}
        {edits.length > 0 && <div data-grill-edits style={{ display: "grid", gap: 10, marginTop: 16 }}>{edits.map((action) => <button key={action.option} type="button" data-grill-action="edit" onClick={() => respond({ value: action.option })} style={{ ...buttonStyle, padding: "14px 16px", color: "var(--accent)" }}>{action.option}</button>)}</div>}
      </div>
      <footer data-grill-footer style={{ flexShrink: 0, display: "flex", flexWrap: "wrap", gap: 8, padding: "12px 18px", borderTop: "1px solid var(--border)", background: "var(--bg-panel)", maxHeight: "35vh", overflowY: "auto" }}>
        {answers.length > 0 && <button type="button" data-grill-submit-answer disabled={!selected} onClick={() => { if (selected) respond({ value: selected.option }); }} style={{ ...buttonStyle, flex: "1 1 160px", background: "var(--accent)", color: "var(--accent-contrast)", opacity: selected ? 1 : .45, cursor: selected ? "pointer" : "default" }}>{t("grill.next")}</button>}
        {controls.map((action) => <button key={action.option} type="button" data-grill-action={action.kind} onClick={() => respond({ value: action.option })} style={{ ...buttonStyle, flex: "1 1 140px", ...(action.kind === "confirm" || action.kind === "next" ? { background: "var(--accent)", color: "var(--accent-contrast)" } : {}) }}>{action.option}</button>)}
        <button type="button" onClick={() => respond({ cancelled: true })} style={buttonStyle}>{t("chat.cancel")}</button>
      </footer>
    </div>}
  </div>;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { GrillTaskStatus } from "@/builtin/pi-grill-me/src/ui-wire";

interface Props {
  task: GrillTaskStatus;
  busy?: boolean;
  onAction: (action: "resume" | "cancel") => Promise<void> | void;
}
export function GrillTaskBar(props: Props) {
  if (props.task.status !== "paused") return null;
  return <PausedTask key={JSON.stringify([props.task.sessionId, props.task.revision])} {...props} />;
}
function PausedTask({ task, busy, onAction }: Props) {
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const act = async (action: "resume" | "cancel") => {
    if (busy || locked.current) return;
    locked.current = true; setPending(true); setError("");
    try { await onAction(action); }
    catch { if (mounted.current) setError(t("grill.taskActionFailed")); }
    finally { if (mounted.current) { locked.current = false; setPending(false); } }
  };
  const disabled = busy || pending;
  return <div data-grill-task-bar style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 90, padding: "clamp(8px, 2vw, 20px)", display: "flex", justifyContent: "center", pointerEvents: "none" }}>
    <section aria-label={t("grill.paused")} style={{ pointerEvents: "auto", width: "min(760px, 100%)", minWidth: 0, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", fontSize: 14 }}>
      <div style={{ color: "var(--accent)", fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Grill Me</div>
      <div title={task.title} style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{task.title}</div>
      <div style={{ color: "var(--text-dim)", margin: "6px 0 12px" }}>{t("grill.paused")}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {(["resume", "cancel"] as const).map(action => <button key={action} type="button" data-grill-task-action={action} disabled={disabled} onClick={() => { void act(action); }}
          style={{ border: "1px solid var(--border)", borderRadius: 7, padding: "8px 12px", font: "inherit", minWidth: 0, overflowWrap: "anywhere", background: action === "resume" ? "var(--accent)" : "var(--bg-panel)", color: action === "resume" ? "var(--accent-contrast)" : "var(--text)", opacity: disabled ? .45 : 1, cursor: disabled ? "default" : "pointer" }}>
          {t(action === "resume" ? "grill.resumeTask" : "grill.endTask")}
        </button>)}
      </div>
      {error && <div role="alert" style={{ marginTop: 8, color: "var(--error, #d9534f)" }}>{error}</div>}
    </section>
  </div>;
}

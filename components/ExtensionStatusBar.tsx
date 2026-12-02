"use client";

import { stripAnsi } from "@/lib/ansi";
import type { ExtensionStatusItem, ExtensionWidgetItem } from "@/lib/types";
import { AnsiText } from "./AnsiText";
import { ExtensionWidgets } from "./ExtensionWidgets";

import { formatExtensionStatusLine } from "@/lib/extension-status-display";
export { formatExtensionStatusLine, sanitizeExtensionStatusText } from "@/lib/extension-status-display";

export function ExtensionStatusBar({
  statuses,
  widgets = [],
  expandTodo = false,
}: {
  statuses: ExtensionStatusItem[];
  widgets?: ExtensionWidgetItem[];
  expandTodo?: boolean;
}) {
  // Desktop uses the agents panel; the native fleet view duplicates it here.
  const visibleWidgets = widgets.filter((widget) => widget.key !== "fleet");
  if (statuses.length === 0 && visibleWidgets.length === 0) return null;

  const statusLine = formatExtensionStatusLine(statuses);
  const plainStatusLine = stripAnsi(statusLine);

  return (
    <div
      className={`extension-status-shelf${visibleWidgets.length > 0 ? " has-widgets" : ""}${statuses.length > 0 ? " has-status" : ""}`}
    >
      {visibleWidgets.length > 0 && <ExtensionWidgets widgets={visibleWidgets} expandTodo={expandTodo} />}
      {statuses.length > 0 && (
        <div
          role="status"
          className="extension-status-line"
          aria-label={plainStatusLine}
          title={plainStatusLine}
        >
          <span className="extension-status-text">
            <AnsiText text={statusLine} />
          </span>
        </div>
      )}
    </div>
  );
}

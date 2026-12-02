import type { ExtensionWidgetItem } from "./types";

export const DEFAULT_EXPANDED_WIDGET_LINES = 3;
export const WIDGET_UPDATE_IDLE_MS = 1100;

export function formatExtensionWidgetContent(lines: string[]): string {
  return lines.join("\n");
}

export function snapshotExtensionWidgetContents(
  widgets: ExtensionWidgetItem[],
): Map<string, string[]> {
  return new Map(widgets.map((widget) => [widget.key, [...widget.lines]]));
}

export function getUpdatedExtensionWidgetKeys(
  previous: ReadonlyMap<string, readonly string[]> | null,
  next: ReadonlyMap<string, readonly string[]>,
): string[] {
  if (!previous) return [];
  return Array.from(next, ([key, lines]) => {
    const previousLines = previous.get(key);
    if (!previousLines || previousLines.length !== lines.length) {
      return previousLines ? key : null;
    }
    return lines.some((line, index) => line !== previousLines[index]) ? key : null;
  }).filter((key): key is string => key !== null);
}

export function getDefaultExpandedWidgetKey(
  widgets: ExtensionWidgetItem[],
  expandTodo = false,
): string | null {
  // Only a todo tool call in the currently displayed session opens the list.
  // Replayed widgets on session return keep their compact status-bar chip.
  if (expandTodo && widgets.some((widget) => widget.key === "rpiv-todos" && widget.lines.length > 0)) {
    return "rpiv-todos";
  }
  return widgets.find((widget) => {
    if (widget.key === "rpiv-todos") return false;
    const lineCount = widget.lines.length;
    return lineCount > 1 && lineCount <= DEFAULT_EXPANDED_WIDGET_LINES;
  })?.key ?? null;
}

export function getNextExpandedWidgetKey(
  currentKey: string | null,
  requestedKey: string,
): string | null {
  return currentKey === requestedKey ? null : requestedKey;
}

export function resolveExpandedWidgetKey(
  widgets: ExtensionWidgetItem[],
  userSelection: string | null | undefined,
  expandTodo = false,
): string | null {
  if (userSelection === null) return null; // A manual collapse wins over updates.
  if (userSelection && widgets.some((widget) => widget.key === userSelection)) return userSelection;
  return getDefaultExpandedWidgetKey(widgets, expandTodo);
}


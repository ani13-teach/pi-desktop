import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { FileViewer } from "../components/FileViewer";
import { I18nProvider } from "../hooks/useI18n";
import type { FileViewerState } from "../lib/file-viewer-state";
import "./desktop.css";

const params = new URLSearchParams(location.search);
const filePath = params.get("path") ?? "";
const cwd = params.get("cwd") ?? "";
const sourceSessionId = params.get("session") || undefined;
const theme = params.get("theme") ?? "auto";
localStorage.setItem("pi-theme", theme);
localStorage.setItem("pi-locale", params.get("locale") ?? "zh-CN");
const resolvedTheme = theme === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme;
document.documentElement.dataset.theme = resolvedTheme;
document.documentElement.classList.toggle("dark", resolvedTheme === "dark" || resolvedTheme === "pine");

function send(type: string, detail: unknown = null) {
  (window as unknown as { ipc: { postMessage: (data: string) => void } }).ipc.postMessage(JSON.stringify({ type, detail }));
}
class NativeFileWatch extends EventTarget {
  readyState = 0;
  onerror: ((event: Event) => void) | null = null;
  private changed = () => this.dispatchEvent(new MessageEvent("change", { data: "{}" }));
  private connection = (event: Event) => {
    const connected = (event as CustomEvent<boolean>).detail;
    this.readyState = connected ? 1 : 0;
    this.dispatchEvent(new Event(connected ? "connected" : "error"));
    if (!connected) this.onerror?.(event);
  };
  constructor() {
    super();
    window.addEventListener("native-file-changed", this.changed);
    window.addEventListener("native-file-watch", this.connection);
    if (params.get("watching") === "true") queueMicrotask(() => {
      if (this.readyState !== 2) this.connection(new CustomEvent("native-file-watch", { detail: true }));
    });
  }
  close() {
    this.readyState = 2;
    window.removeEventListener("native-file-changed", this.changed);
    window.removeEventListener("native-file-watch", this.connection);
  }
}
Object.defineProperty(window, "EventSource", { value: NativeFileWatch });
const initialState: FileViewerState = {
  displayMode: "preview", wrapLines: params.get("wrap") === "true",
  scrollTop: Number(params.get("top")) || 0, scrollLeft: Number(params.get("left")) || 0,
};
function Preview() {
  useEffect(() => { send("ready"); }, []);
  return <FileViewer filePath={filePath} cwd={cwd} sourceSessionId={sourceSessionId}
    initialState={initialState}
    onStateChange={state => { Object.assign(initialState, state); send("state", state); }}
    onOpenFile={path => send("open", path)}
    onAtMention={() => send("mention")}
    onMentionLines={(_path, start, end) => send("mention", [start, end])} />;
}
let scrollPending = false;
document.addEventListener("scroll", event => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.classList.contains("file-viewer-content") || scrollPending) return;
  scrollPending = true;
  requestAnimationFrame(() => {
    scrollPending = false;
    initialState.scrollTop = target.scrollTop;
    initialState.scrollLeft = target.scrollLeft;
    send("state", initialState);
  });
}, true);
document.addEventListener("click", event => {
  const anchor = (event.target as Element | null)?.closest("a[download]");
  if (!anchor) return;
  event.preventDefault();
  send("download");
}, true);
window.addEventListener("error", event => send("error", event.message));
window.addEventListener("unhandledrejection", event => send("error", String(event.reason)));
createRoot(document.getElementById("root")!).render(<I18nProvider><Preview /></I18nProvider>);

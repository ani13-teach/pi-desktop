/**
 * Desktop renderer entry.
 *
 * The shims connect the pi-desktop UI APIs (fetch, EventSource,
 * XMLHttpRequest, next/navigation) to the Electron IPC bridge.
 */
import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";

import { isDarkTheme, isThemePreference } from "../lib/theme";
import { resolveBrowserLocale } from "../lib/i18n/registry";
import { localizeUserMessage } from "../lib/i18n/user-message";
import { userMessages } from "../lib/i18n/messages/user-messages";

import { installDesktopEventSource } from "./shims/desktop-eventsource";
import { installDesktopFetch } from "./shims/desktop-fetch";
import { installDesktopXhr } from "./shims/desktop-xhr";

import "./desktop.css";
import "./mcp-settings.css";

/**
 * The same work lib/theme's THEME_INIT_SCRIPT does in the web build, without an
 * inline script: in a desktop window there is no server round trip to hide, and
 * running it before the first render is enough to avoid a flash.
 */
function applyInitialTheme(): void {
  let preference = "auto";
  try {
    const saved = localStorage.getItem("pi-theme");
    if (isThemePreference(saved)) preference = saved;
  } catch {
    // storage blocked: fall through to the system preference
  }
  const resolved = preference === "auto"
    ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : preference;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.classList.toggle("dark", resolved === "dark" || resolved === "pine");
}

function installShims(): void {
  installDesktopFetch();
  installDesktopEventSource();
  installDesktopXhr();
}

function reportFatal(error: unknown): void {
  const message = error instanceof Error ? `${error.message}\n\n${error.stack ?? ""}` : String(error);
  console.error("[pi-desktop] renderer failed to start:", message);
  const root = document.getElementById("root");
  if (!root) return;
  root.innerHTML = "";
  const box = document.createElement("pre");
  box.style.cssText = "padding:16px;font:12px/1.5 ui-monospace,Consolas,monospace;color:#e88;white-space:pre-wrap";
  let saved: string | null = null;
  try { saved = localStorage.getItem("pi-locale"); } catch { /* Fall back to the browser language. */ }
  const locale = resolveBrowserLocale(saved ? [saved] : navigator.languages);
  document.documentElement.lang = locale;
  box.textContent = userMessages(locale)["message.rendererFailed"] + "\n\n" + localizeUserMessage(error, locale);
  root.appendChild(box);
}

async function startRenderer(): Promise<void> {
  // Startup transaction recovery precedes all preference reads and UI effects.
  await window.piDesktop?.backupBoot?.();
  const resume = await window.piDesktop?.resumeTray?.();
  if (resume) {
    const { restoreDrafts } = await import("../lib/draft-store");
    restoreDrafts(resume.drafts);
  }
  installShims();
  applyInitialTheme();
  // Keep preference-owning module initialization behind recovery too, not just
  // React effects. Future module-level preference caches cannot observe old UI.
  const [{AppShell},{I18nProvider},{BackendRecoveryBar}] = await Promise.all([
    import("../components/AppShell"), import("../hooks/useI18n"), import("./backend-recovery"),
  ]);
  const container = document.getElementById("root");
  if (!container) throw new Error("missing #root element");
  createRoot(container).render(
    <StrictMode>
      <Suspense fallback={null}>
        {/*
          The recovery bar shares the full-height root with the application.
          Let the content column use the remaining space.
        */}
        <I18nProvider>
          <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
            <BackendRecoveryBar />
            <div style={{ flex: "1 1 auto", minHeight: 0 }}>
              <AppShell />
            </div>
          </div>
        </I18nProvider>
      </Suspense>
    </StrictMode>,
  );
}
void startRenderer().catch(reportFatal);

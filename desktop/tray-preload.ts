// This preload has no backend bridge. Only the two fixed buttons can send actions.
import { ipcRenderer } from "electron";
import { isDarkTheme, isThemePreference } from "../lib/theme";
import { userMessages } from "../lib/i18n/messages/user-messages";
import type { Locale } from "../lib/i18n/types";

let theme = process.argv.find((arg) => arg.startsWith("--pi-tray-theme="))?.split("=")[1];
const applyTheme = () => {
  if (!document.documentElement || !isThemePreference(theme) || theme === "auto") return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.toggle("dark", isDarkTheme(theme));
};
ipcRenderer.on("pi-desktop:tray-theme", (_event, nextTheme: unknown) => {
  if (!isThemePreference(nextTheme) || nextTheme === "auto") return;
  theme = nextTheme;
  applyTheme();
});

let locale: Locale = "en";
const initialLocale = process.argv.find(arg => arg.startsWith("--pi-locale="))?.split("=")[1];
if (initialLocale === "en" || initialLocale === "zh-CN" || initialLocale === "zh-TW") locale = initialLocale;
const applyLocale = () => {
  if (!document.documentElement) return;
  document.documentElement.lang = locale;
  const messages = userMessages(locale);
  for (const [id, key] of [["tray-status", "trayRunning"], ["open-main", "trayOpen"], ["quit-app", "trayQuit"]]) {
    const element = document.getElementById(id);
    if (element) element.textContent = messages["message." + key];
  }
};
ipcRenderer.on("pi-desktop:locale", (_event, next: unknown) => {
  if (next !== "en" && next !== "zh-CN" && next !== "zh-TW") return;
  locale = next; applyLocale();
});
window.addEventListener("DOMContentLoaded", () => {
  applyTheme();
  applyLocale();
  document.getElementById("open-main")?.addEventListener("click", () => {
    ipcRenderer.send("pi-desktop:tray-action", "open");
  });
  document.getElementById("quit-app")?.addEventListener("click", () => {
    ipcRenderer.send("pi-desktop:tray-action", "quit");
  });
});

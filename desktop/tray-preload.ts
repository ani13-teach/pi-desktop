// This preload has no backend bridge. Only the two fixed buttons can send actions.
import { ipcRenderer } from "electron";
import { isDarkTheme, isThemePreference } from "../lib/theme";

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

window.addEventListener("DOMContentLoaded", () => {
  applyTheme();
  document.getElementById("open-main")?.addEventListener("click", () => {
    ipcRenderer.send("pi-desktop:tray-action", "open");
  });
  document.getElementById("quit-app")?.addEventListener("click", () => {
    ipcRenderer.send("pi-desktop:tray-action", "quit");
  });
});

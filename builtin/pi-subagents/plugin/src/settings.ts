import * as core from "./core/settings.js";
import { desktopCwd } from "./desktop-host.js";
export * from "./core/settings.js";

export function loadSettings(cwd: string = desktopCwd()): core.SubagentsSettings {
  return core.loadSettings(cwd);
}
export function saveSettings(settings: core.SubagentsSettings, cwd: string = desktopCwd()): boolean {
  return core.saveSettings(settings, cwd);
}
export function applyAndEmitLoaded(appliers: core.SettingsAppliers, emit: core.SettingsEmit, cwd: string = desktopCwd()): core.SubagentsSettings {
  return core.applyAndEmitLoaded(appliers, emit, cwd);
}
export function saveAndEmitChanged(snapshot: core.SubagentsSettings, successMsg: string, emit: core.SettingsEmit, cwd: string = desktopCwd(), previous?: core.SubagentsSettings): { message: string; level: "info" | "warning" } {
  return core.saveAndEmitChanged(snapshot, successMsg, emit, cwd, previous);
}

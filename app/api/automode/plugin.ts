import { existsSync } from "node:fs";
import { readOfficialPlugins, officialPluginEnabled, type OfficialPluginOptions } from "../../../lib/official-plugins";

export interface AutomodePlugin {
  installed: boolean | null; enabled: boolean; active: null;
  paths: string[]; path: string | null; version: string | null; error: string | null;
}

/** Automode status follows the exact same official manifest and switch as session loading. */
export async function readAutomodePlugin(_cwd: string, agentDir: string, _trusted: boolean, options: OfficialPluginOptions = {}): Promise<AutomodePlugin> {
  const empty: AutomodePlugin = { installed: false, enabled: false, active: null, paths: [], path: null, version: null, error: null };
  try {
    const plugin = readOfficialPlugins(options).find(plugin => plugin.id === "automode");
    if (!plugin) return empty;
    const installed = plugin.extensions.every(path => existsSync(path));
    return { ...empty, installed, enabled: installed && officialPluginEnabled(plugin, agentDir),
      paths: plugin.extensions, path: plugin.installedPath, version: plugin.version };
  } catch (error) {
    return { ...empty, installed: null, error: error instanceof Error ? error.message : String(error) };
  }
}

export type LocalPluginOrigin = "user" | "project";
export interface LocalPluginEntryDeclaration {
  path: string;
  id: string;
  defaultEnabled?: boolean;
  settingsPage?: string;
}
export interface LocalPluginInfo {
  id: string;
  name: string;
  path: string;
  version?: string;
  description?: string;
  origin: LocalPluginOrigin;
  enabled: boolean;
  configured: boolean;
  extensions: Array<{
    name: string;
    path: string;
    enabled: boolean;
    settingsPage?: string;
    id?: string;
  }>;
  resources?: Array<{ kind: "skills" | "prompts" | "themes"; path: string; enabled: boolean }>;
  errors: string[];
  settingsPage?: string;
}
export interface LocalPluginDiagnostic {
  path: string;
  message: string;
}
export interface LocalPluginsResponse {
  plugins: LocalPluginInfo[];
  diagnostics: LocalPluginDiagnostic[];
}

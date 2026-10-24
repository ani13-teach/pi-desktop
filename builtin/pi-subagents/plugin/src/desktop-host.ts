import type { DesktopHost } from "./core/desktop-host.js";
export type { AgentResourcePolicy, DesktopChildInfo, DesktopHost, DefaultResourceLoaderOptions, ResourceLoaderReloadOptions } from "./core/desktop-host.js";

// Each Desktop root imports the single-file bundle with a unique query. This
// module and every relative dependency therefore belong to that root only.
export let host: DesktopHost | undefined;

export function configureDesktopHost(value?: DesktopHost): void {
  host = value;
}

export function desktopCwd(): string {
  return host?.cwd ?? process.cwd();
}

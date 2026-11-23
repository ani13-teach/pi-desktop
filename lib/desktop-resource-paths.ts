import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

export function desktopResourceHome(): string {
  return process.env.PI_DESKTOP_DATA_ROOT ? resolve(process.env.PI_DESKTOP_DATA_ROOT) : homedir();
}

/** Global cross-tool resources are copied into the Desktop profile during migration. */
export function isDesktopResourcePath(path: string): boolean {
  if (!process.env.PI_DESKTOP_DATA_ROOT) return true;
  const global = join(process.env.HOME || homedir(), ".agents");
  const rel = relative(global, resolve(path));
  return !(rel === "" || rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Scope the skills CLI's global install only; terminals and MCP keep the real home. */
export function desktopSkillInstallEnvironment(): NodeJS.ProcessEnv {
  if (!process.env.PI_DESKTOP_DATA_ROOT) return { ...process.env, FORCE_COLOR: "0" };
  const home = desktopResourceHome();
  return { ...process.env, HOME: home, USERPROFILE: home, XDG_STATE_HOME: "", FORCE_COLOR: "0" };
}

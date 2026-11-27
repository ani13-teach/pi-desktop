import { homedir } from "node:os";

export function desktopResourceHome(): string {
  return homedir();
}

export function desktopSkillInstallEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, FORCE_COLOR: "0" };
}

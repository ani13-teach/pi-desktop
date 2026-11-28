import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { resolveBrowserLocale } from "../lib/i18n/registry";
import type { Locale } from "../lib/i18n/types";

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "zh-CN" || value === "zh-TW";
}

export async function readDesktopLocale(file: string, systemLanguages: string[]): Promise<Locale> {
  try {
    const value: unknown = JSON.parse(await fs.readFile(file, "utf8"));
    if (isLocale(value)) return value;
  } catch { /* Missing or unreadable preferences use the system language. */ }
  return resolveBrowserLocale(systemLanguages);
}

export async function writeDesktopLocale(file: string, locale: Locale): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    await fs.writeFile(temporary, JSON.stringify(locale) + "\n", { encoding: "utf8", flag: "wx" });
    await fs.rename(temporary, file);
  } finally { await fs.rm(temporary, { force: true }); }
}

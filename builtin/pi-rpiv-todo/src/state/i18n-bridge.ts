import type { TaskStatus } from "../tool/types.js";
import de from "../locales/de.json";
import en from "../locales/en.json";
import es from "../locales/es.json";
import fr from "../locales/fr.json";
import ptBR from "../locales/pt-BR.json";
import pt from "../locales/pt.json";
import ru from "../locales/ru.json";
import uk from "../locales/uk.json";
import zh from "../locales/zh.json";

export const I18N_NAMESPACE = "@juicesharp/rpiv-todo";

const locales: Record<string, Record<string, string>> = { de, en, es, fr, "pt-br": ptBR, pt, ru, uk, zh };

// Keep /languages changes live, including when the old todo plugin never loaded.
type I18nSnapshot = { locale?: string; namespaces?: Record<string, Record<string, string>> };
function translations(locale: string): Record<string, string> {
  const normalized = locale.split(/[.:]/)[0].replaceAll("_", "-").toLowerCase();
  return locales[normalized] ?? locales[normalized.split("-")[0]] ?? en;
}
export function t(key: string, fallback: string): string {
  const snapshot = (globalThis as unknown as Record<symbol, I18nSnapshot | undefined>)[Symbol.for("rpiv-i18n")];
  const value = snapshot?.namespaces?.[I18N_NAMESPACE]?.[key];
  if (typeof value === "string") return value;
  const locale = snapshot?.locale || process.env.LC_ALL || process.env.LC_MESSAGES
    || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale;
  return translations(locale)[key] ?? fallback;
}

export function formatStatusLabel(status: TaskStatus): string {
  switch (status) {
    case "pending": return t("status.pending", "pending");
    case "in_progress": return t("status.in_progress", "in progress");
    case "completed": return t("status.completed", "completed");
    case "deleted": return t("status.deleted", "deleted");
  }
}

import { getLocalePlugin } from "../lib/i18n/registry.ts";
import { localizeUserMessage } from "../lib/i18n/user-message.ts";
import type { Locale } from "../lib/i18n/types.ts";
import { formatModelCatalogSummary, formatModelTestSummary, type ModelTestDisplay } from "../lib/model-diagnostic-display.ts";
import { interpolateMessage } from "../lib/i18n/format.ts";

export function nativeUserMessage(input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid user message input");
  const { locale, message } = input as Record<string, unknown>;
  if (typeof locale !== "string" || !getLocalePlugin(locale as Locale) || typeof message !== "string" || message.length > 65536) throw new Error("Invalid user message input");
  return localizeUserMessage(message, locale as Locale);
}

export function nativeModelCatalogSummary(input: unknown): string {
  const {locale,recommendation,appliedCount,providerName,countTemplate}=input as {locale:string;recommendation:Parameters<typeof formatModelCatalogSummary>[0];appliedCount:number;providerName:string;countTemplate?:boolean};
  const plugin=getLocalePlugin(locale);
  if(!plugin || !recommendation?.price || !["reliable","unreliable"].includes(recommendation.price.status) || !Number.isSafeInteger(appliedCount) || appliedCount<0 || typeof providerName!=="string")throw new Error("Invalid catalog summary input");
  return formatModelCatalogSummary(recommendation,appliedCount,providerName,(key,params)=>interpolateMessage(plugin.messages[key]??key,countTemplate&&key==="models.catalogFilled"?{...params,count:"{count}"}:params));
}

export function nativeModelTestSummary(input: unknown): string | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid model test input");
  const { locale, state }=input as {locale?: unknown;state?: ModelTestDisplay};
  const plugin=typeof locale==="string"?getLocalePlugin(locale):undefined;
  if (!plugin || !state || !["idle","testing","success","error"].includes(state.phase) || [state.message,state.responseText].some(value=>value!==undefined && (typeof value!=="string" || value.length>65536)) || [state.status,state.latencyMs].some(value=>value!==undefined && (typeof value!=="number" || !Number.isFinite(value)))) throw new Error("Invalid model test input");
  return formatModelTestSummary(state,key=>interpolateMessage(plugin.messages[key]??key));
}

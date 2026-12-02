import type { ModelCatalogRecommendation } from "./model-catalog.ts";
import type { TranslationParams } from "./i18n/types.ts";
type Translate = (key: string, params?: TranslationParams) => string;
export type ModelTestDisplay = {
  phase: "idle" | "testing" | "success" | "error";
  message?: string;
  latencyMs?: number;
  status?: number;
  responseText?: string;
};

export function formatModelCatalogSummary(recommendation: ModelCatalogRecommendation, appliedCount: number, providerName: string, t: Translate): string {
  const applied=appliedCount>0?t("models.catalogFilled",{count:appliedCount}):t("models.catalogNoEmptyFields");
  if(recommendation.price.status==="unreliable")return `${applied} · ${t(recommendation.price.reason==="no-exact-match"?"models.catalogNoExactMatch":"models.catalogPriceUnreliable")}`;
  const price=recommendation.price.method==="provider"?t("models.catalogPriceProvider",{provider:recommendation.price.providerName??recommendation.price.providerId??providerName}):recommendation.price.method==="base-url"?t("models.catalogPriceBaseUrl",{provider:recommendation.price.providerName??recommendation.price.providerId??providerName}):t("models.catalogPriceConsensus",{support:recommendation.price.support,total:recommendation.price.total});
  return `${applied} · ${price}`;
}

export function formatModelTestSummary(state: ModelTestDisplay, t: Translate): string | null {
  if (state.phase === "idle") return null;
  if (state.phase === "testing") return t("i18n.testingModel");
  const meta = [state.latencyMs !== undefined ? `${state.latencyMs}ms` : null, state.status !== undefined ? `HTTP ${state.status}` : null].filter(Boolean);
  return [t(state.phase === "success" ? "i18n.connected" : "i18n.failed"), ...meta, state.phase === "success" ? state.responseText || null : state.message].filter(Boolean).join(" · ");
}

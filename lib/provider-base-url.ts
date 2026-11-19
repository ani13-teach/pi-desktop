import type { Api, Model } from "@earendil-works/pi-ai";

export function defaultProviderApiPath(api: string): string {
  if (api === "google-generative-ai") return "/v1beta";
  if (api === "anthropic-messages" || api === "openai-completions" || api === "openai-responses") return "/v1";
  return "";
}

export function withProviderRequestBaseUrl<TApi extends Api>(model: Model<TApi>, configured: boolean): Model<TApi> {
  // Keep SDK and extension defaults, which can intentionally use unversioned routes.
  if (!configured && model.api !== "google-generative-ai") return model;
  if (model.api !== "anthropic-messages" && model.api !== "google-generative-ai"
    && model.api !== "openai-completions" && model.api !== "openai-responses") return model;

  const input = model.baseUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/?#]+(?:\/[^?#]*)?$/i.test(input)) return model;
  let url: URL;
  try { url = new URL(input); } catch { return model; }

  // The Anthropic SDK appends /v1/messages itself.
  const baseUrl = model.api === "anthropic-messages"
    ? (/\/v1$/i.test(url.pathname) ? input.slice(0, -3) : input)
    : input + (url.pathname === "/" ? defaultProviderApiPath(model.api) : "");
  return baseUrl === model.baseUrl ? model : { ...model, baseUrl };
}

import { createDeferredModule, useDeferredModule } from "@/lib/deferred-module";

const syntaxRuntime = createDeferredModule(() => import("./syntax-runtime"));

export function useSyntaxRuntime(enabled: boolean) {
  return useDeferredModule(syntaxRuntime, enabled).value;
}

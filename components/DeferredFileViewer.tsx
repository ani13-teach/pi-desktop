"use client";

import type { ComponentProps } from "react";
import type { FileViewer as LoadedFileViewer } from "./FileViewer";
import { createDeferredModule, useDeferredModule } from "@/lib/deferred-module";
import { useI18n } from "@/hooks/useI18n";
import fileViewerUrl from "deferred-module-url:@/components/FileViewer.tsx";

let loadAttempt = 0;
const fileViewer = createDeferredModule((): Promise<typeof import("./FileViewer")> => {
  if (loadAttempt++ === 0) return import("./FileViewer");
  const url = new URL(fileViewerUrl, import.meta.url);
  url.searchParams.set("retry", String(loadAttempt));
  return import(/* @vite-ignore */ url.href);
});

export function FileViewer(props: ComponentProps<typeof LoadedFileViewer>) {
  const { t } = useI18n();
  const { value, failed, retry } = useDeferredModule(fileViewer);
  if (value) return <value.FileViewer {...props} />;
  return (
    <div role={failed ? "alert" : "status"} style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, color: "var(--text-dim)", fontSize: 12 }}>
      {failed ? <>{t("files.viewerLoadFailed")}<button type="button" className="file-viewer-mode-button" onClick={retry}>{t("settingsUi.retry")}</button></> : t("files.loading")}
    </div>
  );
}

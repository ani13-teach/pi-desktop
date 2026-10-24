import { readFile } from "node:fs/promises";
import * as piAi from "@earendil-works/pi-ai";
import * as piCodingAgent from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import * as piTui from "@earendil-works/pi-tui";
import * as typeboxValue from "typebox/value";

export default async function (pi: ExtensionAPI) {
  const revision = JSON.parse(await readFile(new URL("./dist/runtime.json", import.meta.url), "utf8"));
  if (typeof revision.module !== "string" || !/^runtime\.[0-9a-f]{64}\.mjs$/.test(revision.module)) {
    throw new Error("Invalid subagent plugin runtime revision");
  }
  const { createSubagentModule } = await import(new URL("./dist/" + revision.module, import.meta.url).href);
  const native = createSubagentModule({
    "@earendil-works/pi-ai": piAi,
    "@earendil-works/pi-coding-agent": piCodingAgent,
    "@earendil-works/pi-tui": piTui,
    "typebox/value": typeboxValue,
  }) as typeof import("./src/index.js");
  const request = {
    protocolVersion: 1 as const,
    pluginId: "pi-desktop-subagents",
    pi,
    module: native,
    handled: false,
    ready: undefined as Promise<void> | undefined,
  };
  pi.events.emit("pi-desktop:subagents:register:v1", request);
  if (request.handled === true) {
    if (!request.ready || typeof request.ready.then !== "function") {
      throw new Error("Desktop subagents registration requires a ready promise");
    }
    await request.ready;
    return;
  }
  native.default(pi);
}

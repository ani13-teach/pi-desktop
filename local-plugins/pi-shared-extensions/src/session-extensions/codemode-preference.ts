import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const CODEMODE_USAGE_RULES = [
  "默认优先使用 codemode 编排工具调用。出现以下任一情况时应使用：两个及以上相互独立的调用；不需要模型中途判断的连续操作；需要对结果进行筛选、统计、去重或汇总；需要批量执行同类操作。",
  "独立调用优先使用 Promise.allSettled，并保留失败信息。只向模型返回下一步判断所需的内容。",
  "单次简单操作，以及必须先理解上一步结果才能决定下一步的操作，可以直接调用工具。不要为提高调用次数而机械包装单个调用。",
];

export default function codemodePreference(pi: ExtensionAPI) {
  // Preference is separate from the SDK tool provider, so disabling it never removes codemode.
  pi.on("before_agent_start", (event) => {
    if (!pi.getActiveTools().includes("codemode")) return;
    for (const rule of CODEMODE_USAGE_RULES) {
      if (!event.systemPromptOptions.promptGuidelines.includes(rule)) {
        event.systemPromptOptions.promptGuidelines.push(rule);
      }
    }
  });
}

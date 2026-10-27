import { createCodemodeExtension, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

const USAGE_RULES = [
  `提示词规则

何时使用 codemode：
- 同一批次有 ≥2 个工具调用时，必须通过 codemode 编排，不得在外层直接并行发起。
- 连续多步操作且中途无需模型判断时，优先使用 codemode。
- 需要对结果做筛选、统计、去重或汇总时，优先使用 codemode。

何时直接调用：
- 单次工具调用直接调用即可，无需经过 codemode。

执行模式：
- 互相独立的调用使用 Promise.allSettled 并行，保留失败信息。
- 有依赖关系或可能冲突的变更按顺序执行。
- 只向模型返回下一步判断所需的内容，过滤多余输出。`,
];

export default function codemode(pi: ExtensionAPI) {
  return createCodemodeExtension({ mode: "on" })({
    ...pi,
    registerTool(tool) {
      if (tool.name !== "codemode") {
        pi.registerTool(tool);
        return;
      }
      pi.registerTool({
        ...tool,
        promptGuidelines: [...new Set([...(tool.promptGuidelines ?? []), ...USAGE_RULES])],
      });
    },
  });
}

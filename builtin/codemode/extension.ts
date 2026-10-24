import { createCodemodeExtension, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

const USAGE_RULES = [
  "默认优先使用 codemode 编排工具调用。出现以下任一情况时应使用：两个及以上相互独立的调用；不需要模型中途判断的连续操作；需要对结果进行筛选、统计、去重或汇总；需要批量执行同类操作。",
  "独立调用优先使用 Promise.allSettled，并保留失败信息。只向模型返回下一步判断所需的内容。",
  "单次简单操作，以及必须先理解上一步结果才能决定下一步的操作，可以直接调用工具。不要为提高调用次数而机械包装单个调用。",
].join("\n");

function prependRules(description: string): string {
  return description.startsWith(USAGE_RULES) ? description : `${USAGE_RULES}\n\n${description}`;
}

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
        description: prependRules(tool.description),
        prepareLoadout(loadout) {
          const changes = tool.prepareLoadout?.(loadout);
          return {
            ...changes,
            descriptions: {
              ...changes?.descriptions,
              codemode: prependRules(changes?.descriptions?.codemode ?? tool.description),
            },
          };
        },
      });
    },
  });
}

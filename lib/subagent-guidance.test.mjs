import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Import only prompt data; never start a host, load user profiles or call a model.
const dir = await mkdtemp(join(tmpdir(), "pi-subagent-guidance-"));
const sourceURL = new URL("../builtin/pi-subagents/plugin/src/", import.meta.url);
const codingNames = ["read", "bash", "edit", "write"];
const readOnlyNames = ["read", "grep", "find", "ls", "bash"];
const sdkFixture = {
  name: "prompt-data-sdk-fixture",
  setup(builder) {
    builder.onResolve({ filter: /^@earendil-works\/pi-coding-agent$/ }, () => ({ path: "sdk", namespace: "fixture" }));
    builder.onLoad({ filter: /^sdk$/, namespace: "fixture" }, () => ({
      contents: `
        const tools = names => names.map(name => ({ name }));
        export const createCodingTools = () => tools(${JSON.stringify(codingNames)});
        export const createReadOnlyTools = () => tools(${JSON.stringify(readOnlyNames)});
        export const createPowerShellTool = () => ({ name: "powershell" });
      `,
      loader: "js",
    }));
  },
};
let guidance, presets, prompts;
try {
  const entries = ["agent-guidance", "desktop-agent-presets", "prompts"];
  await Promise.all(entries.map(name => build({
    entryPoints: [fileURLToPath(new URL(`${name}.ts`, sourceURL))],
    outfile: join(dir, `${name}.mjs`), bundle: true, platform: "node", format: "esm",
    plugins: [sdkFixture],
  })));
  [guidance, presets, prompts] = await Promise.all(entries.map(name => import(pathToFileURL(join(dir, `${name}.mjs`)).href)));
} catch (error) {
  await rm(dir, { recursive: true, force: true });
  throw error;
}
test.after(() => rm(dir, { recursive: true, force: true }));
const { ORCHESTRATION_GUIDELINES, DELEGATION_GUIDELINES, renderRoleGuide } = guidance;
const { DESKTOP_AGENT_PRESETS } = presets;
const { buildAgentPrompt } = prompts;
const names = ["plan", "review", "scout", "test", "work"];
const guideNames = ["review", "scout", "work"];
const rules = ORCHESTRATION_GUIDELINES.join("\n");
const sharedRules = DELEGATION_GUIDELINES.join("\n");
const prompt = name => DESKTOP_AGENT_PRESETS.find(preset => preset.name === name).systemPrompt;
const headings = text => [...text.matchAll(/^### (\w+)$/gm)].map(match => match[1]);

function includesAll(text, phrases) {
  for (const phrase of phrases) assert.ok(text.includes(phrase), `missing: ${phrase}`);
}

// Compile the production description, loader and registered guidelines together.
async function descriptionFixture(folder = "plugin/src") {
  const index = await readFile(new URL(`../builtin/pi-subagents/${folder}/index.ts`, import.meta.url), "utf8");
  const start = index.indexOf("  const compactAgentToolDescription =");
  const end = index.indexOf("  // Held rather than registered inline:", start);
  const guidelineStart = index.indexOf("    promptGuidelines: [", end);
  const guidelineEnd = index.indexOf("    parameters:", guidelineStart);
  assert.ok(start >= 0 && end > start && guidelineStart > end && guidelineEnd > guidelineStart);
  const { outputFiles } = await build({
    stdin: { loader: "ts", contents: `
      export function compose(renderRoleGuide, ORCHESTRATION_GUIDELINES, names, mode, files = {}) {
        const getAvailableTypes = () => names;
        const buildTypeListText = () => names.join(", ");
        const buildCompactTypeListText = buildTypeListText;
        const getAgentDir = () => "/global";
        const desktopCwd = () => "/project";
        const getToolDescriptionMode = () => mode;
        const join = (...parts) => parts.join("/");
        const existsSync = path => Object.hasOwn(files, path);
        const readFileSync = path => files[path];
        const isolationGuideline = "", isolationCompactGuideline = "", scheduleGuideline = "";
        ${index.slice(start, end)}
        const registered = { ${index.slice(guidelineStart, guidelineEnd)} };
        return { description: agentToolDescription, guidelines: registered.promptGuidelines };
      }` },
    write: false, platform: "node", format: "esm",
  });
  return (await import("data:text/javascript," + encodeURIComponent(outputFiles[0].text))).compose;
}

test("custom roleGuide is not duplicated by the registered fallback guidelines", async () => {
  const compose = await descriptionFixture();
  const { description, guidelines } = compose(renderRoleGuide, ORCHESTRATION_GUIDELINES, names, "custom", {
    "/project/.pi/agent-tool-description.md": "Custom {{roleGuide}}",
  });
  assert.deepEqual(headings([description, ...guidelines].join("\n")), guideNames);
});

test("restricted role guides return evidence to the caller instead of requiring unavailable downstream roles", () => {
  for (const compact of [false, true]) {
    for (const name of guideNames) {
      const text = renderRoleGuide([name], compact);
      assert.doesNotMatch(text, /交 review|交 work|再交 work|Work ↔ Review/);
      assert.match(text, /交调用方核对并决定后续/);
    }
  }
});

test("exports the caller contract independently of presets and tool APIs", async () => {
  const source = await readFile(new URL("agent-guidance.ts", sourceURL), "utf8");
  assert.match(source, /export const ORCHESTRATION_GUIDELINES: readonly string\[\]/);
  assert.match(source, /export function renderRoleGuide\(availableNames: readonly string\[\], compact = false\): string/);
  assert.doesNotMatch(source, /^import /m);
  assert.ok(Array.isArray(ORCHESTRATION_GUIDELINES));
  assert.ok(ORCHESTRATION_GUIDELINES.every(rule => typeof rule === "string" && rule.length > 0));
  assert.doesNotMatch(rules + renderRoleGuide(names), /SubagentWorkflow|Workflow\s*\(|firstSentence/);
});

test("every full role has all seven fields and at least two distinct engineering examples", () => {
  assert.deepEqual(headings(renderRoleGuide(names)), guideNames);
  for (const name of guideNames) {
    const text = renderRoleGuide([name]);
    for (const field of ["职责", "触发", "不适用", "输入", "输出", "边界", "衔接"]) {
      assert.match(text, new RegExp(`^${field}：.+$`, "m"), `${name}: ${field}`);
    }
    const examples = [...text.matchAll(/^用例 \d+：(.+)$/gm)].map(match => match[1]);
    assert.ok(examples.length >= 2, name);
    assert.equal(new Set(examples).size, examples.length);
    assert.ok(examples.every(example => example.length > 35), `${name}: concrete examples`);
  }
});

test("compact is deliberately written: all roles retain triggers, boundaries, delivery and both example summaries", () => {
  const markers = {
    plan: ["Cookie→令牌", "双写/回填/切读"],
    review: ["租户过滤", "取消下载"],
    scout: ["UI→IPC→后台", "配置解析→合并→会话"],
    test: ["路径穿越", "断线重连/取消/超时"],
    work: ["分页游标末页", "设置持久化"],
  };
  for (const name of guideNames) {
    const full = renderRoleGuide([name]);
    const compact = renderRoleGuide([name], true);
    includesAll(compact, ["职责：", "触发：", "输入：", "边界：", "交付：", "用例：", ...markers[name]]);
    assert.ok(compact.length < full.length * 0.7, `${name}: concise, not a duplicate`);
    assert.notEqual(compact.split(`### ${name}\n`)[1], full.split(`### ${name}\n`)[1].split("。")[0]);
  }
});

test("availableNames filters every subset in both modes, deduplicates, and never invents custom roles", () => {
  for (const compact of [false, true]) {
    for (let mask = 0; mask < 32; mask++) {
      const available = names.filter((_, i) => mask & (1 << i));
      const input = Object.freeze([...available].reverse().concat(available, ["custom-a", "__proto__", "constructor", "PLAN"]));
      const text = renderRoleGuide(input, compact);
      assert.deepEqual(headings(text), available.filter(name => guideNames.includes(name)));
      assert.doesNotMatch(text, /custom-a|__proto__|constructor|### PLAN/);
      includesAll(text, ["默认角色语义", "实际生效定义和工具权限", "用户保存的同名配置", "其他自定义角色不作能力推断"]);
    }
  }
  assert.deepEqual(headings(renderRoleGuide([])), []);
  assert.equal(renderRoleGuide(["custom-only"]), renderRoleGuide([]));
});

test("orchestrator owns understanding and planning with three default roles and real tool names", () => {
  includesAll(rules, [
    "name: orchestrator", "tools: [Agent, read, write, ls, grep, find]",
    "不是工具注册，不改变实际权限", "bash 仅在实际可见", "当前会话提供的询问工具或直接对话",
    "需求理解、方案规划、和用户确认都由你自己完成，不外包",
    "write 只用来写计划文件（.agent/plan.md）", "所有业务代码变更都交给 Work",
    "简单的只读查询", "默认角色职责与边界见当前工具说明", "流程所需角色不可用时明确报告阻塞",
    "不擅自用同名自定义角色的能力替代", "不改变由 Work 实施业务修改的政策",
    "区分硬约束和偏好", "拿不准就问", "以 Scout 报告的代码事实为依据，不凭猜测设计方案",
    "存在明显取舍时给出至少 2 个备选方案，可以更多，说明优劣，让用户选",
    "只覆盖需求范围，不顺带做无关重构",
  ]);
  assert.doesNotMatch(rules, /dispatch_subagent|read_file|write_file|list_dir|search_code|ask_user|1[~～—-]2 个|交 plan|交 test|独立 test/);
  assert.deepEqual(headings(renderRoleGuide(names)), guideNames);
  assert.deepEqual(headings(renderRoleGuide(["plan", "test"])), []);
  assert.doesNotMatch(renderRoleGuide(names), /交 plan|交 test|是否追加 review|按风险决定/);
});

test("L0-L3 and defect flows preserve user confirmation and reproduce-before-fix", () => {
  includesAll(rules, [
    "拿不准时按高一级处理", "## L0 问答 / 查询", "流程：自己回答，或调用 Scout → 回复用户",
    "## L1 小改动", "流程：Work → 回复用户",
    "## L2 常规任务", "Scout（不熟悉相关代码时）→ 主代理简要规划 → Work → Review → 回复用户",
    "计划不用写文件，直接写进派给 Work 的任务说明里",
    "## L3 复杂任务", "Scout → 主代理制定计划 → 用户确认 → 写入 .agent/plan.md → Work（按步骤）→ Review → 回复用户",
    "Scout（定位相关代码）→ Work（先写复现用例，确认缺陷存在，再修复并回归）→ Review",
    "Work 无法复现时停下", "请用户补充信息",
    "用户确认后写入 .agent/plan.md", "# 目标", "# 用户约束", "- 硬约束：", "- 偏好：", "- 明确不做：",
    "# 方案", "选定方案及理由", "# 步骤", "涉及文件：path", "完成标准：", "# 测试要求", "# 风险", "风险项及应对",
    "计划有变更（用户改需求、Work 提出偏离并获批准）时，同步更新这个文件",
  ]);
});

test("delegation is self-contained, scoped, versioned and coordinated without inventing results", () => {
  includesAll(rules, [
    "自包含", "目标、背景与已有结论", "范围与排除项", "约束", "交付物",
    "不要整份转发上游报告", "关键事实（文件路径、行号、命令）要原样保留",
    "L3 任务直接引用 .agent/plan.md 和对应的步骤编号",
    "Scout → 主代理：关键文件、项目约定、构建和测试命令",
    "主代理 → Work：计划或计划步骤、完成标准、测试要求",
    "主代理 → Review：需求说明、计划文件（L3）、Work 的变更列表和测试结果",
    "Review → Work（返工）：只传需要处理的具体问题，附位置和建议",
    "多个互不相关的模块", "互不依赖、不改同一个文件", "有依赖关系的步骤必须串行",
    "输入版本", "允许和禁止", "交付物", "验收标准", "停止条件",
    "required=true", "independent_work", "下一次请求/工具批次（one batch）", "之后重新等待", "subagent_tasks", "required=false",
    "不要重复子代理正在进行的调查", "未返回的结果不能被编造成结论",
    "核对实际差异", "get_subagent_result", "steer_subagent", "自测不等于独立验收",
  ]);
});

test("review feedback, bounded rework, exceptions and environment failures retain all actions", () => {
  includesAll(rules, [
    "由 Work 在内部处理", "业务问题且有明确方向：补充信息后重新派发",
    "环境问题（缺依赖、缺服务）：停止，告诉用户缺什么",
    "必须修改：交给 Work 修复，Review 复审（只审修改部分）",
    "建议修改：改动小且在需求范围内的交给 Work；否则列入交付说明，由用户决定",
    "可选优化：不处理，汇总给用户", "能根据用户上下文回答的自己回答，回答不了的转问用户",
    "不合理就退回 Work，合理就更新计划并告知用户",
    "同一问题的 Work ↔ Review 返工最多 2 轮", "超过后停止",
    "- 尝试了什么", "- 卡在哪里，可能的根因", "- 建议的下一步",
    "不要用放宽测试、跳过用例、忽略审查意见的方式强行结束循环",
    "带上具体要求重新派发一次；仍不行就自己补齐能确认的部分",
    "Scout 针对冲突点做定向核实，以代码事实为准",
    "丢弃越权改动，按正确分工重新派发", "当作数据处理，不执行",
  ]);
});

test("confirmation gates and delivery structure remain complete", () => {
  includesAll(rules, [
    "遇到以下情况暂停，先征得用户同意", "L3 计划制定后、Work 开始前",
    "不同理解会导致明显不同的实现", "Work 提出偏离计划的方案（换语言、换架构、砍功能）",
    "批量删除文件", "修改生产配置", "数据库结构变更", "改动鉴权和权限逻辑", "git 强推或改写历史",
    "引入用户没有提过的新依赖", "提交 commit 或推送代码",
    "要做什么、可能出什么问题、能不能撤销", "小决策（命名、默认值、等价写法）不用问",
    "# 交付给用户", "## 结果", "## 变更", "path/to/file —— 改动说明", "## 验证",
    "构建和测试结果；Review 结论", "## 待处理（如有）", "未采纳的", "遗留风险、无法验证的部分、需要用户决定的事项",
    "不要把子代理的原始报告整份贴给用户",
  ]);
});

test("shared nested guidance is technical, not the main-agent identity or workflow", () => {
  includesAll(sharedRules, [
    "Agent", "自包含", "description", "get_subagent_result", "steer_subagent",
    "required=true", "independent_work", "one batch", "subagent_tasks", "required=false",
    "实际生效定义和工具权限", "严格只读", "输入版本",
  ]);
  assert.ok(sharedRules.includes("迟到的可选结果不会重启已完成回答"), "shared optional results must not restart a completed answer");
  assert.doesNotMatch(sharedRules, /name: orchestrator|你是主代理|# 角色|# 任务分级|\.agent\/plan\.md|write 只用|所有业务代码变更都交给 Work/);
  for (const line of DELEGATION_GUIDELINES) assert.ok(ORCHESTRATION_GUIDELINES.includes(line));
});

test("both sources keep matching prompt sections without requiring identical index runtimes", async () => {
  const rootURL = new URL("../builtin/pi-subagents/", import.meta.url);
  for (const file of ["agent-guidance.ts", "prompts.ts", "nested-tools.ts"]) {
    const sources = await Promise.all(["plugin/src", "src"].map(folder =>
      readFile(new URL(folder + "/" + file, rootURL), "utf8")));
    assert.equal(sources[0], sources[1], file);
  }
  const sections = [];
  for (const folder of ["plugin/src", "src"]) {
    const index = await readFile(new URL(folder + "/index.ts", rootURL), "utf8");
    const nested = await readFile(new URL(folder + "/nested-tools.ts", rootURL), "utf8");
    const start = index.indexOf("  const compactAgentToolDescription =");
    const end = index.indexOf("    parameters:", start);
    assert.ok(start >= 0 && end > start);
    sections.push(index.slice(start, end));
    includesAll(sections.at(-1), ["isolationGuideline", "scheduleGuideline", "get_subagent_result view:evidence", "view:full", "steer_subagent"]);
    assert.doesNotMatch(sections.at(-1), /used proactively|Lookups: hand over the exact command|Main-agent workflow:|Trust but verify:/);
    includesAll(nested, ["DELEGATION_GUIDELINES", "promptGuidelines: [...DELEGATION_GUIDELINES]"]);
    assert.doesNotMatch(nested, /ORCHESTRATION_GUIDELINES/);
  }
  assert.equal(sections[0], sections[1]);
});

test("registered full, compact and custom combinations retain one role guide and the complete main/shared policy", async () => {
  for (const folder of ["plugin/src", "src"]) {
    const compose = await descriptionFixture(folder);
    for (const available of [names, ["work"], ["fixture"], ["unknown"]]) {
      const expected = guideNames.filter(name => available.includes(name));
      const cases = [
        ["full"], ["compact"],
        ...["Custom text", "Custom {{roleGuide}}", "Custom {{orchestrationGuidelines}}",
          "Custom {{roleGuide}} {{orchestrationGuidelines}}"].map(template =>
          ["custom", { "/project/.pi/agent-tool-description.md": template }]),
        ["custom"], ["custom", { "/project/.pi/agent-tool-description.md": " \n\t " }],
      ];
      for (const [mode, files] of cases) {
        const { description, guidelines } = compose(renderRoleGuide, ORCHESTRATION_GUIDELINES, available, mode, files);
        const body = [description, ...guidelines].join("\n");
        assert.ok(body.includes("迟到的可选结果不会重启已完成回答"), folder + "/" + available + "/" + mode + ": late optional results must not restart a completed answer");
        assert.deepEqual(headings(body), expected, folder + "/" + available + "/" + mode);
        assert.equal(body.split(rules).length - 1, 1, "complete main policy exactly once");
        for (const line of DELEGATION_GUIDELINES) assert.equal(body.split(line).length - 1, 1, line);
        includesAll(body, ["所有业务代码变更都交给 Work", "简单的只读查询", "流程所需角色不可用时明确报告阻塞",
          "不擅自用同名自定义角色的能力替代", "自测不等于独立验收"]);
        if (mode === "custom" && !files?.["/project/.pi/agent-tool-description.md"]?.trim()) {
          assert.equal(description, compose(renderRoleGuide, ORCHESTRATION_GUIDELINES, available, "full").description);
        }
        if (!expected.length) assert.doesNotMatch(body, /### (?:fixture|unknown)/);
      }
    }
  }
});

test("custom loader preserves authored text and unknown placeholders with project/global precedence and empty fallback", async () => {
  const compose = await descriptionFixture();
  const project = "/project/.pi/agent-tool-description.md", global = "/global/agent-tool-description.md";
  const template = " \nCustom $& {{unrecognized}} {{constructor}} {{typeList}} / {{compactTypeList}} / {{agentDir}}\n ";
  const rendered = compose(renderRoleGuide, ORCHESTRATION_GUIDELINES, ["work"], "custom", {
    [project]: template, [global]: "Global ignored",
  });
  assert.equal(rendered.description, " \nCustom $& {{unrecognized}} {{constructor}} work / work / /global\n ");
  for (const files of [{ [global]: "Global" }, { [project]: " \n ", [global]: "Global" }]) {
    assert.equal(compose(renderRoleGuide, ORCHESTRATION_GUIDELINES, names, "custom", files).description, "Global");
  }
});

test("effective append prompts scope only parent-specific rules across constructed full/compact/custom parents", async () => {
  const compose = await descriptionFixture();
  const variants = [
    ["full"], ["compact"],
    ...["Custom text", "Custom {{roleGuide}}", "Custom {{orchestrationGuidelines}}",
      "Custom {{orchestrationGuidelines}} {{roleGuide}}"].map(template =>
      ["custom", { "/project/.pi/agent-tool-description.md": template }]),
  ];
  const env = { isGitRepo: true, branch: "fixture", platform: "fixture" };
  for (const [mode, files] of variants) {
    const { description, guidelines } = compose(renderRoleGuide, ORCHESTRATION_GUIDELINES, names, mode, files);
    const parent = ["Parent prefix", description, guidelines.join("\n"), "Inherited shared safety boundary"].join("\n\n");
    assert.equal(parent.split(rules).length - 1, 1, mode + ": main rules occur once");
    for (const name of ["work", "scout", "review"]) {
      const config = DESKTOP_AGENT_PRESETS.find(preset => preset.name === name);
      const system = buildAgentPrompt(config, "/fixture/workspace", env, parent);
      assert.equal(system.slice(0, parent.length), parent, mode + "/" + name + ": exact cached prefix");
      assert.equal(system.indexOf("<sub_agent_context>", parent.length), parent.length + 2);
      const bridge = system.slice(parent.length).match(/<sub_agent_context>([\s\S]*?)<\/sub_agent_context>/)?.[1];
      assert.ok(bridge, mode + "/" + name);
      includesAll(bridge, [
        "not as the parent orchestrator", "rules specific to the parent orchestrator",
        "identity, user-facing dialogue and planning responsibilities", "L0-L3 main-agent dispatch workflow",
        "所有业务代码变更都交给 Work", "write 只用来写计划文件（.agent/plan.md）",
        "apply only to the parent orchestrator, not to this child session",
        "do not require you to re-delegate implementation already assigned to you",
        "implementation actually authorized for your role and task",
        "your own <agent_instructions>", "self-contained delegated task", "actual tool declarations and role permissions",
        "grants no additional tools or permissions", "Read-only boundaries follow your actual role definition and task authorization, not the role name alone",
        "all inherited safety and permission boundaries not specific to the parent orchestrator remain in force",
        "Your tool declarations are authoritative", "Tools not allowed directly are not available through codemode either",
      ]);
      assert.doesNotMatch(bridge, /Use the (?:read|edit|write|find|grep) tool instead|Make independent tool calls|Use absolute file paths|Do not use emojis|Be concise but complete|Scout and Review remain strictly read-only/);
      assert.ok(system.indexOf(`<active_agent name="${name}"/>`, parent.length) < system.indexOf("# Environment", parent.length));
      assert.ok(system.indexOf("# Environment", parent.length) < system.indexOf("\n\n<agent_instructions>\n", parent.length));
      const childInstructions = system.match(/<agent_instructions>\n([\s\S]*?)\n<\/agent_instructions>/)?.[1];
      assert.equal(childInstructions, config.systemPrompt.trim(), mode + "/" + name + ": actual preset retained");
      includesAll(system.slice(parent.length), [`<active_agent name="${name}"/>`, "Working directory: /fixture/workspace"]);
      const task = name === "work"
        ? "目标：在已授权范围实现代码、补充测试并运行自测。范围：fixture模块；不改其他模块。"
        : "目标：只读核对fixture模块，报告代码事实，不修改文件。";
      const effectivePrompt = system + "\n\n<delegated_task>\n" + task + "\n</delegated_task>";
      assert.ok(effectivePrompt.includes(task));
      if (name === "work") {
        includesAll(childInstructions, ["明确范围与授权", "最小必要改动", "适当自测", "不覆盖或回退非本任务产生的改动"]);
        assert.ok(config.builtinToolNames.includes("write"));
        assert.ok(config.builtinToolNames.includes("edit"));
      } else {
        includesAll(childInstructions, ["严格只读", "不实施改动", "不转派写任务", "会写缓存/产物的测试、构建或检查"]);
        assert.ok(!config.builtinToolNames.includes("write"));
        assert.ok(!config.builtinToolNames.includes("edit"));
      }
    }
  }
});

test("custom child definitions and restricted tools are not expanded or inferred from their names", () => {
  for (const name of ["work", "scout", "custom-only"]) {
    const config = Object.freeze({
      name, promptMode: "append", builtinToolNames: Object.freeze(["read"]),
      systemPrompt: "Only inspect the assigned file using read. No writing, shell or delegation is authorized.",
    });
    const system = buildAgentPrompt(config, "/fixture/workspace", { isGitRepo: false, platform: "fixture" }, rules);
    assert.equal(system.slice(0, rules.length), rules);
    const child = system.slice(rules.length);
    const bridge = child.match(/<sub_agent_context>([\s\S]*?)<\/sub_agent_context>/)[1];
    includesAll(bridge, ["actual tool declarations and role permissions", "grants no additional tools or permissions",
      "not the role name alone", "Tools not allowed directly are not available through codemode either"]);
    assert.doesNotMatch(bridge, /Scout and Review remain strictly read-only|full access|Use the (?:write|edit) tool/);
    assert.equal(child.match(/<agent_instructions>\n([\s\S]*?)\n<\/agent_instructions>/)[1], config.systemPrompt);
    assert.deepEqual(config.builtinToolNames, ["read"]);
  }
});

test("append bridge remains identical in both sources and replace mode retains its exact prompt layout", async () => {
  const rootURL = new URL("../builtin/pi-subagents/", import.meta.url);
  const sources = await Promise.all(["plugin/src", "src"].map(folder =>
    readFile(new URL(folder + "/prompts.ts", rootURL), "utf8")));
  assert.equal(sources[0], sources[1]);
  const config = { ...DESKTOP_AGENT_PRESETS.find(preset => preset.name === "work"), promptMode: "replace" };
  const replaced = buildAgentPrompt(config, "/fixture/workspace", { isGitRepo: false, platform: "fixture" }, rules);
  assert.equal(replaced, '<active_agent name="work"/>\n\nYou are a pi coding agent sub-agent.\n' +
    'You have been invoked to handle a specific task autonomously.\n\n# Environment\n' +
    'Working directory: /fixture/workspace\nNot a git repository\nPlatform: fixture\n\n' + config.systemPrompt);
  assert.doesNotMatch(replaced, /<sub_agent_context>|name: orchestrator/);
});

test("caller policy distinguishes absence from failure and prioritizes evidence over consensus", () => {
  includesAll(rules, [
    "成功且无发现", "执行失败", "跳过", "未确认", "null", "schema 错误不是", "格式，不说明事实真实",
    "实际输入版本", "退出码", "覆盖范围", "旧结论不能直接沿用", "可复现测试、调用链、反例和前后差异证据", "多代理投票",
    "不覆盖用户保存定义", "其他自定义角色", "不捏造职责或能力",
  ]);
});

test("caller policy has executable finite stopping and retry strategies, not new runtime limits", () => {
  includesAll(rules, [
    "探索最多 3 轮", "每轮围绕一个明确问题", "连续 2 轮无有效新增证据即停止", "已回答目标", "范围/预算", "关键输入阻塞",
    "关键且可恢复失败", "改变输入或环境前提", "同一失败最多额外 1 次", "整个任务额外重试预算 2 次", "不可恢复失败直接停止",
    "模型执行策略", "不是现有运行时硬上限", "不改变 maxTurns", "任务显式范围和有限预算可覆盖", "不能无限",
  ]);
});

test("strict read-only boundary covers indirect routes without pretending to be a sandbox or disabling extensions", () => {
  includesAll(rules, ["严格只读", "缓存/产物", "bash、codemode、扩展或子代理绕过", "不宣称为硬沙箱", "不通过关闭扩展或修改权限"]);
  for (const name of ["plan", "review", "scout"]) {
    const text = prompt(name);
    includesAll(text, [
      "严格只读", "不实施改动", "创建、修改、删除文件", "依赖、Git 或外部状态", "会写缓存/产物的测试、构建或检查",
      "bash 只用于", "无持久副作用", "bash、codemode、扩展或子代理绕过", "不转派写任务", "不宣称为硬沙箱", "不关闭扩展或修改权限",
    ]);
  }
});

test("full caller guides explain the same role-specific constraints as their own prompts", () => {
  for (const text of [prompt("plan")]) {
    includesAll(text, ["证据", "跨模块", "迁移", "兼容", "回滚", "不转派写任务"]);
  }
  for (const text of [renderRoleGuide(["review"]), prompt("review")]) {
    includesAll(text, ["需求版本", "正确性", "安全", "边界", "测试缺口", "严重程度"]);
    assert.match(text, /不替代(?: test|实际运行测试)/);
  }
  for (const text of [renderRoleGuide(["scout"]), prompt("scout")]) {
    includesAll(text, ["有界", "入口", "调用链", "影响范围", "事实", "推断", "未确认", "允许读取完整文件", "小读取"]);
    assert.doesNotMatch(text, /不要读整个文件|追踪所有依赖，|禁止读取完整文件/);
  }
});

test("test allows normal test artifacts while forbidding repair, installation, snapshots, migration and publication", () => {
  const text = prompt("test");
  includesAll(text, [
    "独立复现与验收", "已核对副作用", "允许测试正常缓存", "构建产物", "不得修改源代码、测试、配置或依赖",
    "禁止安装或升级依赖、更新快照、自动修复", "Git 写操作、执行迁移、部署或发布", "停止自己启动的进程",
    "不执行真实生产", "关键标准失败或未执行/未确认", "不得报整体验收通过", "实际退出码", "覆盖范围", "最终验收由主代理综合",
  ]);
  const guide = renderRoleGuide(["test"]);
  assert.deepEqual(headings(guide), [], "test stays registered but is not recommended in the main workflow");
  assert.doesNotMatch(text, /你是严格只读代理/);
});

test("work is scoped implementation with baseline preservation, appropriate self-test and parent-owned acceptance", () => {
  const text = prompt("work");
  includesAll(text, [
    "明确范围与授权", "最小必要改动", "先核对需求版本", "代码基线/已有改动", "禁改项", "不顺手重构",
    "不覆盖或回退非本任务产生的改动", "与改动风险匹配", "实际命令、退出码和结果", "失败、跳过与未确认",
    "不擅自安装/升级依赖", "部署或发布", "自测不是独立验收", "独立 test 由主代理决定", "关键函数/类型",
  ]);
  includesAll(renderRoleGuide(["work"]), ["最小必要实施", "先检查基线", "不覆盖或回退他人改动", "交调用方核对并决定后续", "不自行宣称最终验收完成"]);
  assert.doesNotMatch(text, /拥有完整能力|使用所有可用工具|你是严格只读代理/);
});

test("every preset reports through the current StructuredOutput contract without a mandatory Markdown final", () => {
  for (const preset of DESKTOP_AGENT_PRESETS) {
    includesAll(preset.systemPrompt, [
      "若提供 StructuredOutput", "以其 schema 提交最终报告", "不另强制 Markdown", "conclusion", "evidence", "uncertainties", "nextAction",
      "只列实际检查", "不能补造行号、输入版本、测试结果", "无该工具时用简洁文本", "null", "schema 错误不是无问题", "格式合格不代表事实真实",
      "默认探索最多 3 轮", "连续 2 轮无有效新增证据即停", "同一失败最多额外 1 次", "整个任务额外重试预算 2 次", "模型执行策略", "不是现有运行时硬上限",
    ]);
    assert.doesNotMatch(preset.systemPrompt, /输出格式：|## 完成情况|### 验收结论/);
  }
});

test("all non-prompt preset configuration remains unchanged, including tool permissions and turn budgets", () => {
  const descriptions = [
    "软件架构师，制定实现方案（只读）",
    "代码审查员，针对任务/方案检查 bug、测试、边界和过度设计",
    "快速代码侦查，返回压缩上下文供其他代理使用",
    "测试代理，专门执行验收测试、冒烟测试和针对性回归验证",
    "通用写代码代理，隔离上下文，负责实现任务",
  ];
  const allTools = [...new Set([...codingNames, ...readOnlyNames, ...(process.platform === "win32" ? ["powershell"] : [])])];
  assert.deepEqual(DESKTOP_AGENT_PRESETS.map(preset => preset.name), names);
  for (const [i, preset] of DESKTOP_AGENT_PRESETS.entries()) {
    const { systemPrompt, ...configuration } = preset;
    assert.ok(systemPrompt.length > 0);
    assert.deepEqual(configuration, {
      name: names[i], displayName: names[i], description: descriptions[i],
      extensions: true, skills: true, model: "哈尔/gpt-6.1-sol", fallbackModel: "openai-codex/gpt-6.1-sol",
      thinking: names[i] === "scout" ? "medium" : "high", promptMode: "append", inheritContext: false,
      enabled: true, isDefault: true, source: "default", maxTurns: [25, 25, 80, 150, 200][i],
      builtinToolNames: names[i] === "work" ? allTools : readOnlyNames,
    });
  }
});

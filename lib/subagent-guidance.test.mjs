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
let guidance, presets;
try {
  const entries = ["agent-guidance", "desktop-agent-presets"];
  await Promise.all(entries.map(name => build({
    entryPoints: [fileURLToPath(new URL(`${name}.ts`, sourceURL))],
    outfile: join(dir, `${name}.mjs`), bundle: true, platform: "node", format: "esm",
    plugins: [sdkFixture],
  })));
  [guidance, presets] = await Promise.all(entries.map(name => import(pathToFileURL(join(dir, `${name}.mjs`)).href)));
} catch (error) {
  await rm(dir, { recursive: true, force: true });
  throw error;
}
test.after(() => rm(dir, { recursive: true, force: true }));
const { ORCHESTRATION_GUIDELINES, renderRoleGuide } = guidance;
const { DESKTOP_AGENT_PRESETS } = presets;
const names = ["plan", "review", "scout", "test", "work"];
const rules = ORCHESTRATION_GUIDELINES.join("\n");
const prompt = name => DESKTOP_AGENT_PRESETS.find(preset => preset.name === name).systemPrompt;
const headings = text => [...text.matchAll(/^### (\w+)$/gm)].map(match => match[1]);

function includesAll(text, phrases) {
  for (const phrase of phrases) assert.ok(text.includes(phrase), `missing: ${phrase}`);
}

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
  assert.deepEqual(headings(renderRoleGuide(names)), names);
  for (const name of names) {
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
  for (const name of names) {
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
      assert.deepEqual(headings(text), available);
      assert.doesNotMatch(text, /custom-a|__proto__|constructor|### PLAN/);
      includesAll(text, ["默认角色语义", "实际生效定义和工具权限", "用户保存的同名配置", "其他自定义角色不作能力推断"]);
    }
  }
  assert.deepEqual(headings(renderRoleGuide([])), []);
  assert.equal(renderRoleGuide(["custom-only"]), renderRoleGuide([]));
});

test("caller policy selects minimal agents, defines delegation inputs and preserves coordinated dependencies", () => {
  includesAll(rules, [
    "最少必要代理", "已知位置的小范围读取", "按模块、功能或待解决的问题", "不按文件数量堆人",
    "不要强制 plan/review/scout/test/work 五角色串行", "目标", "范围与排除项", "输入版本", "允许和禁止", "交付物", "验收标准", "停止条件",
    "required=true", "independent_work", "下一次请求/工具批次（one batch）", "之后重新等待", "subagent_tasks", "required=false",
    "不要重复子代理正在进行的调查", "未返回的结果不能被编造成结论", "主代理始终负责理解需求", "核对实际差异", "决定是否需要独立 test",
  ]);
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
  for (const text of [renderRoleGuide(["plan"]), prompt("plan")]) {
    includesAll(text, ["证据", "跨模块", "迁移", "兼容", "回滚", "不转派写任务"]);
  }
  for (const text of [renderRoleGuide(["review"]), prompt("review")]) {
    includesAll(text, ["需求版本", "正确性", "安全", "边界", "测试缺口", "严重程度", "不替代 test"]);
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
  includesAll(guide, ["独立复现", "正常缓存和产物", "不修源代码、测试或配置", "不安装/升级依赖", "不更新快照", "不自动修复", "不迁移或发布"]);
  assert.doesNotMatch(text, /你是严格只读代理/);
});

test("work is scoped implementation with baseline preservation, appropriate self-test and parent-owned acceptance", () => {
  const text = prompt("work");
  includesAll(text, [
    "明确范围与授权", "最小必要改动", "先核对需求版本", "代码基线/已有改动", "禁改项", "不顺手重构",
    "不覆盖或回退非本任务产生的改动", "与改动风险匹配", "实际命令、退出码和结果", "失败、跳过与未确认",
    "不擅自安装/升级依赖", "部署或发布", "自测不是独立验收", "独立 test 由主代理决定", "关键函数/类型",
  ]);
  includesAll(renderRoleGuide(["work"]), ["最小必要实施", "先检查基线", "不覆盖或回退他人改动", "独立 test", "由主代理"]);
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

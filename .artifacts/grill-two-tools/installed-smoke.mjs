// ../../.pi/agent/local-plugins/pi-grill-me/dist/extension.js
import { createRequire as __localCreateRequire } from "node:module";
import { Type } from "@earendil-works/pi-ai";
import { randomUUID, createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, realpath, rename, unlink } from "node:fs/promises";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
var require2 = __localCreateRequire(import.meta.url);
var ENTRY = "grill-me/state";
var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
var locks = /* @__PURE__ */ new Map();
async function serial(key, fn) {
  const prior = locks.get(key) ?? Promise.resolve();
  let release;
  const gate = new Promise((done) => {
    release = done;
  });
  const tail = prior.then(() => gate);
  locks.set(key, tail);
  await prior;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(key) === tail) locks.delete(key);
  }
}
function text(value, name, max = 8e3) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(`${name} \u5FC5\u987B\u662F\u975E\u7A7A\u6587\u672C\uFF0C\u6700\u591A ${max} \u5B57\u7B26\u3002`);
  }
  return value.trim();
}
function active(s) {
  return s?.status === "open" || s?.status === "paused";
}
function requireOpen(s) {
  if (!s || s.status !== "open") throw new Error("\u9700\u8981\u8FDB\u884C\u4E2D\u7684\u6F84\u6E05\uFF1B\u6682\u505C\u65F6\u8BF7\u7528\u6237\u4F7F\u7528 /grill-resume\u3002");
  return s;
}
function frontier(s) {
  if (s.status !== "open") return [];
  const answered = new Set(s.questions.filter((q) => q.answer !== void 0).map((q) => q.id));
  return s.questions.filter((q) => q.answer === void 0 && q.prerequisites.every((id) => answered.has(id)));
}
function putQuestion(s, input) {
  requireOpen(s);
  const id = text(input.id, "question_id", 80);
  const question = text(input.question, "question", 1500);
  if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 8) throw new Error("\u9009\u9879\u987B\u6709 2\u20138 \u4E2A\u3002");
  const options = input.options.map((o) => text(o, "option", 500));
  if (new Set(options).size !== options.length) throw new Error("\u9009\u9879\u4E0D\u80FD\u91CD\u590D\u3002");
  const recommendation = text(input.recommendation, "recommendation", 500);
  if (recommendation !== options[0]) throw new Error("\u63A8\u8350\u9009\u9879\u5FC5\u987B\u662F\u9996\u4E2A\u9009\u9879\u3002");
  const prerequisites = input.prerequisites.map((p) => text(p, "prerequisite", 80));
  if (new Set(prerequisites).size !== prerequisites.length) throw new Error("\u524D\u7F6E\u95EE\u9898\u4E0D\u80FD\u91CD\u590D\u3002");
  if (s.questions.find((q2) => q2.id === id)?.answer !== void 0) throw new Error("\u5DF2\u7B54\u95EE\u9898\u5DF2\u51BB\u7ED3\u3002");
  for (const p of prerequisites) {
    if (p === id || !s.questions.some((q2) => q2.id === p)) throw new Error("\u524D\u7F6E\u95EE\u9898\u5FC5\u987B\u5DF2\u5B58\u5728\u4E14\u4E0D\u80FD\u662F\u81EA\u8EAB\u3002");
  }
  const q = { id, question, options, recommendation, prerequisites };
  if (input.recommendationReason !== void 0) q.recommendationReason = text(input.recommendationReason, "recommendation_reason", 1e3);
  const questions = s.questions.some((q2) => q2.id === id) ? s.questions.map((old) => old.id === id ? q : old) : [...s.questions, q];
  if (questions.length > 64) throw new Error("\u5355\u6B21\u6F84\u6E05\u6700\u591A 64 \u4E2A\u95EE\u9898\u3002");
  const visiting = /* @__PURE__ */ new Set();
  const visited = /* @__PURE__ */ new Set();
  const visit = (key) => {
    if (visiting.has(key)) throw new Error("\u95EE\u9898\u4F9D\u8D56\u4E0D\u80FD\u6210\u73AF\u3002");
    if (visited.has(key)) return;
    visiting.add(key);
    for (const p of questions.find((q2) => q2.id === key).prerequisites) visit(p);
    visiting.delete(key);
    visited.add(key);
  };
  questions.forEach((q2) => visit(q2.id));
  return { ...s, questions };
}
function recordAnswer(s, id, answer) {
  requireOpen(s);
  if (!frontier(s).some((q) => q.id === id)) throw new Error("\u4EC5\u53EF\u56DE\u7B54\u524D\u7F6E\u6761\u4EF6\u5DF2\u6EE1\u8DB3\u7684\u672A\u7B54\u95EE\u9898\u3002");
  const clean = text(answer, "\u7528\u6237\u7B54\u6848", 4e3);
  return { ...s, questions: s.questions.map((q) => q.id === id ? { ...q, answer: clean, answeredAt: Date.now() } : q) };
}
function boundaryHash(boundary) {
  return createHash("sha256").update(boundary).digest("hex");
}
function decisionBoundary(s) {
  return `\u5F53\u524D\u9700\u6C42\uFF1A
${s.query}

\u7D2F\u8BA1\u95EE\u7B54\uFF1A
${s.questions.map((q, i) => `${i + 1}. ${q.question}
\u7B54\uFF1A${q.answer ?? "\u672A\u7B54"}`).join("\n\n") || "\u65E0\u95EE\u9898"}`;
}
function decisionHash(s) {
  return boundaryHash(JSON.stringify([s.query, s.questions.map((q) => [
    q.id,
    q.question,
    q.options,
    q.recommendation,
    q.recommendationReason ?? null,
    q.prerequisites,
    q.answer ?? null
  ])]));
}
function reopen(s) {
  const { boundary: _boundary, boundaryHash: _hash, approvedAt: _at, approvalKind: _kind, decisionHash: _decision, ...rest } = s;
  return { ...rest, status: "open", confirmation: "required" };
}
function validateSnapshot(value) {
  if (!value || typeof value !== "object") throw new Error("\u6F84\u6E05\u5FEB\u7167\u635F\u574F\u3002");
  const s = value;
  if (s.schema !== 1 || !uuid.test(s.id) || !uuid.test(s.revision) || !s.owner || typeof s.owner.sessionId !== "string" || typeof s.owner.workspace !== "string" || !["open", "paused", "settled", "archived", "cancelled"].includes(s.status) || !Array.isArray(s.questions) || s.questions.length > 64 || !Number.isFinite(s.createdAt) || !Number.isFinite(s.updatedAt)) throw new Error("\u6F84\u6E05\u5FEB\u7167\u683C\u5F0F\u65E0\u6548\u3002");
  text(s.query, "query");
  text(s.reason, "reason", 2e3);
  if (s.confirmation !== void 0 && !["scope-review", "required"].includes(s.confirmation)) throw new Error("\u786E\u8BA4\u6A21\u5F0F\u65E0\u6548\u3002");
  if (s.approvalKind !== void 0 && !["scope-review", "boundary-confirm"].includes(s.approvalKind)) throw new Error("\u6279\u51C6\u7C7B\u578B\u65E0\u6548\u3002");
  if (s.approvalKind === void 0 !== (s.decisionHash === void 0)) throw new Error("\u6279\u51C6\u7ED1\u5B9A\u65E0\u6548\u3002");
  if (s.decisionHash !== void 0 && s.decisionHash !== decisionHash(s)) throw new Error("\u6279\u51C6\u95EE\u7B54\u5185\u5BB9\u5DF2\u53D8\u5316\u3002");
  const ids = /* @__PURE__ */ new Set();
  for (const q of s.questions) {
    text(q.id, "question_id", 80);
    text(q.question, "question", 1500);
    if (ids.has(q.id) || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 8 || new Set(q.options).size !== q.options.length || q.recommendation !== q.options[0] || !Array.isArray(q.prerequisites) || new Set(q.prerequisites).size !== q.prerequisites.length) throw new Error("\u95EE\u9898\u5FEB\u7167\u65E0\u6548\u3002");
    q.options.forEach((o) => text(o, "option", 500));
    if (q.recommendationReason !== void 0) text(q.recommendationReason, "recommendation_reason", 1e3);
    if (q.answer !== void 0) {
      text(q.answer, "answer", 4e3);
      if (!Number.isFinite(q.answeredAt)) throw new Error("\u7B54\u6848\u7F3A\u5C11\u65F6\u95F4\u3002");
    }
    ids.add(q.id);
  }
  const seen = /* @__PURE__ */ new Set();
  const stack = /* @__PURE__ */ new Set();
  const check = (id) => {
    if (stack.has(id)) throw new Error("\u5FEB\u7167\u5B58\u5728\u4F9D\u8D56\u73AF\u3002");
    if (seen.has(id)) return;
    stack.add(id);
    const q = s.questions.find((q2) => q2.id === id);
    for (const p of q.prerequisites) {
      if (!ids.has(p)) throw new Error("\u5FEB\u7167\u5B58\u5728\u672A\u77E5\u4F9D\u8D56\u3002");
      if (q.answer !== void 0 && s.questions.find((q2) => q2.id === p)?.answer === void 0) throw new Error("\u5FEB\u7167\u7B54\u6848\u4F9D\u8D56\u672A\u6EE1\u8DB3\u3002");
      check(p);
    }
    stack.delete(id);
    seen.add(id);
  };
  ids.forEach(check);
  if (s.status === "settled" || s.status === "archived") {
    text(s.boundary, "boundary", 12e3);
    if (s.questions.some((q) => q.answer === void 0) || !Number.isFinite(s.approvedAt) || s.boundaryHash !== boundaryHash(s.boundary)) throw new Error("\u6279\u51C6\u8BB0\u5F55\u65E0\u6548\u3002");
    if (s.approvalKind === "scope-review" && (s.confirmation !== "scope-review" || s.boundary !== decisionBoundary(s))) throw new Error("\u8303\u56F4\u5224\u65AD\u6279\u51C6\u65E0\u6548\u3002");
  }
  return structuredClone(s);
}
function readView(ctx) {
  const owner = { sessionId: ctx.sessionManager.getSessionId(), workspace: resolve(ctx.cwd) };
  const branch = ctx.sessionManager.getBranch();
  const entry = [...branch].reverse().find((e) => e.type === "custom" && e.customType === ENTRY);
  const token = JSON.stringify([owner, branch.at(-1)?.id ?? null, entry?.id ?? null]);
  if (!entry || entry.type !== "custom") return { owner, token };
  const s = validateSnapshot(entry.data);
  if (s.owner.workspace !== owner.workspace) throw new Error("\u6F84\u6E05\u5FEB\u7167\u4E0D\u5C5E\u4E8E\u5F53\u524D\u5DE5\u4F5C\u76EE\u5F55\u3002");
  if (s.owner.sessionId !== owner.sessionId) s.owner = owner;
  return { owner, token, snapshot: s };
}
function newSnapshot(view, query, reason) {
  const now = Date.now();
  return {
    schema: 1,
    id: randomUUID(),
    revision: randomUUID(),
    owner: view.owner,
    query: text(query, "query"),
    reason: text(reason, "reason", 2e3),
    status: "open",
    confirmation: "scope-review",
    questions: [],
    createdAt: now,
    updatedAt: now
  };
}
async function safeDirectory(path) {
  try {
    await mkdir(path);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const stat = await lstat(path);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("\u62D2\u7EDD\u7B26\u53F7\u94FE\u63A5\u6216\u975E\u76EE\u5F55\u72B6\u6001\u8DEF\u5F84\u3002");
}
function contained(parent, child) {
  const diff = relative(parent, child);
  return diff !== "" && diff !== ".." && !diff.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) && !isAbsolute(diff);
}
async function writeMirror(snapshot) {
  if (!uuid.test(snapshot.revision)) throw new Error("\u72B6\u6001\u8DEF\u5F84\u6807\u8BC6\u65E0\u6548\u3002");
  const workspace = await realpath(snapshot.owner.workspace);
  const root = join(workspace, ".grill-me");
  await safeDirectory(root);
  if (!contained(workspace, await realpath(root))) throw new Error("\u72B6\u6001\u76EE\u5F55\u8D85\u51FA\u5DE5\u4F5C\u76EE\u5F55\u3002");
  const folder = join(root, snapshot.revision);
  await mkdir(folder, { mode: 448 });
  const target = join(folder, "session.json");
  const temporary = join(folder, `${randomUUID()}.tmp`);
  let created = false;
  try {
    if (!(await lstat(folder)).isDirectory() || (await lstat(folder)).isSymbolicLink() || !contained(root, await realpath(folder))) throw new Error("\u72B6\u6001\u76EE\u5F55\u4E0D\u5B89\u5168\u3002");
    const handle = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0), 384);
    created = true;
    try {
      await handle.writeFile(`${JSON.stringify(snapshot)}
`, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    if ((await lstat(root)).isSymbolicLink() || (await lstat(folder)).isSymbolicLink() || dirname(await realpath(folder)) !== await realpath(root)) throw new Error("\u72B6\u6001\u76EE\u5F55\u53D1\u751F\u53D8\u5316\u3002");
    await rename(temporary, target);
    created = false;
    return target;
  } finally {
    if (created) await unlink(temporary).catch(() => void 0);
  }
}
async function commit(pi, ctx, expected, next) {
  return serial(JSON.stringify(expected.owner), async () => {
    const actual = readView(ctx);
    if (actual.token !== expected.token || actual.snapshot?.revision !== expected.snapshot?.revision) throw new Error("\u6F84\u6E05\u5206\u652F\u6216\u7248\u672C\u5DF2\u53D8\u5316\uFF0C\u672A\u4FDD\u5B58\u672C\u6B21\u64CD\u4F5C\u3002");
    const snapshot = validateSnapshot({ ...next, owner: actual.owner, revision: randomUUID(), updatedAt: Date.now() });
    pi.appendEntry(ENTRY, snapshot);
    await writeMirror(snapshot);
    const saved = readView(ctx);
    if (JSON.stringify(saved.owner) !== JSON.stringify(actual.owner) || saved.snapshot?.revision !== snapshot.revision) {
      throw new Error("\u4FDD\u5B58\u671F\u95F4\u4F1A\u8BDD\u6216\u5206\u652F\u53D8\u5316\uFF1B\u72B6\u6001\u5DF2\u5199\u5165\u539F\u5206\u652F\uFF0C\u672C\u6B21\u64CD\u4F5C\u672A\u5728\u5F53\u524D\u5206\u652F\u5B8C\u6210\u3002");
    }
    return saved;
  });
}
function summary(s) {
  if (!s) return { status: "none" };
  return {
    session_id: s.id,
    revision: s.revision,
    status: s.status,
    query: s.query,
    questions: s.questions.map((q) => ({
      id: q.id,
      question: q.question,
      options: q.options,
      recommendation: q.recommendation,
      recommendation_reason: q.recommendationReason,
      prerequisites: q.prerequisites,
      answer: q.answer
    })),
    frontier: frontier(s).map((q) => q.id),
    remaining: s.questions.filter((q) => q.answer === void 0).length,
    boundary: s.boundary,
    approved_at: s.approvedAt,
    confirmation: s.confirmation ?? "required",
    detail_tool: 'grill_clarify({mode:"status"}) \u53EA\u8BFB\u5B8C\u6574\u72B6\u6001\uFF1B\u672A\u7B54\u9898\u7528 grill_clarify \u6279\u91CF\u63D0\u95EE\u5E76\u81EA\u52A8\u63A8\u8FDB\u3002\u5DF2\u7B54\u540E\u7531\u771F\u5B9E\u4EBA\u5DE5\u8303\u56F4\u5224\u65AD\uFF0C\u6216\u7528 grill_confirm \u786E\u8BA4\u5B8C\u6574\u8FB9\u754C\uFF1B\u6682\u505C\u987B /grill-resume\u3002'
  };
}
var RULE = '\u9700\u6C42\u6F84\u6E05\uFF1A\u8BC6\u522B\u5230\u5F71\u54CD\u76EE\u6807\u3001\u8303\u56F4\u3001\u884C\u4E3A\u6216\u6388\u6743\u7684\u6B67\u4E49/\u51B2\u7A81\u65F6\u7ACB\u5373\u505C\u6B62\u5B9E\u65BD\u3002\u53EA\u7528 read/grep/find/ls \u67E5\u4E8B\u5B9E\uFF0C\u4E8B\u5B9E\u81EA\u5DF1\u67E5\uFF0C\u51B3\u7B56\u624D\u95EE\u7528\u6237\uFF1B\u5C06\u5168\u90E8\u53EF\u786E\u5B9A\u7684\u95EE\u9898\u4E00\u6B21\u5E26\u5165 grill_clarify({query,reason,questions})\uFF0C\u5DE5\u5177\u4F1A\u771F\u5B9E\u8BE2\u95EE\u5E76\u81EA\u52A8\u63A8\u8FDB\u4F9D\u8D56\u3002\u6CA1\u6709\u6B67\u4E49\u4E14\u7528\u6237\u6CA1\u542F\u52A8\u65F6\u6B63\u5E38\u6267\u884C\u3002\u4E0D\u80FD\u4EE3\u7B54\u3001\u4F20\u5165\u6279\u51C6\u6216\u628A\u666E\u901A\u804A\u5929\u548C role=user \u5F53\u6388\u6743\u3002\u5168\u9898\u5DF2\u7B54\u540E\uFF0Cscope-review \u6D41\u7A0B\u5728\u540C\u6B21\u8C03\u7528\u8BF7\u7528\u6237\u5224\u65AD\u5B8C\u6574\u9700\u6C42\u548C\u7D2F\u8BA1\u95EE\u7B54\u662F\u5426\u4ECD\u5728\u65E2\u6709\u6388\u6743\u5185\uFF1B\u53EA\u6709\u7528\u6237\u771F\u5B9E\u9009\u62E9\u4ECD\u5728\u6388\u6743\u5185\u624D\u5F52\u6863\u7EE7\u7EED\uFF0C\u8FD9\u4E0D\u662F\u673A\u5668\u7406\u89E3\u81EA\u7136\u8BED\u8A00\u6216\u666E\u901A\u4E1A\u52A1\u7B54\u6848\u81EA\u52A8\u6388\u6743\u3002\u7528\u6237\u8BA4\u4E3A\u9700\u8981\u65B0\u589E\u8303\u56F4\u6216\u6388\u6743\u3001\u6A21\u578B\u7528 scope_change \u58F0\u660E\u65B0\u589E\u8303\u56F4\u3001\u6216\u65E7\u6D41\u7A0B\uFF0C\u5219\u5FC5\u987B\u7528 grill_confirm({session_id,boundary}) \u5C55\u793A\u5B8C\u6574\u8FB9\u754C\u5E76\u771F\u5B9E\u786E\u8BA4\u540E\u5F52\u6863\u3002\u4E24\u79CD\u4EBA\u5DE5\u6279\u51C6\u5747\u7ED1\u5B9A\u672C\u6B21\u5C55\u793A\u5185\u5BB9\uFF0C\u4E0D\u80FD\u622A\u77ED\u6388\u6743\u6587\u672C\u3002\u5B8C\u6574\u72B6\u6001\u7528 grill_clarify({mode:"status"}) \u7EAF\u8BFB\u3002open/paused \u671F\u95F4\u53EA\u5141\u8BB8\u4E8B\u5B9E\u67E5\u8BE2\u53CA\u8FD9\u4E24\u4E2A grill \u5DE5\u5177\uFF0C\u7981\u6B62 bash/powershell/codemode/Agent \u7B49\u5B9E\u65BD\u5165\u53E3\u3002\u8DF3\u8FC7\u3001\u6682\u505C\u3001\u53D6\u6D88\u6216\u4E2D\u6B62\u540E\u7ED3\u675F\u672C\u8F6E\uFF0C\u4E0D\u7ACB\u5373\u91CD\u8BD5\uFF1B\u6682\u505C\u4ECD\u6709\u95E8\u7981\uFF0C\u6062\u590D\u53EA\u7528\u4EBA\u5DE5 /grill-resume\uFF0C\u53D6\u6D88\u987B\u4EBA\u5DE5 /grill-cancel \u786E\u8BA4\u3002';
var names = /* @__PURE__ */ new Set(["grill_clarify", "grill_confirm"]);
var safeNames = /* @__PURE__ */ new Set(["read", "grep", "find", "ls", "tool_search"]);
var dangerous = /(?:^|[^a-z0-9])(?:write|edit|bash|powershell|pwsh|shell|exec|execute|codemode|agent|subagents?|run_code|run_command)(?:$|[^a-z0-9])/i;
var schema = (properties) => Type.Object(properties, { additionalProperties: false });
var session = { session_id: Type.String({ minLength: 1, description: "\u5F53\u524D\u5206\u652F\u7684\u6D41\u7A0B id\uFF0C\u4E0D\u662F\u8DEF\u5F84\u3002" }) };
var questionSchema = schema({
  question_id: Type.String({ minLength: 1, maxLength: 80 }),
  question: Type.String({ minLength: 1, maxLength: 1500 }),
  options: Type.Array(Type.String({ minLength: 1, maxLength: 500 }), { minItems: 2, maxItems: 8, uniqueItems: true }),
  recommendation: Type.String({ minLength: 1, maxLength: 500 }),
  recommendation_reason: Type.Optional(Type.String({ minLength: 1, maxLength: 1e3 })),
  prerequisites: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { uniqueItems: true }))
});
function strict(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("\u53C2\u6570\u5FC5\u987B\u662F\u5BF9\u8C61\u3002");
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`\u7981\u6B62\u6A21\u578B\u4F20\u5165\u989D\u5916\u53C2\u6570\uFF1A${key}\u3002`);
}
function questionInputs(questions) {
  if (questions === void 0) return [];
  if (!Array.isArray(questions) || questions.length > 64) throw new Error("questions \u5FC5\u987B\u662F\u6700\u591A 64 \u9898\u7684\u6570\u7EC4\u3002");
  const ids = /* @__PURE__ */ new Set();
  for (const value of questions) {
    strict(value, ["question_id", "question", "options", "recommendation", "recommendation_reason", "prerequisites"]);
    const id = text(value.question_id, "question_id", 80);
    if (ids.has(id)) throw new Error("\u6279\u91CF question_id \u4E0D\u80FD\u91CD\u590D\u3002");
    ids.add(id);
  }
  return questions;
}
function batch(s, questions) {
  let next = s;
  for (const q of questions) {
    const id = text(q.question_id, "question_id", 80);
    if (q.prerequisites !== void 0 && !Array.isArray(q.prerequisites)) throw new Error("prerequisites \u5FC5\u987B\u662F\u6570\u7EC4\u3002");
    next = putQuestion(next, {
      id,
      question: q.question,
      options: q.options,
      recommendation: q.recommendation,
      recommendationReason: q.recommendation_reason,
      prerequisites: q.prerequisites ?? []
    });
  }
  return next;
}
function ui(ctx) {
  if (!ctx.hasUI) throw new Error("\u5F53\u524D\u73AF\u5883\u6CA1\u6709\u4EBA\u5DE5\u5BF9\u8BDD\u6846\uFF0C\u6F84\u6E05\u95E8\u7981\u4FDD\u7559\uFF1B\u8BF7\u5728 Desktop \u6062\u590D\uFF0C\u4E0D\u80FD\u7528\u6A21\u578B\u6587\u5B57\u4EE3\u66FF\u7528\u6237\u786E\u8BA4\u3002");
}
function current(ctx, id) {
  const view = readView(ctx);
  if (!view.snapshot || view.snapshot.id !== id) throw new Error("\u6D41\u7A0B id \u4E0D\u5C5E\u4E8E\u5F53\u524D\u4F1A\u8BDD\u5206\u652F\u3002");
  return view;
}
function unchanged(ctx, expected) {
  const actual = readView(ctx);
  if (actual.token !== expected.token || actual.snapshot?.revision !== expected.snapshot?.revision) throw new Error("\u95EE\u7B54\u671F\u95F4\u4F1A\u8BDD\u3001\u5206\u652F\u6216\u7248\u672C\u53D8\u5316\uFF0C\u672C\u6B21\u8F93\u5165\u672A\u91C7\u7528\u3002");
}
function response(value, terminate = false) {
  return { content: [{ type: "text", text: JSON.stringify(value) }], details: value, ...terminate ? { terminate: true } : {} };
}
function paused(view) {
  return response({ ...summary(view.snapshot), instruction: "\u5DF2\u6682\u505C\uFF1B\u7ED3\u675F\u672C\u8F6E\uFF0C\u4E0D\u8981\u7ACB\u5373\u91CD\u8BD5\u3002\u7528\u6237\u53EF\u7528 /grill-resume \u6062\u590D\u3002" }, true);
}
async function pause(pi, ctx, view) {
  if (!view.snapshot || !active(view.snapshot) || view.snapshot.status === "paused") return view;
  return commit(pi, ctx, view, { ...view.snapshot, status: "paused" });
}
async function dialog(ctx, view, signal, show) {
  ui(ctx);
  if (signal?.aborted) {
    unchanged(ctx, view);
    return void 0;
  }
  let result;
  try {
    result = await show();
  } catch (error) {
    unchanged(ctx, view);
    if (signal?.aborted) return void 0;
    throw error;
  }
  unchanged(ctx, view);
  return signal?.aborted ? void 0 : result;
}
async function begin(pi, ctx, query, reason, signal) {
  let view = readView(ctx);
  query = text(query, "query");
  reason = text(reason, "reason", 2e3);
  if (active(view.snapshot)) {
    if (view.snapshot.query === query) return view;
    const confirmed = await dialog(ctx, view, signal, () => ctx.ui.confirm(`${decisionBoundary(view.snapshot)}

\u672C\u6B21\u52A8\u4F5C\uFF1A\u66F4\u6362\u6F84\u6E05\u9700\u6C42`, `\u653E\u5F03\u5F53\u524D\u9700\u6C42\u53CA\u5176\u95EE\u7B54\uFF1F

\u65B0\u9700\u6C42\uFF1A${query}`, { signal }));
    if (!confirmed) return pause(pi, ctx, view);
    view = await commit(pi, ctx, view, { ...view.snapshot, status: "cancelled" });
  }
  return commit(pi, ctx, view, newSnapshot(view, query, reason));
}
async function choose(pi, ctx, view, q, signal, inputOnly = false) {
  requireOpen(view.snapshot);
  if (!frontier(view.snapshot).some((item) => item.id === q.id)) throw new Error("\u524D\u7F6E\u95EE\u9898\u672A\u7B54\u6216\u672C\u9898\u5DF2\u51BB\u7ED3\uFF0C\u4E0D\u80FD\u63D0\u524D\u8BE2\u95EE\u3002");
  const number = view.snapshot.questions.findIndex((item) => item.id === q.id) + 1;
  const title = `${decisionBoundary(view.snapshot)}

\u672C\u6B21\u52A8\u4F5C\uFF1A\u7B2C ${number} \u9898 \xB7 ${q.question}${q.recommendationReason ? `
\u63A8\u8350\u7406\u7531\uFF1A${q.recommendationReason}` : ""}`;
  const labels = q.options.map((option, index) => `${index + 1}. ${option}${index === 0 ? "\uFF08\u63A8\u8350\uFF09" : ""}`);
  const custom = `${labels.length + 1}. \u81EA\u5B9A\u4E49\u586B\u5199`;
  const skip = `${labels.length + 2}. \u672C\u8F6E\u8DF3\u8FC7`;
  const stop = `${labels.length + 3}. \u6682\u505C\u6F84\u6E05`;
  let answer;
  const selected = inputOnly ? custom : await dialog(ctx, view, signal, () => ctx.ui.select(title, [...labels, custom, skip, stop], { signal }));
  if (selected === skip) return { view, stopped: false };
  if (selected === custom) answer = await dialog(ctx, view, signal, () => ctx.ui.input(title, "\u586B\u5199\u4F60\u7684\u51B3\u5B9A", { signal }));
  else if (selected !== void 0 && selected !== stop) {
    const index = labels.indexOf(selected);
    if (index < 0) throw new Error("\u5BF9\u8BDD\u6846\u8FD4\u56DE\u4E86\u672A\u77E5\u9009\u9879\u3002");
    answer = q.options[index];
  }
  if (answer === void 0 || !answer.trim()) return { view: await pause(pi, ctx, view), stopped: true };
  return { view: await commit(pi, ctx, view, recordAnswer(view.snapshot, q.id, answer)), stopped: false };
}
async function approve(pi, ctx, view, boundary, kind) {
  return commit(pi, ctx, view, {
    ...view.snapshot,
    status: "archived",
    boundary,
    boundaryHash: boundaryHash(boundary),
    approvedAt: Date.now(),
    approvalKind: kind,
    decisionHash: decisionHash(view.snapshot)
  });
}
function grillMe(pi) {
  function tool(name, description, parameters, execute) {
    pi.registerTool({
      name,
      label: name,
      description,
      parameters,
      exposure: "model-only",
      defaultActive: true,
      executionMode: "sequential",
      async execute(_id, params, signal, _onUpdate, ctx) {
        readView(ctx);
        return execute(params, signal, ctx);
      }
    });
  }
  tool("grill_clarify", "\u53D1\u73B0\u5F71\u54CD\u76EE\u6807\u3001\u8303\u56F4\u3001\u884C\u4E3A\u6216\u6388\u6743\u7684\u6B67\u4E49\u65F6\u505C\u6B62\u5B9E\u65BD\uFF0C\u4E8B\u5B9E\u5148 read\uFF0C\u518D\u4E00\u6B21\u4F20\u5165\u5168\u90E8\u53EF\u786E\u5B9A questions\u3002\u53EF\u542F\u52A8\u3001\u539F\u5B50\u6279\u91CF\u66F4\u65B0\u672A\u7B54\u9898\u3001\u771F\u5B9E\u8BE2\u95EE\u5E76\u81EA\u52A8\u63A8\u8FDB\u4F9D\u8D56\u3002\u5168\u9898\u5DF2\u7B54\u5728\u540C\u6B21\u8C03\u7528\u8BF7\u7528\u6237\u5224\u65AD\u662F\u5426\u4ECD\u5728\u65E2\u6709\u6388\u6743\u5185\uFF1B\u53EA\u6709\u4EBA\u5DE5\u9009\u62E9\u624D\u5F52\u6863\uFF0C\u4E0D\u51ED\u4E1A\u52A1\u7B54\u6848\u81EA\u52A8\u6279\u51C6\u3002scope_change \u975E\u7A7A\u6587\u672C\u53EA\u80FD\u63D0\u5347\u4E3A\u5FC5\u987B grill_confirm\u3002mode:status \u7EAF\u8BFB\uFF0C\u4E0D\u80FD\u6DF7\u7528\u53D8\u66F4\u53C2\u6570\u3002\u6682\u505C\u53EA\u7531\u4EBA\u5DE5 /grill-resume \u6062\u590D\uFF1B\u4E0D\u63A5\u53D7 answer/approved\u3002", schema({
    session_id: Type.Optional(session.session_id),
    query: Type.Optional(Type.String({ minLength: 1, maxLength: 8e3 })),
    reason: Type.Optional(Type.String({ minLength: 1, maxLength: 2e3 })),
    mode: Type.Optional(Type.Literal("status")),
    questions: Type.Optional(Type.Array(questionSchema, { maxItems: 64 })),
    question_id: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
    input_only: Type.Optional(Type.Boolean()),
    scope_change: Type.Optional(Type.String({ minLength: 1, maxLength: 2e3 }))
  }), async (p, signal, ctx) => {
    strict(p, ["session_id", "query", "reason", "mode", "questions", "question_id", "input_only", "scope_change"]);
    if (p.session_id !== void 0) text(p.session_id, "session_id");
    if (p.mode !== void 0 && p.mode !== "status") throw new Error("mode \u53EA\u80FD\u662F status\u3002");
    if (p.mode === "status") {
      if (Object.keys(p).some((key) => !["mode", "session_id"].includes(key))) throw new Error("status \u7EAF\u8BFB\uFF0C\u4E0D\u80FD\u6DF7\u7528\u53D8\u66F4\u53C2\u6570\u3002");
      return response(summary((p.session_id === void 0 ? readView(ctx) : current(ctx, p.session_id)).snapshot));
    }
    if (p.query !== void 0) text(p.query, "query");
    if (p.reason !== void 0) {
      text(p.reason, "reason", 2e3);
      if (p.query === void 0) throw new Error("reason \u987B\u4E0E query \u4E00\u8D77\u4F7F\u7528\u3002");
    }
    if (p.scope_change !== void 0) text(p.scope_change, "scope_change", 2e3);
    if (p.question_id !== void 0) text(p.question_id, "question_id", 80);
    if (p.input_only !== void 0 && (typeof p.input_only !== "boolean" || p.question_id === void 0)) throw new Error("input_only \u987B\u4E3A\u5E03\u5C14\u503C\u5E76\u6307\u5B9A question_id\u3002");
    const questions = questionInputs(p.questions);
    let view = p.session_id === void 0 ? readView(ctx) : current(ctx, p.session_id);
    const query = p.query?.trim();
    if (p.session_id !== void 0 && query !== void 0 && query !== view.snapshot.query) throw new Error("session_id \u4E0E query \u4E0D\u5339\u914D\u3002");
    if (view.snapshot?.status === "paused") return paused(view);
    const starting = query !== void 0 && query !== view.snapshot?.query;
    if (starting && p.reason === void 0) throw new Error("\u542F\u52A8\u65B0\u9700\u6C42\u5FC5\u987B\u63D0\u4F9B reason\u3002");
    if (!starting && !view.snapshot) throw new Error("\u8BF7\u63D0\u4F9B query/reason \u542F\u52A8\u6F84\u6E05\u3002");
    let candidate = starting ? newSnapshot(view, query, p.reason) : view.snapshot;
    if (!starting && (candidate.status === "settled" || candidate.status === "archived")) {
      if (p.questions !== void 0 || p.question_id !== void 0) throw new Error("\u5DF2\u6279\u51C6\u95EE\u7B54\u5DF2\u51BB\u7ED3\uFF1B\u65B0\u9700\u6C42\u8BF7\u63D0\u4F9B\u65B0\u7684 query/reason\u3002");
      if (p.scope_change !== void 0) candidate = reopen(candidate);
      else {
        if (candidate.status === "settled") view = await commit(pi, ctx, view, { ...candidate, status: "archived" });
        return response(summary(view.snapshot));
      }
    }
    requireOpen(candidate);
    candidate = batch(candidate, questions);
    if (p.scope_change !== void 0) candidate = { ...candidate, confirmation: "required" };
    if (p.question_id !== void 0 && !frontier(candidate).some((q) => q.id === p.question_id)) throw new Error("\u524D\u7F6E\u95EE\u9898\u672A\u7B54\u3001\u672C\u9898\u5DF2\u51BB\u7ED3\u6216\u95EE\u9898\u4E0D\u5B58\u5728\u3002");
    if (starting && active(view.snapshot)) {
      const confirmed = await dialog(ctx, view, signal, () => ctx.ui.confirm(`${decisionBoundary(view.snapshot)}

\u672C\u6B21\u52A8\u4F5C\uFF1A\u66F4\u6362\u6F84\u6E05\u9700\u6C42`, `\u653E\u5F03\u5F53\u524D\u9700\u6C42\u53CA\u5176\u95EE\u7B54\uFF1F

\u65B0\u9700\u6C42\uFF1A${query}`, { signal }));
      if (!confirmed) return paused(await pause(pi, ctx, view));
      view = await commit(pi, ctx, view, { ...view.snapshot, status: "cancelled" });
    }
    if (candidate !== view.snapshot) view = await commit(pi, ctx, view, candidate);
    if (signal?.aborted) return paused(await pause(pi, ctx, view));
    const skipped = /* @__PURE__ */ new Set();
    let first = p.question_id;
    while (true) {
      const s = requireOpen(view.snapshot);
      const q = first ? s.questions.find((q2) => q2.id === first) : frontier(s).find((q2) => !skipped.has(q2.id));
      first = void 0;
      if (!q) break;
      const result = await choose(pi, ctx, view, q, signal, p.input_only === true && p.question_id === q.id);
      view = result.view;
      if (result.stopped) return paused(view);
      if (view.snapshot.questions.find((item) => item.id === q.id).answer === void 0) skipped.add(q.id);
    }
    if (view.snapshot.questions.some((q) => q.answer === void 0)) return paused(await pause(pi, ctx, view));
    if ((view.snapshot.confirmation ?? "required") === "required") return response({ ...summary(view.snapshot), instruction: "\u5168\u90E8\u5DF2\u7B54\uFF1B\u8BF7\u8C03\u7528 grill_confirm \u5C55\u793A\u5B8C\u6574\u8FB9\u754C\u5E76\u53D6\u5F97\u4EBA\u5DE5\u786E\u8BA4\u3002" });
    const boundary = decisionBoundary(view.snapshot);
    if (boundary.length > 12e3) {
      view = await commit(pi, ctx, view, { ...view.snapshot, confirmation: "required" });
      return response({ ...summary(view.snapshot), instruction: "\u5B8C\u6574\u95EE\u7B54\u8D85\u8FC7 12000 \u5B57\u7B26\uFF0C\u672A\u622A\u65AD\u6216\u6279\u51C6\uFF1B\u8BF7\u7528 grill_confirm \u63D0\u4F9B\u5B8C\u6574\u8FB9\u754C\u5E76\u4EBA\u5DE5\u786E\u8BA4\u3002" });
    }
    const within = "\u5168\u90E8\u4ECD\u5728\u65E2\u6709\u6388\u6743\u5185\uFF0C\u6309\u8FD9\u4E9B\u51B3\u5B9A\u7EE7\u7EED";
    const expand = "\u9700\u8981\u65B0\u589E\u8303\u56F4\u6216\u6388\u6743\uFF0C\u5148\u786E\u8BA4\u5B8C\u6574\u8FB9\u754C";
    const stop = "\u6682\u505C";
    const selected = await dialog(ctx, view, signal, () => ctx.ui.select(`${boundary}

\u672C\u6B21\u52A8\u4F5C\uFF1A\u8BF7\u5224\u65AD\u4EE5\u4E0A\u5B8C\u6574\u9700\u6C42\u53CA\u95EE\u7B54\u662F\u5426\u4ECD\u5728\u65E2\u6709\u6388\u6743\u5185`, [within, expand, stop], { signal }));
    if (selected === within) return response(summary((await approve(pi, ctx, view, boundary, "scope-review")).snapshot));
    if (selected === expand) return response({ ...summary((await commit(pi, ctx, view, { ...view.snapshot, confirmation: "required" })).snapshot), instruction: "\u7528\u6237\u8981\u6C42\u65B0\u589E\u8303\u56F4\u6216\u6388\u6743\uFF1B\u8BF7\u8C03\u7528 grill_confirm \u786E\u8BA4\u5B8C\u6574\u8FB9\u754C\uFF0C\u4E0D\u518D\u91CD\u590D\u8303\u56F4\u5224\u65AD\u3002" });
    if (selected !== void 0 && selected !== stop) throw new Error("\u5BF9\u8BDD\u6846\u8FD4\u56DE\u4E86\u672A\u77E5\u9009\u9879\u3002");
    return paused(await pause(pi, ctx, view));
  });
  tool("grill_confirm", "\u5168\u9898\u5DF2\u7B54\u540E\uFF0C\u663E\u793A\u5B8C\u6574 query\u3001boundary \u548C\u7D2F\u8BA1\u7B54\u6848\uFF0C\u7531\u771F\u5B9E\u4EBA\u5DE5\u786E\u8BA4\u3002\u6279\u51C6\u5373\u5F52\u6863\uFF1B\u62D2\u7EDD/\u53D6\u6D88/\u4E2D\u6B62\u6682\u505C\u5E76\u7ED3\u675F\u672C\u8F6E\u3002\u76F8\u540C\u6709\u6548\u6279\u51C6\u53EF\u76F4\u63A5\u91CD\u7528\uFF1B\u5DF2\u5F52\u6863\u540E\u4E0D\u540C boundary \u4F1A\u5148\u91CD\u5F00\u95E8\u7981\u518D\u786E\u8BA4\u3002\u4E0D\u63A5\u53D7 approved/answer\u3002", schema({ ...session, boundary: Type.String({ minLength: 1, maxLength: 12e3 }) }), async (p, signal, ctx) => {
    strict(p, ["session_id", "boundary"]);
    text(p.session_id, "session_id");
    text(p.boundary, "boundary", 12e3);
    const boundary = p.boundary;
    let view = current(ctx, p.session_id);
    if (view.snapshot.status === "paused") return paused(view);
    if (view.snapshot.status === "settled" || view.snapshot.status === "archived") {
      if (view.snapshot.boundary === boundary) return response(summary(view.snapshot));
      view = await commit(pi, ctx, view, reopen(view.snapshot));
    }
    const s = requireOpen(view.snapshot);
    if (s.questions.some((q) => q.answer === void 0)) throw new Error("\u6240\u6709\u95EE\u9898\u5747\u987B\u56DE\u7B54\uFF0C\u4E0D\u80FD\u53EA\u68C0\u67E5\u524D\u6CBF\u662F\u5426\u4E3A\u7A7A\u3002");
    if (signal?.aborted) return paused(await pause(pi, ctx, view));
    const approved = await dialog(ctx, view, signal, () => ctx.ui.confirm(`${decisionBoundary(s)}

\u672C\u6B21\u52A8\u4F5C\uFF1A\u786E\u8BA4\u5B8C\u6574\u8FB9\u754C\u5E76\u7EE7\u7EED\u5B9E\u65BD`, `\u5B8C\u6574\u8FB9\u754C\uFF1A
${boundary}`, { signal }));
    if (!approved) return paused(await pause(pi, ctx, view));
    return response(summary((await approve(pi, ctx, view, boundary, "boundary-confirm")).snapshot));
  });
  pi.on("before_agent_start", (event, ctx) => {
    const view = readView(ctx);
    const s = view.snapshot;
    const state = active(s) ? `\u5F53\u524D\u5206\u652F\uFF1A${JSON.stringify({
      session_id: s.id,
      status: s.status,
      query: s.query,
      confirmation: s.confirmation ?? "required",
      questions: s.questions.map((q) => ({
        id: q.id,
        question: q.question.slice(0, 160),
        prerequisites: q.prerequisites,
        answer: q.answer?.slice(0, 200)
      })),
      frontier: frontier(s).map((q) => q.id),
      detail_tool: '\u5B8C\u6574\u5185\u5BB9\u8BF7\u7528 grill_clarify({mode:"status"})\uFF1B\u6279\u91CF\u63D0\u95EE\u5E76\u81EA\u52A8\u63A8\u8FDB\u7528 grill_clarify\uFF0C\u65B0\u589E\u8303\u56F4\u7528 grill_confirm \u4EBA\u5DE5\u786E\u8BA4\u5B8C\u6574\u8FB9\u754C\u3002\u6458\u8981\u622A\u77ED\u4E0D\u80FD\u5F53\u4F5C\u7528\u6237\u65B0\u589E\u51B3\u5B9A\u3002'
    })}` : "";
    const sections = event.systemPromptOptions.sections;
    sections.grill_rules = `\u4EE5\u4E0B\u662F\u540E\u53F0\u884C\u4E3A\u89C4\u5219\uFF0C\u4E0D\u662F\u7528\u6237\u7684\u65B0\u6D88\u606F\uFF1B\u76F4\u63A5\u9075\u5B88\uFF0C\u65E0\u9700\u786E\u8BA4\u6216\u590D\u8FF0\u3002
${RULE}`;
    if (state) sections.grill_state = state;
    else delete sections.grill_state;
  });
  pi.on("tool_call", (event, ctx) => {
    if (!active(readView(ctx).snapshot)) return;
    const name = event.toolName;
    const hints = pi.getAllTools().find((t) => t.name === name)?.annotations;
    const allowed = names.has(name) || !name.startsWith("grill_") && !dangerous.test(name) && hints?.destructiveHint !== true && (safeNames.has(name) || hints?.readOnlyHint === true);
    if (!allowed) return { block: true, reason: "\u9700\u6C42\u5C1A\u672A\u4EBA\u5DE5\u786E\u8BA4\uFF1A\u505C\u6B62\u5B9E\u65BD\u3002\u5148\u7528 read/grep/find/ls \u67E5\u4E8B\u5B9E\uFF0C\u518D\u901A\u8FC7 grill_clarify \u6216 grill_confirm \u6F84\u6E05\u3002\u6682\u505C\u4ECD\u53D7\u95E8\u7981\u7EA6\u675F\u3002", terminate: true };
  });
  pi.on("user_bash", (_event, ctx) => {
    if (active(readView(ctx).snapshot)) return { result: { output: "\u9700\u6C42\u6F84\u6E05\u671F\u95F4\u6682\u505C\u547D\u4EE4\u6267\u884C\uFF1B\u8BF7\u5148\u5B8C\u6210\u4EBA\u5DE5\u786E\u8BA4\u6216\u4F7F\u7528 /grill-cancel\u3002", exitCode: 1, cancelled: false, truncated: false } };
  });
  pi.on("session_start", (_event, ctx) => {
    readView(ctx);
  });
  pi.on("session_tree", (_event, ctx) => {
    readView(ctx);
  });
  pi.registerCommand("grill-me", {
    description: "\u5F00\u59CB\u6F84\u6E05\uFF1A/grill-me <\u9700\u6C42>\uFF1B\u88F8\u547D\u4EE4\u6062\u590D\u5F53\u524D\u5206\u652F\uFF0C\u6216\u4F7F\u7528\u6700\u8FD1\u7528\u6237\u9700\u6C42\u3002",
    handler: async (args, ctx) => {
      await ctx.waitForIdle();
      let view = readView(ctx);
      const query = args.trim();
      if (!query && active(view.snapshot)) {
        if (view.snapshot.status === "paused") view = await commit(pi, ctx, view, { ...view.snapshot, status: "open" });
      } else {
        const latest = [...ctx.sessionManager.getBranch()].reverse().find((entry) => entry.type === "message" && entry.message.role === "user");
        let fallback = "";
        if (latest?.type === "message" && latest.message.role === "user") {
          const content = latest.message.content;
          fallback = typeof content === "string" ? content : content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
        }
        let requested = query || fallback;
        if (!requested.trim()) {
          ui(ctx);
          requested = await ctx.ui.input("\u8981\u6F84\u6E05\u4EC0\u4E48\u9700\u6C42\uFF1F", "\u8F93\u5165\u9700\u6C42", { signal: ctx.signal }) ?? "";
        }
        if (!requested.trim() || ctx.signal?.aborted) return;
        view = await begin(pi, ctx, requested, "\u7528\u6237\u4E3B\u52A8\u542F\u52A8\u6F84\u6E05", ctx.signal);
        if (view.snapshot?.query !== requested.trim() || view.snapshot.status === "paused") return;
      }
      pi.sendUserMessage(`\u7EE7\u7EED\u5F53\u524D\u9700\u6C42\u6F84\u6E05\uFF0C\u5148\u67E5\u4E8B\u5B9E\u518D\u5411\u6211\u63D0\u95EE\u3002\u5F53\u524D\u6D41\u7A0B\uFF1A${view.snapshot.id}`);
    }
  });
  for (const action of ["status", "pause", "resume", "cancel"]) {
    pi.registerCommand(`grill-${action}`, {
      description: { status: "\u67E5\u770B\u5F53\u524D\u5206\u652F\u6F84\u6E05\u72B6\u6001\u3002", pause: "\u6682\u505C\u95EE\u7B54\u5E76\u4FDD\u7559\u6267\u884C\u95E8\u7981\u3002", resume: "\u6062\u590D\u5F53\u524D\u5206\u652F\u95EE\u7B54\u3002", cancel: "\u4EBA\u5DE5\u786E\u8BA4\u540E\u53D6\u6D88\u6F84\u6E05\u5E76\u89E3\u9664\u95E8\u7981\u3002" }[action],
      handler: async (_args, ctx) => {
        await ctx.waitForIdle();
        let view = readView(ctx);
        if (action === "status") {
          ctx.ui.notify(JSON.stringify(summary(view.snapshot)), "info");
          return;
        }
        if (!active(view.snapshot)) {
          ctx.ui.notify("\u5F53\u524D\u5206\u652F\u6CA1\u6709\u672A\u5B8C\u6210\u7684\u6F84\u6E05\u3002", "info");
          return;
        }
        if (action === "pause") view = await pause(pi, ctx, view);
        if (action === "resume" && view.snapshot.status === "paused") view = await commit(pi, ctx, view, { ...view.snapshot, status: "open" });
        if (action === "cancel") {
          const confirmed = await dialog(ctx, view, ctx.signal, () => ctx.ui.confirm(`${decisionBoundary(view.snapshot)}

\u672C\u6B21\u52A8\u4F5C\uFF1A\u53D6\u6D88\u9700\u6C42\u6F84\u6E05`, "\u653E\u5F03\u5F53\u524D\u9700\u6C42\u53CA\u5176\u672A\u5B8C\u6210\u95EE\u7B54\uFF0C\u89E3\u9664\u5F53\u524D\u6F84\u6E05\u95E8\u7981\uFF1F", { signal: ctx.signal }));
          if (!confirmed) return;
          view = await commit(pi, ctx, view, { ...view.snapshot, status: "cancelled" });
        }
        if (action === "resume") pi.sendUserMessage(`\u6062\u590D\u9700\u6C42\u6F84\u6E05\u3002\u5F53\u524D\u6D41\u7A0B\uFF1A${view.snapshot.id}`);
        else ctx.ui.notify(action === "pause" ? "\u95EE\u7B54\u5DF2\u6682\u505C\uFF0C\u5B9E\u65BD\u4ECD\u6682\u505C\u3002" : "\u6F84\u6E05\u5DF2\u53D6\u6D88\u3002", "info");
      }
    });
  }
}
export {
  grillMe as default
};

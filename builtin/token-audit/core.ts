import { spawn } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface AuditBlock {
  id: string;
  category: string;
  source: string;
  path: string;
  text: string;
  visibility: "text" | "count_only";
}

type Obj = Record<string, unknown>;
const object = (value: unknown): Obj => value && typeof value === "object" && !Array.isArray(value) ? value as Obj : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

export function collectPayload(payload: unknown): { blocks: AuditBlock[]; excluded: Record<string, number> } {
  const blocks: AuditBlock[] = [];
  const excluded: Record<string, number> = {};
  const omit = (kind: string) => { excluded[kind] = (excluded[kind] ?? 0) + 1; };
  const add = (text: unknown, path: string, category: string, source = category, visible = false) => {
    if (typeof text !== "string" || !text) return;
    blocks.push({ id: String(blocks.length + 1), category, source, path, text, visibility: visible ? "text" : "count_only" });
  };
  const system = (value: unknown, path: string) => {
    if (typeof value !== "string") return;
    // Keep all system content count-only, including nested project and skill sections.
    const re = /<(project_instructions|skills|environment|cwd|project_context)\b[^>]*>[\s\S]*?<\/\1>/g;
    let cursor = 0;
    for (const match of value.matchAll(re)) {
      const start = match.index!;
      add(value.slice(cursor, start), path, "system", "system");
      const tag = match[1];
      if (tag === "project_context") {
        const inner = /<project_instructions\b[^>]*>[\s\S]*?<\/project_instructions>/g;
        let at = 0;
        for (const part of match[0].matchAll(inner)) {
          add(match[0].slice(at, part.index), path, "project_rules", "project_context");
          const name = /\bpath=["']([^"']+)["']/.exec(part[0])?.[1];
          add(part[0], path, "project_rules", name ?? "project_instructions");
          at = part.index! + part[0].length;
        }
        add(match[0].slice(at), path, "project_rules", "project_context");
      } else {
        const category = tag === "skills" ? "skills" : tag === "project_instructions" ? "project_rules" : "environment";
        const name = tag === "project_instructions" ? /\bpath=["']([^"']+)["']/.exec(match[0])?.[1] : undefined;
        add(match[0], path, category, name ?? tag);
      }
      cursor = start + match[0].length;
    }
    add(value.slice(cursor), path, "system", "system");
  };
  const content = (value: unknown, path: string, role: string): void => {
    const category = role === "user" ? "user_messages" : role === "tool" ? "tool_results" : "assistant_history";
    if (typeof value === "string") {
      if (role === "system" || role === "developer") system(value, path);
      else add(value, path, category, role, role === "user");
      return;
    }
    list(value).forEach((raw, i) => {
      const item = object(raw);
      const p = `${path}[${i}]`;
      const type = item.type;
      if (["image", "image_url", "input_image", "file", "input_file", "audio", "input_audio"].includes(String(type))) { omit("non_text_content"); return; }
      if (["thinking", "redacted_thinking", "reasoning"].includes(String(type))) { omit("reasoning_content"); return; }
      if (type === "tool_result") {
        content(item.content, p + ".content", "tool");
      } else if (type === "tool_use" || type === "function_call") {
        add(JSON.stringify(item.input ?? item.arguments ?? {}), p + ".arguments", "tool_calls");
      } else if (typeof item.text === "string") {
        content(item.text, p + ".text", role);
      } else if (item.type !== undefined) {
        omit("unsupported_content");
      }
    });
  };
  const root = object(payload);
  const inspectSystem = (value: unknown, path: string) => {
    if (typeof value === "string") system(value, path);
    else list(value).forEach((raw, i) => system(object(raw).text, `${path}[${i}].text`));
  };
  inspectSystem(root.instructions, "instructions");
  inspectSystem(root.system, "system");
  list(root.messages).forEach((raw, i) => {
    const msg = object(raw);
    const p = `messages[${i}]`;
    content(msg.content, p + ".content", String(msg.role));
    list(msg.tool_calls).forEach((call, j) => {
      const fn = object(object(call).function);
      add(fn.arguments, `${p}.tool_calls[${j}].function.arguments`, "tool_calls");
    });
  });
  if (typeof root.input === "string") content(root.input, "input", "user");
  else list(root.input).forEach((raw, i) => {
    const msg = object(raw);
    const p = `input[${i}]`;
    if (msg.type === "function_call") add(msg.arguments, p + ".arguments", "tool_calls");
    else if (msg.type === "function_call_output") {
      if (typeof msg.output === "string") add(msg.output, p + ".output", "tool_results");
      else content(msg.output, p + ".output", "tool");
    } else if (msg.type === "reasoning") omit("reasoning_content");
    else if (typeof raw === "string") content(raw, p, "user");
    else if (msg.role) content(msg.content, p + ".content", String(msg.role));
    else omit("unsupported_input");
  });
  const googleSystem = object(root.systemInstruction ?? root.system_instruction);
  list(googleSystem.parts).forEach((part, i) => system(object(part).text, `systemInstruction.parts[${i}].text`));
  list(root.contents).forEach((raw, i) => {
    const msg = object(raw);
    list(msg.parts).forEach((part, j) => {
      const item = object(part);
      const p = `contents[${i}].parts[${j}]`;
      if (typeof item.text === "string") content(item.text, p + ".text", msg.role === "user" ? "user" : "assistant");
      else if (item.functionCall) add(JSON.stringify(object(item.functionCall).args ?? {}), p + ".functionCall.args", "tool_calls");
      else if (item.functionResponse) add(JSON.stringify(object(item.functionResponse).response ?? {}), p + ".functionResponse.response", "tool_results");
      else omit("non_text_content");
    });
  });
  list(root.tools).forEach((raw, i) => {
    const tool = object(raw);
    const fn = Object.keys(object(tool.function)).length ? object(tool.function) : tool;
    // Whitelist declaration fields; never serialize arbitrary request metadata.
    const declaration: Obj = {};
    for (const key of ["type", "name", "description", "parameters", "input_schema", "functionDeclarations", "function_declarations"]) {
      if (fn[key] !== undefined) declaration[key] = fn[key];
    }
    add(JSON.stringify(declaration), `tools[${i}]`, "tool_definitions", typeof fn.name === "string" ? fn.name : `tool_${i + 1}`);
  });
  return { blocks, excluded };
}

export function reconcileUsage(usage: unknown, localFieldTokens: number) {
  const source = object(usage);
  const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
  const input = finite(source.input);
  const cacheRead = finite(source.cacheRead);
  const cacheWrite = finite(source.cacheWrite);
  const total = input === null ? null : input + (cacheRead ?? 0) + (cacheWrite ?? 0);
  return {
    input, cache_read: cacheRead, cache_write: cacheWrite,
    output: finite(source.output), reported_input_total: total,
    local_field_tokens: localFieldTokens,
    difference: total === null ? null : total - localFieldTokens,
  };
}

export async function writeJson(path: string, value: unknown) {
  await mkdir(join(path, ".."), { recursive: true, mode: 0o700 });
  const temporary = path + ".tmp";
  await writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  await rename(temporary, path);
}

export async function readJson(path: string): Promise<Obj> {
  try { return object(JSON.parse(await readFile(path, "utf8"))); }
  catch { return {}; }
}

export function runWorker(worker: string, outputDir: string, data: unknown, signal?: AbortSignal): Promise<{ local_field_tokens: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn("python", [worker, "--output", outputDir], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let settled = false;
    let timedOut = false;
    const finish = (error?: Error, result?: { local_field_tokens: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error); else resolve(result!);
    };
    const abort = () => { child.kill(); finish(new Error("token_audit_cancelled")); };
    const timer = setTimeout(() => { timedOut = true; child.kill(); finish(new Error("token_audit_timeout")); }, 30_000);
    child.on("error", () => finish(new Error("token_audit_worker_unavailable")));
    child.stdin.on("error", () => { /* exit/error handler owns the result */ });
    child.stdout.on("data", chunk => {
      stdout += chunk.toString();
      if (stdout.length > 16_384) { child.kill(); finish(new Error("token_audit_worker_output_limit")); }
    });
    // Do not forward stderr: errors must not echo request text.
    child.stderr.resume();
    child.on("close", code => {
      if (timedOut || settled) return;
      if (code !== 0) { finish(new Error("token_audit_worker_failed")); return; }
      try {
        const result = JSON.parse(stdout);
        if (!Number.isSafeInteger(result.local_field_tokens) || result.local_field_tokens < 0) throw new Error();
        finish(undefined, result);
      } catch { finish(new Error("token_audit_worker_invalid_result")); }
    });
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    child.stdin.end(JSON.stringify(data));
  });
}

import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCallback } from "node:crypto";
import path from "node:path";
import fs from "node:fs/promises";
import type { BackupManifest, Collection, ScanOptions, SourceEntry } from "./types.ts";
import { collectBackup } from "./discovery.ts";
import { validateManifest, validArchivePath } from "./archive.ts";
import { automaticRoot, generatedSkillDataPath, portableEnvironmentPath } from "./snapshot-rules.ts";
import { persistIdentityCatalog } from "./snapshot.ts";
import { digest, within } from "./platform.ts";

export const STATE_VERSION = 1;
export const STATE_LIMITS = { file: 32 * 1024 ** 2, secrets: 96 * 1024 ** 2, total: 256 * 1024 ** 2, files: 20000 };
export function stateFileLimit(file: string): number {
  return file === "secrets.enc" ? STATE_LIMITS.secrets : STATE_LIMITS.file;
}
export type StateFiles = Map<string, Buffer>;
export type StateBinding = { id: string; label: string };
type StateEntry = { file: string; encoding: "json" | "text" | "binary"; sha256: string };
export type StateManifest = { version: 1; writer: string; manifest: BackupManifest; files: StateEntry[]; bindings: StateBinding[] };
const SECRET_FIELD = /^(?:.*(?:api[_-]?key|token|password|passwd|secret|authorization|credential|private[_-]?key|cookie).*|headers|env)$/i;
const SUSPICIOUS = /(?:https?:\/\/[^/\s:@]+:[^/\s@]+@|[?&](?:api[_-]?key|access[_-]?token|token|secret|key)=[^&\s"']{6,}|-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{20,})|(?:api[_-]?key|access[_-]?token|password|client[_-]?secret)\s*[=:]\s*["']?[A-Za-z0-9_+./=-]{12,})/i;
const FORBIDDEN = /^(?:node_modules|venv|\.venv|\.git|sessions?|agent-memory-local|logs?|caches?|\.cache|__pycache__|tmp|temp)$/i;
const SENSITIVE_NAME = /(?:^|\/)(?:\.env(?:\.[^/]*)?|credentials?[^/]*|id_(?:rsa|ed25519)|[^/]+\.(?:pem|p12|pfx|key|keystore))$/i;
const MARKER = /\$\{pi:(?:root|path|external|secret):[^}]+\}/g;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const json = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2) + "\n");
const hashId = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 24);
const keyFor = (file: string, pointer: string) => "s-" + hashId(file + ":" + pointer);
export function validStateFile(file: string): boolean {
  return validArchivePath(file) && (file === "VERSION" || file === "secrets.enc" || /^manifest\/(?:state|plugins|runtime)\.json$/.test(file) || /^state\/[A-Za-z0-9_-]+\/.+/.test(file)) && !file.split("/").some(part => FORBIDDEN.test(part));
}
function sensitiveField(value: unknown, matches: (value: string) => boolean, location = "$"): string | undefined {
  if (typeof value === "string") return matches(value) ? location : undefined;
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) { const found = sensitiveField(item, matches, location + "[" + index + "]"); if (found) return found; }
  } else if (value && typeof value === "object") {
    for (const [index, [key, item]] of Object.entries(value).entries()) {
      // Dynamic names can contain credentials; diagnostics must never echo them.
      const field = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(key) && !matches(key) ? location + "." + key : location + "[field:" + index + "]";
      if (matches(key)) return field;
      const found = sensitiveField(item, matches, field); if (found) return found;
    }
  }
  return undefined;
}
function sortedObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedObject);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b, "en")).map(([key, item]) => [key, sortedObject(item)]));
  return value;
}
const canonical = (value: unknown) => JSON.stringify(sortedObject(value));
function publicDigest(files: StateFiles): string {
  return digest([...files].filter(([name]) => name !== "secrets.enc").sort(([a], [b]) => a.localeCompare(b, "en")).map(([name, bytes]) => name + ":" + digest(bytes)).join("\n"));
}
async function derive(password: string, salt: Buffer): Promise<Buffer> {
  if (typeof password !== "string" || password.length < 12 || password.length > 1024) throw new Error("备份密码需要 12～1024 个字符。");
  return new Promise((resolve, reject) => scryptCallback(password, salt, 32, { N: 65536, r: 8, p: 1, maxmem: 96 * 1024 ** 2 }, (error, result) => error ? reject(error) : resolve(result)));
}
async function seal(value: unknown, password: string, aad: string): Promise<Buffer> {
  const salt = randomBytes(16), nonce = randomBytes(12), key = await derive(password, salt);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, nonce); cipher.setAAD(Buffer.from(aad));
    const bytes = Buffer.concat([cipher.update(Buffer.from(canonical(value))), cipher.final()]);
    return json({ version: 1, salt: salt.toString("base64"), nonce: nonce.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: bytes.toString("base64") });
  } finally { key.fill(0); }
}
async function unseal(bytes: Buffer, password: string, aad: string): Promise<Record<string, unknown>> {
  let key: Buffer | undefined;
  try {
    const value = JSON.parse(bytes.toString("utf8"));
    if (value.version !== 1 || typeof value.data !== "string" || value.data.length > STATE_LIMITS.total * 2) throw new Error();
    const decode = (item: unknown, length: number) => { if (typeof item !== "string") throw new Error(); const b = Buffer.from(item, "base64"); if (b.length !== length || b.toString("base64") !== item) throw new Error(); return b; };
    key = await derive(password, decode(value.salt, 16));
    const decipher = createDecipheriv("aes-256-gcm", key, decode(value.nonce, 12)); decipher.setAAD(Buffer.from(aad)); decipher.setAuthTag(decode(value.tag, 16));
    const plain = Buffer.concat([decipher.update(Buffer.from(value.data, "base64")), decipher.final()]);
    try { const result = JSON.parse(plain.toString("utf8")); if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error(); return result; }
    finally { plain.fill(0); }
  } catch { throw new Error("密码错误，或备份内容已损坏、被修改。"); }
  finally { key?.fill(0); }
}
function safeMap(value: unknown, transform: (value: string) => string): unknown {
  if (typeof value === "string") return transform(value);
  if (Array.isArray(value)) return value.map(item => safeMap(item, transform));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (["__proto__", "constructor", "prototype"].includes(key)) throw new Error("配置包含不支持的字段。");
    return [transform(key), safeMap(item, transform)];
  }));
  return value;
}
function templateCodec(roots: BackupManifest["roots"]) {
  const bindings = new Map<string, StateBinding>();
  const variants = roots.filter(root => root.originalPath).flatMap(root => {
    const p = root.originalPath.replace(/\\/g, "/").replace(/\/$/, "");
    return [{ from: p, id: root.id, style: "slash" }, { from: p.replace(/\//g, "\\"), id: root.id, style: "native" }, { from: p.replace(/\//g, "\\\\"), id: root.id, style: "escaped" }];
  }).sort((a, b) => b.from.length - a.from.length);
  const encode = (input: string): string => {
    if (/\$\{pi:(?:root|path|external|secret):/.test(input)) throw new Error("源文件含有保留的备份占位符。");
    let result = input;
    for (const { from, id, style } of variants) {
      if (!from) continue;
      const expression = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=$|[\\\\/\\s\"'`),;:}\\]])", process.platform === "win32" ? "gi" : "g");
      result = result.replace(expression, () => "${pi:path:" + id + ":" + style + "}");
    }
    // Unknown machine paths need a destination binding; never guess a drive on another computer.
    result = result.replace(/(?:[A-Za-z]:[\\/](?:[^\s"'`<>|),;{}\[\]]+)|\/(?:home|Users|usr|opt|var|etc|bin|sbin)\/[^\s"'`<>|),;{}\[\]]+)/g, absolute => {
      const id = "p-" + hashId(absolute), label = absolute.replace(/\\/g, "/").split("/").filter(Boolean).at(-1) ?? "path";
      const display = label.length <= 256 ? label : label.slice(0, 255).replace(/[\uD800-\uDBFF]$/, "") + "…";
      bindings.set(id, { id, label: display }); return "${pi:external:" + id + "}";
    });
    return result;
  };
  return { encode, bindings };
}
function redact(value: unknown, file: string, secrets: Record<string, unknown>, pointer = ""): unknown {
  if (Array.isArray(value)) return value.map((item, i) => redact(item, file, secrets, pointer + "/" + i));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    const p = pointer + "/" + key;
    if (SECRET_FIELD.test(key) && item !== "" && item !== null && item !== undefined) { const id = keyFor(file, p); secrets[id] = item; return [key, "${pi:secret:" + id + "}"]; }
    return [key, redact(item, file, secrets, p)];
  }));
  return value;
}
async function readSource(entry: SourceEntry): Promise<Buffer> {
  if (entry.source) {
    const before = await fs.lstat(entry.source);
    if (!before.isFile() || before.isSymbolicLink() || before.size > STATE_LIMITS.file) throw new Error("源文件过大或类型不安全：" + entry.relativePath);
    const raw = await fs.readFile(entry.source), after = await fs.lstat(entry.source);
    const expected = entry.sourceFingerprint ?? entry;
    if (before.ino !== after.ino || before.dev !== after.dev || before.mtimeMs !== after.mtimeMs || raw.length !== expected.size || digest(raw) !== expected.sha256) throw new Error("备份期间文件已变化，请重试。");
    return entry.data ?? raw;
  }
  if (!entry.data) throw new Error("备份源数据缺失。");
  return entry.data;
}
async function collectMemory(collection: Collection, options: ScanOptions) {
  const agent = collection.manifest.roots.find(root => root.kind === "agent")!, home = collection.manifest.roots.find(root => root.kind === "home")!;
  const bases = [{ root: agent, rel: "agent-memory" }, { root: home, rel: ".pi/agent-memory" }, ...collection.manifest.roots.filter(root => root.kind === "project").map(root => ({ root, rel: ".pi/agent-memory" }))];
  for (const { root, rel } of bases) {
    const directory = path.join(root.originalPath, rel), files: SourceEntry[] = [];
    const hex = digest(root.id + ":" + rel), stableId = hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-4" + hex.slice(13, 16) + "-a" + hex.slice(17, 20) + "-" + hex.slice(20, 32), id = "memory-" + hashId(root.id + rel);
    const walk = async (p: string, relative: string, depth: number): Promise<void> => {
      options.signal?.throwIfAborted(); if (depth > 32) throw new Error("长期记忆目录过深。");
      const s = await fs.lstat(p).catch(error => { if (error.code === "ENOENT") return null; throw error; }); if (!s) return;
      if (s.isSymbolicLink()) throw new Error("长期记忆含有链接，请先改为普通文件。");
      if (s.isDirectory()) { for (const name of (await fs.readdir(p)).sort()) if (!FORBIDDEN.test(name)) await walk(path.join(p, name), relative + "/" + name, depth + 1); }
      else if (s.isFile()) { if (s.size > STATE_LIMITS.file) throw new Error("长期记忆文件过大。"); const bytes = await fs.readFile(p); files.push({ rootId: root.id, resourceId: id, relativePath: relative, path: root.id + "/" + relative, size: bytes.length, sha256: digest(bytes), kind: "memory", source: p }); }
    };
    await walk(directory, rel, 0);
    if (files.length) { collection.manifest.resources.push({ id, stableId, rootId: root.id, relativePath: rel, kind: "memory", label: "Long-term memory", executable: false, sensitive: true, availability: "offlineReady" }); collection.entries.push(...files); collection.manifest.entries.push(...files.map(({ source: _source, ...e }) => e)); }
  }
}
export async function exportState(options: ScanOptions & { password: string; writer: string; previous?: StateFiles; destination?: string }): Promise<StateFiles> {
  if (!/^[a-f0-9-]{36}$/.test(options.writer)) throw new Error("无效的主力电脑标识。");
  const collection = await collectBackup({ ...options, captureUnavailable: false });
  if (collection.preview.blockers.length) throw new Error("备份清单不完整，请先修复插件来源或配置。");
  if (options.destination) {
    const destination = path.join(await fs.realpath(path.dirname(path.resolve(options.destination))), path.basename(options.destination));
    const boundaries = [options.agentDir, path.join(collection.manifest.roots.find(root => root.kind === "home")!.originalPath, ".pi", "agent-memory"), ...collection.manifest.roots.filter(root => root.kind === "project").map(root => path.join(root.originalPath, ".pi", "agent-memory")), ...collection.manifest.resources.filter(r => r.kind !== "package").map(resource => { const root = collection.manifest.roots.find(r => r.id === resource.rootId)!; return root.originalPath ? path.join(root.originalPath, resource.relativePath) : ""; }).filter(Boolean)];
    for (const boundary of boundaries) { const actual = await fs.realpath(boundary).catch(() => null); if (actual && within(actual, destination)) throw new Error("备份文件请保存到配置和工具目录之外。"); }
  }
  await collectMemory(collection, options);
  const generated = new Set(collection.entries.filter(entry => generatedSkillDataPath(entry.relativePath) || entry.source && generatedSkillDataPath(entry.source)).map(entry => entry.path));
  collection.entries = collection.entries.filter(entry => !generated.has(entry.path));
  collection.manifest.entries = collection.manifest.entries.filter(entry => !generated.has(entry.path));
  const requirements = new Map<string, { rootId: string; path: string }>();
  for (const entry of collection.entries) if (portableEnvironmentPath(entry.relativePath)) {
    const parts = entry.relativePath.split("/"), boundary = parts.findIndex(p => /^(?:node_modules|venv|\.venv|__pycache__|\.git|logs?|caches?|\.cache|tmp|temp)$/i.test(p));
    const relative = boundary >= 0 ? parts.slice(0, boundary + 1).join("/") : entry.relativePath;
    requirements.set(entry.rootId + "/" + relative, { rootId: entry.rootId, path: relative });
  }
  collection.entries = collection.entries.filter(entry => !portableEnvironmentPath(entry.relativePath));
  collection.manifest.entries = collection.manifest.entries.filter(entry => !portableEnvironmentPath(entry.relativePath));
  const codec = templateCodec(collection.manifest.roots), secrets: Record<string, unknown> = Object.create(null), files: StateFiles = new Map(), entries: StateEntry[] = [];
  const knownSecrets = new Set<string>();
  const prepared: { entry: SourceEntry; bytes: Buffer; encoding: StateEntry["encoding"]; value?: unknown }[] = [];
  for (const entry of collection.entries) {
    options.signal?.throwIfAborted();
    if (entry.relativePath.split("/").some(part => FORBIDDEN.test(part))) throw new Error("状态目录包含运行环境文件，请先移出：" + entry.relativePath);
    const bytes = await readSource(entry); let text: string;
    try { text = utf8.decode(bytes); } catch { prepared.push({ entry, bytes, encoding: "binary" }); continue; }
    if (entry.relativePath.endsWith(".json")) {
      let value: unknown; try { value = JSON.parse(text); } catch {
        if (["settings", "models", "auth", "configuration"].includes(entry.kind)) throw new Error("配置 JSON 无法读取：" + entry.relativePath);
        prepared.push({ entry, bytes: Buffer.from(codec.encode(text)), encoding: "text" }); continue;
      }
      if (["auth", "credentials"].includes(entry.kind)) { const id = keyFor(entry.path, "whole"); secrets[id] = safeMap(value, codec.encode); value = "${pi:secret:" + id + "}"; }
      else value = redact(safeMap(value, codec.encode), entry.path, secrets);
      prepared.push({ entry, bytes, encoding: "json", value });
    } else prepared.push({ entry, bytes: Buffer.from(codec.encode(text)), encoding: "text" });
  }
  const collectStrings = (v: unknown) => { if (typeof v === "string" && v.length >= 6) knownSecrets.add(v); else if (v && typeof v === "object") Object.values(v).forEach(collectStrings); };
  Object.values(secrets).forEach(collectStrings);
  for (const item of prepared) if (SENSITIVE_NAME.test(item.entry.relativePath)) {
    if (item.encoding === "json") collectStrings(item.value);
    else if (/(?:^|\/)\.env(?:\.[^/]*)?$/i.test(item.entry.relativePath)) {
      for (const line of item.bytes.toString("utf8").split(/\r?\n/)) {
        const match = /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.*)$/.exec(line);
        if (match) collectStrings(match[1].trim().replace(/^["']|["']$/g, ""));
      }
    }
  }
  for (const item of prepared) {
    const file = "state/" + item.entry.path;
    if (!validStateFile(file)) throw new Error("状态文件路径不受支持。");
    let bytes = item.encoding === "json" ? json(item.value) : item.bytes;
    const sensitiveName = SENSITIVE_NAME.test(item.entry.relativePath);
    if (sensitiveName || item.encoding === "binary" || SUSPICIOUS.test(bytes.toString("utf8")) || [...knownSecrets].some(secret => bytes.includes(Buffer.from(secret)))) {
      const id = keyFor(item.entry.path, "whole");
      if (item.encoding === "json") {
        const marker = "${pi:secret:" + id + "}";
        if (item.value !== marker) secrets[id] = item.value;
        bytes = json(marker);
      }
      else { secrets[id] = { encoding: item.encoding, data: bytes.toString("base64") }; bytes = Buffer.from("${pi:secret:" + id + "}"); }
    }
    files.set(file, bytes); entries.push({ file, encoding: item.encoding, sha256: digest(bytes) });
  }
  if (!collection.manifest.snapshot!.categories.includes("memory")) collection.manifest.snapshot!.categories.push("memory");
  const manifest = safeMap(collection.manifest, codec.encode) as BackupManifest;
  manifest.entries = manifest.entries.map((entry, index) => ({ ...entry, size: files.get(entries[index].file)!.length, sha256: entries[index].sha256 }));
  const previousState = options.previous?.size ? validateStateFiles(options.previous) : undefined;
  manifest.archiveId = "state-export"; manifest.createdAt = previousState?.manifest.createdAt ?? new Date().toISOString(); manifest.warnings = [];
  manifest.roots = manifest.roots.map(root => ({ ...root, originalPath: "${pi:root:" + root.id + "}", label: root.kind === "agent" ? "Agent" : root.kind === "home" ? "Home" : root.id }));
  const sensitive = (text: string) => SUSPICIOUS.test(text) || [...knownSecrets].some(secret => text.includes(secret));
  if (manifest.uiState) manifest.uiState = Object.fromEntries(Object.entries(manifest.uiState).map(([key, text]) => {
    if (!sensitive(text)) return [key, text];
    const id = keyFor("manifest/state.json", "/manifest/uiState/" + key); secrets[id] = text;
    return [key, "${pi:secret:" + id + "}"];
  }));
  const value: StateManifest = { version: 1, writer: options.writer, manifest, files: entries, bindings: [...codec.bindings.values()].sort((a, b) => a.id.localeCompare(b.id)) };
  files.set("VERSION", Buffer.from("1\n")); files.set("manifest/state.json", json(value));
  files.set("manifest/plugins.json", json(manifest.resources.filter(r => r.kind === "package").map(r => r.extension)));
  files.set("manifest/runtime.json", json({ sdk: manifest.sdkVersion, app: manifest.appVersion, node: process.versions.node, source: manifest.snapshot?.platform, requirements: [...requirements.values()] }));
  for (const [name, bytes] of files) {
    // Only external path display names are exempt; keep stored bytes intact for authentication.
    const scanned = name === "manifest/state.json" ? json({ ...value, bindings: value.bindings.map(binding => ({ ...binding, label: "" })) }) : bytes;
    if (!SUSPICIOUS.test(scanned.toString("utf8"))) continue;
    let field: string | undefined;
    if (name.endsWith(".json")) {
      try { field = sensitiveField(JSON.parse(scanned.toString("utf8")), text => SUSPICIOUS.test(text)); } catch { /* The byte-level check still blocks malformed JSON. */ }
    }
    throw new Error("敏感内容检查未通过：" + name + (field ? "（" + field + "）" : ""));
  }
  let aad = publicDigest(files);
  if (options.previous && publicDigest(options.previous) === aad && options.previous.has("secrets.enc")) {
    try { if (canonical(await unseal(options.previous.get("secrets.enc")!, options.password, aad)) === canonical(secrets)) files.set("secrets.enc", options.previous.get("secrets.enc")!); } catch { /* A changed password requires fresh encryption. */ }
  }
  if (!files.has("secrets.enc")) {
    manifest.createdAt = new Date().toISOString(); files.set("manifest/state.json", json(value)); aad = publicDigest(files);
    files.set("secrets.enc", await seal(secrets, options.password, aad));
  }
  validateStateFiles(files);
  // Authenticate exactly the bytes that will be stored before handing them to Git.
  await unseal(files.get("secrets.enc")!, options.password, aad);
  await persistIdentityCatalog(options.agentDir, collection);
  return files;
}
export function validateStateFiles(files: StateFiles): StateManifest {
  if ((files.get("secrets.enc")?.length ?? 0) > STATE_LIMITS.secrets) throw new Error("备份加密汇总文件超过 96 MB，请清理工具目录中的运行记录后重试。");
  if (files.size > STATE_LIMITS.files || [...files].reduce((n, [, b]) => n + b.length, 0) > STATE_LIMITS.total || [...files].some(([p, b]) => !validStateFile(p) || b.length > stateFileLimit(p))) throw new Error("备份文件超出范围或大小限制。");
  if (files.get("VERSION")?.toString() !== "1\n" || !files.has("secrets.enc")) throw new Error("不支持此备份格式。");
  let state: StateManifest; try { state = JSON.parse(files.get("manifest/state.json")!.toString("utf8")); } catch { throw new Error("备份清单损坏。"); }
  if (!state || state.version !== 1 || !/^[a-f0-9-]{36}$/.test(state.writer) || !Array.isArray(state.files) || !Array.isArray(state.bindings) || state.bindings.some(b => !b || !/^p-[a-f0-9]{24}$/.test(b.id) || typeof b.label !== "string") || new Set(state.bindings.map(b => b.id)).size !== state.bindings.length) throw new Error("无效的备份清单。");
  if (state.bindings.length > 1000) throw new Error("备份引用的外部路径超过 1000 个，请清理工具目录中的运行记录后重试。");
  if (state.bindings.some(b => b.label.length > 256)) throw new Error("备份路径显示名超过 256 个字符，请重新生成备份。");
  validateManifest(state.manifest);
  if (state.manifest.checkpoint || state.manifest.formatVersion !== 3 || state.manifest.entries.length !== state.files.length || state.manifest.entries.some(e => e.kind === "session" || e.relativePath.split("/").some(p => FORBIDDEN.test(p)))) throw new Error("状态备份包含不支持的数据。");
  const expected = new Set(["VERSION", "secrets.enc", "manifest/state.json", "manifest/plugins.json", "manifest/runtime.json"]);
  for (const [i, e] of state.files.entries()) { if (e.file !== "state/" + state.manifest.entries[i].path || !["json", "text", "binary"].includes(e.encoding) || expected.has(e.file) || !files.has(e.file) || digest(files.get(e.file)!) !== e.sha256) throw new Error("备份文件校验失败。"); expected.add(e.file); }
  if (expected.size !== files.size || [...expected].some(file => !files.has(file))) throw new Error("备份包含清单之外的文件。");
  return state;
}
export async function importState(files: StateFiles, options: { password: string; agentDir: string; homeDir: string; paths?: Record<string, string> }): Promise<Collection> {
  const state = validateStateFiles(files), secrets = await unseal(files.get("secrets.enc")!, options.password, publicDigest(files));
  const roots = Object.fromEntries(state.manifest.roots.map(root => [root.id, automaticRoot(root, options.agentDir, options.homeDir)]));
  for (const b of state.bindings) if (!options.paths?.[b.id] || !path.isAbsolute(options.paths[b.id])) throw new Error("需要设置目标路径：" + b.label);
  const decodeMarker = (marker: string): string => {
    const parts = marker.slice(2, -1).split(":"), kind = parts[1], id = parts[2], style = parts[3];
    if (kind === "external") { const v = options.paths?.[id]; if (!v) throw new Error("缺少目标路径。"); return v; }
    if (kind === "root" || kind === "path") { const target = roots[id]; if (!target) throw new Error("路径引用无效。"); return style === "escaped" ? JSON.stringify(target).slice(1, -1) : style === "slash" ? target.replace(/\\/g, "/") : target; }
    throw new Error("未解析的密钥引用。");
  };
  const decode = (input: string): string => input.replace(/\$\{pi:path:[^}]+\}(?:[\\/][^\s"'`<>|),;{}\[\]]+)*/g, segment => {
    const end = segment.indexOf("}") + 1, marker = segment.slice(0, end), suffix = segment.slice(end), parts = marker.slice(2, -1).split(":");
    const root = roots[parts[2]]; if (!root) throw new Error("路径引用无效。");
    const joined = suffix ? path.join(root, ...suffix.split(/[\\/]+/).filter(Boolean)) : root;
    return parts[3] === "escaped" ? JSON.stringify(joined).slice(1, -1) : parts[3] === "slash" ? joined.replace(/\\/g, "/") : joined;
  }).replace(MARKER, decodeMarker);
  const resolving = new Set<string>();
  const resolve = (value: unknown, depth = 0): unknown => {
    if (depth > 128) throw new Error("备份配置嵌套过深。");
    if (typeof value === "string") {
      const secret = /^\$\{pi:secret:(s-[a-f0-9]{24})\}$/.exec(value);
      if (secret) {
        if (!Object.hasOwn(secrets, secret[1]) || resolving.has(secret[1])) throw new Error("密钥引用缺失或形成循环。");
        resolving.add(secret[1]); try { return resolve(secrets[secret[1]], depth + 1); } finally { resolving.delete(secret[1]); }
      }
      return decode(value);
    }
    if (Array.isArray(value)) return value.map(item => resolve(item, depth + 1));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => { if (["__proto__", "constructor", "prototype"].includes(key)) throw new Error("无效配置字段。"); return [decode(key), resolve(item, depth + 1)]; }));
    return value;
  };
  const manifest = resolve(state.manifest) as BackupManifest, entries: SourceEntry[] = [];
  for (const [i, item] of state.files.entries()) {
    let bytes = files.get(item.file)!;
    if (item.encoding === "json") bytes = json(resolve(JSON.parse(bytes.toString("utf8"))));
    else {
      const marker = /^\$\{pi:secret:(s-[a-f0-9]{24})\}$/.exec(bytes.toString("utf8"));
      if (marker) { const secret = secrets[marker[1]] as { encoding: string; data: string }; if (!secret || secret.encoding !== item.encoding || typeof secret.data !== "string") throw new Error("敏感文件引用缺失。"); bytes = Buffer.from(secret.data, "base64"); }
      if (item.encoding === "text") bytes = Buffer.from(decode(utf8.decode(bytes)));
    }
    const e = { ...manifest.entries[i], size: bytes.length, sha256: digest(bytes) }; manifest.entries[i] = e; entries.push({ ...e, data: bytes });
  }
  manifest.createdAt = new Date().toISOString(); validateManifest(manifest);
  return { manifest, entries, preview: { entries: entries.length, bytes: entries.reduce((n, e) => n + e.size, 0), roots: manifest.roots, resources: manifest.resources, kinds: {}, warnings: [], blockers: [], fingerprint: digest(json(manifest)) } };
}
export function stateRequirements(files: StateFiles): {rootId: string; path: string}[] {
  const value = JSON.parse(files.get("manifest/runtime.json")!.toString("utf8"));
  const roots = new Set((JSON.parse(files.get("manifest/state.json")!.toString("utf8")) as StateManifest).manifest.roots.map(r => r.id));
  if (!Array.isArray(value.requirements) || value.requirements.length > STATE_LIMITS.files || value.requirements.some((r: {rootId: string; path: string}) => !r || typeof r.rootId !== "string" || !roots.has(r.rootId) || !validArchivePath(r.path))) throw new Error("环境安装清单损坏。");
  return value.requirements;
}
export async function verifyStatePassword(files: StateFiles, password: string): Promise<StateManifest> {
  const state = validateStateFiles(files); await unseal(files.get("secrets.enc")!, password, publicDigest(files)); stateRequirements(files); return state;
}
export function packState(files: StateFiles): Buffer {
  validateStateFiles(files); return json({ version: 1, files: [...files].map(([name, bytes]) => [name, bytes.toString("base64")]) });
}
export function unpackState(bytes: Buffer): StateFiles {
  if (bytes.length > STATE_LIMITS.total * 1.5) throw new Error("备份文件过大。");
  let value: { version: number; files: [string, string][] }; try { value = JSON.parse(bytes.toString("utf8")); } catch { throw new Error("不支持此备份格式。"); }
  if (value.version !== 1 || !Array.isArray(value.files) || value.files.length > STATE_LIMITS.files) throw new Error("不支持此备份格式。");
  const files: StateFiles = new Map(); let total = 0;
  for (const item of value.files) { if (!Array.isArray(item) || item.length !== 2 || typeof item[0] !== "string" || typeof item[1] !== "string" || !validStateFile(item[0]) || files.has(item[0]) || item[1].length > stateFileLimit(item[0]) * 1.5) throw new Error("无效备份文件。"); const b = Buffer.from(item[1], "base64"); if (b.toString("base64") !== item[1] || (total += b.length) > STATE_LIMITS.total) throw new Error("无效备份文件。"); files.set(item[0], b); }
  validateStateFiles(files); return files;
}
export async function readStateDirectory(directory: string, allowIncomplete = false): Promise<StateFiles> {
  const result: StateFiles = new Map(); let total = 0;
  const walk = async (relative: string, depth: number): Promise<void> => {
    if (depth > 64) throw new Error("备份目录过深。");
    const absolute = path.join(directory, relative), state = await fs.lstat(absolute);
    if (state.isSymbolicLink()) throw new Error("备份目录包含链接。");
    if (state.isDirectory()) { for (const name of (await fs.readdir(absolute)).sort()) { if (!relative && name === ".git") continue; await walk(relative ? relative + "/" + name : name, depth + 1); } }
    else { if (!state.isFile() || !validStateFile(relative) || state.size > stateFileLimit(relative) || (total += state.size) > STATE_LIMITS.total || result.size >= STATE_LIMITS.files) throw new Error("备份文件不受支持。"); result.set(relative, await fs.readFile(absolute)); }
  };
  await walk("", 0); if (result.size && !allowIncomplete) validateStateFiles(result); return result;
}

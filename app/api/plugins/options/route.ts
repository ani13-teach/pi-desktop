import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { NextResponse } from "next/server";
import { getAgentDir, SettingsManager } from "@earendil-works/pi-coding-agent";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { readLocalPluginCatalog, within } from "@/lib/local-plugin-catalog";
import { getProjectTrustStatus } from "@/lib/project-trust";
import { writePrivateFileAtomicSync } from "@/lib/atomic-file";

export const dynamic = "force-dynamic";
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

async function configPath(value: Record<string, unknown>): Promise<string | undefined> {
  if (typeof value.cwd !== "string" || !isAbsolute(value.cwd) || typeof value.path !== "string" || typeof value.entryPath !== "string") return;
  if (!isExistingFilePathAllowed(value.cwd, await getAllowedFileRoots()) || !statSync(value.cwd).isDirectory()) return;
  const agentDir = getAgentDir();
  const manager = SettingsManager.create(value.cwd, agentDir, { projectTrusted: getProjectTrustStatus(value.cwd, agentDir).trusted });
  const error = manager.drainErrors()[0]; if (error) throw error.error;
  const catalog = await readLocalPluginCatalog({ cwd: value.cwd, agentDir }, manager);
  const plugin = catalog.plugins.find(plugin => plugin.path === value.path && !plugin.errors.length);
  const entry = plugin?.extensions.find(entry => entry.path === value.entryPath);
  if (entry?.settingsPage !== "responses-instructions") return;
  const path = join(agentDir, "extensions", "responses-instructions", "config.json");
  for (const part of [join(agentDir, "extensions"), dirname(path), path]) {
    if (existsSync(part) && (lstatSync(part).isSymbolicLink() || !within(realpathSync(agentDir), realpathSync(part)))) throw new Error("Plugin configuration path escapes its owner");
  }
  return path;
}
function read(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {};
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!record(value) || (value.excludedProviders !== undefined && (!Array.isArray(value.excludedProviders)
    || value.excludedProviders.some(entry => typeof entry !== "string" || !entry.trim())))) throw new Error("Invalid plugin options");
  return value;
}
function response(value: Record<string, unknown>) { return NextResponse.json({ options: { excludedProviders: value.excludedProviders ?? [] } }); }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  try {
    const path = await configPath(Object.fromEntries(new URL(req.url).searchParams));
    return path ? response(read(path)) : NextResponse.json({ error: "Unknown plugin options" }, { status: 400 });
  } catch (error) { return NextResponse.json({ error: String(error) }, { status: 500 }); }
}
let pending: Promise<unknown> = Promise.resolve();
export async function PUT(req: Request) {
  if (!isApiRequestAllowed(req)) return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  if (!hasJsonContentType(req)) return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  let value: unknown;
  try { value = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!record(value) || Object.keys(value).some(key => !["cwd", "path", "entryPath", "options"].includes(key))
    || !record(value.options) || Object.keys(value.options).some(key => key !== "excludedProviders")
    || !Array.isArray(value.options.excludedProviders) || value.options.excludedProviders.some(entry => typeof entry !== "string" || !entry.trim())) {
    return NextResponse.json({ error: "Invalid plugin options" }, { status: 400 });
  }
  const body = value;
  const operation = pending.catch(() => undefined).then(async () => {
    const path = await configPath(body);
    if (!path) return NextResponse.json({ error: "Unknown plugin options" }, { status: 400 });
    const next = { ...read(path), ...(body.options as Record<string, unknown>) };
    mkdirSync(dirname(path), { recursive: true });
    writePrivateFileAtomicSync(path, JSON.stringify(next, null, 2) + "\n");
    return response(next);
  });
  pending = operation;
  try { return await operation; } catch (error) { return NextResponse.json({ error: String(error) }, { status: 500 }); }
}

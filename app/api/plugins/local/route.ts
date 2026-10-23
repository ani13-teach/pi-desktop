import { statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { NextResponse } from "next/server";
import { getAgentDir, SettingsManager } from "@earendil-works/pi-coding-agent";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { getProjectTrustStatus } from "@/lib/project-trust";
import { readLocalPluginCatalog, setLocalPluginEnabled } from "@/lib/local-plugin-catalog";
import { ensureLocalPluginInstallation, removeInstalledLocalPlugin, updateInstalledLocalPlugin } from "@/lib/local-plugin-installation";

export const dynamic = "force-dynamic";

async function context(cwd: string) {
  const roots = await getAllowedFileRoots();
  if (!isAbsolute(cwd) || !isExistingFilePathAllowed(cwd, roots) || !statSync(cwd).isDirectory()) return undefined;
  const agentDir = getAgentDir();
  const options = { cwd, agentDir };
  await ensureLocalPluginInstallation(options);
  const manager = SettingsManager.create(cwd, agentDir, { projectTrusted: getProjectTrustStatus(cwd, agentDir).trusted });
  const error = manager.drainErrors()[0];
  if (error) throw error.error;
  return { options, manager };
}

export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  const cwd = new URL(req.url).searchParams.get("cwd");
  if (!cwd) return NextResponse.json({ error: "cwd required" }, { status: 400 });
  try {
    const state = await context(cwd);
    if (!state) return NextResponse.json({ error: "Access denied" }, { status: 403 });
    const { plugins, diagnostics } = await readLocalPluginCatalog(state.options, state.manager);
    return NextResponse.json({ plugins, diagnostics });
  } catch (error) { return NextResponse.json({ error: String(error) }, { status: 500 }); }
}

export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  if (!hasJsonContentType(req)) return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const value = body as Record<string, unknown>;
  const managing = value.action === "update" || value.action === "remove";
  if (Object.keys(value).some(key => !["cwd", "path", "enabled", "entryPath", "action"].includes(key))
    || typeof value.cwd !== "string" || !value.cwd || typeof value.path !== "string" || !isAbsolute(value.path)
    || (managing ? value.enabled !== undefined || value.entryPath !== undefined
      : value.action !== undefined || typeof value.enabled !== "boolean" || (value.entryPath !== undefined && typeof value.entryPath !== "string"))) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  try {
    const state = await context(value.cwd);
    if (!state) return NextResponse.json({ error: "Access denied" }, { status: 403 });
    let catalog;
    if (managing) {
      catalog = await readLocalPluginCatalog(state.options, state.manager);
      const plugin = catalog.plugins.find(plugin => plugin.path === value.path && (value.action === "remove" || !plugin.errors.length));
      if (!plugin) return NextResponse.json({ error: "Path is not a valid local plugin" }, { status: 400 });
      if (value.action === "remove") await removeInstalledLocalPlugin(
        plugin.origin === "project" ? { agentDir: join(value.cwd, ".pi") } : state.options, value.path);
      else await updateInstalledLocalPlugin(state.options, value.path);
      await state.manager.reload();
      catalog = await readLocalPluginCatalog(state.options, state.manager);
    } else catalog = await setLocalPluginEnabled(state.options, state.manager, value.path, value.enabled as boolean, value.entryPath as string | undefined);
    const { plugins, diagnostics } = catalog;
    return NextResponse.json({ plugins, diagnostics });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const invalid = /Path is not|Unknown local|Project is not trusted|No managed local|No shipped local|Local plugin (?:has|directory|modified)/.test(message);
    const conflict = /Local plugin (?:conflict|directory conflict|update conflict|removal conflict)/.test(message);
    return NextResponse.json({ error: message }, { status: conflict ? 409 : invalid ? 400 : 500 });
  }
}

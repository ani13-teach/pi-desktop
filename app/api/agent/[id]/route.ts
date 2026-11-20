import { NextResponse } from "next/server";
import { resolveSessionPath } from "@/lib/session-reader";
import { startRpcSession, getRpcSession, setRpcSessionTools, runDormantSessionHistoryCommand } from "@/lib/rpc-manager";

// POST /api/agent/[id] - Send a command to an existing session
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  let commandType: string | undefined;
  let promptAccepted = false;

  try {
    let body: { type: string; [key: string]: unknown };
    if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
      const { parseFormDataWithinLimit } = await import("@/lib/bounded-form-data");
      const { MAX_ATTACHED_IMAGES, MAX_ATTACHED_IMAGE_BYTES } = await import("@/lib/image-attachments");
      const form = await parseFormDataWithinLimit(req, 100 * 1024 * 1024);
      body = JSON.parse(String(form.get("command")));
      commandType = body.type;
      const files = form.getAll("image");
      if (files.length > MAX_ATTACHED_IMAGES) throw new Error("Too many images");
      const images = [];
      for (const file of files) {
        if (typeof file === "string" || !file.type.startsWith("image/") || file.size > MAX_ATTACHED_IMAGE_BYTES) throw new Error("Invalid image attachment");
        images.push({ type: "image", mimeType: file.type, data: Buffer.from(await file.arrayBuffer()).toString("base64") });
      }
      body.images = images;
    } else body = await req.json();
    commandType = typeof body.type === "string" ? body.type : undefined;
    const requestedToolNames = body.toolNames;
    if (
      requestedToolNames !== undefined
      && (!Array.isArray(requestedToolNames) || requestedToolNames.some((name) => typeof name !== "string"))
    ) {
      throw new Error("toolNames must be an array of strings");
    }
    const toolNames = requestedToolNames as string[] | undefined;

    // Fast path: already-running session
    const existing = getRpcSession(id);
    if (body.type === "ensure_session") {
      const filePath = existing?.sessionFile || await resolveSessionPath(id);
      if (!existing?.isAlive() && !filePath) {
        return NextResponse.json({ error: "Session not found" }, { status: 404 });
      }
      const { session, realSessionId } = await startRpcSession(id, filePath || "", undefined, {
        ...(toolNames !== undefined ? { toolNames } : {}),
      });
      await session.ensureReadyAndTouch();
      return NextResponse.json({ success: true, data: { sessionId: realSessionId } });
    }
    if (body.type === "set_tools") {
      const filePath = existing?.sessionFile || await resolveSessionPath(id) || undefined;
      if (!existing?.isAlive() && !filePath) {
        return NextResponse.json({ error: "Session not found" }, { status: 404 });
      }
      const changed = await setRpcSessionTools(id, filePath, toolNames);
      return NextResponse.json({
        success: true,
        data: { sessionId: changed.sessionId, recreated: changed.recreated },
      });
    }
    if (existing?.isAlive()) {
      const result = await existing.send(body);
      promptAccepted = body.type === "prompt";
      return NextResponse.json({ success: true, data: result });
    }

    const filePath = await resolveSessionPath(id);
    if (!filePath) {
      return NextResponse.json({
        error: "Session not found",
        ...(body.type === "prompt"
          ? { code: "prompt_rejected", accepted: false }
          : {}),
      }, { status: 404 });
    }

    if (body.type === "fork" || body.type === "navigate_tree") {
      const result = await runDormantSessionHistoryCommand(id, filePath, body);
      return NextResponse.json({ success: true, data: result });
    }

    if (["get_state", "get_tools", "get_commands"].includes(body.type)) {
      return NextResponse.json({ error: "Session is dormant", code: "session_dormant" }, { status: 409 });
    }

    const { session } = await startRpcSession(id, filePath, undefined, {
      ...(toolNames !== undefined ? { toolNames } : {}),
      ...(body.type === "set_model" && typeof body.provider === "string" && typeof body.modelId === "string"
        ? { initialModel: { provider: body.provider, modelId: body.modelId }, ...(body.modelIdentityVersion === 1 ? { modelIdentityVersion: 1 as const } : {}) } : {}),
    });
    const result = await session.send(body);
    promptAccepted = body.type === "prompt";

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : String(error),
      ...(commandType === "prompt" && !promptAccepted
        ? { code: "prompt_rejected", accepted: false }
        : {}),
    }, { status: 500 });
  }
}

// GET /api/agent/[id] - Get current agent state
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const session = getRpcSession(id);
    if (!session || !session.isAlive()) {
      return NextResponse.json({ running: false, runtimeActive: false, backgroundActive: false });
    }

    const state = await session.send({ type: "get_state" });
    return NextResponse.json({ running: true, runtimeActive: true, backgroundActive: session.isBackgroundActive(), state });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { AuthModelConfigError, getAuthModelCatalog, refreshAuthModelCatalog } from "@/lib/auth-model-catalog";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "Invalid request" }, { status: 400 }); }
  if (!body || typeof body !== "object" || !("providerId" in body)
    || typeof body.providerId !== "string" || !body.providerId.trim()) {
    return NextResponse.json({ error: "providerId is required" }, { status: 400 });
  }
  try {
    return NextResponse.json(await refreshAuthModelCatalog(body.providerId));
  } catch (error) {
    return NextResponse.json({
      error: error instanceof AuthModelConfigError ? error.message : "Model catalog could not be updated",
    }, { status: error instanceof AuthModelConfigError ? error.status : 500 });
  }
}

export async function GET() {
  try {
    return NextResponse.json(await getAuthModelCatalog());
  } catch (error) {
    return NextResponse.json({
      error: error instanceof AuthModelConfigError ? error.message : "Model catalog could not be read; no model request was made",
    }, { status: error instanceof AuthModelConfigError ? error.status : 500 });
  }
}

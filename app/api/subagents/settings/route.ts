import { NextResponse } from "next/server";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { readSubagentSettings, MAX_SUBAGENT_MAX_CONCURRENT, writeSubagentMaxConcurrent } from "@/lib/subagent-settings";

export const dynamic = "force-dynamic";

export async function GET() {
  try { return NextResponse.json(readSubagentSettings()); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 }); }
}

export async function PUT(req: Request) {
  if (!isApiRequestAllowed(req)) return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  if (!hasJsonContentType(req)) return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).some(key => key !== "maxConcurrent") || !("maxConcurrent" in body)) {
    return NextResponse.json({ error: "maxConcurrent is required" }, { status: 400 });
  }
  const value = body.maxConcurrent;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_SUBAGENT_MAX_CONCURRENT) {
    return NextResponse.json({ error: `maxConcurrent must be an integer between 1 and ${MAX_SUBAGENT_MAX_CONCURRENT}` }, { status: 400 });
  }
  try { return NextResponse.json(writeSubagentMaxConcurrent(value)); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 }); }
}

import { NextResponse } from "next/server";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { parseDesktopBuiltinUpdate, readDesktopBuiltinSettings, writeDesktopBuiltinSettings } from "@/lib/desktop-builtin-settings";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ builtins: await readDesktopBuiltinSettings() });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  if (!isApiRequestAllowed(req)) return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  if (!hasJsonContentType(req)) return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  let value: unknown;
  try {
    value = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const update = parseDesktopBuiltinUpdate(value);
  if (!update) return NextResponse.json({ error: "Invalid builtin settings" }, { status: 400 });
  try {
    return NextResponse.json({ builtins: await writeDesktopBuiltinSettings(update) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

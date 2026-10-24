import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function retired() {
  return NextResponse.json({ error: "Plugin settings are managed through /api/plugins" }, { status: 410 });
}

export const GET = retired;
export const PUT = retired;

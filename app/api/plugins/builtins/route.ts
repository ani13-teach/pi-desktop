import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function retired() {
  return NextResponse.json({ error: "Plugin settings moved to /api/plugins/local" }, { status: 410 });
}

export const GET = retired;
export const PUT = retired;

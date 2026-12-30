import { NextResponse } from "next/server";
import { checkEventDatabase } from "@/lib/db/health";

export async function GET() {
  const ready = await checkEventDatabase();
  return NextResponse.json(
    { domain: "event", status: ready ? "ready" : "unavailable" },
    { status: ready ? 200 : 503 },
  );
}

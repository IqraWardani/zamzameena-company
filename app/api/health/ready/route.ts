import { NextResponse } from "next/server";
import { checkDatabaseReadiness } from "@/lib/db/health";

export async function GET() {
  const databases = await checkDatabaseReadiness();
  const ready = databases.cms === "ready" && databases.event === "ready";
  return NextResponse.json(
    { status: ready ? "ready" : "degraded", databases },
    { status: ready ? 200 : 503 },
  );
}

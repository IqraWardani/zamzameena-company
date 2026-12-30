import { NextResponse } from "next/server";
import { checkCmsDatabase } from "@/lib/db/health";

export async function GET() {
  const ready = await checkCmsDatabase();
  return NextResponse.json(
    { domain: "cms", status: ready ? "ready" : "unavailable" },
    { status: ready ? 200 : 503 },
  );
}

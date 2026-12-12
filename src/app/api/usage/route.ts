import { NextResponse } from "next/server";
import { getUsageDashboardData } from "@/lib/usage-store";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const service = searchParams.get("service") ?? undefined;
  const startDate = searchParams.get("startDate") ?? undefined;
  const endDate = searchParams.get("endDate") ?? undefined;
  const q = searchParams.get("q") ?? undefined;

  const payload = getUsageDashboardData({
    service,
    startDate,
    endDate,
    q,
  });

  return NextResponse.json(payload);
}

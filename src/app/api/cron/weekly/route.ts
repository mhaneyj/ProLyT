import { NextResponse, type NextRequest } from "next/server";
import { runWeekly } from "@/lib/autopilot";

// Sunday evening Pacific (Monday 02:00 UTC): each family's week, by email and phone notification.
export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runWeekly());
}

import { NextRequest } from "next/server";
import { getMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { sessionIcs } from "@/lib/ics";

// Same visibility as the schedule page: your program's sessions, or one your athlete is booked into.
export async function GET(req: NextRequest) {
  const me = await getMe();
  const id = req.nextUrl.searchParams.get("session") ?? "";
  if (!me || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const [s] = await asUser(me.id, (q) => q<{ id: string; title: string; starts_at: string; ends_at: string; location: string | null; org: string }>(
    `select s.id, s.title, s.starts_at, s.ends_at, s.location, o.name org from sessions s join orgs o on o.id = s.org_id
     where s.id = $1 and (s.org_id in (select my_org_ids()) or exists (select 1 from session_athletes x where x.session_id = s.id and x.athlete_id in (select my_athlete_ids())))`, [id]));
  if (!s) return new Response("Not found", { status: 404 });
  return new Response(sessionIcs(s), {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="session.ics"', "cache-control": "private, no-store" },
  });
}

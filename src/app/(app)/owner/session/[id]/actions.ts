"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requirePerm } from "@/lib/auth";
import { asService, asUser, dbMessage } from "@/lib/db";
import { pushTo } from "@/lib/push";

const TZ = "America/Los_Angeles";
const schema = z.object({
  id: z.guid(),
  title: z.string().trim().min(2, "Give the session a name").max(80),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Pick a start time"),
  minutes: z.coerce.number().int().min(15).max(600),
  location: z.string().trim().max(120),
  price: z.string().trim().regex(/^\$?\d{0,4}(\.\d{1,2})?$/, "Price like 50 or 50.00"),
  capacity: z.string().trim().regex(/^\d{0,4}$/, "Spots must be a number"),
  following: z.enum(["one", "following"]),
});

/** Save changes to a session (or it and the rest of its series). Booked families hear about a new time or place. */
export async function saveSession(form: FormData) {
  const me = await requirePerm("sessions.manage_all");
  const p = schema.safeParse(Object.fromEntries(form));
  const id = String(form.get("id") ?? "");
  const back = `/owner/session/${id}`;
  if (!p.success) redirect(`${back}?error=${encodeURIComponent(p.error.issues[0]?.message ?? "Check the details")}`);
  const d = p.data;
  const price = d.price.replace("$", "") === "" ? null : Math.round(Number(d.price.replace("$", "")) * 100);
  const capacity = d.capacity === "" ? null : Number(d.capacity);
  let before: { starts_at: string; location: string | null } | undefined;
  let changed: string[] = [];
  try {
    changed = await asUser(me.id, async (q) => {
      [before] = await q<{ starts_at: string; location: string | null }>("select starts_at, location from sessions where id = $1", [d.id]);
      const rows = await q<{ update_session: string }>(
        `select * from update_session($1, ($2::timestamp at time zone '${TZ}'), $3, $4, $5, $6, $7, $8) as update_session`,
        [d.id, `${d.date} ${d.time}`, d.minutes, d.location, d.title, price, capacity, d.following === "following"]);
      return rows.map((r) => r.update_session);
    });
  } catch (e) {
    redirect(`${back}?error=${encodeURIComponent(dbMessage(e))}`);
  }
  // Tell families already booked when the time or place moved (not for a name or price change).
  after(async () => {
    const rows = await asService((q) => q<{ uid: string; title: string; starts_at: string; location: string | null }>(`
      select distinct u.uid, s.title, s.starts_at, s.location from sessions s
      join session_athletes sa on sa.session_id = s.id
      cross join lateral (select g.user_id uid from guardians g where g.athlete_id = sa.athlete_id
                          union select a.user_id from athletes a where a.id = sa.athlete_id and a.user_id is not null) u
      where s.id = any($1::uuid[]) and u.uid is not null`, [changed]));
    const moved = before && rows[0] && (new Date(rows[0].starts_at).getTime() !== new Date(before.starts_at).getTime() || rows[0].location !== before.location);
    if (!moved || !rows.length) return;
    const when = new Date(rows[0].starts_at).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ });
    const body = changed.length > 1 ? `${rows[0].title} has a new time or place from ${when} on. Check Schedule for details.` : `${rows[0].title} is now ${when}${rows[0].location ? ` at ${rows[0].location}` : ""}.`;
    await pushTo([...new Set(rows.map((r) => r.uid))], { title: "Session updated", body, url: "/schedule", tag: `moved-${d.id}` });
  });
  revalidatePath(back); revalidatePath("/schedule"); revalidatePath(`/coach/session/${d.id}`);
  redirect(`${back}?ok=${encodeURIComponent(changed.length > 1 ? `Saved. ${changed.length} sessions updated.` : "Saved.")}`);
}

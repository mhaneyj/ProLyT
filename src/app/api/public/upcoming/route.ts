import { asService } from "@/lib/db";
import { brandBySlug, currentOrgSlug } from "@/lib/org";
import { headers as reqHeaders } from "next/headers";

type Item = { type: "event" | "class"; title: string; starts: string; location: string | null; price_cents: number | null; spots: number | null; url: string };

// What a program's public website shows as "Coming up": public events plus camps and classes. Nothing about people.
export async function GET() {
  const brand = await brandBySlug(await currentOrgSlug()).catch(() => null);
  const out = { "access-control-allow-origin": "*", "cache-control": "public, max-age=300, s-maxage=300", vary: "host, x-forwarded-host" };
  if (!brand) return Response.json([], { headers: out });
  const h = await reqHeaders();
  const base = `https://${(h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim()}`;
  const items = await asService(async (q) => {
    const events = await q<{ id: string; name: string; starts_on: string; location: string | null }>(
      `select id, name, starts_on::text, location from events
       where org_id = $1 and status in ('open', 'closed', 'live') and coalesce(ends_on, starts_on) >= current_date order by starts_on limit 6`, [brand.id]);
    const classes = await q<{ title: string; starts_at: string; location: string | null; price_cents: number | null; capacity: number | null }>(
      `select title, starts_at, location, price_cents, capacity from sessions
       where org_id = $1 and kind = 'camp' and starts_at >= now() order by starts_at limit 6`, [brand.id]);
    return [
      ...events.map((e): Item => ({ type: "event", title: e.name, starts: e.starts_on, location: e.location, price_cents: null, spots: null, url: `${base}/e/${e.id}` })),
      ...classes.map((c): Item => ({ type: "class", title: c.title, starts: new Date(c.starts_at).toISOString(), location: c.location, price_cents: c.price_cents, spots: c.capacity, url: `${base}/register` })),
    ].sort((a, b) => a.starts.localeCompare(b.starts)).slice(0, 6);
  }).catch(() => []);
  return Response.json(items, { headers: out });
}

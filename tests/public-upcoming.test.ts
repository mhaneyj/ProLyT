import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb } from "./db";

let db: PGlite;
const ORG = "00000000-0000-0000-0000-0000000000a1";

// the exact queries /api/public/upcoming runs
const events = () => db.query<{ name: string }>(
  `select id, name, starts_on::text, location from events
   where org_id = $1 and status in ('open', 'closed', 'live') and coalesce(ends_on, starts_on) >= current_date order by starts_on limit 6`, [ORG]);
const classes = () => db.query<{ title: string; price_cents: number; capacity: number }>(
  `select title, starts_at, location, price_cents, capacity from sessions
   where org_id = $1 and kind = 'camp' and starts_at >= now() order by starts_at limit 6`, [ORG]);

beforeAll(async () => { db = await makeDb(); });

describe("public upcoming feed", () => {
  it("lists a future camp class with its price and spots, but not group sessions or past ones", async () => {
    const ins = (kind: string, title: string, days: number, price: number | null, cap: number | null) => db.query(
      "insert into sessions (org_id, kind, program, title, starts_at, ends_at, location, price_cents, capacity) values ($1, $2::session_kind, $2, $3, now() + make_interval(days => $4), now() + make_interval(days => $4, hours => 1), 'Bayside Church Fields, Granite Bay', $5, $6)",
      [ORG, kind, title, days, price, cap]);
    await ins("camp", "Lem Training Class", 5, 20000, 40);
    await ins("camp", "Old class", -3, 20000, 40);
    await ins("group", "Sunday Field", 2, null, null);
    const r = (await classes()).rows.filter((x) => x.title !== "Game-Fit Loomis Camp"); // the program's posted monthly camps
    expect(r.map((x) => x.title)).toEqual(["Lem Training Class"]);
    expect(r[0]).toMatchObject({ price_cents: 20000, capacity: 40 });
  });
  it("lists open events, not drafts", async () => {
    const ins = (name: string, status: string) => db.query("insert into events (org_id, name, starts_on, status) values ($1, $2, current_date + 10, $3)", [ORG, name, status]);
    await ins("Spring 7v7", "open"); await ins("Hidden", "draft");
    expect((await events()).rows.map((x) => x.name)).toEqual(["Spring 7v7"]);
  });
});

import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addUser, as, makeDb } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1", P = "10000000-0000-0000-0000-0000000000c1";
let db: PGlite, paid: string, unpaid: string;
const comeback = async (at: string) => (await db.query<{ athlete_id: string }>("select athlete_id from due_nudges($1::timestamptz) where kind = 'comeback'", [at])).rows.map((r) => r.athlete_id);

describe("we-miss-you messages", () => {
  beforeAll(async () => {
    db = await makeDb(); await addUser(db, P);
    const reg = async (n: string) => (await as(db, P, () => db.query<{ id: string }>("select register_athlete($1,$2,'Early','2013-05-05',2031,'WR',null,null,'Pat Early',true,true,'Pat','555-0100') id", [ORG, n]))).rows[0].id;
    paid = await reg("Paid"); unpaid = await reg("Unpaid");
    const plan = (await db.query<{ id: string }>("select id from plans where org_id = $1 limit 1", [ORG])).rows[0].id;
    await db.query("delete from memberships where athlete_id = any($1::uuid[])", [[paid, unpaid]]);
    await db.query("insert into memberships (athlete_id, plan_id, status, created_at) values ($1,$3,'active','2026-12-01'), ($2,$3,'pending','2026-12-01')", [paid, unpaid, plan]);
    await db.query("update orgs set billing_starts_on = '2027-01-01', autopilot = true where id = $1", [ORG]);
    await db.query("insert into sessions (org_id, title, program, kind, starts_at, ends_at) values ($1,'Field','7v7','group','2027-01-02T00:00Z','2027-01-02T01:00Z'), ($1,'Field','7v7','group','2027-01-22T00:00Z','2027-01-22T01:00Z')", [ORG]);
  });
  it("stay quiet before the season and for its first two weeks", async () => {
    expect(await comeback("2026-12-30T00:00Z")).toEqual([]);
    expect(await comeback("2027-01-10T00:00Z")).toEqual([]);
  });
  it("then reach only paying families, and only while there is a session to book", async () => {
    expect(await comeback("2027-01-16T12:00Z")).toEqual([paid]);
    expect(await comeback("2027-03-01T12:00Z")).toEqual([]);
  });
});

it("the Friday job can't move money without its own switch", () => {
  const src = readFileSync(join(__dirname, "../src/app/api/cron/payouts/route.ts"), "utf8");
  const gate = src.indexOf('PAYOUTS_LIVE !== "1"');
  expect(gate).toBeGreaterThan(0);
  expect(gate).toBeLessThan(src.indexOf("settleOrg(o, now"));
});

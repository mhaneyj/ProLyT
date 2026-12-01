import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000f1";
const PARENT = "10000000-0000-0000-0000-0000000000f2";
let db: PGlite;
let plan: string, first: string, second: string;
const born = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 12); return d.toISOString().slice(0, 10); };
const reg = (name: string) => as(db, PARENT, () => db.query<{ id: string }>(
  "select register_athlete($1,$2,'Rivera',$3,2031,'WR',null,$4,'Pat Rivera',true,true,'Pat Rivera','555-0100') id", [ORG, name, born(), plan])).then((r) => r.rows[0].id);

// the discount lookup /api/stripe/checkout runs for the athlete being checked out
const discountFor = (athlete: string) => db.query<{ sib: number }>(
  `select case when exists (select 1 from guardians g2 join memberships m3 on m3.athlete_id = g2.athlete_id join plans p3 on p3.id = m3.plan_id
     where g2.user_id = $2 and g2.athlete_id <> a.id and p3.org_id = p.org_id and m3.status in ('active', 'past_due')) then coalesce(o.sibling_discount_cents, 0) else 0 end sib
   from memberships ms join athletes a on a.id = ms.athlete_id join plans p on p.id = ms.plan_id join orgs o on o.id = p.org_id where a.id = $1`, [athlete, PARENT]).then((r) => r.rows[0].sib);

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, PARENT]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  plan = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week) values ($1,'Starter',20000,1) returning id", [ORG])).rows[0].id;
  first = await reg("First"); second = await reg("Second");
});

describe("sibling discount", () => {
  it("is off until the owner sets it", async () => {
    await db.query("update orgs set sibling_discount_cents = null where id = $1", [ORG]);
    await db.query("update memberships set status = 'active' where athlete_id = $1", [first]);
    expect(await discountFor(second)).toBe(0);
  });
  it("the owner sets it; only the owner can", async () => {
    await expect(as(db, PARENT, () => db.query("select set_sibling_discount($1, 1000)", [ORG]))).rejects.toThrow(/Only the program owner/);
    await expect(as(db, OWNER, () => db.query("select set_sibling_discount($1, 999999)", [ORG]))).rejects.toThrow(/between/);
    await as(db, OWNER, () => db.query("select set_sibling_discount($1, 1000)", [ORG]));
    expect((await db.query<{ s: number }>("select sibling_discount_cents s from orgs where id = $1", [ORG])).rows[0].s).toBe(1000);
  });
  it("the first paying child pays full price; the next child gets $10 off", async () => {
    await db.query("update memberships set status = 'pending' where athlete_id = $1", [first]);
    expect(await discountFor(first)).toBe(0);
    await db.query("update memberships set status = 'active' where athlete_id = $1", [first]);
    expect(await discountFor(second)).toBe(1000);
  });
  it("does not count a sibling who canceled or never paid", async () => {
    for (const st of ["canceled", "pending"]) {
      await db.query("update memberships set status = $2 where athlete_id = $1", [first, st]);
      expect(await discountFor(second)).toBe(0);
    }
  });
});

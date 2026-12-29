import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, makeDb } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1", ADMIN = "10000000-0000-0000-0000-0000000000f1", P = "10000000-0000-0000-0000-0000000000f2";
let db: PGlite, plan: string;
const check = async () => Object.fromEntries((await as(db, ADMIN, () => db.query<{ key: string; n: number }>("select key, n from admin_data_check()"))).rows.map((r) => [r.key, r.n]));
const reg = async (n: string, grad = 2031) => (await as(db, P, () => db.query<{ id: string }>("select register_athlete($1,$2,'Data','2013-05-05',$3,'WR',null,null,'Pat Data',true,true,'Pat','555-0100') id", [ORG, n, grad]))).rows[0].id;

describe("data check", () => {
  beforeAll(async () => {
    db = await makeDb(); await addUser(db, ADMIN); await addUser(db, P);
    await db.query("insert into platform_admins (user_id) values ($1)", [ADMIN]);
    plan = (await db.query<{ id: string }>("select id from plans where org_id = $1 limit 1", [ORG])).rows[0].id;
  });
  it("is for ProLyt staff only", async () => {
    await expect(as(db, P, () => db.query("select * from admin_data_check()"))).rejects.toThrow(/admins only/);
  });
  it("starts clean", async () => expect(Object.values(await check()).every((n) => n === 0)).toBe(true));
  it("finds a child entered and billed twice, and a year that doesn't fit", async () => {
    for (const s of ["sub_a", "sub_b"]) {
      const id = await reg("Same");
      await db.query("delete from memberships where athlete_id = $1", [id]);
      await db.query("insert into memberships (athlete_id, plan_id, status, stripe_subscription_id) values ($1,$2,'active',$3)", [id, plan, s]);
    }
    await reg("Typo", 2026);
    const c = await check();
    expect(c).toMatchObject({ duplicates: 1, double_billed: 1, not_verified: 2, grade_mismatch: 1, no_parent: 0, over_cap: 0, past_due: 0 });
  });
});

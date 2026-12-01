import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const ADMIN = "10000000-0000-0000-0000-0000000000f1";
const OWNER = "10000000-0000-0000-0000-0000000000f2";
const TEST = "10000000-0000-0000-0000-0000000000f3";
const PAID = "10000000-0000-0000-0000-0000000000f4";
let db: PGlite;
const del = (who: string, target: string) => as(db, who, () => db.query("select admin_delete_user($1)", [target]));
const reg = (parent: string, first: string) => as(db, parent, () => db.query<{ id: string }>(
  "select register_athlete($1,$2,'Test','2014-05-05',2031,'WR',null,null,'Pat Test',true,true,'Pat Test','555-0100') id", [ORG, first])).then((r) => r.rows[0].id);

beforeAll(async () => {
  db = await makeDb();
  for (const u of [ADMIN, OWNER, TEST, PAID]) await addUser(db, u);
  await db.query("insert into platform_admins (user_id) values ($1)", [ADMIN]);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
});

describe("admin_delete_user", () => {
  it("deletes a test parent with their athlete", async () => {
    const kid = await reg(TEST, "Tester");
    await del(ADMIN, TEST);
    expect((await db.query("select 1 from auth.users where id = $1", [TEST])).rows).toHaveLength(0);
    expect((await db.query("select 1 from profiles where id = $1", [TEST])).rows).toHaveLength(0);
    expect((await db.query("select 1 from athletes where id = $1", [kid])).rows).toHaveLength(0);
    expect((await db.query("select 1 from audit_log where action = 'delete_user' and target = $1", [TEST])).rows).toHaveLength(1);
  });
  it("refuses an account with payment history and changes nothing", async () => {
    const kid = await reg(PAID, "Paid");
    const plan = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents) values ($1,'Plan',1000) returning id", [ORG])).rows[0].id;
    const m = (await db.query<{ id: string }>("insert into memberships (athlete_id, plan_id, status) values ($1,$2,'active') returning id", [kid, plan])).rows[0].id;
    await db.query("insert into payments (org_id, membership_id, amount_cents, status) values ($1,$2,1000,'paid')", [ORG, m]);
    await expect(del(ADMIN, PAID)).rejects.toThrow(/payment history/);
    expect((await db.query("select 1 from auth.users where id = $1", [PAID])).rows).toHaveLength(1);
    expect((await db.query("select 1 from athletes where id = $1", [kid])).rows).toHaveLength(1);
  });
  it("refuses a program owner, an admin, yourself, and anyone who is not an admin", async () => {
    await expect(del(ADMIN, OWNER)).rejects.toThrow(/owns a program/);
    await expect(del(ADMIN, ADMIN)).rejects.toThrow(/yourself/);
    await expect(del(OWNER, PAID)).rejects.toThrow(/ProLyt admins only/);
    await db.query("insert into platform_admins (user_id) values ($1)", [OWNER]);
    await db.query("delete from org_members where user_id = $1", [OWNER]);
    await expect(del(ADMIN, OWNER)).rejects.toThrow(/Remove ProLyt admin first/);
  });
});

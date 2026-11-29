import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, as } from "./db";
// @ts-expect-error plain .mjs script
import { seedTestAccounts, TEST_PASSWORD } from "../scripts/seed-test-accounts.mjs";
import { signInWithPassword } from "../src/lib/session";

let db: PGlite, out: { accounts: { email: string }[] };
const run = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as T[];
const idOf = async (email: string) => (await run<{ id: string }>("select id from auth.users where email=$1", [email]))[0].id;

beforeAll(async () => { db = await makeDb(); out = await seedTestAccounts(db); });

describe("test accounts", () => {
  it("every account signs in with the shared password", async () => {
    expect(out.accounts).toHaveLength(6);
    for (const a of out.accounts) {
      const r = await signInWithPassword(run as never, a.email, TEST_PASSWORD);
      expect(r.session).toBeTruthy();
    }
    await expect(signInWithPassword(run as never, "coach@prolyt.test", "wrong-password-1")).rejects.toThrow();
  });
  it("each has the right role", async () => {
    const admin = await idOf("admin@prolyt.test");
    expect(await as(db, admin, () => run<{ a: boolean }>("select is_platform_admin() a"))).toEqual([{ a: true }]);
    const owner = await idOf("owner@prolyt.test"), coach = await idOf("coach@prolyt.test"), parent = await idOf("parent@prolyt.test");
    const roles = await run<{ user_id: string; role: string }>("select user_id, role from org_members");
    expect(roles).toEqual(expect.arrayContaining([{ user_id: owner, role: "owner" }, { user_id: coach, role: "coach" }, { user_id: parent, role: "guardian" }]));
    // not admin by accident
    expect(await as(db, coach, () => run<{ a: boolean }>("select is_platform_admin() a"))).toEqual([{ a: false }]);
    // coach can use the new roster tool on the test program
    const org = (await run<{ id: string }>("select id from orgs where slug='prolyt-test'"))[0].id;
    await as(db, coach, () => db.query("select * from coach_add_player($1,null,'Roster','Check',$2,2027,'OL','70',null,null)", [org, "2008-02-02"]));
    // parent and player are family of the right athletes; the adult has no guardian
    const player = await idOf("player@prolyt.test");
    const adult = (await run<{ id: string }>("select id from athletes where user_id=$1", [player]))[0].id;
    expect(await run("select 1 from guardians where athlete_id=$1", [adult])).toHaveLength(0);
    expect(await as(db, parent, () => run("select 1 from athletes a where a.first_name='Test' and a.last_name='Youth' and is_guardian(a.id)"))).toHaveLength(1);
    // college coach is active but sees nobody: everyone starts hidden
    const college = await idOf("college@prolyt.test");
    expect(await as(db, college, () => run<{ a: boolean }>("select is_college_active() a"))).toEqual([{ a: true }]);
    expect(await run<{ s: string }>("select recruiting_state s from athletes where created_by = $1", [owner])).toEqual([{ s: "hidden" }, { s: "hidden" }]);
  });
  it("is safe to re-run and refuses a database with real accounts", async () => {
    await seedTestAccounts(db);
    expect(await run("select 1 from orgs where slug='prolyt-test'")).toHaveLength(1);
    expect(await run("select 1 from athletes where first_name='Test' and last_name='Youth'")).toHaveLength(1);
    for (let i = 0; i < 6; i++) await db.query("insert into auth.users (email) values ($1)", [`real${i}@gmail.com`]);
    await expect(seedTestAccounts(db)).rejects.toThrow(/real accounts/);
    await expect(seedTestAccounts(db, { force: true })).resolves.toBeTruthy();
  });
});

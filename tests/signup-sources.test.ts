import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ADMIN = "10000000-0000-0000-0000-00000000a5a1";
const MOM = "10000000-0000-0000-0000-00000000a5a2";
const DAD = "10000000-0000-0000-0000-00000000a5a3";
let db: PGlite;

beforeAll(async () => {
  db = await makeDb();
  for (const [u, e] of [[ADMIN, "admin5@example.com"], [MOM, "mom5@example.com"], [DAD, "dad5@example.com"]]) await addUser(db, u, e);
  await db.query("insert into platform_admins (user_id) values ($1)", [ADMIN]);
  const [{ id: org }] = (await db.query<{ id: string }>("select id from orgs order by created_at limit 1")).rows;
  await db.query("insert into signups (user_id, channel, source, referrer_host, org_id) values ($1, 'tagged_link', 'flyer-loomis', null, $2), ($3, 'website', null, 'game-fitloomis.com', null)", [MOM, org, DAD]);
}, 120_000);

describe("signup sources", () => {
  it("a family answers how they heard, once, and can't write anything else", async () => {
    expect((await as(db, MOM, () => db.query<{ a: boolean }>("select heard_from_answered() a"))).rows[0].a).toBe(false);
    await as(db, MOM, () => db.query("select answer_heard_from('friend')"));
    expect((await as(db, MOM, () => db.query<{ a: boolean }>("select heard_from_answered() a"))).rows[0].a).toBe(true);
    await as(db, MOM, () => db.query("select answer_heard_from('event')"));
    expect((await db.query("select answer from heard_from where user_id = $1", [MOM])).rows).toEqual([{ answer: "event" }]);
    await expect(as(db, DAD, () => db.query("select answer_heard_from('my neighbor Bob')"))).rejects.toThrow(/Pick one/);
    await expect(as(db, DAD, () => db.query("select * from heard_from"))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, () => db.query("select answer_heard_from('friend')"))).rejects.toThrow();
  });

  it("bad tags and hosts are refused by the database", async () => {
    await expect(db.query("insert into signups (user_id, source) values ($1, 'Not OK!')", [ADMIN])).rejects.toThrow();
    await expect(db.query("insert into signups (user_id, referrer_host) values ($1, 'x y')", [ADMIN])).rejects.toThrow();
  });

  it("ProLyt staff see tags, sites, programs and answers; nobody else does", async () => {
    await as(db, DAD, () => db.query("select answer_heard_from('skip')"));
    const g = (await as(db, ADMIN, () => db.query<{ g: Record<string, unknown> }>("select admin_growth(30) g"))).rows[0].g;
    expect(g.by_source).toEqual([{ source: "flyer-loomis", n: 1 }]);
    expect(g.by_referrer).toEqual([{ host: "game-fitloomis.com", n: 1 }]);
    expect((g.by_program as { n: number }[]).reduce((t, p) => t + p.n, 0)).toBe(2);
    expect(g.heard_from).toEqual([{ answer: "event", n: 1 }]);
    expect(g.heard_from_asked).toBe(2);
    await expect(as(db, MOM, () => db.query("select admin_growth(30)"))).rejects.toThrow(/ProLyt staff/);
  });
});

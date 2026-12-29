// Owners couldn't remove a duplicate once anyone had messaged the family or opened the player card.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, makeDb } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000a1", MOM = "10000000-0000-0000-0000-0000000000a2", DAD = "10000000-0000-0000-0000-0000000000a3";
let db: PGlite, keep: string, copy: string, plan: string, n = 0;

const one = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows[0];
const register = async (parent: string) => (await as(db, parent, () => db.query<{ id: string }>(
  "select register_athlete($1,$2,'Twin','2013-05-05',2031,'WR',null,null,'Pat Parent',true,true,'Pat','555-0100') id", [ORG, `Kid${n}`]))).rows[0].id;
const thread = async (kid: string) => (await one<{ id: string }>("insert into threads (org_id, kind, athlete_id, created_by) values ($1,'athlete',$2,$3) returning id", [ORG, kid, OWNER])).id;
const say = (t: string, body: string) => db.query("insert into messages (thread_id, sender_id, body) values ($1,$2,$3)", [t, OWNER, body]);
const remove = () => as(db, OWNER, () => db.query("select remove_duplicate_athlete($1,$2)", [copy, keep]));
const exists = async (id: string) => Boolean(await one("select 1 from athletes where id = $1", [id]));

describe("removing a duplicate athlete", () => {
  beforeAll(async () => {
    db = await makeDb();
    for (const u of [OWNER, MOM, DAD]) await addUser(db, u);
    await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
    plan = (await one<{ id: string }>("select id from plans where org_id = $1 limit 1", [ORG])).id;
  });
  beforeEach(async () => { n++; keep = await register(MOM); copy = await register(MOM); });

  it("isn't blocked by what the app makes on its own, and keeps the messages and verified age", async () => {
    await say(await thread(keep), "to the kept one"); await say(await thread(copy), "to the copy");
    await db.query("select grant_packs($1, $2::jsonb)", [copy, JSON.stringify([{ no: 1, title: "Player", rarity: "base" }])]);
    await db.query("insert into power_scores (athlete_id, sport, band, grp, ovr) values ($1,'football','13U','skill',60)", [copy]);
    await db.query("update athletes set age_verified_at = now() where id = $1", [copy]);
    await remove();
    expect(await exists(copy)).toBe(false);
    expect((await db.query("select 1 from messages m join threads t on t.id = m.thread_id where t.athlete_id = $1", [keep])).rows.length).toBe(2);
    expect((await one<{ v: string | null }>("select age_verified_at v from athletes where id = $1", [keep])).v).toBeTruthy();
  });

  it("moves the whole thread when the kept record has none", async () => {
    await say(await thread(copy), "hello");
    await remove();
    expect((await db.query("select 1 from threads where athlete_id = $1", [keep])).rows.length).toBe(1);
  });

  it("never shows one parent's messages to a different parent", async () => {
    copy = await register(DAD);
    await say(await thread(copy), "private");
    await expect(remove()).rejects.toThrow(/different parents/);
    expect(await exists(copy)).toBe(true);
  });

  it("still refuses real history, payments and paying copies, in plain words", async () => {
    await db.query("insert into results (athlete_id, metric, value, unit, source) values ($1,'40yd',5,'s','self_reported')", [copy]);
    await expect(remove()).rejects.toThrow(/history \(results\)/);
    await db.query("delete from results where athlete_id = $1", [copy]);
    const m = await one<{ id: string }>("insert into memberships (athlete_id, plan_id, status) values ($1,$2,'canceled') returning id", [copy, plan]);
    await db.query("insert into payments (org_id, membership_id, amount_cents, status) values ($1,$2,7500,'paid')", [ORG, m.id]);
    await expect(remove()).rejects.toThrow(/payments on record/);
    await db.query("update memberships set status = 'active', stripe_subscription_id = 'sub_copy' where id = $1", [m.id]);
    await expect(remove()).rejects.toThrow(/Keep that one/);
    await db.query("insert into memberships (athlete_id, plan_id, status, stripe_subscription_id) values ($1,$2,'active','sub_keep')", [keep, plan]);
    await expect(remove()).rejects.toThrow(/billed twice/);
  });
});

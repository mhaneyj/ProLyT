import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000e1";
const PARENT = "10000000-0000-0000-0000-0000000000e2";
let db: PGlite;
let lem: string, on: string, off: string, session: string;
const born = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 12); return d.toISOString().slice(0, 10); };
const reg = (first: string, plan: string | null) => as(db, PARENT, () => db.query<{ id: string }>(
  "select register_athlete($1,$2,'Rivera',$3,2031,'WR',null,$4,'Pat Rivera',true,true,'Pat Rivera','555-0100') id", [ORG, first, born(), plan])).then((r) => r.rows[0].id);
const post = (plan: string | null) => as(db, OWNER, () => db.query(
  "select create_sessions($1,'camp'::session_kind,'camp','Lem Training Class', now() + interval '2 days', 60, 'Bayside Fields', $2, 40, 5000, 1, $3)", [ORG, OWNER, plan]));

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, PARENT]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  lem = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week) values ($1,'Lem Class',20000,1) returning id", [ORG])).rows[0].id;
  on = await reg("On", lem);
  off = await reg("Off", null);
  await db.query("update memberships set status = 'active' where athlete_id = $1", [on]);
  await post(lem);
  session = (await db.query<{ id: string }>("select id from sessions where title = 'Lem Training Class'")).rows[0].id;
});

describe("a session included in a plan", () => {
  it("is free for an athlete on that plan", async () => {
    await as(db, PARENT, () => db.query("select book_session($1,$2)", [session, on]));
    expect((await db.query("select 1 from session_athletes where session_id=$1 and athlete_id=$2", [session, on])).rows.length).toBe(1);
  });
  it("still needs payment for an athlete who is not on it", async () => {
    await expect(as(db, PARENT, () => db.query("select book_session($1,$2)", [session, off]))).rejects.toThrow(/Paid sessions are booked by your coach/);
  });
  it("does not cover a plan that has not been paid (pending) or has lapsed", async () => {
    for (const st of ["pending", "past_due", "canceled"]) {
      await db.query("update memberships set status = $2 where athlete_id = $1", [on, st]);
      expect((await db.query<{ c: boolean }>("select plan_covers($1,$2) c", [session, on])).rows[0].c).toBe(false);
    }
  });
  it("a paid session with no plan is unchanged", async () => {
    await post(null);
    const id = (await db.query<{ id: string }>("select id from sessions where plan_id is null and title = 'Lem Training Class'")).rows[0].id;
    await expect(as(db, PARENT, () => db.query("select book_session($1,$2)", [id, on]))).rejects.toThrow(/Paid sessions are booked by your coach/);
  });
  it("only a plan from the same program can be attached", async () => {
    await expect(post("00000000-0000-0000-0000-00000000ffff")).rejects.toThrow(/Pick one of this program/);
  });
});

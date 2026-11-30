import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const PLAN = "00000000-0000-0000-0000-0000000000b1";
const OWNER = "10000000-0000-0000-0000-0000000000d1";
const PARENT = "10000000-0000-0000-0000-0000000000d2";
let db: PGlite;
let kid: string, team: string, session: string;
const born = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 12); return d.toISOString().slice(0, 10); };

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, PARENT]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  await db.query("update orgs set require_membership = true, age_check_at_registration = true where id = $1", [ORG]);
  kid = (await as(db, PARENT, () => db.query<{ id: string }>(
    "select register_athlete($1,'Sam','Rivera',$2,2031,'WR',null,$3,'Pat Rivera',true,true,'Pat Rivera','555-0100') id", [ORG, born(), PLAN]))).rows[0].id;
  team = (await db.query<{ id: string }>("insert into teams (org_id, name, level) values ($1,'Skills 12U','youth') returning id", [ORG])).rows[0].id;
  session = (await db.query<{ id: string }>(
    "insert into sessions (org_id, kind, program, title, starts_at, ends_at, capacity) values ($1,'group','7v7','Sunday field', now() + interval '3 days', now() + interval '3 days 90 minutes', 20) returning id", [ORG])).rows[0].id;
});

describe("fully signed up = paying and age verified", () => {
  it("a free profile can exist and connect, but cannot join a team or book while unpaid", async () => {
    await expect(as(db, OWNER, () => db.query("select set_team_member($1,$2,true)", [team, kid]))).rejects.toThrow(/Choose and pay for a membership/);
    await expect(as(db, PARENT, () => db.query("select book_session($1,$2)", [session, kid]))).rejects.toThrow(/Choose and pay for a membership/);
  });
  it("paying alone is not enough: the age has to be verified", async () => {
    await db.query("update memberships set status = 'active' where athlete_id = $1", [kid]);
    await expect(as(db, OWNER, () => db.query("select set_team_member($1,$2,true)", [team, kid]))).rejects.toThrow(/age has to be verified/);
    await expect(as(db, PARENT, () => db.query("select book_session($1,$2)", [session, kid]))).rejects.toThrow(/age has to be verified/);
  });
  it("once both are true the athlete joins the team and books", async () => {
    const v = (await as(db, PARENT, () => db.query<{ id: string }>("select submit_age_document($1,'age','birth_certificate',decode('ffd8ffe000104a46494600','hex'),'image/jpeg',null) id", [kid]))).rows[0].id;
    await as(db, OWNER, () => db.query("select decide_age_document($1,true,$2::date,null,null)", [v, born()]));
    await as(db, OWNER, () => db.query("select set_team_member($1,$2,true)", [team, kid]));
    await as(db, PARENT, () => db.query("select book_session($1,$2)", [session, kid]));
    expect((await db.query("select 1 from session_athletes where session_id=$1 and athlete_id=$2", [session, kid])).rows.length).toBe(1);
  });
  it("a past-due payment does not lock a family out mid-month", async () => {
    await db.query("update memberships set status = 'past_due' where athlete_id = $1", [kid]);
    expect((await db.query<{ g: string | null }>("select signup_gap($1,$2) g", [kid, ORG])).rows[0].g).toBeNull();
  });
  it("programs that do not require it are unaffected", async () => {
    await db.query("update orgs set require_membership = false, age_check_at_registration = false where id = $1", [ORG]);
    await db.query("update memberships set status = 'canceled' where athlete_id = $1", [kid]);
    expect((await db.query<{ g: string | null }>("select signup_gap($1,$2) g", [kid, ORG])).rows[0].g).toBeNull();
  });
});

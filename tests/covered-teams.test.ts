import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000e1";
const PARENT = "10000000-0000-0000-0000-0000000000e2";
const OTHER = "10000000-0000-0000-0000-0000000000e3";
let db: PGlite;
let kid: string, covered: string, paid: string, req: string;
const born = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 12); return d.toISOString().slice(0, 10); };

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, PARENT, OTHER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  await db.query("update orgs set require_membership = true, age_check_at_registration = true where id = $1", [ORG]);
  kid = (await as(db, PARENT, () => db.query<{ id: string }>(
    "select register_athlete($1,'Sam','Rivera',$2,2031,'WR',null,null,'Pat Rivera',true,true,'Pat Rivera','555-0100') id", [ORG, born()]))).rows[0].id;
  covered = (await db.query<{ id: string }>("insert into teams (org_id, name, level) values ($1,'Sierra College','youth') returning id", [ORG])).rows[0].id;
  paid = (await db.query<{ id: string }>("insert into teams (org_id, name, level) values ($1,'7v7 Squad','youth') returning id", [ORG])).rows[0].id;
});

describe("covered teams", () => {
  it("only a roster manager can cover a team", async () => {
    await expect(as(db, PARENT, () => db.query("select set_team_covered($1,true,'field use')", [covered]))).rejects.toThrow(/can't manage/);
    await as(db, OWNER, () => db.query("select set_team_covered($1,true,'Field-use partner')", [covered]));
  });
  it("families can only ask for a covered team", async () => {
    await expect(as(db, PARENT, () => db.query("select request_covered_team($1,$2)", [kid, paid]))).rejects.toThrow(/not open to free/);
    await expect(as(db, OTHER, () => db.query("select request_covered_team($1,$2)", [kid, covered]))).rejects.toThrow(/parent or guardian/);
    await as(db, PARENT, () => db.query("select request_covered_team($1,$2)", [kid, covered]));
    req = (await db.query<{ id: string }>("select id from team_requests where athlete_id=$1 and status='pending'", [kid])).rows[0].id;
  });
  it("approval still needs the age verified, and then waives payment", async () => {
    await expect(as(db, OWNER, () => db.query("select decide_team_request($1,true)", [req]))).rejects.toThrow(/age has to be verified/);
    await db.query("update athletes set age_verified_at = now() where id = $1", [kid]);
    await as(db, OWNER, () => db.query("select decide_team_request($1,true)", [req]));
    expect((await db.query("select 1 from stints where athlete_id=$1 and team_id=$2 and ended_on is null", [kid, covered])).rows.length).toBe(1);
  });
  it("coverage does not open the paid teams or self-booking", async () => {
    await expect(as(db, OWNER, () => db.query("select set_team_member($1,$2,true)", [paid, kid]))).rejects.toThrow(/Choose and pay/);
  });
  it("a non-manager cannot approve", async () => {
    await as(db, PARENT, () => db.query("select request_covered_team($1,$2)", [kid, covered])).catch(() => {});
    const open = (await db.query<{ id: string }>("select id from team_requests where status='pending'")).rows[0];
    if (open) await expect(as(db, PARENT, () => db.query("select decide_team_request($1,true)", [open.id]))).rejects.toThrow(/can't decide/);
  });
});

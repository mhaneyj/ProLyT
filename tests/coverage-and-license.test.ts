import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000f1";
const PARENT = "10000000-0000-0000-0000-0000000000f2";
let db: PGlite;
let a: string, b: string, team: string;
const born = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 12); return d.toISOString().slice(0, 10); };
const reg = (n: string) => as(db, PARENT, () => db.query<{ id: string }>(
  "select register_athlete($1,$2,'Rivera',$3,2031,'WR',null,null,'Pat Rivera',true,true,'Pat Rivera','555-0100') id", [ORG, n, born()])).then((r) => r.rows[0].id);

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, PARENT]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  await db.query("update orgs set require_membership = true, age_check_at_registration = true where id = $1", [ORG]);
  a = await reg("Sam"); b = await reg("Alex");
  await db.query("update athletes set age_verified_at = now()");
  team = (await db.query<{ id: string }>("insert into teams (org_id, name, level) values ($1,'Sierra College','youth') returning id", [ORG])).rows[0].id;
});

describe("coverage is per athlete", () => {
  it("only the athletes a coach picks train free", async () => {
    await as(db, OWNER, () => db.query("select grant_coverage($1,$2,'Sierra College field use')", [a, ORG]));
    await as(db, OWNER, () => db.query("select set_team_member($1,$2,true)", [team, a]));
    await expect(as(db, OWNER, () => db.query("select set_team_member($1,$2,true)", [team, b]))).rejects.toThrow(/Choose and pay/);
  });
  it("a reason is required and families cannot grant it", async () => {
    await expect(as(db, OWNER, () => db.query("select grant_coverage($1,$2,'')", [b, ORG]))).rejects.toThrow(/reason/);
    await expect(as(db, PARENT, () => db.query("select grant_coverage($1,$2,'free please')", [b, ORG]))).rejects.toThrow(/can't manage/);
  });
  it("ending coverage puts the athlete back to needing a membership", async () => {
    await as(db, OWNER, () => db.query("select end_coverage($1,$2)", [a, ORG]));
    expect((await db.query<{ g: string | null }>("select signup_gap($1,$2) g", [a, ORG])).rows[0].g).toMatch(/Choose and pay/);
  });
  it("approving a request covers that athlete only", async () => {
    await as(db, OWNER, () => db.query("select set_team_covered($1,true,'Sierra College field use')", [team]));
    await as(db, PARENT, () => db.query("select request_covered_team($1,$2)", [b, team]));
    const r = (await db.query<{ id: string }>("select id from team_requests where athlete_id=$1", [b])).rows[0].id;
    await as(db, OWNER, () => db.query("select decide_team_request($1,true)", [r]));
    expect((await db.query("select 1 from athlete_coverage where athlete_id=$1 and ended_at is null", [b])).rows.length).toBe(1);
    expect((await db.query("select 1 from athlete_coverage where athlete_id=$1 and ended_at is null", [a])).rows.length).toBe(0);
  });
});

describe("season fee", () => {
  it("only a ProLyt admin can create one, and it is marked paid once", async () => {
    await expect(as(db, OWNER, () => db.query("select create_org_license($1,'2026 season',50000,null)", [ORG]))).rejects.toThrow(/admins only/);
    const id = (await db.query<{ id: string }>("insert into org_licenses (org_id, season, amount_cents) values ($1,'2026 season',50000) returning id", [ORG])).rows[0].id;
    expect((await db.query<{ ok: boolean }>("select complete_org_license($1,'cs_1') ok", [id])).rows[0].ok).toBe(true);
    expect((await db.query<{ ok: boolean }>("select complete_org_license($1,'cs_1') ok", [id])).rows[0].ok).toBe(false);
  });
});

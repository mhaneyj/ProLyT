import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000f1";
const PARENT = "10000000-0000-0000-0000-0000000000f2";
let db: PGlite;
let a: string, b: string, c: string, team: string, other: string;
const born = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 12); return d.toISOString().slice(0, 10); };
const reg = (n: string) => as(db, PARENT, () => db.query<{ id: string }>(
  "select register_athlete($1,$2,'Rivera',$3,2031,'WR',null,null,'Pat Rivera',true,true,'Pat Rivera','555-0100') id", [ORG, n, born()])).then((r) => r.rows[0].id);
const gap = async (x: string) => (await db.query<{ g: string | null }>("select signup_gap($1,$2) g", [x, ORG])).rows[0].g;

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, PARENT]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  await db.query("update orgs set require_membership = true, age_check_at_registration = true where id = $1", [ORG]);
  a = await reg("Sam"); b = await reg("Alex"); c = await reg("Jo");
  await db.query("update athletes set age_verified_at = now()");
  team = (await db.query<{ id: string }>("insert into teams (org_id, name, level) values ($1,'Sierra College','youth') returning id", [ORG])).rows[0].id;
  other = (await db.query<{ id: string }>("insert into teams (org_id, name, level) values ($1,'7v7 Squad','youth') returning id", [ORG])).rows[0].id;
});

describe("one coverage model: an athlete or a team", () => {
  it("covering an athlete waives the membership for that athlete only", async () => {
    await as(db, OWNER, () => db.query("select grant_coverage($1,$2,null,'Scholarship')", [ORG, a]));
    expect(await gap(a)).toBeNull();
    expect(await gap(b)).toMatch(/Choose and pay/);
  });
  it("covering a team covers everyone on it, including people added later, and stops when they leave", async () => {
    await as(db, OWNER, () => db.query("select grant_coverage($1,null,$2,'Field-use partner','Sierra College')", [ORG, team]));
    await as(db, OWNER, () => db.query("select set_team_member($1,$2,true)", [team, b]));
    expect(await gap(b)).toBeNull();
    await as(db, OWNER, () => db.query("select set_team_member($1,$2,true)", [team, c]));
    expect(await gap(c)).toBeNull();
    await as(db, OWNER, () => db.query("select set_team_member($1,$2,false)", [team, c]));
    expect(await gap(c)).toMatch(/Choose and pay/);
  });
  it("a team's coverage does not open other teams", async () => {
    await expect(as(db, OWNER, () => db.query("select set_team_member($1,$2,true)", [other, c]))).rejects.toThrow(/Choose and pay/);
  });
  it("the program sees who is covered and why", async () => {
    const rows = (await as(db, OWNER, () => db.query<{ name: string; via: string }>("select name, via from covered_athletes($1)", [ORG]))).rows;
    expect(rows.map((r) => `${r.name}:${r.via}`).sort()).toEqual(["Alex Rivera:team", "Sam Rivera:athlete"]);
  });
  it("a reason is required, exactly one target, and families cannot grant", async () => {
    await expect(as(db, OWNER, () => db.query("select grant_coverage($1,$2,null,'')", [ORG, c]))).rejects.toThrow(/reason/);
    await expect(as(db, OWNER, () => db.query("select grant_coverage($1,$2,$3,'x y')", [ORG, c, team]))).rejects.toThrow(/one athlete or one team/);
    await expect(as(db, PARENT, () => db.query("select grant_coverage($1,$2,null,'free please')", [ORG, c]))).rejects.toThrow(/can't manage/);
  });
  it("coverage can end, or expire on its own", async () => {
    const g = (await db.query<{ id: string }>("select id from coverage_grants where athlete_id=$1 and ended_at is null", [a])).rows[0].id;
    await db.query("update coverage_grants set ends_on = current_date - 1 where id = $1", [g]);
    expect(await gap(a)).toMatch(/Choose and pay/);
    const tg = (await db.query<{ id: string }>("select id from coverage_grants where team_id=$1 and ended_at is null", [team])).rows[0].id;
    await as(db, OWNER, () => db.query("select end_coverage($1)", [tg]));
    expect(await gap(b)).toMatch(/Choose and pay/);
  });
});

describe("season fee", () => {
  it("only a ProLyt admin can create one, and it is marked paid once", async () => {
    await expect(as(db, OWNER, () => db.query("select create_org_license($1,'2026 season',49000,0,null,null)", [ORG]))).rejects.toThrow(/admins only/);
    const id = (await db.query<{ id: string }>("insert into org_licenses (org_id, season, amount_cents) values ($1,'2026 season',50000) returning id", [ORG])).rows[0].id;
    expect((await db.query<{ ok: boolean }>("select complete_org_license($1,'cs_1') ok", [id])).rows[0].ok).toBe(true);
    expect((await db.query<{ ok: boolean }>("select complete_org_license($1,'cs_1') ok", [id])).rows[0].ok).toBe(false);
  });
  it("a discount lowers what is due, needs a reason, and a full discount is a comp", async () => {
    await db.query("insert into platform_admins (user_id) values ($1)", [OWNER]);
    await expect(as(db, OWNER, () => db.query("select create_org_license($1,'2027',49000,24500,'',null)", [ORG]))).rejects.toThrow(/reason/);
    await expect(as(db, OWNER, () => db.query("select create_org_license($1,'2027',49000,60000,'x y',null)", [ORG]))).rejects.toThrow(/more than/);
    const id = (await as(db, OWNER, () => db.query<{ id: string }>("select create_org_license($1,'2027',49000,24500,'Founding school',null) id", [ORG]))).rows[0].id;
    const r = (await db.query<{ amount_cents: number; list_price_cents: number; status: string }>("select amount_cents, list_price_cents, status from org_licenses where id=$1", [id])).rows[0];
    expect([r.list_price_cents, r.amount_cents, r.status]).toEqual([49000, 24500, "due"]);
    const comp = (await as(db, OWNER, () => db.query<{ id: string }>("select create_org_license($1,'2028',49000,49000,'Launch partner',null) id", [ORG]))).rows[0].id;
    expect((await db.query<{ status: string }>("select status from org_licenses where id=$1", [comp])).rows[0].status).toBe("paid");
  });
});

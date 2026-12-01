import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";
import { groupForAge, teamForGroup, isShirtSize } from "../src/lib/registrations";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000e1";
const PARENT = "10000000-0000-0000-0000-0000000000e2";
const STRANGER = "10000000-0000-0000-0000-0000000000e3";
let db: PGlite;
let preset: { shirt_included: boolean; age_cutoff_on: string | null };
let plan: string, youth: string, hs: string, kid8: string, kid15: string;
const bornIn = (y: number, md = "06-15") => `${y}-${md}`;
const reg = (first: string, birth: string, withPlan: boolean) => as(db, PARENT, () => db.query<{ id: string }>(
  "select register_athlete($1,$2,'Rivera',$3::date,2031,'WR',null,$4,'Pat Rivera',true,true,'Pat Rivera','555-0100') id", [ORG, first, birth, withPlan ? plan : null])).then((r) => r.rows[0].id);

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, PARENT, STRANGER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  preset = (await db.query<typeof preset>("select shirt_included, to_char(age_cutoff_on, 'YYYY-MM-DD') age_cutoff_on from orgs where id = $1", [ORG])).rows[0];
  plan = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week) values ($1,'Starter',20000,1) returning id", [ORG])).rows[0].id;
  youth = (await db.query<{ id: string }>("insert into teams (org_id, name) values ($1,'Youth (7–10)') returning id", [ORG])).rows[0].id;
  hs = (await db.query<{ id: string }>("insert into teams (org_id, name) values ($1,'High School') returning id", [ORG])).rows[0].id;
  kid8 = await reg("Eight", bornIn(2018, "12-31"), true);   // turns 9 on 2027-01-01? born 2018-12-31 -> 8 on Jan 1 2027
  kid15 = await reg("Fifteen", bornIn(2012, "01-01"), false); // turns 15 on 2027-01-01
});

describe("age groups", () => {
  it("sorts by age on the cutoff date", () => {
    expect([7, 10, 11, 13, 14, 17].map((a) => groupForAge(a).name)).toEqual(["Youth", "Youth", "Middle", "Middle", "High School", "High School"]);
  });
  it("finds the team by name and says so when it does not exist", () => {
    const teams = [{ id: "t1", name: "Youth (7–10)" }, { id: "t2", name: "High School" }];
    expect(teamForGroup(teams, groupForAge(9))?.id).toBe("t1");
    expect(teamForGroup(teams, groupForAge(12))).toBeNull();
  });
  it("knows the shirt sizes", () => { expect(isShirtSize("Youth M")).toBe(true); expect(isShirtSize("XXL")).toBe(false); });
});

describe("program_registrations", () => {
  it("lists everyone with age on the cutoff date, plan, status and parent", async () => {
    const rows = (await as(db, OWNER, () => db.query<any>("select * from program_registrations($1)", [ORG]))).rows;
    const by = (n: string) => rows.find((r: any) => r.name.startsWith(n));
    expect(by("Eight").age_at_cutoff).toBe(8);
    expect(by("Fifteen").age_at_cutoff).toBe(15);
    expect(by("Eight").plan_name).toBe("Starter");
    expect(by("Eight").plan_status).toBe("pending");
    expect(by("Fifteen").plan_name).toBeNull();
    expect(by("Eight").team_id).toBeNull();
  });
  it("only staff with roster permission can see it", async () => {
    expect((await as(db, STRANGER, () => db.query("select * from program_registrations($1)", [ORG]))).rows).toHaveLength(0);
    expect((await as(db, PARENT, () => db.query("select * from program_registrations($1)", [ORG]))).rows).toHaveLength(0);
  });
  it("says why someone cannot be placed yet", async () => {
    await db.query("update orgs set require_membership = true where id = $1", [ORG]);
    const gap = async (id: string) => (await as(db, OWNER, () => db.query<any>("select placement_gap g from program_registrations($1) where athlete_id = $2", [ORG, id]))).rows[0].g;
    expect(await gap(kid8)).toMatch(/membership/);          // plan picked but not paid
    await expect(as(db, OWNER, () => db.query("select set_team_member($1, $2, true)", [youth, kid8]))).rejects.toThrow(/membership/);
    await db.query("update memberships set status = 'active' where athlete_id = $1", [kid8]);
    expect(await gap(kid8)).toBeNull();
  });
  it("placing an athlete puts their team on the row", async () => {
    await as(db, OWNER, () => db.query("select set_team_member($1, $2, true)", [youth, kid8]));
    const r = (await as(db, OWNER, () => db.query<any>("select team_id, team from program_registrations($1) where athlete_id = $2", [ORG, kid8]))).rows[0];
    expect(r.team_id).toBe(youth);
    expect(r.team).toBe("Youth (7–10)");
  });
});

describe("shirt size", () => {
  it("a parent saves it for their child; a stranger cannot", async () => {
    await as(db, PARENT, () => db.query("select set_shirt_size($1, $2, 'Youth M')", [kid8, ORG]));
    expect((await as(db, OWNER, () => db.query<any>("select shirt_size from program_registrations($1) where athlete_id = $2", [ORG, kid8]))).rows[0].shirt_size).toBe("Youth M");
    await expect(as(db, STRANGER, () => db.query("select set_shirt_size($1, $2, 'Adult L')", [kid8, ORG]))).rejects.toThrow(/parent or guardian/);
  });
  it("is on for Game-Fit Loomis, with ages counted on January 1, 2027", () => {
    expect(preset).toEqual({ shirt_included: true, age_cutoff_on: "2027-01-01" });
  });
});

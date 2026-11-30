import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";
import { safeNext } from "../src/lib/domain/application";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000b1";
const COACH = "10000000-0000-0000-0000-0000000000b2";
const PARENT = "10000000-0000-0000-0000-0000000000b3";
const OTHER_PARENT = "10000000-0000-0000-0000-0000000000b4";
const OTHER_COACH = "10000000-0000-0000-0000-0000000000b5";
let db: PGlite;
let kid: string;

const yearsAgo = (n: number) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return d.toISOString().slice(0, 10); };
const ANSWERS = { experience: "3-4", level: "jv", team: "Del Oro", positions: ["WR", "DB"], goals: ["Get faster", "Play in college"], improve: ["Hands"], strengths: "Getting open", shirt_size: "YL" };

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, COACH, PARENT, OTHER_PARENT, OTHER_COACH]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner'), ($1,$3,'coach')", [ORG, OWNER, COACH]);
  kid = (await as(db, PARENT, () => db.query<{ id: string }>(
    "select register_athlete($1,'Sam','Rivera',$2,2030,'WR','Loomis Elementary',null,'Pat Rivera',true,false,'Pat Rivera','555-0100') id", [ORG, yearsAgo(13)]))).rows[0].id;
});

describe("player application", () => {
  it("is switched on for Game-Fit Loomis and the packet PDF is retired", async () => {
    const o = (await db.query<{ application_enabled: boolean; packet_url: string | null }>("select application_enabled, packet_url from orgs where id = $1", [ORG])).rows[0];
    expect(o.application_enabled).toBe(true);
    expect(o.packet_url).toBeNull();
  });
  it("a parent saves it in steps, then completes it", async () => {
    await as(db, PARENT, () => db.query("select save_application($1,$2,$3::jsonb,false)", [kid, ORG, JSON.stringify({ experience: "new", positions: ["QB"] })]));
    let r = (await as(db, PARENT, () => db.query<{ completed_at: string | null; positions: string[] }>("select completed_at, positions from athlete_applications where athlete_id=$1", [kid]))).rows[0];
    expect(r.completed_at).toBeNull();
    expect(r.positions).toEqual(["QB"]);
    await as(db, PARENT, () => db.query("select save_application($1,$2,$3::jsonb,true)", [kid, ORG, JSON.stringify(ANSWERS)]));
    r = (await as(db, PARENT, () => db.query<{ completed_at: string | null; positions: string[] }>("select completed_at, positions from athlete_applications where athlete_id=$1", [kid]))).rows[0];
    expect(r.completed_at).not.toBeNull();
    expect(r.positions).toEqual(["WR", "DB"]);
  });
  it("the program's coaches can read it; other families and other programs' staff cannot", async () => {
    for (const u of [PARENT, OWNER, COACH]) expect((await as(db, u, () => db.query("select 1 from athlete_applications where athlete_id=$1", [kid]))).rows.length).toBe(1);
    for (const u of [OTHER_PARENT, OTHER_COACH]) expect((await as(db, u, () => db.query("select 1 from athlete_applications where athlete_id=$1", [kid]))).rows.length).toBe(0);
  });
  it("only the family can write, nobody writes tables directly, and bad answers are refused", async () => {
    await expect(as(db, COACH, () => db.query("select save_application($1,$2,'{}'::jsonb,true)", [kid, ORG]))).rejects.toThrow(/athlete or their parent/);
    await expect(as(db, OTHER_PARENT, () => db.query("select save_application($1,$2,'{}'::jsonb,true)", [kid, ORG]))).rejects.toThrow(/athlete or their parent/);
    await expect(as(db, PARENT, () => db.query("update athlete_applications set team = 'x' where athlete_id=$1", [kid]))).rejects.toThrow();
    await expect(as(db, PARENT, () => db.query("select save_application($1,$2,$3::jsonb,false)", [kid, ORG, JSON.stringify({ shirt_size: "XXXL" })]))).rejects.toThrow(/shirt size/);
  });
  it("caps lists and trims long answers instead of failing", async () => {
    await as(db, PARENT, () => db.query("select save_application($1,$2,$3::jsonb,true)", [kid, ORG,
      JSON.stringify({ goals: ["a", "b", "c", "d", "e", "f", "g"], strengths: "x".repeat(500) })]));
    const r = (await db.query<{ n: number; s: number }>("select cardinality(goals) n, length(strengths) s from athlete_applications where athlete_id=$1", [kid])).rows[0];
    expect(r.n).toBe(5);
    expect(r.s).toBe(200);
  });
  it("only sends families to safe places after the application", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    expect(safeNext(`/api/stripe/checkout?athlete_id=${id}`, id)).toBe(`/api/stripe/checkout?athlete_id=${id}`);
    expect(safeNext("https://evil.example", id)).toBe("/family?welcome=1");
    expect(safeNext("//evil.example", id)).toBe("/family?welcome=1");
    expect(safeNext(null, id)).toBe("/family?welcome=1");
  });
});

import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";
import { daysLabel } from "../src/lib/domain/locations";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-000000000091";
const COACH = "10000000-0000-0000-0000-000000000092";
const PARENT = "10000000-0000-0000-0000-000000000093";
const STRANGER = "10000000-0000-0000-0000-000000000094";
let db: PGlite;

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, COACH, PARENT, STRANGER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner'), ($1,$3,'coach'), ($1,$4,'guardian')", [ORG, OWNER, COACH, PARENT]);
});

describe("program locations", () => {
  it("Game-Fit Loomis trains at Sierra College (Tuesday, Thursday) and Bayside Church (Wednesday, Lem's class)", async () => {
    const r = (await db.query<{ name: string; kind: string; weekdays: number[] }>("select name, kind, weekdays::int[] weekdays from program_locations where org_id=$1 and active order by sort", [ORG])).rows;
    expect(r).toEqual([
      { name: "Sierra College football field", kind: "field", weekdays: [2, 4] },
      { name: "Bayside Church, Granite Bay", kind: "field", weekdays: [3] },
    ]);
  });
  it("the program's staff and families can read them; outsiders can't", async () => {
    for (const u of [OWNER, COACH, PARENT]) expect((await as(db, u, () => db.query("select 1 from program_locations where org_id=$1 and active", [ORG]))).rows.length).toBe(2);
    expect((await as(db, STRANGER, () => db.query("select 1 from program_locations where org_id=$1", [ORG]))).rows.length).toBe(0);
  });
  it("only the owner changes them", async () => {
    await expect(as(db, COACH, () => db.query("select save_program_location($1,null,'Gym','gym',null,'{1}',null)", [ORG]))).rejects.toThrow(/Only the program owner/);
    await expect(as(db, PARENT, () => db.query("select remove_program_location($1, gen_random_uuid())", [ORG]))).rejects.toThrow(/Only the program owner/);
    const id = (await as(db, OWNER, () => db.query<{ id: string }>("select save_program_location($1,null,' Sierra College field 2 ','field','5000 Rocklin Rd','{6,2,2,9}','Park by the track') id", [ORG]))).rows[0].id;
    const row = (await db.query<{ name: string; weekdays: number[] }>("select name, weekdays::int[] weekdays from program_locations where id=$1", [id])).rows[0];
    expect(row).toEqual({ name: "Sierra College field 2", weekdays: [2, 6] }); // trimmed, de-duplicated, out-of-range dropped
    await as(db, OWNER, () => db.query("select save_program_location($1,$2,'Sierra College field 2','field',null,'{0,2}',null)", [ORG, id]));
    expect((await db.query<{ weekdays: number[] }>("select weekdays::int[] weekdays from program_locations where id=$1", [id])).rows[0].weekdays).toEqual([0, 2]);
    await as(db, OWNER, () => db.query("select remove_program_location($1,$2)", [ORG, id]));
    expect((await db.query("select 1 from program_locations where org_id=$1 and active", [ORG])).rows).toHaveLength(2);
  });
  it("can't edit another program's location, and rejects a missing name", async () => {
    const other = (await db.query<{ id: string }>("insert into orgs (name, slug) values ('Other','other-prog') returning id")).rows[0].id;
    const foreign = (await db.query<{ id: string }>("insert into program_locations (org_id, name) values ($1,'Their field') returning id", [other])).rows[0].id;
    await expect(as(db, OWNER, () => db.query("select save_program_location($1,$2,'Hijack','field',null,'{}',null)", [ORG, foreign]))).rejects.toThrow(/isn't in your program/);
    await expect(as(db, OWNER, () => db.query("select save_program_location($1,null,' ','field',null,'{}',null)", [ORG]))).rejects.toThrow(/name/);
  });
});

describe("day labels", () => {
  it("reads naturally", () => {
    expect(daysLabel([0])).toBe("Sundays");
    expect(daysLabel([5, 3])).toBe("Wed & Fri");
    expect(daysLabel([1, 3, 5])).toBe("Mon, Wed & Fri");
    expect(daysLabel([])).toBe("");
  });
});

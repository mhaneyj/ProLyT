import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000c1";
const PARENT = "10000000-0000-0000-0000-0000000000c2";
const OTHER = "10000000-0000-0000-0000-0000000000c3";
const ADMIN = "10000000-0000-0000-0000-0000000000c4";
let db: PGlite, kid: string;

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, PARENT, OTHER, ADMIN]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  await db.query("insert into platform_admins (user_id) values ($1)", [ADMIN]);
  kid = (await as(db, PARENT, () => db.query<{ id: string }>(
    "select register_athlete($1,'Kid','Rivera','2014-05-05',2031,'WR',null,null,'Pat Rivera',true,true,'Pat Rivera','555-0100') id", [ORG]))).rows[0].id;
});

describe("seeing a kid's parents", () => {
  it("program staff see the parent and contact", async () => {
    const r = (await as(db, OWNER, () => db.query<any>("select * from athlete_parents($1)", [kid]))).rows;
    expect(r).toHaveLength(1); expect(r[0].user_id).toBe(PARENT); expect(r[0].email).toBeTruthy();
  });
  it("an unrelated user sees nobody", async () => {
    expect((await as(db, OTHER, () => db.query("select * from athlete_parents($1)", [kid]))).rows).toHaveLength(0);
  });
  it("a ProLyt admin sees the parent's kids; others do not", async () => {
    const r = (await as(db, ADMIN, () => db.query<any>("select * from admin_person_kids($1)", [PARENT]))).rows;
    expect(r).toHaveLength(1); expect(r[0].name).toBe("Kid Rivera");
    expect((await as(db, OWNER, () => db.query("select * from admin_person_kids($1)", [PARENT]))).rows).toHaveLength(0);
  });
});

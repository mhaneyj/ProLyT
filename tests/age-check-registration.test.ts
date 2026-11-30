import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000c1";
const COACH = "10000000-0000-0000-0000-0000000000c2";
const PARENT = "10000000-0000-0000-0000-0000000000c3";
const OTHER = "10000000-0000-0000-0000-0000000000c4";
let db: PGlite;
let kid: string, vid: string;
const born = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 12); return d.toISOString().slice(0, 10); };

beforeAll(async () => {
  db = await makeDb();
  await db.query("update orgs set age_check_at_registration = true where id = $1", [ORG]);
  for (const u of [OWNER, COACH, PARENT, OTHER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner'), ($1,$3,'coach')", [ORG, OWNER, COACH]);
  kid = (await as(db, PARENT, () => db.query<{ id: string }>(
    "select register_athlete($1,'Sam','Rivera',$2,2031,'WR',null,null,'Pat Rivera',true,true,'Pat Rivera','555-0100') id", [ORG, born()]))).rows[0].id;
  vid = (await as(db, PARENT, () => db.query<{ id: string }>(
    "select submit_age_document($1,'age','birth_certificate',decode('ffd8ffe000104a46494600','hex'),'image/jpeg',null) id", [kid]))).rows[0].id;
});

describe("age check at registration", () => {
  it("is switched on for Game-Fit Loomis", async () => {
    expect((await db.query<{ v: boolean }>("select age_check_at_registration v from orgs where id=$1", [ORG])).rows[0].v).toBe(true);
  });
  it("the program's owner and coaches see the queue; another family does not", async () => {
    for (const u of [OWNER, COACH]) expect((await as(db, u, () => db.query("select * from program_age_queue($1)", [ORG]))).rows.length).toBe(1);
    expect((await as(db, OTHER, () => db.query("select * from program_age_queue($1)", [ORG]))).rows.length).toBe(0);
  });
  it("only program staff can open the document, and each view is logged", async () => {
    await expect(as(db, OTHER, () => db.query("select * from view_age_document($1)", [vid]))).rejects.toThrow(/Only the event host or ProLyt/);
    await expect(as(db, PARENT, () => db.query("select * from view_age_document($1)", [vid]))).rejects.toThrow();
    expect((await as(db, COACH, () => db.query("select * from view_age_document($1)", [vid]))).rows.length).toBe(1);
    expect((await db.query("select 1 from audit_log where action='view_age_document' and target=$1", [vid])).rows.length).toBe(1);
  });
  it("approving verifies the age and deletes the document; an outsider cannot decide", async () => {
    await expect(as(db, OTHER, () => db.query("select decide_age_document($1,true,$2::date,null,null)", [vid, born()]))).rejects.toThrow();
    await as(db, OWNER, () => db.query("select decide_age_document($1,true,$2::date,null,null)", [vid, born()]));
    const v = (await db.query<{ status: string; has_doc: boolean }>("select status, doc_data is not null has_doc from age_verifications where id=$1", [vid])).rows[0];
    expect(v).toEqual({ status: "approved", has_doc: false });
    expect((await db.query<{ ok: boolean }>("select age_verified_at is not null ok from athletes where id=$1", [kid])).rows[0].ok).toBe(true);
    expect((await as(db, OWNER, () => db.query("select * from program_age_queue($1)", [ORG]))).rows.length).toBe(0);
  });
});

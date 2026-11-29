import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-000000000071";
const COACH = "10000000-0000-0000-0000-000000000072"; // roster staff, no medical access by default is not assumed: checked below
const PARENT = "10000000-0000-0000-0000-000000000073";
const OTHER = "10000000-0000-0000-0000-000000000074";
let db: PGlite, kid: string;

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, COACH, PARENT, OTHER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner'), ($1,$3,'coach'), ($1,$4,'guardian')", [ORG, OWNER, COACH, PARENT]);
  kid = (await db.query<{ id: string }>("insert into athletes (first_name,last_name,birth_date) values ('Kid','Fee','2012-01-15') returning id")).rows[0].id;
  await db.query("insert into guardians (athlete_id, user_id, is_primary) values ($1,$2,true)", [kid, PARENT]);
  await db.query("insert into program_athletes (org_id, athlete_id) values ($1,$2)", [ORG, kid]);
});

describe("late payment fee", () => {
  it("only the owner sets it, within $0 to $500", async () => {
    await expect(as(db, COACH, () => db.query("select set_late_fee($1, 2500)", [ORG]))).rejects.toThrow(/Only the program owner/);
    await expect(as(db, PARENT, () => db.query("select set_late_fee($1, 2500)", [ORG]))).rejects.toThrow(/Only the program owner/);
    await expect(as(db, OWNER, () => db.query("select set_late_fee($1, 60000)", [ORG]))).rejects.toThrow(/\$500/);
    await as(db, OWNER, () => db.query("select set_late_fee($1, 2500)", [ORG]));
    expect((await db.query<{ c: number }>("select late_fee_cents c from orgs where id=$1", [ORG])).rows[0].c).toBe(2500);
    expect((await db.query("select 1 from audit_log where action='set_late_fee'")).rows.length).toBeGreaterThan(0);
  });
  it("a parent's acceptance is recorded once per fee amount, and strangers can't accept", async () => {
    await expect(as(db, OTHER, () => db.query("select accept_late_fee($1,$2,'Some One')", [kid, ORG]))).rejects.toThrow(/family/);
    await expect(as(db, PARENT, () => db.query("select accept_late_fee($1,$2,' ')", [kid, ORG]))).rejects.toThrow(/full name/);
    await as(db, PARENT, () => db.query("select accept_late_fee($1,$2,'Pat Parent')", [kid, ORG]));
    await as(db, PARENT, () => db.query("select accept_late_fee($1,$2,'Pat Parent')", [kid, ORG]));
    const rows = (await db.query<{ version: string; signer_name: string }>("select version, signer_name from consents where kind='late_fee' and athlete_id=$1", [kid])).rows;
    expect(rows).toEqual([{ version: "fee-2500", signer_name: "Pat Parent" }]);
    // a different amount is a new agreement
    await as(db, OWNER, () => db.query("select set_late_fee($1, 3000)", [ORG]));
    await as(db, PARENT, () => db.query("select accept_late_fee($1,$2,'Pat Parent')", [kid, ORG]));
    expect((await db.query("select 1 from consents where kind='late_fee' and athlete_id=$1", [kid])).rows).toHaveLength(2);
  });
  it("turning the fee off records nothing", async () => {
    await as(db, OWNER, () => db.query("select set_late_fee($1, 0)", [ORG]));
    expect((await db.query<{ c: number | null }>("select late_fee_cents c from orgs where id=$1", [ORG])).rows[0].c).toBeNull();
    const before = (await db.query("select 1 from consents where kind='late_fee'")).rows.length;
    await as(db, PARENT, () => db.query("select accept_late_fee($1,$2,'Pat Parent')", [kid, ORG]));
    expect((await db.query("select 1 from consents where kind='late_fee'")).rows.length).toBe(before);
  });
});

describe("parent phone and address", () => {
  it("a parent saves them, creating the record if none exists", async () => {
    expect((await db.query("select 1 from medical_notes where athlete_id=$1", [kid])).rows).toHaveLength(0);
    await as(db, PARENT, () => db.query("select set_guardian_contact($1,'(530) 555-0142','12 Main St','Loomis','CA','95650')", [kid]));
    const m = (await db.query<{ guardian_phone: string; guardian_city: string; guardian_zip: string }>("select guardian_phone, guardian_city, guardian_zip from medical_notes where athlete_id=$1", [kid])).rows[0];
    expect(m).toEqual({ guardian_phone: "(530) 555-0142", guardian_city: "Loomis", guardian_zip: "95650" });
  });
  it("updates keep the emergency contact and reject bad input", async () => {
    await db.query("update medical_notes set emergency_name='Grandma', emergency_phone='5305550000' where athlete_id=$1", [kid]);
    await as(db, PARENT, () => db.query("select set_guardian_contact($1,'5305550199',null,null,null,null)", [kid]));
    const m = (await db.query<{ emergency_name: string; guardian_phone: string; guardian_street: string | null }>("select emergency_name, guardian_phone, guardian_street from medical_notes where athlete_id=$1", [kid])).rows[0];
    expect(m).toEqual({ emergency_name: "Grandma", guardian_phone: "5305550199", guardian_street: null });
    await expect(as(db, PARENT, () => db.query("select set_guardian_contact($1,'12',null,null,null,null)", [kid]))).rejects.toThrow(/phone/);
  });
  it("only a parent can change it, and strangers can't read it", async () => {
    await expect(as(db, COACH, () => db.query("select set_guardian_contact($1,'5305550111',null,null,null,null)", [kid]))).rejects.toThrow(/Only a parent/);
    await expect(as(db, OTHER, () => db.query("select set_guardian_contact($1,'5305550111',null,null,null,null)", [kid]))).rejects.toThrow(/Only a parent/);
    expect((await as(db, OTHER, () => db.query("select 1 from medical_notes where athlete_id=$1", [kid]))).rows).toHaveLength(0);
    expect((await as(db, PARENT, () => db.query("select 1 from medical_notes where athlete_id=$1", [kid]))).rows).toHaveLength(1);
  });
});

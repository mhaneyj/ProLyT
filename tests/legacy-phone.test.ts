import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

let db: PGlite;
const PARENT = "10000000-0000-0000-0000-0000000000c1";
const ORG = "00000000-0000-0000-0000-0000000000a1";
const mk = async (first: string) => {
  const id = (await db.query<{ id: string }>("insert into athletes (first_name,last_name,birth_date) values ($1,'Old','2010-05-05') returning id", [first])).rows[0].id;
  await db.query("insert into guardians (athlete_id, user_id, is_primary) values ($1,$2,true)", [id, PARENT]);
  return id;
};
const phone = async (id: string, p: string) => as(db, PARENT, () => db.query("select set_guardian_contact($1,$2,null,null,null,null)", [id, p]));

beforeAll(async () => { db = await makeDb(); await addUser(db, PARENT); });

describe("legacy athletes: parent phone", () => {
  it("an athlete with no contact record yet", async () => {
    const id = await mk("NoRecord"); await phone(id, "(916) 555-0142");
    expect((await db.query<{ g: string }>("select guardian_phone g from medical_notes where athlete_id=$1", [id])).rows[0].g).toBe("(916) 555-0142");
  });
  it("an athlete whose old record has blanks", async () => {
    const id = await mk("OldBlank");
    await db.query("insert into medical_notes (athlete_id, emergency_name, emergency_phone) values ($1,'Gran','')", [id]);
    await phone(id, "916-555-0142");
    expect((await db.query<{ g: string }>("select guardian_phone g from medical_notes where athlete_id=$1", [id])).rows[0].g).toBe("916-555-0142");
  });
  it("a parent with no profile row at all (an older account) still saves, with \"Parent\" as the placeholder name", async () => {
    await db.query("delete from profiles where id=$1", [PARENT]);
    const id = await mk("NoProfile"); await phone(id, "(916) 555-0142");
    expect((await db.query<{ n: string }>("select emergency_name n from medical_notes where athlete_id=$1", [id])).rows[0].n).toBe("Parent");
  });
});

describe("parent phone rules", () => {
  let id: string;
  beforeAll(async () => {
    await db.query("insert into profiles (id, full_name, email) values ($1,'Pat','p@x.test') on conflict do nothing", [PARENT]);
    id = await mk("Rules");
    // an older entry that wouldn't pass today's rule
    await db.query("insert into medical_notes (athlete_id, emergency_name, emergency_phone, guardian_phone) values ($1,'Gran','916-555-0142','555-01')", [id]);
  });
  const save = (p: string | null, street: string | null = null) => as(db, PARENT, () => db.query("select set_guardian_contact($1,$2,$3,null,null,null)", [id, p, street]));
  it("saving an address with the old, unchanged phone works", async () => {
    await save("555-01", "1 Main St");
    expect((await db.query<{ s: string }>("select guardian_street s from medical_notes where athlete_id=$1", [id])).rows[0].s).toBe("1 Main St");
  });
  it("a new phone that is too short is refused, and the message says what to type", async () => {
    await expect(save("555-01x")).rejects.toThrow(/area code/);
    await expect(save("12345")).rejects.toThrow(/area code/);
  });
  it("extensions don't count toward the length", async () => {
    await save("(916) 555-0142 ext 1234567");
    await save("916-555-0142 x12");
    expect((await db.query<{ g: string }>("select guardian_phone g from medical_notes where athlete_id=$1", [id])).rows[0].g).toBe("916-555-0142 x12");
  });
  it("too many digits is still refused", async () => {
    await expect(save("1234567890123456")).rejects.toThrow(/area code/);
  });
});

import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const COACH = "10000000-0000-0000-0000-000000000081";
const PARENT = "10000000-0000-0000-0000-000000000082";
const OTHER = "10000000-0000-0000-0000-000000000083";
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
let db: PGlite, kid: string, noRelease: string;

const add = (who: string, athlete: string) => as(db, who, () => db.query<{ id: string }>("select add_coach_action_shot($1, $2, 'image/jpeg') id", [athlete, JPG]));

beforeAll(async () => {
  db = await makeDb();
  for (const u of [COACH, PARENT, OTHER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role, coach_verified, pay_type) values ($1,$2,'coach',true,'contractor')", [ORG, COACH]);
  const mk = async (n: string) => {
    const id = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date) values ($1,'Shot','2013-01-01') returning id", [n])).rows[0].id;
    await db.query("insert into program_athletes (org_id, athlete_id, status) values ($1,$2,'active')", [ORG, id]);
    await db.query("insert into guardians (athlete_id, user_id) values ($1,$2)", [id, PARENT]);
    return id;
  };
  kid = await mk("Rel"); noRelease = await mk("NoRel");
  await db.query("insert into consents (athlete_id, org_id, guardian_user_id, kind, version, signer_name) values ($1,$2,$3,'media_release','2027-1','Parent')", [kid, ORG, PARENT]);
});

describe("coach action shots", () => {
  it("a coach can add one when the family signed the photo release; it waits for the parent", async () => {
    const id = (await add(COACH, kid)).rows[0].id;
    const r = await db.query<{ status: string; source: string }>("select status, source from athlete_ai_photos where id = $1", [id]);
    expect(r.rows[0]).toEqual({ status: "ready", source: "coach" });
    expect((await db.query("select 1 from athlete_ai_photos where athlete_id = $1 and status = 'approved'", [kid])).rows).toHaveLength(0);
  });
  it("no photo release, no photo", async () => {
    await expect(add(COACH, noRelease)).rejects.toThrow(/photo release/);
  });
  it("parents and outsiders can't add coach shots", async () => {
    await expect(add(PARENT, kid)).rejects.toThrow(/film access/);
    await expect(add(OTHER, kid)).rejects.toThrow(/film access/);
  });
  it("only the parent puts it on the card", async () => {
    const id = (await add(COACH, kid)).rows[0].id;
    await expect(as(db, COACH, () => db.query("select decide_ai_photo($1, true)", [id]))).rejects.toThrow(/parent/);
    await as(db, PARENT, () => db.query("select decide_ai_photo($1, true)", [id]));
    expect((await db.query<{ status: string }>("select status from athlete_ai_photos where id = $1", [id])).rows[0].status).toBe("approved");
  });
  it("coach photos don't use up the parent's 3 AI shots a month", async () => {
    for (let i = 0; i < 3; i++) await add(COACH, kid);
    await db.query("update athletes set ai_consent_at = now(), photo_path = 'x.jpg' where id = $1", [kid]);
    const r = await as(db, PARENT, () => db.query<{ id: string }>("select start_ai_photo($1) id", [kid]));
    expect(r.rows[0].id).toBeTruthy();
  });
});

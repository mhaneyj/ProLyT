import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const COACH = "10000000-0000-0000-0000-000000000071";
const PARENT = "10000000-0000-0000-0000-000000000072";
let db: PGlite;
const row = async () => (await db.query<{ coach_positions: string[]; welcomed_at: string | null }>(
  "select coach_positions, welcomed_at from org_members where user_id = $1 and org_id = $2", [COACH, ORG])).rows[0];

beforeAll(async () => {
  db = await makeDb();
  for (const u of [COACH, PARENT]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'coach')", [ORG, COACH]);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'guardian')", [ORG, PARENT]);
});

describe("coach welcome", () => {
  it("a new coach starts not welcomed with no positions", async () => {
    const r = await row();
    expect(r.coach_positions).toEqual([]);
    expect(r.welcomed_at).toBeNull();
  });
  it("saves positions without finishing, then finishes", async () => {
    await as(db, COACH, () => db.query("select save_coach_welcome($1, $2::text[], false)", [ORG, ["trenches", "7v7_12u"]]));
    expect((await row()).coach_positions).toEqual(["trenches", "7v7_12u"]);
    expect((await row()).welcomed_at).toBeNull();
    await as(db, COACH, () => db.query("select save_coach_welcome($1, null, true)", [ORG]));
    const r = await row();
    expect(r.coach_positions).toEqual(["trenches", "7v7_12u"]); // null keeps positions
    expect(r.welcomed_at).not.toBeNull();
  });
  it("rejects bad position values and non-coaches", async () => {
    await expect(as(db, COACH, () => db.query("select save_coach_welcome($1, $2::text[], false)", [ORG, ["Drop Table"]]))).rejects.toThrow(/position/);
    await expect(as(db, PARENT, () => db.query("select save_coach_welcome($1, $2::text[], true)", [ORG, ["qb"]]))).rejects.toThrow(/Coaches only/);
  });
  it("coaches cannot write the columns directly", async () => {
    await as(db, COACH, () => db.query("update org_members set welcomed_at = null, coach_positions = '{x}' where user_id = $1", [COACH])).catch(() => null);
    const r = await row();
    expect(r.welcomed_at).not.toBeNull();
    expect(r.coach_positions).toEqual(["trenches", "7v7_12u"]);
  });
});

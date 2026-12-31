import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-000000000061";
const JOSH = "10000000-0000-0000-0000-000000000062";
const MARCO = "10000000-0000-0000-0000-000000000063";
const LEM = "10000000-0000-0000-0000-000000000064";
const PARENT = "10000000-0000-0000-0000-000000000065";
let db: PGlite, tue: string, thu: string, soon: string, kid: string;

const mkSession = async (title: string, inHours: number) => (await db.query<{ id: string }>(
  `insert into sessions (org_id, kind, program, title, starts_at, ends_at)
   values ($1,'group','training',$2, now() + make_interval(hours => $3), now() + make_interval(hours => $3 + 1)) returning id`,
  [ORG, title, inHours])).rows[0].id;
const slot = async (session: string, position: string) => (await db.query<{ id: string }>(
  "select id from session_coach_slots where session_id = $1 and pos = $2", [session, position])).rows[0].id;
const claim = (who: string, ids: string[]) => as(db, who, () => db.query<{ n: number }>("select claim_coach_slots($1::uuid[]) n", [ids])).then((r) => r.rows[0].n);

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, JOSH, MARCO, LEM, PARENT]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  for (const c of [JOSH, MARCO, LEM]) await db.query("insert into org_members (org_id, user_id, role, coach_verified, pay_type) values ($1,$2,'coach',true,'contractor')", [ORG, c]);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'guardian')", [ORG, PARENT]);
  tue = await mkSession("Tuesday training", 72);
  thu = await mkSession("Thursday training", 120);
  soon = await mkSession("Tonight", 3);
  await mkSession("Lem's class", 96); // no slots: needs no coaches
  kid = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date) values ('Kid','Slots','2014-01-01') returning id")).rows[0].id;
  await db.query("insert into program_athletes (org_id, athlete_id, status) values ($1,$2,'active') on conflict do nothing", [ORG, kid]);
});

describe("coach slots", () => {
  it("only the owner sets slots, for several sessions at once", async () => {
    await expect(as(db, JOSH, () => db.query("select set_coach_slots($1::uuid[], 'qb', 2)", [[tue]]))).rejects.toThrow(/owner/);
    await expect(as(db, PARENT, () => db.query("select set_coach_slots($1::uuid[], 'qb', 2)", [[tue]]))).rejects.toThrow(/owner/);
    const n = await as(db, OWNER, () => db.query<{ n: number }>("select set_coach_slots($1::uuid[], 'qb', 2) n", [[tue, thu, soon]]));
    expect(n.rows[0].n).toBe(3);
    await as(db, OWNER, () => db.query("select set_coach_slots($1::uuid[], 'trenches', 1)", [[tue, thu]]));
    await expect(as(db, OWNER, () => db.query("select set_coach_slots($1::uuid[], 'QB!', 2)", [[tue]]))).rejects.toThrow(/position/);
  });

  it("more than one coach can claim the same slot, up to what it needs", async () => {
    const qb = await slot(tue, "qb");
    expect(await claim(JOSH, [qb])).toBe(1);
    expect(await claim(MARCO, [qb])).toBe(1);
    await expect(claim(LEM, [qb])).rejects.toThrow(/filled up/);
    const board = await as(db, OWNER, () => db.query<{ filled: number; needed: number }>("select filled, needed from coach_slot_board($1) where slot_id = $2", [ORG, qb]));
    expect(board.rows[0]).toEqual({ filled: 2, needed: 2 });
  });

  it("a coach holds one position per session, and a bulk claim skips what it can't take", async () => {
    await expect(claim(JOSH, [await slot(tue, "trenches")])).rejects.toThrow(/already have a spot/);
    const all = [await slot(tue, "trenches"), await slot(thu, "trenches"), await slot(thu, "qb")];
    expect(await claim(LEM, all)).toBe(2); // Tue trenches + Thu trenches; Thu qb skipped (same session)
  });

  it("parents can't claim or see slots", async () => {
    await expect(claim(PARENT, [await slot(thu, "qb")])).rejects.toThrow(/Coaches only/);
    const seen = await as(db, PARENT, () => db.query("select * from coach_slot_board($1)", [ORG]));
    expect(seen.rows).toHaveLength(0);
    const thuQb = await slot(thu, "qb");
    await expect(as(db, PARENT, () => db.query("insert into session_coach_claims (slot_id, session_id, coach_id) values ($1,$2,$3)", [thuQb, thu, PARENT]))).rejects.toThrow();
  });

  it("dropping: coaches can until 24 hours out, the owner any time", async () => {
    const tonight = await slot(soon, "qb");
    expect(await claim(JOSH, [tonight])).toBe(1);
    await expect(as(db, JOSH, () => db.query("select drop_coach_slot($1)", [tonight]))).rejects.toThrow(/24 hours/);
    await expect(as(db, MARCO, () => db.query("select drop_coach_slot($1, $2)", [tonight, JOSH]))).rejects.toThrow(/owner/);
    await as(db, OWNER, () => db.query("select drop_coach_slot($1, $2)", [tonight, JOSH]));
    const tueQb = await slot(tue, "qb");
    await as(db, MARCO, () => db.query("select drop_coach_slot($1)", [tueQb]));
    expect((await db.query("select 1 from session_coach_claims where coach_id = $1 and session_id = $2", [MARCO, tue])).rows).toHaveLength(0);
  });

  it("the owner can't shrink a slot below the coaches already on it", async () => {
    await expect(as(db, OWNER, () => db.query("select set_coach_slots($1::uuid[], 'trenches', 0)", [[tue]]))).rejects.toThrow(/Remove them first/);
  });

  it("every slot coach on a group session is paid once when kids are checked in", async () => {
    const s = (await db.query<{ id: string }>(
      "insert into sessions (org_id, kind, program, title, starts_at, ends_at) values ($1,'group','training','Now',now() + interval '30 hours',now() + interval '31 hours') returning id", [ORG])).rows[0].id;
    await as(db, OWNER, () => db.query("select set_coach_slots($1::uuid[], 'skill', 2)", [[s]]));
    const sk = await slot(s, "skill");
    await claim(JOSH, [sk]); await claim(MARCO, [sk]);
    await db.query("update sessions set starts_at = now(), ends_at = now() + interval '1 hour' where id = $1", [s]);
    await db.query("insert into session_athletes (session_id, athlete_id) values ($1,$2)", [s, kid]);
    await as(db, JOSH, () => db.query("select check_in($1,$2,'present')", [s, kid]));
    await as(db, MARCO, () => db.query("select check_in($1,$2,'present')", [s, kid]));
    const paid = await db.query<{ coach_id: string }>("select coach_id from coach_earnings where session_id = $1 order by coach_id", [s]);
    expect(paid.rows.map((r) => r.coach_id)).toEqual([JOSH, MARCO].sort());
  });

  it("Game-Fit Loomis pays $50 a session, and a 7v7 coach gets $50 more", async () => {
    const o = (await db.query<{ rate: number; bonus: number }>("select group_session_rate_cents rate, slot_bonus_7v7_cents bonus from orgs where id = $1", [ORG])).rows[0];
    expect(o).toEqual({ rate: 5000, bonus: 5000 });
    const s = (await db.query<{ id: string }>(
      "insert into sessions (org_id, kind, program, title, starts_at, ends_at) values ($1,'group','training','7v7 night',now() + interval '30 hours',now() + interval '31 hours') returning id", [ORG])).rows[0].id;
    await as(db, OWNER, () => db.query("select set_coach_slots($1::uuid[], '7v7_12u', 1)", [[s]]));
    await as(db, OWNER, () => db.query("select set_coach_slots($1::uuid[], 'speed', 1)", [[s]]));
    await claim(LEM, [await slot(s, "7v7_12u")]); await claim(JOSH, [await slot(s, "speed")]);
    await db.query("update sessions set starts_at = now(), ends_at = now() + interval '1 hour' where id = $1", [s]);
    await db.query("insert into session_athletes (session_id, athlete_id) values ($1,$2)", [s, kid]);
    await as(db, JOSH, () => db.query("select check_in($1,$2,'present')", [s, kid]));
    const paid = await db.query<{ coach_id: string; amount_cents: number }>("select coach_id, amount_cents from coach_earnings where session_id = $1", [s]);
    expect(Object.fromEntries(paid.rows.map((r) => [r.coach_id, r.amount_cents]))).toEqual({ [LEM]: 10000, [JOSH]: 5000 });
  });
  it("a pool coach's shift counts toward their monthly share", async () => {
    await db.query("update org_members set pay_mode = 'pool' where org_id = $1 and user_id = $2 and role = 'coach'", [ORG, MARCO]);
    const s = (await db.query<{ id: string }>(
      "insert into sessions (org_id, kind, program, title, starts_at, ends_at) values ($1,'group','training','Pool night',now() + interval '30 hours',now() + interval '31 hours') returning id", [ORG])).rows[0].id;
    await as(db, OWNER, () => db.query("select set_coach_slots($1::uuid[], 'defense', 1)", [[s]]));
    await claim(MARCO, [await slot(s, "defense")]);
    await db.query("update sessions set starts_at = now() - interval '1 hour', ends_at = now() where id = $1", [s]);
    await db.query("insert into session_athletes (session_id, athlete_id) values ($1,$2)", [s, kid]);
    await db.query("insert into attendance (session_id, athlete_id, status) values ($1,$2,'present')", [s, kid]);
    const w = await db.query<{ w: string }>("select w from pool_weights($1, now() - interval '1 day', now() + interval '1 day') where coach = $2", [ORG, MARCO]);
    expect(Number(w.rows[0].w)).toBeGreaterThanOrEqual(1);
  });
});

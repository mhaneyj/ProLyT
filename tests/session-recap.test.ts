import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const COACH = "10000000-0000-0000-0000-000000000071";
const PARENT = "10000000-0000-0000-0000-000000000072";
let db: PGlite, s1: string, s2: string, kids: string[];

// Same statement the recap action runs.
const RECAP = `insert into coach_notes (athlete_id, org_id, coach_id, session_id, body, focus)
    select at.athlete_id, s.org_id, $2, s.id, $3, $4 from attendance at join sessions s on s.id = at.session_id
    where at.session_id = $1 and at.status = 'present' and is_staff(s.org_id)
    returning athlete_id`;

beforeAll(async () => {
  db = await makeDb();
  for (const u of [COACH, PARENT]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role, coach_verified, pay_type) values ($1,$2,'coach',true,'contractor')", [ORG, COACH]);
  const mk = async (h: number) => (await db.query<{ id: string }>(
    "insert into sessions (org_id, kind, program, title, starts_at, ends_at) values ($1,'group','training','Practice',now() + make_interval(hours => $2),now() + make_interval(hours => $2 + 1)) returning id", [ORG, h])).rows[0].id;
  s1 = await mk(-48); s2 = await mk(0);
  kids = [];
  for (const n of ["Ann", "Ben", "Cal"]) {
    const id = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date) values ($1,'Recap','2014-01-01') returning id", [n])).rows[0].id;
    await db.query("insert into program_athletes (org_id, athlete_id, status) values ($1,$2,'active')", [ORG, id]);
    for (const s of [s1, s2]) await db.query("insert into session_athletes (session_id, athlete_id) values ($1,$2)", [s, id]);
    kids.push(id);
  }
  await db.query("insert into attendance (session_id, athlete_id, status) values ($1,$2,'present')", [s1, kids[0]]);
  await db.query("insert into attendance (session_id, athlete_id, status) values ($1,$2,'present'), ($1,$3,'present'), ($1,$4,'absent')", [s2, kids[0], kids[1], kids[2]]);
});

describe("after-action recap", () => {
  it("goes to every athlete checked in, and only them", async () => {
    const r = await as(db, COACH, () => db.query<{ athlete_id: string }>(RECAP, [s2, COACH, "Worked on stance and get-off", "Stay low out of the stance"]));
    expect(r.rows.map((x) => x.athlete_id).sort()).toEqual([kids[0], kids[1]].sort());
  });
  it("a parent can't send one", async () => {
    const r = await as(db, PARENT, () => db.query(RECAP, [s2, PARENT, "x x", null]));
    expect(r.rows).toHaveLength(0);
  });
  it("the brief marks first-timers", async () => {
    const r = await as(db, COACH, () => db.query<{ id: string; is_new: boolean }>(`
      select a.id, not exists (select 1 from attendance p join sessions ps on ps.id = p.session_id
        where p.athlete_id = a.id and p.status = 'present' and p.session_id <> sa.session_id
          and ps.starts_at < (select starts_at from sessions where id = sa.session_id)) is_new
      from session_athletes sa join athletes a on a.id = sa.athlete_id where sa.session_id = $1`, [s2]));
    const isNew = Object.fromEntries(r.rows.map((x) => [x.id, x.is_new]));
    expect([isNew[kids[0]], isNew[kids[1]], isNew[kids[2]]]).toEqual([false, true, true]);
  });

describe("skill ratings", () => {
  const rate = (who: string, kid: string, skill: string, n: number) => as(db, who, () => db.query("select save_skill_rating($1,$2,$3,$4)", [s2, kid, skill, n]));
  it("a coach rates athletes checked in, 1 to 5, once per session per skill", async () => {
    await rate(COACH, kids[0], "first_step", 3);
    await rate(COACH, kids[0], "first_step", 4); // a second save replaces the first
    const r = await db.query<{ rating: number }>("select rating from skill_ratings where athlete_id = $1 and skill = 'first_step'", [kids[0]]);
    expect(r.rows).toEqual([{ rating: 4 }]);
  });
  it("refuses bad numbers, absent athletes and parents", async () => {
    await expect(rate(COACH, kids[0], "hands", 6)).rejects.toThrow(/1 to 5/);
    await expect(rate(COACH, kids[0], "hands", 0)).rejects.toThrow(/1 to 5/);
    await expect(rate(COACH, kids[2], "hands", 3)).rejects.toThrow(/checked in/);
    await expect(rate(PARENT, kids[0], "hands", 3)).rejects.toThrow(/Coaches only/);
    await expect(as(db, COACH, () => db.query("insert into skill_ratings (athlete_id, org_id, coach_id, skill, rating) values ($1,$2,$3,'hands',5)", [kids[0], ORG, COACH]))).rejects.toThrow();
  });
  it("families of other kids can't read a kid's ratings", async () => {
    const seen = await as(db, PARENT, () => db.query("select * from skill_ratings where athlete_id = $1", [kids[0]]));
    expect(seen.rows).toHaveLength(0);
  });
});
});

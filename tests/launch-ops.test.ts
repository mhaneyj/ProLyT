import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-000000000081";
const COACH = "10000000-0000-0000-0000-000000000082";
const PARENT = "10000000-0000-0000-0000-000000000083";
const OTHER = "10000000-0000-0000-0000-000000000084";
let db: PGlite, kid: string, plan: string;

// A session next week: day 0 = Monday, Pacific.
const mk = async (day: number, title = "Practice", extra = "") => (await db.query<{ id: string }>(
  `insert into sessions (org_id, kind, program, title, starts_at, ends_at)
   values ($1, 'group', 'training', $2,
     ((week_start(now() + interval '7 days') + make_interval(days => $3, hours => 17))::timestamp at time zone 'America/Los_Angeles'),
     ((week_start(now() + interval '7 days') + make_interval(days => $3, hours => 19))::timestamp at time zone 'America/Los_Angeles')) returning id`,
  [ORG, title + extra, day])).rows[0].id;
const book = (s: string) => db.query("insert into session_athletes (session_id, athlete_id) values ($1,$2) on conflict do nothing", [s, kid]);
const checkIn = (s: string, st = "present") => as(db, COACH, () => db.query("select check_in($1,$2,$3::attendance_status)", [s, kid, st]));
const charge = async (s: string) => (await db.query<{ status: string; amount_cents: number }>(
  "select status, amount_cents from extra_session_charges where session_id = $1 and athlete_id = $2", [s, kid])).rows[0];

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, COACH, PARENT, OTHER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  await db.query("insert into org_members (org_id, user_id, role, coach_verified, pay_type) values ($1,$2,'coach',true,'contractor')", [ORG, COACH]);
  kid = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date) values ('Jake','Ops','2014-01-01') returning id")).rows[0].id;
  await db.query("insert into program_athletes (org_id, athlete_id, status) values ($1,$2,'active') on conflict do nothing", [ORG, kid]);
  await db.query("insert into guardians (athlete_id, user_id) values ($1,$2)", [kid, PARENT]);
  plan = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week) values ($1,'Development',20000,2) returning id", [ORG])).rows[0].id;
  await db.query("insert into memberships (athlete_id, plan_id, status) values ($1,$2,'active')", [kid, plan]);
  await db.query("update orgs set extra_price_cents = 5000 where id = $1", [ORG]);
});

describe("practice plans", () => {
  let tue: string, tpl: string;
  const blocks = [
    { minutes: 10, title: "Dynamic warm-up", grp: "all", drills: ["High knees", "A-skips"] },
    { minutes: 25, title: "Trenches: get-off", grp: "trenches", drills: ["Get-off", "Board drill"], focus: "Inside hands" },
    { minutes: 30, title: "7v7 12U", grp: "7v7_12u", drills: [] },
  ];
  it("only the head coach or owner builds plans", async () => {
    tue = await mk(1, "Tue plan");
    await expect(as(db, COACH, () => db.query("select save_practice_plan($1, null, 'Tuesday', null, $2, $3::jsonb)", [ORG, tue, JSON.stringify(blocks)]))).rejects.toThrow(/head coach or owner/);
    const r = await as(db, OWNER, () => db.query<{ id: string }>("select save_practice_plan($1, null, 'Tuesday', 'Win the get-off', $2, $3::jsonb) id", [ORG, tue, JSON.stringify(blocks)]));
    expect(r.rows[0].id).toBeTruthy();
    const b = await db.query<{ ord: number; grp: string; drills: string[] }>("select ord, grp, drills from practice_blocks where plan_id = $1 order by ord", [r.rows[0].id]);
    expect(b.rows.map((x) => x.grp)).toEqual(["all", "trenches", "7v7_12u"]);
    expect(b.rows[1].drills).toEqual(["Get-off", "Board drill"]);
  });
  it("coaches see it only once published; families never", async () => {
    const seen = () => as(db, COACH, () => db.query("select id from practice_plans where session_id = $1", [tue])).then((r) => r.rows.length);
    expect(await seen()).toBe(0);
    const id = (await db.query<{ id: string }>("select id from practice_plans where session_id = $1", [tue])).rows[0].id;
    await as(db, OWNER, () => db.query("select publish_practice_plan($1)", [id]));
    expect(await seen()).toBe(1);
    expect((await as(db, COACH, () => db.query("select id from practice_blocks where plan_id = $1", [id]))).rows.length).toBe(3);
    expect((await as(db, PARENT, () => db.query("select id from practice_plans where session_id = $1", [tue]))).rows.length).toBe(0);
  });
  it("a template copies onto several sessions, published, replacing what was there", async () => {
    tpl = (await as(db, OWNER, () => db.query<{ id: string }>("select save_practice_plan($1, null, 'Standard Tuesday', null, null, $2::jsonb) id", [ORG, JSON.stringify(blocks.slice(0, 2))]))).rows[0].id;
    const thu = await mk(3, "Thu plan");
    const n = await as(db, OWNER, () => db.query<{ n: number }>("select apply_practice_template($1, $2::uuid[]) n", [tpl, [tue, thu]]));
    expect(n.rows[0].n).toBe(2);
    const p = await db.query<{ published_at: string | null; blocks: number }>(
      "select p.published_at, (select count(*)::int from practice_blocks b where b.plan_id = p.id) blocks from practice_plans p where p.session_id = any($1)", [[tue, thu]]);
    expect(p.rows.every((r) => r.published_at && r.blocks === 2)).toBe(true);
    expect((await as(db, COACH, () => db.query("select id from practice_plans where id = $1", [tpl]))).rows.length).toBe(0); // templates are the builder's
  });
  it("saving a published plan makes it a draft until it's published again", async () => {
    const id = (await db.query<{ id: string }>("select id from practice_plans where session_id = $1", [tue])).rows[0].id;
    await as(db, OWNER, () => db.query("select save_practice_plan($1, $2, 'Tuesday v2', null, $3, $4::jsonb)", [ORG, id, tue, JSON.stringify(blocks)]));
    expect((await as(db, COACH, () => db.query("select id from practice_plans where id = $1", [id]))).rows.length).toBe(0);
    await as(db, OWNER, () => db.query("select publish_practice_plan($1)", [id]));
    expect((await as(db, COACH, () => db.query("select id from practice_plans where id = $1", [id]))).rows.length).toBe(1);
  });
  it("rejects bad blocks", async () => {
    await expect(as(db, OWNER, () => db.query("select save_practice_plan($1, null, 'X plan', null, null, '[]'::jsonb)", [ORG]))).rejects.toThrow(/at least one block/);
    await expect(as(db, OWNER, () => db.query("select save_practice_plan($1, null, 'X plan', null, null, $2::jsonb)", [ORG, JSON.stringify([{ minutes: 10, title: "Bad", grp: "DROP TABLE" }])]))).rejects.toThrow();
  });
});

describe("mark out, make-ups and extra sessions", () => {
  let mon: string, tue: string, wed: string, thu: string, fri: string;
  beforeAll(async () => {
    mon = await mk(0, "Mon"); tue = await mk(1, "Tue x"); wed = await mk(2, "Wed"); thu = await mk(3, "Thu x"); fri = await mk(4, "Fri");
    for (const s of [mon, tue, wed, thu, fri]) await book(s);
  });
  it("only a guardian marks out, and gets a same-month make-up", async () => {
    await expect(as(db, OTHER, () => db.query("select mark_out($1,$2,'sick')", [mon, kid]))).rejects.toThrow(/parent or guardian/);
    const r = await as(db, PARENT, () => db.query<{ ok: boolean }>("select mark_out($1,$2,'Sick') ok", [mon, kid]));
    expect(r.rows[0].ok).toBe(true);
    const c = await db.query<{ reason: string; expires_on: string; used_at: string | null }>("select reason, expires_on::text, used_at from makeup_credits where source_session = $1", [mon]);
    expect(c.rows[0].reason).toBe("marked_out");
    expect(c.rows[0].used_at).toBeNull();
    // The spot is released and the coaches see the note.
    expect((await db.query("select 1 from session_athletes where session_id = $1 and athlete_id = $2", [mon, kid])).rows.length).toBe(0);
    expect((await as(db, COACH, () => db.query<{ reason: string }>("select reason from session_outs where session_id = $1", [mon]))).rows[0].reason).toBe("Sick");
  });
  it("undo before the start takes the credit back", async () => {
    await as(db, PARENT, () => db.query("select undo_mark_out($1,$2)", [mon, kid]));
    expect((await db.query("select 1 from makeup_credits where source_session = $1", [mon])).rows.length).toBe(0);
    expect((await db.query("select 1 from session_athletes where session_id = $1 and athlete_id = $2", [mon, kid])).rows.length).toBe(1);
    await as(db, PARENT, () => db.query("select mark_out($1,$2,null)", [mon, kid])); // and back out again
  });
  it("past the plan's 2 a week: the make-up covers the first extra, then one free, then $50 pending", async () => {
    await checkIn(tue); await checkIn(wed);             // 2 of 2: covered by the plan
    expect(await charge(tue)).toBeUndefined();
    expect(await charge(wed)).toBeUndefined();
    await checkIn(thu);                                   // 3rd: the Monday make-up covers it
    expect((await charge(thu)).status).toBe("makeup");
    expect((await db.query<{ used_session: string }>("select used_session from makeup_credits where source_session = $1", [mon])).rows[0].used_session).toBe(thu);
    await checkIn(fri);                                   // 4th: first extra in 90 days is free
    expect((await charge(fri)).status).toBe("free");
    const sat = await mk(5, "Sat"); await book(sat); await checkIn(sat);
    const c = await charge(sat);
    expect(c.status).toBe("pending");
    expect(c.amount_cents).toBe(5000);
  });
  it("the family notice query claims each new extra once", async () => {
    const q = `with claimed as (update extra_session_charges set notified_at = now() where session_id = $1 and notified_at is null and status in ('free','makeup','pending') returning id, athlete_id, org_id, status)
      select c.id, a.first_name, pl.per_week from claimed c join athletes a on a.id = c.athlete_id left join lateral (select * from athlete_plan(c.athlete_id, c.org_id)) pl on true`;
    const sat = (await db.query<{ id: string }>("select session_id id from extra_session_charges where athlete_id = $1 and status = 'pending'", [kid])).rows[0].id;
    const first = await db.query<{ first_name: string; per_week: number }>(q, [sat]);
    expect(first.rows[0]).toMatchObject({ first_name: "Jake", per_week: 2 });
    expect((await db.query(q, [sat])).rows.length).toBe(0);
  });
  it("undoing a check-in removes an undecided charge and returns the make-up", async () => {
    await checkIn(thu, "absent");
    expect(await charge(thu)).toBeUndefined();
    expect((await db.query<{ used_at: string | null }>("select used_at from makeup_credits where source_session = $1", [mon])).rows[0].used_at).toBeNull();
  });
  it("check-ins in any order still catch the extra", async () => {
    const k2 = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date) values ('Ava','Order','2014-03-03') returning id")).rows[0].id;
    await db.query("insert into program_athletes (org_id, athlete_id, status) values ($1,$2,'active')", [ORG, k2]);
    const one = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week) values ($1,'Once',10000,1) returning id", [ORG])).rows[0].id;
    await db.query("insert into memberships (athlete_id, plan_id, status) values ($1,$2,'active')", [k2, one]);
    const early = await mk(1, "Early"), late = await mk(3, "Late");
    for (const s of [early, late]) await db.query("insert into session_athletes values ($1,$2)", [s, k2]);
    await as(db, COACH, () => db.query("select check_in($1,$2,'present')", [late, k2]));  // Thursday entered first
    await as(db, COACH, () => db.query("select check_in($1,$2,'present')", [early, k2])); // then Tuesday
    expect((await db.query("select 1 from extra_session_charges where athlete_id = $1", [k2])).rows.length).toBe(1);
  });
  it("a make-up from a later month doesn't pay for this month's extra", async () => {
    const k3 = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date) values ('Max','Month','2014-04-04') returning id")).rows[0].id;
    await db.query("insert into program_athletes (org_id, athlete_id, status) values ($1,$2,'active')", [ORG, k3]);
    const one = (await db.query<{ id: string }>("select id from plans where name = 'Once'")).rows[0].id;
    await db.query("insert into memberships (athlete_id, plan_id, status) values ($1,$2,'active')", [k3, one]);
    // A credit from a session two months out (marked out ahead of time).
    const later = (await db.query<{ id: string }>(`insert into sessions (org_id, kind, program, title, starts_at, ends_at)
      values ($1,'group','training','Later month', date_trunc('month', now() + interval '2 months') + interval '5 days 17 hours',
              date_trunc('month', now() + interval '2 months') + interval '5 days 19 hours') returning id`, [ORG])).rows[0].id;
    await db.query("insert into makeup_credits (org_id, athlete_id, source_session, reason, expires_on) values ($1,$2,$3,'marked_out', month_end_pt((select starts_at from sessions where id = $3)))", [ORG, k3, later]);
    const a = await mk(1, "M1"), b = await mk(2, "M2");
    for (const s of [a, b]) await db.query("insert into session_athletes values ($1,$2)", [s, k3]);
    for (const s of [a, b]) await as(db, COACH, () => db.query("select check_in($1,$2,'present')", [s, k3]));
    expect((await db.query<{ status: string }>("select status from extra_session_charges where athlete_id = $1", [k3])).rows[0].status).toBe("free");
    expect((await db.query<{ used_at: string | null }>("select used_at from makeup_credits where athlete_id = $1", [k3])).rows[0].used_at).toBeNull();
  });
  it("only the owner waives; parents can see their own charges; the coach can't", async () => {
    const id = (await db.query<{ id: string }>("select id from extra_session_charges where athlete_id = $1 and status = 'pending'", [kid])).rows[0].id;
    await expect(as(db, COACH, () => db.query("select decide_extra_charge($1,'waive',null)", [id]))).rejects.toThrow(/Unknown charge/);
    expect((await as(db, COACH, () => db.query("select id from extra_session_charges where id = $1", [id]))).rows.length).toBe(0);
    expect((await as(db, PARENT, () => db.query("select id from extra_session_charges where id = $1", [id]))).rows.length).toBe(1);
    await as(db, OWNER, () => db.query("select decide_extra_charge($1,'waive','First week, on us')", [id]));
    expect((await db.query<{ status: string }>("select status from extra_session_charges where id = $1", [id])).rows[0].status).toBe("waived");
    await expect(as(db, OWNER, () => db.query("select record_extra_charge($1,'charged','pi_x',null,$2)", [id, OWNER]))).rejects.toThrow(); // service only
  });
  it("a marked-out spot can't be taken back once someone else filled it", async () => {
    const full = await mk(6, "Full Sun"); await db.query("update sessions set capacity = 1 where id = $1", [full]); await book(full);
    await as(db, PARENT, () => db.query("select mark_out($1,$2,null)", [full, kid]));
    const other = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date) values ('Ty','Other','2014-02-02') returning id")).rows[0].id;
    await db.query("insert into session_athletes (session_id, athlete_id) values ($1,$2)", [full, other]);
    await expect(as(db, PARENT, () => db.query("select undo_mark_out($1,$2)", [full, kid]))).rejects.toThrow(/spot was taken/);
  });
  it("marked-out sessions don't count toward the weekly limit", async () => {
    const n = await db.query<{ n: number }>("select plan_sessions_booked($1,$2,$3::timestamptz) n", [kid, ORG, (await db.query<{ s: string }>("select starts_at::text s from sessions where id = $1", [mon])).rows[0].s]);
    expect(n.rows[0].n).toBe(5); // Mon marked out (released): Tue, Wed, Thu, Fri, Sat
  });
  it("can't mark out after the start", async () => {
    const now = (await db.query<{ id: string }>("insert into sessions (org_id, kind, program, title, starts_at, ends_at) values ($1,'group','training','Now', now() - interval '5 minutes', now() + interval '1 hour') returning id", [ORG])).rows[0].id;
    await book(now);
    await expect(as(db, PARENT, () => db.query("select mark_out($1,$2,null)", [now, kid]))).rejects.toThrow(/already started/);
  });
});

describe("lightning hold", () => {
  let now: string;
  beforeAll(async () => {
    now = (await db.query<{ id: string }>("insert into sessions (org_id, kind, program, title, starts_at, ends_at) values ($1,'group','training','Storm', now() - interval '10 minutes', now() + interval '110 minutes') returning id", [ORG])).rows[0].id;
    await book(now);
  });
  it("staff only; hold, resume, then call off gives everyone booked a make-up", async () => {
    await expect(as(db, PARENT, () => db.query("select lightning_hold($1,'hold')", [now]))).rejects.toThrow(/Coaches only/);
    await expect(as(db, COACH, () => db.query("select lightning_hold($1,'resume')", [now]))).rejects.toThrow(/isn't on hold/);
    await as(db, COACH, () => db.query("select lightning_hold($1,'hold')", [now]));
    await as(db, COACH, () => db.query("select lightning_hold($1,'resume')", [now]));
    await as(db, COACH, () => db.query("select lightning_hold($1,'hold')", [now]));
    await db.query("insert into extra_session_charges (org_id, athlete_id, session_id, amount_cents, status) values ($1,$2,$3,5000,'pending')", [ORG, kid, now]);
    const n = await as(db, COACH, () => db.query<{ n: number }>("select lightning_hold($1,'call') n", [now]));
    expect((await db.query("select 1 from extra_session_charges where session_id = $1", [now])).rows.length).toBe(0);
    expect(n.rows[0].n).toBe(1);
    const s = await db.query<{ hold_state: string; canceled_at: string | null }>("select hold_state, canceled_at from sessions where id = $1", [now]);
    expect(s.rows[0].hold_state).toBe("called");
    expect(s.rows[0].canceled_at).not.toBeNull();
    expect((await db.query<{ reason: string }>("select reason from makeup_credits where source_session = $1", [now])).rows[0].reason).toBe("lightning");
    await expect(as(db, COACH, () => db.query("select lightning_hold($1,'hold')", [now]))).rejects.toThrow(/already called off/);
  });
  it("refuses outside the session window", async () => {
    const later = await mk(2, "Later");
    await expect(as(db, COACH, () => db.query("select lightning_hold($1,'hold')", [later]))).rejects.toThrow(/hour before/);
  });
});

describe("weekly digest", () => {
  it("lists the week and personal-best context; service only", async () => {
    const w = (await db.query<{ w: string }>("select week_start(starts_at)::text w from sessions where title = 'Tue x'")).rows[0].w;
    const due = await db.query<{ athlete_id: string }>("select * from due_weekly($1::date)", [w]);
    expect(due.rows.some((r) => r.athlete_id === kid)).toBe(true);
    const d = (await db.query<{ d: { first: string; attended: number; next: unknown[] } }>("select weekly_digest($1,$2,$3::date) d", [kid, ORG, w])).rows[0].d;
    expect(d.first).toBe("Jake");
    expect(d.attended).toBeGreaterThanOrEqual(3);
    await expect(as(db, PARENT, () => db.query("select weekly_digest($1,$2,$3::date)", [kid, ORG, w]))).rejects.toThrow();
  });
});

describe("automatic messages wait for real practices", () => {
  it("no 'we miss you' before any practice has happened, or before the start date", async () => {
    const k = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date) values ('New','Fam','2014-05-05') returning id")).rows[0].id;
    await db.query("insert into program_athletes (org_id, athlete_id, status) values ($1,$2,'active')", [ORG, k]);
    const pl = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week) values ($1,'Early',10000,2) returning id", [ORG])).rows[0].id;
    await db.query("insert into memberships (athlete_id, plan_id, status, created_at) values ($1,$2,'active', '2020-05-01')", [k, pl]);
    await db.query("update orgs set autopilot = true, billing_starts_on = null where id = $1", [ORG]);
    // June 2020: joined a month ago, but the program hasn't held a practice yet. Nothing to miss.
    const at = "2020-06-01T00:00:00Z";
    expect((await db.query("select 1 from due_nudges($1::timestamptz) where kind = 'comeback' and athlete_id = $2", [at, k])).rows.length).toBe(0);
    // The first practice was 3 days ago: still inside the two-week buffer after launch.
    await db.query(`insert into sessions (org_id, kind, program, title, starts_at, ends_at) values ($1,'group','training','Past practice', $2::timestamptz - interval '3 days', $2::timestamptz - interval '3 days' + interval '2 hours')`, [ORG, at]);
    expect((await db.query("select 1 from due_nudges($1::timestamptz) where kind = 'comeback' and athlete_id = $2", [at, k])).rows.length).toBe(0);
    // No check-in anywhere yet, so the program hasn't launched: still nothing two weeks later, and no monthly report.
    expect((await db.query("select 1 from due_nudges('2020-06-15T00:00:00Z'::timestamptz) where org_id = $1 and kind <> 'reminder'", [ORG])).rows.length).toBe(0);
    // A coach checks someone in at that first practice: the program launched May 28 (Pacific).
    const firstId = (await db.query<{ id: string }>("select id from sessions where title = 'Past practice'")).rows[0].id;
    await db.query("insert into session_athletes (session_id, athlete_id) values ($1,$2) on conflict do nothing", [firstId, kid]);
    await db.query("insert into attendance (session_id, athlete_id, status) values ($1,$2,'present')", [firstId, kid]);
    expect((await db.query<{ d: string }>("select program_launched_on($1)::text d", [ORG])).rows[0].d).toBe("2020-05-28"); // 3 days before June 1 UTC is May 28 in Pacific time
    expect((await db.query("select 1 from due_reports('2020-04-01'::date) where org_id = $1", [ORG])).rows.length).toBe(0);
    // Two weeks after the first practice, still not booked: no "we miss you" ever goes for simply not booking.
    const later = "2020-06-15T00:00:00Z";
    await db.query(`insert into sessions (org_id, kind, program, title, starts_at, ends_at) values ($1,'group','training','Skipped practice', $2::timestamptz - interval '2 days', $2::timestamptz - interval '2 days' + interval '2 hours')`, [ORG, later]);
    expect((await db.query("select 1 from due_nudges($1::timestamptz) where kind = 'comeback' and athlete_id = $2", [later, k])).rows.length).toBe(0);
    // Start date still ahead: no "we miss you".
    await db.query("update orgs set billing_starts_on = '2027-01-05' where id = $1", [ORG]);
    expect((await db.query("select 1 from due_nudges($1::timestamptz) where kind in ('comeback', 'plan_left') and org_id = $2", [at, ORG])).rows.length).toBe(0);
    await db.query("update orgs set billing_starts_on = null, autopilot = false where id = $1", [ORG]);
  });
});

describe("Game-Fit locations", () => {
  it("Sierra College Tue/Thu, Bayside Wed, CrossFit Anywhere hidden", async () => {
    const d2 = await makeDb(); // migrations are applied, including the Game-Fit locations update
    const rows = (await d2.query<{ name: string; weekdays: number[]; active: boolean }>(
      "select l.name, l.weekdays, l.active from program_locations l join orgs o on o.id = l.org_id where o.slug = 'gamefit-loomis' order by l.active desc, l.sort")).rows;
    expect(rows.filter((r) => r.active).map(({ name, weekdays }) => ({ name, weekdays }))).toEqual([
      { name: "Sierra College football field", weekdays: [2, 4] }, { name: "Bayside Church, Granite Bay", weekdays: [3] }]);
    expect(rows.find((r) => r.name === "CrossFit Anywhere")?.active ?? false).toBe(false);
  });
});

describe("email all families", () => {
  it("owner only; guardians of active athletes, deduped; a repeated submit sends nothing", async () => {
    await expect(as(db, COACH, () => db.query("select * from begin_program_email($1, gen_random_uuid(), 'Hello families', 'A message long enough.', '{}')", [ORG]))).rejects.toThrow(/Only the program owner/);
    expect((await as(db, PARENT, () => db.query("select * from email_audience($1)", [ORG]))).rows.length).toBe(0);
    const aud = (await as(db, OWNER, () => db.query<{ athlete_id: string; emails: string[] }>("select * from email_audience($1)", [ORG]))).rows;
    const jake = aud.find((r) => r.athlete_id === kid)! as { athlete_id: string; emails: string[]; plan: string };
    expect(jake.emails.length).toBeGreaterThan(0);
    expect(jake.plan).toBe("Development"); // shown so the owner can send by plan
    const token = "11111111-1111-1111-1111-111111111111";
    const sent = (await as(db, OWNER, () => db.query<{ email: string }>("select * from begin_program_email($1, $2, 'Season kickoff', 'Our season starts January 6.', $3::uuid[])", [ORG, token, [kid, kid]]))).rows;
    expect(sent.map((r) => r.email).sort()).toEqual([...jake.emails].sort());
    expect((await as(db, OWNER, () => db.query("select * from begin_program_email($1, $2, 'Season kickoff', 'Our season starts January 6.', $3::uuid[])", [ORG, token, [kid]]))).rows.length).toBe(0);
    await expect(as(db, OWNER, () => db.query("select finish_program_email(gen_random_uuid(), 1)"))).rejects.toThrow();
  });
});

describe("Game-Fit winter schedule", () => {
  it("Wednesdays from Jan 6 at Bayside (Lem's class plan), Tue/Thu from Jan 12 at Sierra College, no doubles", async () => {
    const d2 = await makeDb();
    const rows = (await d2.query<{ day: string; t: string; loc: string; title: string }>(`
      select to_char(s.starts_at at time zone 'America/Los_Angeles', 'Dy') "day", to_char(s.starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD HH24:MI') t,
        s.location loc, s.title from sessions s join orgs o on o.id = s.org_id
      where o.slug = 'gamefit-loomis' and s.title in ('Coach Lem''s class', 'Team training') order by s.starts_at`)).rows;
    expect(rows[0]).toEqual({ day: "Wed", t: "2027-01-06 15:30", loc: "Bayside Church, Granite Bay", title: "Coach Lem's class" });
    expect(rows.find((r) => r.title === "Team training")).toMatchObject({ day: "Tue", t: "2027-01-12 17:00", loc: "Sierra College football field" });
    expect(rows.filter((r) => r.title === "Coach Lem's class")).toHaveLength(13);
    expect(rows.filter((r) => r.title === "Team training")).toHaveLength(23);
    expect(rows.filter((r) => r.title === "Team training").every((r) => r.day === "Tue" || r.day === "Thu")).toBe(true);
    const len = (await d2.query<{ m: number }>(`select distinct (extract(epoch from s.ends_at - s.starts_at) / 60)::int m from sessions s join orgs o on o.id = s.org_id
      where o.slug = 'gamefit-loomis' and s.title = 'Team training'`)).rows.map((r) => r.m);
    expect(len).toEqual([90]); // 5:00-6:30; 7v7 players stay until 7:00
    expect(new Set(rows.map((r) => r.t)).size).toBe(rows.length);
  });
});

describe("editing sessions and the January camp", () => {
  it("monthly camp: last Sundays Jan-Jun, 3-5 at Sierra College, January free, then $50", async () => {
    const d2 = await makeDb();
    const c = (await d2.query<{ t: string; loc: string; price: number | null }>(`select to_char(s.starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD HH24:MI') t, s.location loc, s.price_cents price
      from sessions s join orgs o on o.id = s.org_id where o.slug = 'gamefit-loomis' and s.kind = 'camp' and s.title = 'Game-Fit Loomis Camp' order by s.starts_at`)).rows;
    expect(c.map((x) => x.t)).toEqual(["2027-01-31 15:00", "2027-02-28 15:00", "2027-03-28 15:00", "2027-04-25 15:00", "2027-05-30 15:00", "2027-06-27 15:00"]);
    expect(c.every((x) => x.loc === "Sierra College football field")).toBe(true);
    expect(c.map((x) => x.price)).toEqual([null, 5000, 5000, 5000, 5000, 5000]);
  });
  it("owner moves one session or the rest of a series; coaches and parents can't", async () => {
    const a = await mk(1, "Series"), b = await mk(1 + 7, "Series"), c = await mk(1 + 14, "Series");
    const when = (id: string) => db.query<{ t: string; len: number }>(`select to_char(starts_at at time zone 'America/Los_Angeles', 'HH24:MI') t, (extract(epoch from ends_at - starts_at) / 60)::int len from sessions where id = $1`, [id]).then((r) => r.rows[0]);
    const newStart = (await db.query<{ t: string }>("select (starts_at + interval '30 minutes')::text t from sessions where id = $1", [b])).rows[0].t;
    await expect(as(db, COACH, () => db.query("select * from update_session($1, $2::timestamptz, 90, 'Field 2', 'Series', null, null, false)", [b, newStart]))).rejects.toThrow(/Only the program owner/);
    await expect(as(db, PARENT, () => db.query("select * from update_session($1, $2::timestamptz, 90, 'Field 2', 'Series', null, null, false)", [b, newStart]))).rejects.toThrow(/Only the program owner/);
    const r = await as(db, OWNER, () => db.query("select * from update_session($1, $2::timestamptz, 90, 'Field 2', 'Series', null, null, true)", [b, newStart]));
    expect(r.rows.length).toBe(2); // this one and the next
    expect(await when(a)).toEqual({ t: "17:00", len: 120 }); // earlier one untouched
    expect(await when(b)).toEqual({ t: "17:30", len: 90 });
    expect(await when(c)).toEqual({ t: "17:30", len: 90 });
  });
});

describe("Game-Fit coach slots", () => {
  it("Tue/Thu practices get position and 7v7 slots, camps get position slots, Lem's class gets none", async () => {
    const d2 = await makeDb();
    const rows = (await d2.query<{ title: string; n: number; total: number }>(`
      select s.title, count(sl.id)::int n, coalesce(sum(sl.needed), 0)::int total from sessions s join orgs o on o.id = s.org_id and o.slug = 'gamefit-loomis'
      left join session_coach_slots sl on sl.session_id = s.id
      where s.title in ('Team training', 'Game-Fit Loomis Camp', 'Coach Lem''s class') and s.starts_at > now()
      group by s.id, s.title`)).rows;
    const by = (t: string) => rows.filter((r) => r.title === t);
    expect(by("Team training").every((r) => r.n === 7 && r.total === 14)).toBe(true);
    expect(by("Game-Fit Loomis Camp").every((r) => r.n === 4 && r.total === 8)).toBe(true);
    expect(by("Coach Lem's class").every((r) => r.n === 0)).toBe(true);
  });
});

describe("minimum age on a session", () => {
  it("families can't book an under-age athlete; Game-Fit's Lem class is 11+ from Jan 13", async () => {
    const s = await mk(2, "Older class"); await db.query("update sessions set min_age = 11 where id = $1", [s]);
    const young = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date) values ('Tiny','Kid', current_date - interval '9 years') returning id")).rows[0].id;
    await db.query("insert into guardians (athlete_id, user_id) values ($1,$2)", [young, PARENT]);
    // Every family booking path ends in this insert without staff rights; the rule lives on the insert itself.
    await expect(db.query("insert into session_athletes (session_id, athlete_id) values ($1,$2)", [s, young])).rejects.toThrow(/ages 11 and up/);
    await db.query("insert into session_athletes (session_id, athlete_id) values ($1,$2) on conflict do nothing", [s, kid]); // Jake is 12+: fine
    const d2 = await makeDb();
    const lem = (await d2.query<{ d: string; m: number | null }>(`select to_char(s.starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD') d, s.min_age m
      from sessions s join orgs o on o.id = s.org_id where o.slug = 'gamefit-loomis' and s.title = 'Coach Lem''s class' order by s.starts_at limit 2`)).rows;
    expect(lem).toEqual([{ d: "2027-01-06", m: null }, { d: "2027-01-13", m: 11 }]);
  });
});

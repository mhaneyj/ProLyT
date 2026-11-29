import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";
import { parseBirth, parseRoster } from "../src/lib/roster-csv";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const COACH = "10000000-0000-0000-0000-000000000051";
const PARENT = "10000000-0000-0000-0000-000000000052";
const STRANGER = "10000000-0000-0000-0000-000000000053";
const PLAYER = "10000000-0000-0000-0000-000000000054";
const H = (n: number) => String(n).repeat(64).slice(0, 64);
let db: PGlite, team: string;

const add = (u: string, over: Partial<Record<string, unknown>> = {}) => {
  const v = { org: ORG, team: null as string | null, first: "Cole", last: "Reed", birth: "2008-05-20", grad: 2026, pos: "OL", jersey: "72", email: null as string | null, hash: null as string | null, ...over };
  return as(db, u, () => db.query<{ athlete_id: string; outcome: string; invite_kind: string | null }>(
    "select * from coach_add_player($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [v.org, v.team, v.first, v.last, v.birth, v.grad, v.pos, v.jersey, v.email, v.hash]));
};

beforeAll(async () => {
  db = await makeDb();
  for (const u of [COACH, PARENT, STRANGER, PLAYER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'coach')", [ORG, COACH]);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'guardian')", [ORG, PARENT]);
  team = (await db.query<{ id: string }>("insert into teams (org_id, name, level) values ($1,'Varsity','varsity') returning id", [ORG])).rows[0].id;
  await db.query("update orgs set recruiting_enabled = true where id = $1", [ORG]);
});

describe("coach_add_player", () => {
  it("only roster managers can add", async () => {
    await expect(add(STRANGER)).rejects.toThrow(/can't manage/);
    await expect(add(PARENT)).rejects.toThrow(/can't manage/);
  });
  it("adds to the program and team with jersey and position, hidden from recruiters", async () => {
    const r = (await add(COACH, { team })).rows[0];
    expect(r.outcome).toBe("added");
    const a = (await db.query<{ recruiting_state: string; created_by: string; first_name: string }>("select recruiting_state, created_by, first_name from athletes where id=$1", [r.athlete_id])).rows[0];
    expect(a.recruiting_state).toBe("hidden");
    expect(a.created_by).toBe(COACH);
    expect((await db.query("select 1 from program_athletes where org_id=$1 and athlete_id=$2 and status='active'", [ORG, r.athlete_id])).rows.length).toBe(1);
    const st = (await db.query<{ jersey: string; position: string }>("select jersey, position from stints where athlete_id=$1 and team_id=$2 and ended_on is null", [r.athlete_id, team])).rows[0];
    expect(st).toEqual({ jersey: "72", position: "OL" });
    expect(await as(db, COACH, () => db.query<{ r: string }>("select recruiting_effective($1) r", [r.athlete_id])).then((x) => x.rows[0].r)).toBe("hidden");
  });
  it("adding twice reuses the same player", async () => {
    const first = (await add(COACH, { team, first: "Dup", last: "Player" })).rows[0];
    const again = (await add(COACH, { team, first: "dup", last: "PLAYER", jersey: "55" })).rows[0];
    expect(again.outcome).toBe("existing");
    expect(again.athlete_id).toBe(first.athlete_id);
    expect((await db.query<{ jersey: string }>("select jersey from stints where athlete_id=$1 and team_id=$2 and ended_on is null", [first.athlete_id, team])).rows).toEqual([{ jersey: "55" }]);
  });
  it("refuses players under 13 and nonsense input", async () => {
    await expect(add(COACH, { birth: new Date(Date.now() - 11 * 365.25 * 86400_000).toISOString().slice(0, 10), first: "Kid" })).rejects.toThrow(/under 13/);
    await expect(add(COACH, { first: " ", last: "x" })).rejects.toThrow(/first and last/);
    await expect(add(COACH, { jersey: "12345", first: "J" })).rejects.toThrow(/Jersey/);
    await expect(add(COACH, { email: "nope", first: "E" })).rejects.toThrow(/valid email/);
    await expect(add(COACH, { team: "00000000-0000-0000-0000-00000000dead", first: "T" })).rejects.toThrow(/your teams/);
  });
  it("a staff action can never change recruiting visibility", async () => {
    const r = (await add(COACH, { first: "Vis", last: "Test", birth: "2008-01-10", grad: 2027 })).rows[0];
    await expect(as(db, COACH, () => db.query("select set_recruiting($1,'open','{}')", [r.athlete_id]))).rejects.toThrow(/Only a parent/);
    await as(db, COACH, () => db.query("update athletes set recruiting_state='open' where id=$1", [r.athlete_id])).catch(() => null);
    expect((await db.query<{ recruiting_state: string }>("select recruiting_state from athletes where id=$1", [r.athlete_id])).rows[0].recruiting_state).toBe("hidden");
  });
});

describe("invites", () => {
  it("an adult gets an athlete link, a teen's goes to a parent, and one open link per player", async () => {
    const adult = (await add(COACH, { team, first: "Adam", last: "Adult", birth: "2005-02-01", grad: 2027, email: "adam@example.com", hash: H(1) })).rows[0];
    expect(adult.invite_kind).toBe("athlete");
    const teen = (await add(COACH, { team, first: "Tina", last: "Teen", birth: "2010-02-01", grad: 2028, email: "mom@example.com", hash: H(2) })).rows[0];
    expect(teen.invite_kind).toBe("parent");
    await as(db, COACH, () => db.query("select coach_invite_player($1,$2,$3,$4)", [ORG, teen.athlete_id, "mom2@example.com", H(3)]));
    expect((await db.query("select 1 from athlete_links where athlete_id=$1 and used_at is null and expires_at > now()", [teen.athlete_id])).rows.length).toBe(1);
    const s = (await as(db, COACH, () => db.query<{ athlete_id: string; claimed: boolean; invite: string }>("select athlete_id, claimed, invite from roster_status($1)", [ORG]))).rows;
    expect(s.find((x) => x.athlete_id === adult.athlete_id)).toMatchObject({ claimed: false, invite: "sent" });
  });
  it("only roster managers can invite, and only players in their program", async () => {
    const p = (await add(COACH, { first: "Inv", last: "Only", email: "inv@example.com", hash: H(4) })).rows[0];
    await expect(as(db, STRANGER, () => db.query("select coach_invite_player($1,$2,$3,$4)", [ORG, p.athlete_id, "x@example.com", H(5)]))).rejects.toThrow(/can't manage/);
    const other = (await db.query<{ id: string }>("insert into athletes (first_name,last_name,birth_date) values ('Not','Ours','2008-01-01') returning id")).rows[0].id;
    await expect(as(db, COACH, () => db.query("select coach_invite_player($1,$2,$3,$4)", [ORG, other, "x@example.com", H(6)]))).rejects.toThrow(/isn't in your program/);
  });
  it("an 18+ player claims their own profile and then controls their own recruiting settings", async () => {
    const adult = (await add(COACH, { first: "Own", last: "Self", birth: "2007-06-01", grad: 2027, email: "own@example.com", hash: H(7) })).rows[0];
    await as(db, PLAYER, () => db.query("select accept_athlete_link($1)", [H(7)]));
    expect((await db.query<{ user_id: string }>("select user_id from athletes where id=$1", [adult.athlete_id])).rows[0].user_id).toBe(PLAYER);
    await as(db, PLAYER, () => db.query("select set_recruiting($1,'visible','{}')", [adult.athlete_id]));
    expect((await db.query<{ s: string }>("select recruiting_state s from athletes where id=$1", [adult.athlete_id])).rows[0].s).toBe("visible");
    // staff still can't
    await expect(as(db, COACH, () => db.query("select set_recruiting($1,'open','{}')", [adult.athlete_id]))).rejects.toThrow(/Only a parent/);
    // and the invite is spent, so there is nothing left to claim
    const s = (await as(db, COACH, () => db.query<{ athlete_id: string; claimed: boolean }>("select athlete_id, claimed from roster_status($1)", [ORG]))).rows;
    expect(s.every((x) => x.athlete_id !== adult.athlete_id || x.claimed)).toBe(true);
  });
  it("an under-18 player cannot set their own recruiting state", async () => {
    const teen = (await add(COACH, { first: "Under", last: "Age", birth: "2010-09-01", grad: 2028, email: "p@example.com", hash: H(8) })).rows[0];
    await as(db, PARENT, () => db.query("select accept_athlete_link($1,$2)", [H(8), "Pat Parent"]));
    await db.query("update athletes set user_id=$1 where id=$2", [PLAYER, teen.athlete_id]).catch(() => null);
    await expect(as(db, PLAYER, () => db.query("select set_recruiting($1,'visible','{}')", [teen.athlete_id]))).rejects.toThrow(/Only a parent/);
  });
});

describe("roster list parsing", () => {
  it("reads headers in any order, quoted commas, and a single Name column", () => {
    const r = parseRoster('Name,DOB,Pos,#,Class\n"Reed, Cole",5/20/2008,OL,#72,2026\nJamal Brown,2009-01-02,DB,4,27');
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ first: "Cole", last: "Reed", birth: "2008-05-20", position: "OL", jersey: "72", grad: 2026 });
    expect(r.rows[1]).toMatchObject({ first: "Jamal", last: "Brown", grad: 2027, jersey: "4" });
  });
  it("works without a header, tab-separated, and reports bad rows with line numbers", () => {
    const r = parseRoster("Cole\tReed\t2008-05-20\t2026\tOL\t72\ta@b.co\nBad\tRow\tnot-a-date\nOnlyFirst");
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].email).toBe("a@b.co");
    expect(r.errors.map((e) => e.line)).toEqual([2, 3]);
  });
  it("caps the import size and handles impossible dates", () => {
    expect(parseBirth("2/30/2008")).toBeNull();
    expect(parseBirth("9/5/08")).toBe("2008-09-05");
    const big = Array.from({ length: 151 }, (_, i) => `P${i},L,2008-01-01`).join("\n");
    expect(parseRoster(big).errors[0].message).toMatch(/up to 150/);
  });
});

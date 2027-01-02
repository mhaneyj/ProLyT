import { describe, it, expect, beforeAll, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

vi.mock("server-only", () => ({}));

const ORG = "00000000-0000-0000-0000-0000000000a1";
const FD = "00000000-0000-0000-0000-00000000a1a1";
const OWNER = "10000000-0000-0000-0000-0000000000e1";
const PARENT = "10000000-0000-0000-0000-0000000000e2";
const STRANGER = "10000000-0000-0000-0000-0000000000e3";
let db: PGlite, kid: string, thread: string;

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, PARENT, STRANGER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWNER]);
  kid = (await db.query<{ id: string }>("insert into athletes (first_name, last_name, birth_date, grad_year) values ('Ben','Desk','2014-06-01',2032) returning id")).rows[0].id;
  await db.query("insert into program_athletes (org_id, athlete_id, status) values ($1,$2,'active')", [ORG, kid]);
  await db.query("insert into guardians (athlete_id, user_id) values ($1,$2)", [kid, PARENT]);
});

describe("families message the program", () => {
  it("a parent opens their own conversation (once)", async () => {
    thread = (await as(db, PARENT, () => db.query<{ id: string }>("select family_open_thread($1,$2) id", [ORG, kid]))).rows[0].id;
    const again = (await as(db, PARENT, () => db.query<{ id: string }>("select family_open_thread($1,$2) id", [ORG, kid]))).rows[0].id;
    expect(again).toBe(thread);
    await as(db, PARENT, () => db.query("select send_message($1, 'When is practice?')", [thread]));
  });
  it("someone who isn't the parent can't", async () => {
    await expect(as(db, STRANGER, () => db.query("select family_open_thread($1,$2)", [ORG, kid]))).rejects.toThrow(/parent/);
  });
  it("the family's message needs a reply", async () => {
    const r = await as(db, OWNER, () => db.query<{ id: string }>("select threads_needing_reply() id"));
    expect(r.rows.map((x) => x.id)).toContain(thread);
  });
});

describe("front desk", () => {
  it("only the server can post as the front desk", async () => {
    await expect(as(db, PARENT, () => db.query("select front_desk_post($1, 'hi', false)", [thread]))).rejects.toThrow();
  });
  it("an answered question no longer needs a coach", async () => {
    await db.query("select front_desk_post($1, 'Tuesday 5:00 at Sierra College.', false)", [thread]);
    const r = await as(db, OWNER, () => db.query<{ id: string }>("select threads_needing_reply() id"));
    expect(r.rows.map((x) => x.id)).not.toContain(thread);
  });
  it("is labelled in the conversation, and the parent sees it unread", async () => {
    const f = await as(db, PARENT, () => db.query<{ sender_id: string; sender_kind: string }>("select * from thread_feed($1)", [thread]));
    expect(f.rows.at(-1)).toMatchObject({ sender_id: FD, sender_kind: "Assistant" });
    const t = await as(db, PARENT, () => db.query<{ unread: boolean }>("select unread from my_threads() where id = $1", [thread]));
    expect(t.rows[0].unread).toBe(true);
  });
  it("a handoff lands in the coaches' needs-reply list until a coach answers", async () => {
    await as(db, PARENT, () => db.query("select send_message($1, 'Can I get a refund for January?')", [thread]));
    await db.query("select front_desk_post($1, 'I''ve passed this to the coaches.', true)", [thread]);
    let r = await as(db, OWNER, () => db.query<{ id: string }>("select threads_needing_reply() id"));
    expect(r.rows.map((x) => x.id)).toContain(thread);
    await as(db, OWNER, () => db.query("select send_message($1, 'Yes, done.')", [thread]));
    r = await as(db, OWNER, () => db.query<{ id: string }>("select threads_needing_reply() id"));
    expect(r.rows.map((x) => x.id)).not.toContain(thread);
  });
  it("sees this athlete's facts only, and not by families", async () => {
    const c = (await db.query<{ c: { athlete: { first_name: string; age: number }; program: string; recent: unknown[] } }>("select front_desk_context($1) c", [thread])).rows[0].c;
    expect(c.program).toBe("Game-Fit Loomis");
    expect(c.athlete.first_name).toBe("Ben");
    expect(c.recent.length).toBeGreaterThan(2);
    await expect(as(db, PARENT, () => db.query("select front_desk_context($1)", [thread]))).rejects.toThrow();
  });
});

describe("when the front desk steps in", () => {
  const ok = async (sender: string) => {
    const { ELIGIBLE_SQL } = await import("@/lib/front-desk");
    return (await db.query<{ ok: boolean }>(ELIGIBLE_SQL, [thread, sender, 30, FD, 15])).rows[0].ok;
  };
  it("stays out while a coach is answering, and never answers a coach", async () => {
    expect(await ok(PARENT)).toBe(false); // the owner replied a moment ago
    expect(await ok(OWNER)).toBe(false);
    await db.query("update messages set created_at = now() - interval '2 hours' where thread_id = $1", [thread]);
    expect(await ok(PARENT)).toBe(true);
    expect(await ok(STRANGER)).toBe(false);
  });
  it("is off when the owner turns it off", async () => {
    await db.query(`update orgs set features = features || '{"front_desk": false}' where id = $1`, [ORG]);
    expect(await ok(PARENT)).toBe(false);
    await db.query(`update orgs set features = features - 'front_desk' where id = $1`, [ORG]);
  });
});

describe("front desk answers", () => {
  it("parses a clean answer and treats anything else as a handoff", async () => {
    const { parseDesk } = await import("@/lib/front-desk");
    expect(parseDesk('{"reply":"Tuesday at 5.","handoff":false}')).toEqual({ reply: "Tuesday at 5.", handoff: false, reason: undefined });
    expect(parseDesk('Sure! {"reply":"Passing it on.","handoff":true,"reason":"refund"}')?.handoff).toBe(true);
    expect(parseDesk('{"reply":"No flag given"}')?.handoff).toBe(true);
    expect(parseDesk("not json")).toBeNull();
    expect(parseDesk('{"reply":""}')).toBeNull();
  });
});

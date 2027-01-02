import { describe, expect, it, beforeAll, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ asService: async () => [] }));
import { judge } from "@/lib/age-ai";

const kid = { first: "Camdyn", last: "Golart", birth: "2015-03-02" };
const ok = { document_type: "birth certificate", name_on_document: "Camdyn James Golart", birth_date: "2015-03-02", legible: true, appears_genuine: true };

describe("AI age judge", () => {
  it("approves a clean match, ignoring middle names", () => expect(judge(ok, kid).approve).toBe(true));
  it("fixes a registered birth date when a clean document shows the athlete is older", () => {
    const v = judge({ ...ok, birth_date: "2014-03-02" }, kid);
    expect(v.approve).toBe(true); expect(v.birth).toBe("2014-03-02"); expect(v.corrected).toBe("2015-03-02"); expect(v.note).toMatch(/corrected/);
  });
  it("sends a document that makes the athlete younger to a human", () => {
    const v = judge({ ...ok, birth_date: "2016-03-02" }, kid); expect(v.approve).toBe(false); expect(v.note).toMatch(/younger/);
  });
  it("never fixes a date when the name doesn't match", () => expect(judge({ ...ok, birth_date: "2014-03-02", name_on_document: "Casyn Golart" }, kid).approve).toBe(false));
  it("sends a different name to a human", () => expect(judge({ ...ok, name_on_document: "Casyn Golart" }, kid).approve).toBe(false));
  it("sends an unreadable or altered document to a human", () => {
    expect(judge({ ...ok, legible: false }, kid).approve).toBe(false);
    expect(judge({ ...ok, appears_genuine: false }, kid).approve).toBe(false);
  });
  it("needs a real date", () => expect(judge({ ...ok, birth_date: null }, kid).approve).toBe(false));
});

import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const P = "10000000-0000-0000-0000-0000000000d2";
let db: PGlite, kid6: string, kid10: string, lem: string;

describe("parent capture, grade plans, AI approve", () => {
  beforeAll(async () => {
    db = await makeDb();
    await addUser(db, P);
    const year = new Date().getMonth() >= 7 ? new Date().getFullYear() + 1 : new Date().getFullYear();
    const reg = async (first: string, gradYear: number) => (await as(db, P, () => db.query<{ id: string }>(
      "select register_athlete($1,$2,'Golart','2014-05-05',$3,'WR',null,null,'Pat Golart',true,true,'Pat','555-0100') id", [ORG, first, gradYear]))).rows[0].id;
    kid6 = await reg("Six", year + 6); // 6th grade
    kid10 = await reg("Ten", year + 2); // 10th grade
    lem = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week, min_grade, max_grade) values ($1,'Lem',20000,1,6,8) returning id", [ORG])).rows[0].id;
  });

  it("fills a blank or email profile name and phone from registration, never overwrites a real one", async () => {
    await db.query("update profiles set full_name = email, phone = null where id = $1", [P]);
    await as(db, P, () => db.query("select capture_parent_details('Pat Golart', '555-0100')"));
    let r = (await db.query<any>("select full_name, phone from profiles where id = $1", [P])).rows[0];
    expect(r.full_name).toBe("Pat Golart"); expect(r.phone).toBe("555-0100");
    await as(db, P, () => db.query("select capture_parent_details('Someone Else', '555-9999')"));
    r = (await db.query<any>("select full_name, phone from profiles where id = $1", [P])).rows[0];
    expect(r.full_name).toBe("Pat Golart"); expect(r.phone).toBe("555-0100");
  });

  it("a grades 6 to 8 plan accepts a 6th grader and refuses a 10th grader", async () => {
    await as(db, P, () => db.query("select choose_plan($1,$2)", [kid6, lem]));
    await expect(as(db, P, () => db.query("select choose_plan($1,$2)", [kid10, lem]))).rejects.toThrow(/grades 6 to 8/);
  });

  it("AI approval verifies the athlete and deletes the document", async () => {
    await as(db, P, () => db.query("select submit_age_document($1,'age','birth_certificate',$2,'image/png',null)", [kid6, Buffer.from("x")]));
    const id = (await db.query<{ id: string }>("select id from age_verifications where athlete_id = $1 and status='pending'", [kid6])).rows[0].id;
    expect((await db.query<{ ok: boolean }>("select age_ai_approve($1,'2014-05-05','Verified by AI') ok", [id])).rows[0].ok).toBe(true);
    const v = (await db.query<any>("select status, doc_data from age_verifications where id = $1", [id])).rows[0];
    expect(v.status).toBe("approved"); expect(v.doc_data).toBeNull();
    expect((await db.query<any>("select age_verified_at from athletes where id = $1", [kid6])).rows[0].age_verified_at).toBeTruthy();
  });
});

describe("plan seat caps", () => {
  it("a shared cap fills across plans and blocks the next family", async () => {
    const mk = async (n: string) => (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, seat_cap, seat_group) values ($1,$2,1000,1,'pool') returning id", [ORG, n])).rows[0].id;
    const a = await mk("PoolA"), b = await mk("PoolB");
    await as(db, P, () => db.query("select choose_plan($1,$2)", [kid10, a]));
    expect((await db.query<any>("select plan_full($1) f", [b])).rows[0].f).toBe(true);
    await expect(as(db, P, () => db.query("select choose_plan($1,$2)", [kid6, b]))).rejects.toThrow(/full/);
    // Coaches can still place an athlete past the limit on purpose (staff_add_membership sets this flag).
    const place = (flag: string) => db.query(`select set_config('request.jwt.claims', $1, false), set_config('prolyt.staff_placement', $2, false)`, [flag ? JSON.stringify({ sub: P }) : "", flag]);
    await place("1");
    await db.query("insert into memberships (athlete_id, plan_id) values ($1,$2)", [kid6, b]);
    await place("");
  });
});

describe("class-only plans", () => {
  it("a class-only member can't book the general schedule but can book their class", async () => {
    const U = "10000000-0000-0000-0000-0000000000d3";
    await addUser(db, U);
    const gy = new Date().getMonth() >= 7 ? new Date().getFullYear() + 7 : new Date().getFullYear() + 6;
    const kid = (await as(db, U, () => db.query<{ id: string }>(
      "select register_athlete($1,'Solo','Lem','2014-05-05',$2,'WR',null,null,'Pat Lem',true,true,'Pat','555-0100') id", [ORG, gy]))).rows[0].id;
    const plan = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week, class_only) values ($1,'ClassOnly',20000,1,true) returning id", [ORG])).rows[0].id;
    await as(db, U, () => db.query("select choose_plan($1,$2)", [kid, plan]));
    await db.query("update memberships set status='active' where athlete_id=$1", [kid]);
    const OWN = "10000000-0000-0000-0000-0000000000d4";
    await addUser(db, OWN);
    await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner')", [ORG, OWN]);
    const mk = async (title: string, price: number, planId: string | null) => {
      await as(db, OWN, () => db.query("select create_sessions($1,'group'::session_kind,'p',$2, now() + interval '2 days', 60, 'Field', $3, 40, $4, 1, $5)", [ORG, title, OWN, price, planId]));
      return (await db.query<{ id: string }>("select id from sessions where title = $1", [title])).rows[0].id;
    };
    const general = await mk("General", 0, null), lem = await mk("LemClass", 5000, plan);
    await expect(as(db, U, () => db.query("select book_session($1,$2)", [general, kid]))).rejects.toThrow(/own class only/);
    await as(db, U, () => db.query("select book_session($1,$2)", [lem, kid]));
  });
});

describe("adding Lem's class to a paid athlete", () => {
  it("lets a tiered member add a class-only plan, keeps the tiered plan as the main one, and refuses doubles", async () => {
    const U = "10000000-0000-0000-0000-0000000000d5";
    await addUser(db, U);
    const gy = new Date().getMonth() >= 7 ? new Date().getFullYear() + 7 : new Date().getFullYear() + 6;
    const kid = (await as(db, U, () => db.query<{ id: string }>(
      "select register_athlete($1,'Add','On','2014-05-05',$2,'WR',null,null,'Pat On',true,true,'Pat','555-0100') id", [ORG, gy]))).rows[0].id;
    const main = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week) values ($1,'MainTier',25000,2) returning id", [ORG])).rows[0].id;
    const cls = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, sessions_per_week, class_only, seat_group) values ($1,'AddonClass',20000,1,true,'addon') returning id", [ORG])).rows[0].id;
    const cls2 = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents, class_only, seat_group) values ($1,'AddonClass2',20000,true,'addon') returning id", [ORG])).rows[0].id;
    await as(db, U, () => db.query("select choose_plan($1,$2)", [kid, main]));
    await db.query("update memberships set status='active' where athlete_id=$1", [kid]);
    await as(db, U, () => db.query("select choose_plan($1,$2)", [kid, cls]));
    expect((await db.query<any>("select count(*)::int n from memberships where athlete_id=$1", [kid])).rows[0].n).toBe(2);
    expect((await db.query<any>("select plan from athlete_plan($1,$2)", [kid, ORG])).rows[0].plan).toBe("MainTier");
    await db.query("update memberships set status='active' where athlete_id=$1", [kid]);
    await expect(as(db, U, () => db.query("select choose_plan($1,$2)", [kid, cls2]))).rejects.toThrow(/already/);
    await expect(as(db, U, () => db.query("select choose_plan($1,$2)", [kid, main]))).rejects.toThrow(/already has a package/);
  });
});

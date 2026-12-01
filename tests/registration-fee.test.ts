import { describe, it, expect, beforeAll, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import { makeDb, addUser, as } from "./db";

vi.mock("server-only", () => ({}));
let db: PGlite;
const PARENT = "10000000-0000-0000-0000-000000000081";
const OWNER = "10000000-0000-0000-0000-000000000082";
const COACH = "10000000-0000-0000-0000-000000000083";
const ORG = "00000000-0000-0000-0000-0000000000a1";
const created: { args: any }[] = [];
const rows = async (sql: string, p?: unknown[]) => (await db.query(sql, p as unknown[])).rows;
vi.mock("../src/lib/db", () => ({
  asUser: async (_u: string, fn: (q: typeof rows) => Promise<unknown>) => fn(rows),
  asService: async (fn: (q: typeof rows) => Promise<unknown>) => fn(rows),
  dbMessage: (e: Error) => e.message,
}));
vi.mock("../src/lib/auth", () => ({ currentUserId: async () => PARENT }));
vi.mock("../src/lib/stripe", () => ({
  stripeConfigured: true,
  requestBase: () => "http://localhost",
  payRoute: (h: unknown) => h,
  stripe: () => ({ checkout: { sessions: { create: async (args: unknown) => { created.push({ args }); return { url: "https://stripe.test/pay" }; } } } }),
}));

let kid: string, starter: string, elite: string, ms: string;
const checkout = async () => {
  created.length = 0;
  const { GET } = await import("../src/app/api/stripe/checkout/route");
  const r = await (GET as unknown as (r: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/stripe/checkout?athlete_id=${kid}`));
  expect(r.status).toBe(303);
  return created[0].args as { line_items: { price_data: { unit_amount: number; recurring?: unknown; product_data: { name: string } } }[]; metadata: Record<string, string> };
};

beforeAll(async () => {
  db = await makeDb();
  // These checks are about the line items, which are the same either way; the platform flow needs no Stripe account of its own.
  await db.query("update orgs set payment_model = 'platform' where id = $1", [ORG]);
  for (const u of [PARENT, OWNER, COACH]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner'), ($1,$3,'coach'), ($1,$4,'guardian')", [ORG, OWNER, COACH, PARENT]);
  kid = (await db.query<{ id: string }>("insert into athletes (first_name,last_name,birth_date) values ('Reg','Fee','2012-01-15') returning id")).rows[0].id;
  await db.query("insert into guardians (athlete_id, user_id, is_primary) values ($1,$2,true)", [kid, PARENT]);
  await db.query("insert into program_athletes (org_id, athlete_id) values ($1,$2)", [ORG, kid]);
  starter = (await db.query<{ id: string }>("select id from plans where org_id=$1 and name='Starter'", [ORG])).rows[0].id;
  elite = (await db.query<{ id: string }>("select id from plans where org_id=$1 and name='Elite'", [ORG])).rows[0].id;
  ms = (await db.query<{ id: string }>("insert into memberships (athlete_id, plan_id) values ($1,$2) returning id", [kid, starter])).rows[0].id;
});

describe("registration fee", () => {
  it("Game-Fit Loomis ships with a $75 registration fee", async () => {
    expect((await db.query<{ c: number }>("select registration_fee_cents c from orgs where id=$1", [ORG])).rows[0].c).toBe(7500);
  });
  it("only the owner can change it, within $0 to $1,000", async () => {
    await expect(as(db, COACH, () => db.query("select set_registration_fee($1, 5000)", [ORG]))).rejects.toThrow(/Only the program owner/);
    await expect(as(db, PARENT, () => db.query("select set_registration_fee($1, 5000)", [ORG]))).rejects.toThrow(/Only the program owner/);
    await expect(as(db, OWNER, () => db.query("select set_registration_fee($1, 200000)", [ORG]))).rejects.toThrow(/\$1,000/);
    await as(db, OWNER, () => db.query("select set_registration_fee($1, 7500)", [ORG]));
    expect((await db.query<{ c: number }>("select registration_fee_cents c from orgs where id=$1", [ORG])).rows[0].c).toBe(7500);
    await as(db, OWNER, () => db.query("select set_registration_fee($1, 5000)", [ORG]));
  });
  it("first checkout is the monthly price plus a one-time $50, with the fee recorded in metadata", async () => {
    const a = await checkout();
    const monthly = a.line_items.find((l) => l.price_data.recurring);
    const once = a.line_items.filter((l) => !l.price_data.recurring);
    expect(monthly!.price_data.unit_amount).toBe(20000);
    expect(once.map((l) => l.price_data.unit_amount)).toEqual([5000]);
    expect(once[0].price_data.product_data.name).toMatch(/registration fee/);
    expect(a.metadata.registration_fee_cents).toBe("5000");
  });
  it("is not charged again once it has been paid, even on a different plan", async () => {
    await db.query("update memberships set status='canceled', registration_fee_cents=5000 where id=$1", [ms]);
    await db.query("insert into memberships (athlete_id, plan_id) values ($1,$2)", [kid, elite]);
    const a = await checkout();
    expect(a.line_items.filter((l) => !l.price_data.recurring)).toEqual([]);
    expect(a.metadata.registration_fee_cents).toBeUndefined();
  });
  it("an abandoned checkout (never paid) does not use up the fee", async () => {
    await db.query("update memberships set registration_fee_cents=null where id=$1", [ms]);
    const a = await checkout();
    expect(a.line_items.filter((l) => !l.price_data.recurring).map((l) => l.price_data.unit_amount)).toEqual([5000]);
  });
  it("when families cover the platform fee, the fee on the registration charge is shown too", async () => {
    await db.query("update orgs set fee_paid_by='family' where id=$1", [ORG]);
    const a = await checkout();
    const once = a.line_items.filter((l) => !l.price_data.recurring).map((l) => l.price_data.unit_amount);
    expect(once).toEqual([5000, 250]); // $50 plus 5% of it
    await db.query("update orgs set fee_paid_by='program' where id=$1", [ORG]);
  });
  it("no fee set means no extra line", async () => {
    await as(db, OWNER, () => db.query("select set_registration_fee($1, 0)", [ORG]));
    const a = await checkout();
    expect(a.line_items.filter((l) => !l.price_data.recurring)).toEqual([]);
  });
});

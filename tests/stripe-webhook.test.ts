import { describe, it, expect, beforeAll, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import { makeDb } from "./db";

vi.mock("server-only", () => ({}));
let db: PGlite;
vi.mock("../src/lib/db", () => ({
  asService: async (fn: (q: (sql: string, p?: unknown[]) => Promise<unknown[]>) => Promise<unknown>) =>
    fn(async (sql, p) => (await db.query(sql, p as unknown[])).rows),
}));
// Signature checking is Stripe's code; these tests are about what we do with a verified event.
let feeFor: (id: string) => Promise<unknown> = async () => ({ charge: { balance_transaction: { fee: 465 } } });
vi.mock("../src/lib/stripe", () => ({ stripe: () => ({ webhooks: { constructEvent: (body: string) => JSON.parse(body) }, invoices: { retrieve: (id: string) => feeFor(id) } }) }));

const ORG = "00000000-0000-0000-0000-0000000000a1";
let plan: string, ms: string;

const send = async (event: unknown) => {
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  const { POST } = await import("../src/app/api/stripe/webhook/route");
  const r = await POST(new NextRequest("http://localhost/api/stripe/webhook", { method: "POST", body: JSON.stringify(event), headers: { "stripe-signature": "x" } }));
  expect(r.status).toBe(200);
};
const state = async () => (await db.query<{ status: string }>("select status from memberships where id=$1", [ms])).rows[0].status;
const payments = async () => (await db.query<{ amount_cents: number; platform_fee_cents: number; status: string }>("select amount_cents, platform_fee_cents, status from payments where membership_id=$1", [ms])).rows;
const feeOf = async (inv: string) => (await db.query<{ f: number | null }>("select processing_fee_cents f from payments where stripe_invoice_id=$1", [inv])).rows[0].f;

beforeAll(async () => {
  db = await makeDb();
  plan = (await db.query<{ id: string }>("insert into plans (org_id, name, price_cents) values ($1,'Monthly',15000) returning id", [ORG])).rows[0].id;
  const kid = (await db.query<{ id: string }>("insert into athletes (first_name,last_name,birth_date) values ('Hook','Test','2012-01-15') returning id")).rows[0].id;
  ms = (await db.query<{ id: string }>("insert into memberships (athlete_id, plan_id) values ($1,$2) returning id", [kid, plan])).rows[0].id;
});

describe("stripe webhook: membership lifecycle", () => {
  it("checkout completion activates the membership", async () => {
    await send({ id: "evt_1", type: "checkout.session.completed", data: { object: { id: "cs_1", subscription: "sub_1", payment_status: "paid", metadata: { membership_id: ms, org_id: ORG, registration_fee_cents: "5000" } } } });
    expect(await state()).toBe("active");
    expect((await db.query<{ r: number | null }>("select registration_fee_cents r from memberships where id=$1", [ms])).rows[0].r).toBe(5000);
    expect((await db.query<{ s: string }>("select stripe_subscription_id s from memberships where id=$1", [ms])).rows[0].s).toBe("sub_1");
  });
  it("records a payment from an invoice in the older API shape (invoice.subscription)", async () => {
    await send({ id: "evt_2", type: "invoice.paid", data: { object: { id: "in_old", subscription: "sub_1", amount_paid: 15000, lines: { data: [{ period: { end: 1800000000 } }] } } } });
    expect(await payments()).toEqual([{ amount_cents: 15000, platform_fee_cents: expect.any(Number), status: "paid" }]);
  });
  it("records a payment from an invoice in the newer API shape (invoice.parent.subscription_details)", async () => {
    await send({ id: "evt_3", type: "invoice.paid", data: { object: { id: "in_new", parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } }, amount_paid: 15000, lines: { data: [{ period: { end: 1802600000 } }] } } } });
    expect((await payments()).length).toBe(2);
  });
  it("keeps Stripe's actual card fee for the payout; if it can't be read, leaves it empty so the payout estimates", async () => {
    expect(await feeOf("in_old")).toBe(465);
    feeFor = async () => { throw new Error("stripe down"); };
    await send({ id: "evt_8", type: "invoice.paid", data: { object: { id: "in_nofee", subscription: "sub_1", amount_paid: 15000, lines: { data: [] } } } });
    expect(await feeOf("in_nofee")).toBeNull();
    feeFor = async () => ({ charge: { balance_transaction: { fee: 465 } } });
    await db.query("delete from payments where stripe_invoice_id='in_nofee'");
  });
  it("a retried event never double counts", async () => {
    await send({ id: "evt_3", type: "invoice.paid", data: { object: { id: "in_new", parent: { subscription_details: { subscription: "sub_1" } }, amount_paid: 15000, lines: { data: [] } } } });
    expect((await payments()).length).toBe(2);
  });
  it("a failed renewal marks the membership past due in either shape, and the next payment restores it", async () => {
    await send({ id: "evt_4", type: "invoice.payment_failed", data: { object: { id: "in_f", parent: { subscription_details: { subscription: "sub_1" } } } } });
    expect(await state()).toBe("past_due");
    await send({ id: "evt_5", type: "invoice.paid", data: { object: { id: "in_ok", subscription: "sub_1", amount_paid: 15000, lines: { data: [] } } } });
    expect(await state()).toBe("active");
    await send({ id: "evt_6", type: "invoice.payment_failed", data: { object: { id: "in_f2", subscription: "sub_1" } } });
    expect(await state()).toBe("past_due");
  });
  it("cancelling the subscription cancels the membership", async () => {
    await send({ id: "evt_7", type: "customer.subscription.deleted", data: { object: { id: "sub_1" } } });
    expect(await state()).toBe("canceled");
  });
  it("the family-paid service fee is split out of what was charged", async () => {
    const { feeOfCharged } = await import("../src/lib/fees");
    expect(feeOfCharged(15300, "family", 200)).toBe(300);
    expect(feeOfCharged(15000, "program", 200)).toBe(300);
  });
});

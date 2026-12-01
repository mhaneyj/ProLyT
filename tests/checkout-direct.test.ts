import { describe, it, expect, vi, beforeEach } from "vitest";

const create = vi.fn(async () => ({ url: "https://checkout.stripe.test/s" }));
let billFrom: string | null = null;
let charge: { direct: boolean; account: string | null; ready: boolean } = { direct: true, account: "acct_A2E", ready: true };

vi.mock("@/lib/auth", () => ({ currentUserId: async () => "u1" }));
vi.mock("@/lib/program-charge", () => ({ programCharge: async () => charge, onAccount: (c: typeof charge) => (c.direct && c.account ? { stripeAccount: c.account } : undefined) }));
vi.mock("@/lib/stripe", () => ({
  stripeConfigured: true,
  requestBase: () => "https://app.test",
  payRoute: <T,>(h: T) => h,
  stripe: () => ({ checkout: { sessions: { create } } }),
}));
vi.mock("@/lib/db", () => ({
  dbMessage: (e: unknown) => String(e),
  asService: async () => [],
  asUser: async (_u: string, fn: (q: (sql: string) => Promise<unknown[]>) => Promise<unknown>) =>
    fn(async (sql: string) => {
      if (sql.includes("from memberships ms")) return [{ membership_id: "m1", org_id: "o1", program: "Game-Fit Loomis", plan: "Standard", price_cents: 20000, first_name: "Sam", email: "p@x.test", reg: 5000, sib: 0, reg_paid: false, bill_from: billFrom }];
      if (sql.includes("age_verifications")) return [{ need: false }];
      if (sql.includes("has_feature")) return [{ enabled: true, paid_by: "program" }];
      return [];
    }),
}));

import { GET } from "../src/app/api/stripe/checkout/route";

const call = () => (GET as unknown as (r: unknown) => Promise<Response>)({ nextUrl: new URL("https://app.test/api/stripe/checkout?athlete_id=a1"), headers: new Headers() });

describe("membership checkout for a program paid directly", () => {
  beforeEach(() => { billFrom = null; create.mockClear(); charge = { direct: true, account: "acct_A2E", ready: true }; });

  it("charges on the program's own Stripe account and takes ProLyt's fee as an application fee", async () => {
    const res = await call();
    expect(res.headers.get("location")).toBe("https://checkout.stripe.test/s");
    const [params, opts] = create.mock.calls[0] as unknown as [Record<string, any>, Record<string, string>];
    expect(opts).toEqual({ stripeAccount: "acct_A2E" });
    expect(params.mode).toBe("subscription");
    expect(params.subscription_data.application_fee_percent).toBe(5);
    expect(params.subscription_data.metadata.membership_id).toBe("m1");
    // membership plus the one-time registration fee, nothing extra for the program-paid fee
    expect(params.line_items.map((l: any) => l.price_data.unit_amount)).toEqual([20000, 5000]);
  });

  it("does not open Stripe until the program's account is ready", async () => {
    charge = { direct: true, account: null, ready: false };
    const res = await call();
    expect(create).not.toHaveBeenCalled();
    expect(decodeURIComponent(res.headers.get("location") ?? "")).toMatch(/finishing its payment setup/);
  });

  it("a program on the older flow charges ProLyt's own account with no application fee", async () => {
    charge = { direct: false, account: null, ready: true };
    await call();
    const [params, opts] = create.mock.calls[0] as unknown as [Record<string, any>, unknown];
    expect(opts).toBeUndefined();
    expect(params.subscription_data.application_fee_percent).toBeUndefined();
  });

  it("starts monthly billing on the program's date but still charges registration now", async () => {
    billFrom = "2999-01-01";
    await call();
    const [params] = create.mock.calls[0] as unknown as [Record<string, any>];
    expect(params.subscription_data.trial_end).toBe(Date.parse("2999-01-01T08:00:00Z") / 1000);
    expect(params.line_items.map((l: any) => l.price_data.unit_amount)).toEqual([20000, 5000]);
  });

  it("bills right away once the start date has passed", async () => {
    billFrom = "2000-01-01";
    await call();
    const [params] = create.mock.calls[0] as unknown as [Record<string, any>];
    expect(params.subscription_data.trial_end).toBeUndefined();
  });
});

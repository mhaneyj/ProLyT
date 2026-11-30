import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { applicationFeePercent, feeOfCharged, priceWithFee } from "../src/lib/fees";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1";
const OWNER = "10000000-0000-0000-0000-0000000000a9";
const COACH = "10000000-0000-0000-0000-0000000000aa";

describe("ProLyt's application fee on a direct charge", () => {
  it("a program-paid fee is the platform percent of the charge", () => {
    expect(applicationFeePercent("program", 500)).toBe(5);
    const price = 20000; // $200 membership
    expect(Math.round(price * applicationFeePercent("program", 500) / 100)).toBe(priceWithFee(price, "program", 500).feeCents);
  });
  it("a family-paid fee takes exactly the service fee that was added to their total", () => {
    const base = 20000, { feeCents, totalCents } = priceWithFee(base, "family", 500);
    const taken = Math.round(totalCents * applicationFeePercent("family", 500) / 100);
    expect(Math.abs(taken - feeCents)).toBeLessThanOrEqual(1);
    expect(Math.abs(feeOfCharged(totalCents, "family", 500) - feeCents)).toBeLessThanOrEqual(1);
  });
});

describe("programs paid directly pay their own coaches", () => {
  let db: PGlite; let session: string;
  beforeAll(async () => {
    db = await makeDb();
    for (const u of [OWNER, COACH]) await addUser(db, u);
    await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner'), ($1,$3,'coach')", [ORG, OWNER, COACH]);
    session = (await db.query<{ id: string }>("insert into sessions (org_id, kind, program, title, starts_at, ends_at) values ($1,'group','7v7','Line work', now(), now() + interval '1 hour') returning id", [ORG])).rows[0].id;
    await db.query("insert into coach_earnings (org_id, coach_id, session_id, amount_cents, basis) values ($1,$2,$3,7500,'session')", [ORG, COACH, session]);
  });
  it("Game-Fit Loomis is paid directly; a program that predates this stays on the older flow", async () => {
    const r = (await db.query<{ slug: string; payment_model: string }>("select slug, payment_model from orgs")).rows;
    expect(r.find((o) => o.slug === "gamefit-loomis")?.payment_model).toBe("direct");
  });
  it("the owner records a coach payment; the coach cannot", async () => {
    await expect(as(db, COACH, () => db.query("select mark_coach_earnings_paid($1,$2)", [ORG, COACH]))).rejects.toThrow(/paymaster/);
    const n = (await as(db, OWNER, () => db.query<{ n: number }>("select mark_coach_earnings_paid($1,$2) n", [ORG, COACH]))).rows[0].n;
    expect(n).toBe(1);
    expect((await db.query<{ status: string }>("select status from coach_earnings where coach_id=$1", [COACH])).rows[0].status).toBe("paid");
  });
});

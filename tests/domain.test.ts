import { describe, it, expect } from "vitest";
import { settleWeek } from "../src/lib/domain/settlement";
import { improvement, bestOfficial } from "../src/lib/domain/metrics";
import { ageOn } from "../src/lib/domain/format";
import { checkBrandColor, contrast, themeVars } from "../src/lib/domain/brand";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { DEMO_SEED_SQL } from "../src/lib/demo-seed";

describe("weekly settlement: Stripe card fees", () => {
  it("passes Stripe's card fee on to the program so ProLyt never loses money on a payment", async () => {
    const { estimateProcessingCents, feeOfCharged } = await import("../src/lib/fees");
    const charged = 20000; // a $200 membership, program covers the 2% fee
    const processing = estimateProcessingCents(charged);
    expect(processing).toBe(610);
    const s = settleWeek({ collectedCents: charged, feeBps: 0, feeCents: feeOfCharged(charged, "program", 200), processingCents: processing, coaches: [], earnings: [] });
    expect(s.platformFeeCents).toBe(400);
    expect(s.programPayoutCents).toBe(20000 - 400 - 610);
    // what ProLyt keeps after paying Stripe: its fee, never negative
    expect(charged - processing - s.programPayoutCents).toBe(400);
  });
  it("takes card fees out before paying coaches, and from carried money too", () => {
    const s = settleWeek({ collectedCents: 1000, feeBps: 0, processingCents: 330, carryCents: 0,
      coaches: [{ id: "lem", stripeAccountId: "acct_lem", payoutsEnabled: true }],
      earnings: [{ id: "1", coachId: "lem", amountCents: 700, status: "pending" }] });
    expect(s.coachTransfers).toEqual([]); // 1000 - 330 = 670 < 700, so the coach waits
    expect(s.programPayoutCents).toBe(670);
  });
  it("estimates nothing for a zero charge", async () => {
    const { estimateProcessingCents } = await import("../src/lib/fees");
    expect(estimateProcessingCents(0)).toBe(0);
  });
});

describe("weekly settlement", () => {
  const coaches = [
    { id: "lem", stripeAccountId: "acct_lem", payoutsEnabled: true },
    { id: "marco", stripeAccountId: null, payoutsEnabled: false },
  ];
  it("pays ready coaches, holds unready ones, skips payroll and paid", () => {
    const s = settleWeek({
      collectedCents: 100000, feeBps: 500, coaches,
      earnings: [
        { id: "1", coachId: "lem", amountCents: 7000, status: "pending" },
        { id: "2", coachId: "lem", amountCents: 14000, status: "pending" },
        { id: "3", coachId: "lem", amountCents: 14000, status: "paid" },
        { id: "4", coachId: "marco", amountCents: 14000, status: "pending" },
        { id: "5", coachId: "josh", amountCents: 14000, status: "payroll" },
      ],
    });
    expect(s.coachTransfers).toEqual([{ coachId: "lem", destination: "acct_lem", amountCents: 21000, earningIds: ["1", "2"] }]);
    expect(s.held).toEqual([{ coachId: "marco", amountCents: 14000, reason: "Coach hasn't finished payout setup" }]);
    expect(s.platformFeeCents).toBe(5000);
    expect(s.programCents).toBe(100000 - 5000 - 21000);
  });
  it("holds a coach whose pay is more than has come in, instead of failing the run", () => {
    const s = settleWeek({ collectedCents: 1000, feeBps: 0, coaches,
      earnings: [{ id: "1", coachId: "lem", amountCents: 7000, status: "pending" }] });
    expect(s.coachTransfers).toEqual([]);
    expect(s.held).toEqual([{ coachId: "lem", amountCents: 7000, reason: "Waiting for more membership payments to come in" }]);
    expect(s.programCents).toBe(1000);
  });
  it("pays a coach from money carried over from earlier weeks", () => {
    const s = settleWeek({ collectedCents: 0, feeBps: 0, carryCents: 30000, coaches,
      earnings: [{ id: "1", coachId: "lem", amountCents: 14000, status: "pending" }] });
    expect(s.coachTransfers).toHaveLength(1);
    expect(s.programCents).toBe(-14000);
    expect(s.programPayoutCents).toBe(16000);
  });
  it("never sends the program a negative amount", () => {
    const s = settleWeek({ collectedCents: 0, feeBps: 0, carryCents: 14000, coaches,
      earnings: [{ id: "1", coachId: "lem", amountCents: 14000, status: "pending" }] });
    expect(s.programPayoutCents).toBe(0);
  });
});

describe("metrics", () => {
  it("treats a faster 40 as an improvement", () => {
    expect(improvement("40yd", 5.42, 5.21)).toEqual({ better: expect.closeTo(0.21, 5), text: "−0.21s" });
    expect(improvement("sled_lb", 255, 315).text).toBe("+60 lb");
  });
  it("ignores self-reported numbers for official bests", () => {
    expect(bestOfficial("bench_reps", [{ value: 30, source: "self_reported" }])).toBeNull();
    expect(bestOfficial("40yd", [{ value: 5.4, source: "coach_logged" }, { value: 4.4, source: "self_reported" }])).toBe(5.4);
  });
  it("computes age correctly around birthdays", () => {
    expect(ageOn("2014-06-15", new Date("2026-06-14"))).toBe(11);
    expect(ageOn("2014-06-15", new Date("2026-06-15"))).toBe(12);
  });
});

describe("demo data", () => {
  it("loads cleanly on top of the real schema", async () => {
    const db = new PGlite();
    await db.exec(readFileSync("db/00_auth.sql", "utf8"));
    await db.exec(readFileSync("db/01_schema.sql", "utf8"));
    await db.exec(readFileSync("db/02_seed.sql", "utf8"));
    const { applyMigrations, pgliteExec } = await import("../src/lib/migrations");
    await applyMigrations(pgliteExec(db as never), process.cwd());
    await db.exec(DEMO_SEED_SQL);
    // The demo's own sessions (Game-Fit's posted winter schedule comes from a migration, not the demo).
    const r = await db.query<{ n: number }>("select count(*)::int n from sessions where title not in ('Coach Lem''s class', 'Team training', 'Game-Fit Loomis Camp')");
    expect(r.rows[0].n).toBe(12);
  });
});

describe("brand colors", () => {
  it("accepts Del Oro gold and bright colors, rejects ones invisible on black", () => {
    expect(checkBrandColor("#F8C40A")).toBeNull();
    expect(checkBrandColor("#3EC1F3")).toBeNull();
    expect(checkBrandColor("#101010")).toMatch(/too dark/);
    expect(checkBrandColor("#0A1F44")).toMatch(/too dark/); // navy
    expect(checkBrandColor("red")).toMatch(/like #F8C40A/);
  });
  it("picks readable button text for any accepted color", () => {
    for (const c of ["#F8C40A", "#3EC1F3", "#E03A3E", "#9B5DE5", "#FFFFFF", "#22C55E"]) {
      const v = themeVars(c);
      expect(contrast(v["--color-gold"], v["--color-on-gold"])).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("program web addresses on prolyt.com", () => {
  // slugForHost is pure; import it without the server-only page helpers
  it("maps addresses to programs", async () => {
    const { slugForHost } = await import("../src/lib/org-host");
    const r = "prolyt.com";
    expect(slugForHost("prolyt.com", r, null)).toBeNull();
    expect(slugForHost("www.prolyt.com", r, null)).toBeNull();
    expect(slugForHost("gamefit-loomis.prolyt.com", r, null)).toBe("gamefit-loomis");
    expect(slugForHost("api.prolyt.com", r, null)).toBeNull();
    expect(slugForHost("a.b.prolyt.com", r, null)).toBeNull();
    expect(slugForHost("evilprolyt.com", r, null)).toBe("gamefit-loomis"); // not a subdomain → fallback, never "evil"
    expect(slugForHost("prolyt-abc.vercel.app", r, "gamefit-loomis")).toBe("gamefit-loomis");
    const { isPlatformHost } = await import("../src/lib/org-host");
    expect(isPlatformHost("app.game-fitloomis.com", r)).toBe(false); // looked up as a program domain
    expect(isPlatformHost("gamefit-loomis.prolyt.com", r)).toBe(true);
  });
});

describe("metric catalog", () => {
  it("code matches the database catalog", async () => {
    const { readFileSync } = await import("node:fs");
    const { METRICS } = await import("../src/lib/domain/metrics");
    const sql = ["0008_athlete_record.sql", "0014_showcase.sql", "0040_hockey.sql"].map((f) => readFileSync(`db/migrations/${f}`, "utf8")).join("\n");
    for (const [k, m] of Object.entries(METRICS)) {
      const esc = (x: string | number) => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const row = new RegExp(`\\('${esc(k)}', '${esc(m.label)}', '${esc(m.short)}', '${esc(m.unit)}', ${m.lowerIsBetter}, ${m.decimals}, ${esc(m.lo)}, ${esc(m.hi)}, '${m.kind}'`);
      expect(sql, k).toMatch(row);
    }
  });
});

describe("showcase", () => {
  it("features speed first, prefers official numbers, labels self-reported ones", async () => {
    const { showcase } = await import("../src/lib/domain/metrics");
    const r = (metric: string, value: number, source: "coach_logged" | "self_reported" | "verified_event") => ({ metric, value, source, recorded_at: "2026-10-01" });
    const s = showcase([r("40yd", 4.9, "coach_logged"), r("40yd", 4.5, "self_reported"), r("100m", 11.6, "self_reported"), r("vertical", 28, "coach_logged"),
      r("vertical", 30, "coach_logged"), r("bench_max", 225, "coach_logged"), r("broad", 100, "coach_logged")]);
    expect(s.featured.map((f) => [f.metric, f.value, f.official])).toEqual([["40yd", 4.9, true], ["100m", 11.6, false], ["vertical", 30, true], ["broad", 100, true]]);
    expect(s.rest.map((f) => f.metric)).toEqual(["bench_max"]);
  });
  it("respects the athlete's picks, ignoring ones with no number", async () => {
    const { showcase } = await import("../src/lib/domain/metrics");
    const s = showcase([{ metric: "bench_max", value: 225, source: "coach_logged", recorded_at: "2026-10-01" }, { metric: "40yd", value: 5, source: "coach_logged", recorded_at: "2026-10-01" }], ["bench_max", "squat_max"]);
    expect(s.featured.map((f) => f.metric)).toEqual(["bench_max"]);
    expect(s.rest.map((f) => f.metric)).toEqual(["40yd"]);
  });
});

describe("event divisions", () => {
  it("describes rules in plain English and builds presets", async () => {
    const { PRESETS, ruleText } = await import("../src/lib/domain/events");
    const age = PRESETS.age7v7.build("2027-03-06");
    expect(age.map((d) => d.name)).toEqual(["8U", "10U", "12U", "14U", "15U", "High School"]);
    expect(ruleText(age[3])).toBe("14 or younger on Jan 1, 2027 · Up to 30 players");
    expect(ruleText(age[5])).toBe("High school · No seniors · Up to 30 players");
    expect(ruleText(PRESETS.ageOrGrade.build("2027-03-06")[1])).toBe("12 or younger on Jan 1, 2027, or 6th grade or lower · Up to 30 players");
    expect(ruleText(PRESETS.girls.build("2027-03-06")[0])).toContain("Girls");
  });
});

import { slugify, weekly } from "../src/lib/domain/trainers";
describe("trainers", () => {
  it("makes clean profile addresses", () => {
    expect(slugify("Coach Tee Smith")).toBe("coach-tee-smith");
    expect(slugify("  Lem  Adams!! ")).toBe("lem-adams");
    expect(slugify("Jo")).toMatch(/^jo-[a-z0-9]{1,4}$/);
  });
  it("repeats weekly, capped at 12", () => {
    const d = new Date("2027-03-02T23:00:00Z");
    expect(weekly(d, 3).map((x) => x.toISOString())).toEqual(["2027-03-02T23:00:00.000Z", "2027-03-09T23:00:00.000Z", "2027-03-16T23:00:00.000Z"]);
    expect(weekly(d, 50)).toHaveLength(12);
  });
});

import { feeOfCharged, priceWithFee } from "../src/lib/fees";
describe("platform fee", () => {
  it("program covers it: family pays the price; fee comes out of the payout", () => {
    expect(priceWithFee(10000, "program", 200)).toEqual({ feeCents: 200, totalCents: 10000 });
    expect(feeOfCharged(10000, "program", 200)).toBe(200);
  });
  it("family covers it: added to their total, and recovered exactly on renewals", () => {
    expect(priceWithFee(10000, "family", 200)).toEqual({ feeCents: 200, totalCents: 10200 });
    expect(feeOfCharged(10200, "family", 200)).toBe(200);
    expect(priceWithFee(14900, "family", 200)).toEqual({ feeCents: 298, totalCents: 15198 });
  });
});

import { computeRating, nextGoal, positionGroup, scoreCoach, scoreTest } from "../src/lib/domain/rating";

describe("player rating", () => {
  it("scores tests against age: typical 70, elite 90, faster is better for times", () => {
    expect(scoreTest("40yd", 5.6, 14)).toBe(70);
    expect(scoreTest("40yd", 5.1, 14)).toBe(90);
    expect(scoreTest("40yd", 5.1, 18)).toBeLessThan(scoreTest("40yd", 5.1, 14)!); // same time is less impressive older
    expect(scoreTest("vertical", 26, 14)).toBe(90);
    expect(scoreTest("40yd", 3.0, 14)).toBe(99);  // clamped
    expect(scoreTest("40yd", 12, 14)).toBe(40);
    expect(scoreTest("wingspan_in", 70, 14)).toBeNull();
  });
  it("maps coach ratings 1–10 onto 40–99", () => {
    expect(scoreCoach(1)).toBe(40);
    expect(scoreCoach(10)).toBe(99);
  });
  it("reads positions", () => {
    expect(positionGroup("WR/DB")).toBe("WR");
    expect(positionGroup("Center")).toBe("OL");
    expect(positionGroup("OLB")).toBe("LB");
    expect(positionGroup(null)).toBe("ATH");
  });
  it("needs 3 attributes for an OVR, blends coach ratings, and weighs by position", () => {
    expect(computeRating({ age: 14, position: "WR", tests: [{ metric: "40yd", value: 5.1 }], coach: { iq: 6 } }).ovr).toBeNull();
    const wr = computeRating({ age: 14, position: "WR", tests: [{ metric: "40yd", value: 5.1 }, { metric: "pro_agility", value: 4.5 }], coach: { str: 1 } });
    const ol = computeRating({ age: 14, position: "OL", tests: [{ metric: "40yd", value: 5.1 }, { metric: "pro_agility", value: 4.5 }], coach: { str: 1 } });
    expect(wr.ovr!).toBeGreaterThan(ol.ovr!); // a fast, weak player rates higher at WR than at OL
    expect(ol.trench).toBe(true);
    const both = computeRating({ age: 14, position: "WR", tests: [{ metric: "40yd", value: 5.6 }], coach: { spd: 10 } });
    expect(both.attrs.find((a) => a.key === "spd")).toMatchObject({ value: 79, source: "both" });
  });
  it("suggests the test that moves OVR the most", () => {
    const g = nextGoal({ age: 14, position: "WR", tests: [{ metric: "40yd", value: 5.6 }, { metric: "bench_max", value: 115 }], coach: { tec: 5 } });
    expect(g?.metric).toBe("40yd");
    expect(g!.target).toBeLessThan(5.6);
  });
});

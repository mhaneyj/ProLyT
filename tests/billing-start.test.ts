import { describe, expect, it } from "vitest";
import { billingDay, firstBillingAt } from "@/lib/domain/billing-start";
import { previewWatermark } from "@/lib/domain/watermark";
import { normalizeEmail } from "@/lib/session";
import sharp from "sharp";

const at = (s: string) => Date.parse(s);
const day = (now: string) => { const t = firstBillingAt("2027-01-01", at(now)); return t === null ? null : billingDay(t); };

describe("first monthly payment", () => {
  it("is January 1 for families who sign up ahead of it", () => {
    expect(day("2026-12-10T12:00:00-08:00")).toBe("January 1, 2027");
    expect(day("2026-12-29T09:00:00-08:00")).toBe("January 1, 2027"); // used to charge the first month on the spot
  });
  it("never comes before January 1 for the last two days, and always leaves Stripe its 48 hours", () => {
    for (const now of ["2026-12-30T09:00:00-08:00", "2026-12-31T23:59:00-08:00"]) {
      const t = firstBillingAt("2027-01-01", at(now))!;
      expect(t).toBeGreaterThanOrEqual(at("2027-01-01T00:00:00-08:00") / 1000);
      expect(t - at(now) / 1000).toBeGreaterThan(48 * 3600);
    }
    expect(day("2026-12-31T12:00:00-08:00")).toBe("January 2, 2027");
  });
  it("is at checkout once the date has passed, or if there is none", () => {
    expect(day("2027-01-01T00:00:01-08:00")).toBeNull();
    expect(firstBillingAt(null)).toBeNull();
  });
});

describe("card preview watermark", () => {
  it("marks the picture without needing any font", async () => {
    const svg = previewWatermark(420, 588);
    expect(svg).not.toMatch(/<text|font/);
    const { channels } = await sharp(Buffer.from(svg)).stats();
    expect(channels[3].mean).toBeGreaterThan(3);
  });
});

describe("sign-in email check", () => {
  it("cleans up stray characters", () => expect(normalizeEmail(" Pat.O'Neil+kids@Example.co.uk,\u200b ")).toBe("pat.o'neil+kids@example.co.uk"));
  it("refuses what the email service would refuse", () => {
    for (const bad of ["pat@example..com", "pat@example", "pat..lee@example.com", "pat@exam,ple.com", "<pat@example.com>", "pät@example.com", "pat@-example.com"]) expect(normalizeEmail(bad)).toBeNull();
  });
});

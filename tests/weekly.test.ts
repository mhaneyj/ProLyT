import { describe, it, expect } from "vitest";
import { weeklyLines } from "@/lib/weekly";

const base = { first: "Jake", attended: 3, makeups: 0, notes: [], results: [], next: [] };
describe("weekly email lines", () => {
  it("calls out a personal best only when it beats a prior result", () => {
    const L = weeklyLines({ ...base, results: [
      { metric: "40yd", value: 5.21, prior_min: 5.4, prior_max: 5.9 },   // faster: PB
      { metric: "vertical", value: 20, prior_min: 18, prior_max: 22 },  // lower than best: not a PB
      { metric: "40yd", value: 5.5, prior_min: null, prior_max: null }, // first ever: not a PB
    ] }, "Game-Fit Loomis");
    expect(L.pbs).toHaveLength(1);
    expect(L.pbs[0]).toBe("40-yard dash: 5.21s (was 5.40s)");
    expect(L.tests).toHaveLength(2);
    expect(L.subject).toBe("Jake set a personal best this week");
    expect(L.summary).toBe("Jake trained 3 times this week and set 1 personal best.");
  });
  it("plain week, notes and make-ups", () => {
    const L = weeklyLines({ ...base, attended: 1, makeups: 1, notes: [{ coach: "Coach Lem", body: "Great effort on get-offs.", focus: "Inside hands" }] }, "Game-Fit Loomis");
    expect(L.subject).toBe("Jake's week at Game-Fit Loomis");
    expect(L.summary).toBe("Jake trained 1 time this week.");
    expect(L.notes[0]).toBe("Coach Lem: Great effort on get-offs. Next focus: Inside hands.");
    expect(L.makeups).toMatch(/1 make-up session/);
  });
  it("ignores unknown metrics", () => {
    expect(weeklyLines({ ...base, results: [{ metric: "nope", value: 1, prior_min: 2, prior_max: 2 }] }, "X").pbs).toHaveLength(0);
  });
});

import { blockTimes, nightMinutes, STARTER_BLOCKS } from "@/lib/domain/practice";
describe("practice block times", () => {
  it("stations run together and the night moves on after the longest", () => {
    const b = [{ minutes: 10 }, { minutes: 40 }, { minutes: 30, with_prev: true }, { minutes: 20 }];
    expect(nightMinutes(b)).toBe(70);
    const t = blockTimes("2027-01-06T01:00:00Z", b); // 5:00 PM Pacific
    expect(t.map((x) => x.from)).toEqual(["5:00 PM", "5:10 PM", "5:10 PM", "5:50 PM"]);
    expect(t[2].to).toBe("5:40 PM");
  });
  it("the starter night fits a 5 to 7 practice", () => expect(nightMinutes(STARTER_BLOCKS)).toBe(120));
});

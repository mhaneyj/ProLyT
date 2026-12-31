import { describe, it, expect } from "vitest";
import { parseDebrief } from "../src/lib/domain/debrief";

const roster = [
  { id: "t", first: "Tommy", last: "Kincade" },
  { id: "j", first: "Jake", last: "Reed" },
  { id: "a", first: "Ana", last: "Diaz" },
  { id: "a2", first: "Ana", last: "Moss" },
];

describe("debrief parser", () => {
  it("reads skill ratings and keeps the rest as the note", () => {
    const { items } = parseDebrief("Tommy first step four, hands three, keep his eyes up. Jake stance two still false stepping next focus his first step", roster);
    expect(items[0]).toMatchObject({ athleteId: "t", ratings: [{ skill: "first_step", rating: 4 }, { skill: "hands", rating: 3 }], note: "Keep his eyes up" });
    expect(items[1]).toMatchObject({ athleteId: "j", ratings: [{ skill: "stance", rating: 2 }], note: "Still false stepping", focus: "his first step" });
  });
  it("never invents a rating: numbers outside 1-5 or without a skill stay in the note", () => {
    const { items } = parseDebrief("Tommy had 3 good reps, tackling 7, effort is a five out of five", roster);
    expect(items[0].ratings).toEqual([{ skill: "effort", rating: 5, heard: "effort is a 5 out of 5" }]);
    expect(items[0].note).toContain("Had 3 good reps");
    expect(items[0].note).toContain("tackling 7");
  });
  it("needs a last name when two athletes share a first name", () => {
    const { items } = parseDebrief("Ana tackling four. Ana Moss tackling two", roster);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ athleteId: "a2", ratings: [{ skill: "tackling", rating: 2 }] });
  });
  it("a skill said twice keeps the last number", () => {
    const { items } = parseDebrief("Jake hands two actually hands three", roster);
    expect(items[0].ratings).toEqual([{ skill: "hands", rating: 3, heard: "hands 3" }]);
  });
});

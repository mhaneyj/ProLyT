/** Game-Fit style age groups. A team whose name starts with the group's name receives its athletes. */
export const AGE_GROUPS = [
  { key: "youth", name: "Youth", range: "7–10", min: 0, max: 10 },
  { key: "middle", name: "Middle", range: "11–13", min: 11, max: 13 },
  { key: "high-school", name: "High School", range: "14+", min: 14, max: 99 },
] as const;

export const groupForAge = (age: number) => AGE_GROUPS.find((g) => age >= g.min && age <= g.max) ?? AGE_GROUPS[0];

/** The team that matches an age group, by name (case-insensitive prefix). */
export const teamForGroup = (teams: { id: string; name: string }[], group: (typeof AGE_GROUPS)[number]) =>
  teams.find((t) => t.name.toLowerCase().startsWith(group.name.toLowerCase())) ?? null;

export const SHIRT_SIZES = ["Youth S", "Youth M", "Youth L", "Youth XL", "Adult S", "Adult M", "Adult L", "Adult XL", "Adult 2XL"] as const;
export const isShirtSize = (s: unknown): s is (typeof SHIRT_SIZES)[number] => typeof s === "string" && (SHIRT_SIZES as readonly string[]).includes(s);

import { SLOT_POSITIONS } from "./coach-slots";

/** Who a block is for: everyone, or one coach position group (the same groups coaches claim shifts in). */
export const BLOCK_GROUPS: Record<string, string> = { all: "Everyone", ...Object.fromEntries(Object.entries(SLOT_POSITIONS).filter(([k]) => k !== "general")) };
export const isBlockGroup = (g: unknown): g is string => typeof g === "string" && g in BLOCK_GROUPS;
export const groupLabel = (g: string) => BLOCK_GROUPS[g] ?? g;

/** Starter drills per group. The head coach can type any drill; these are just one tap away. */
export const DRILL_LIBRARY: Record<string, string[]> = {
  all: ["Dynamic warm-up", "High knees", "A-skips", "Carioca", "Form running", "Team stretch", "Conditioning", "Huddle and break"],
  speed: ["Sprint starts", "Wall drives", "Resisted sprints", "Flying 10s", "Pro agility", "L-drill", "Ladder"],
  qb: ["3-step drop", "5-step drop", "Footwork in the pocket", "Throwing on the move", "Read progression", "Ball security"],
  skill: ["Route release", "Stance and start", "Catching tree", "Ball security gauntlet", "Stalk block", "RB ball handoff"],
  defense: ["Backpedal and break", "Form tackle", "Pursuit angles", "Zone drops", "Press technique", "Strip drill"],
  trenches: ["Stance and get-off", "Board drill", "Pass set", "Hand placement", "Drive block", "Pull and kick", "Swim and rip", "Sled"],
  "7v7_10u": ["7v7 install", "7v7 scrimmage", "Red zone", "2-minute drill"],
  "7v7_12u": ["7v7 install", "7v7 scrimmage", "Red zone", "2-minute drill"],
  "7v7_14u": ["7v7 install", "7v7 scrimmage", "Red zone", "2-minute drill"],
};

export type Block = { minutes: number; title: string; grp: string; drills: string[]; focus?: string | null; with_prev?: boolean };

/**
 * Clock times for each block from the session start, in Pacific time. A block marked with_prev runs alongside the
 * block above it (position stations at the same time), so the night moves on after the longest of them.
 */
export function blockTimes(startIso: string, blocks: { minutes: number; with_prev?: boolean }[]) {
  const fmt = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });
  let groupStart = new Date(startIso).getTime(), groupEnd = groupStart;
  return blocks.map((b, i) => {
    if (i === 0 || !b.with_prev) groupStart = groupEnd;
    const end = groupStart + b.minutes * 60000;
    groupEnd = Math.max(groupEnd, end);
    return { from: fmt(groupStart), to: fmt(end) };
  });
}

/** Total length of the night, counting blocks that run alongside each other once. */
export function nightMinutes(blocks: { minutes: number; with_prev?: boolean }[]) {
  let total = 0, group = 0;
  blocks.forEach((b, i) => {
    if (i === 0 || !b.with_prev) { total += group; group = 0; }
    group = Math.max(group, b.minutes);
  });
  return total + group;
}

/** A starting night the head coach can edit: warm-up, speed, position work, 7v7, finish. */
export const STARTER_BLOCKS: Block[] = [
  { minutes: 10, title: "Dynamic warm-up", grp: "all", drills: ["Dynamic warm-up", "Form running"] },
  { minutes: 15, title: "Speed", grp: "speed", drills: ["Sprint starts", "Pro agility"] },
  { minutes: 45, title: "Trenches", grp: "trenches", drills: ["Stance and get-off", "Pass set"] },
  { minutes: 45, title: "QB and skill", grp: "skill", drills: ["Route release", "Catching tree"], with_prev: true },
  { minutes: 45, title: "Defense", grp: "defense", drills: ["Backpedal and break", "Form tackle"], with_prev: true },
  { minutes: 45, title: "7v7", grp: "7v7_12u", drills: ["7v7 scrimmage"] },
  { minutes: 5, title: "Huddle and break", grp: "all", drills: ["Huddle and break"] },
];

// Position skills coaches rate 1 to 5, and the words a coach might say for each.
// The debrief parser only matches these exact phrases next to a number from 1 to 5: anything it
// isn't sure of is left out and shown to the coach, never guessed.

export type Skill = { key: string; label: string; say: string[] };
export type SkillGroup = { key: string; label: string; skills: Skill[] };

export const SKILL_GROUPS: SkillGroup[] = [
  { key: "line", label: "Line (OL, DL)", skills: [
    { key: "stance", label: "Stance", say: ["stance", "three point", "3 point"] },
    { key: "first_step", label: "First step", say: ["first step", "get off", "get-off", "takeoff"] },
    { key: "hands", label: "Hand placement", say: ["hands", "hand placement", "punch"] },
    { key: "pad_level", label: "Pad level", say: ["pad level", "pads", "leverage"] },
    { key: "finish", label: "Finish", say: ["finish", "drive", "motor"] },
  ] },
  { key: "qb", label: "Quarterback", skills: [
    { key: "qb_footwork", label: "Footwork", say: ["footwork", "drop", "feet"] },
    { key: "release", label: "Release", say: ["release", "throwing motion", "mechanics"] },
    { key: "accuracy", label: "Accuracy", say: ["accuracy", "ball placement"] },
    { key: "reads", label: "Reads", say: ["reads", "progressions", "decisions"] },
  ] },
  { key: "skill", label: "Skill (RB, WR, TE)", skills: [
    { key: "routes", label: "Route running", say: ["routes", "route running", "breaks"] },
    { key: "catching", label: "Catching", say: ["catching", "ball skills", "catch"] },
    { key: "burst", label: "Burst", say: ["burst", "explosion", "acceleration"] },
    { key: "ball_security", label: "Ball security", say: ["ball security", "carry"] },
  ] },
  { key: "defense", label: "Defense (LB, DB)", skills: [
    { key: "tackling", label: "Tackling", say: ["tackling", "tackle", "wrap up"] },
    { key: "pursuit", label: "Pursuit", say: ["pursuit", "angles"] },
    { key: "coverage", label: "Coverage", say: ["coverage", "backpedal", "man coverage"] },
    { key: "eyes", label: "Eyes and reads", say: ["eyes", "key reads"] },
  ] },
  { key: "all", label: "Everyone", skills: [
    { key: "effort", label: "Effort", say: ["effort", "hustle", "compete"] },
    { key: "coachability", label: "Coachability", say: ["coachability", "coachable", "listening"] },
  ] },
];

export const SKILLS: Record<string, Skill & { group: string }> = Object.fromEntries(
  SKILL_GROUPS.flatMap((g) => g.skills.map((s) => [s.key, { ...s, group: g.key }])));
export const isSkill = (k: unknown): k is string => typeof k === "string" && k in SKILLS;
export const skillLabel = (k: string) => SKILLS[k]?.label ?? k;

/** Skill groups for what an athlete plays ("DE, WR" → line and skill). Unknown positions get every group. */
export function groupsForPosition(pos: string | null): string[] {
  const p = (pos ?? "").toUpperCase();
  const out: string[] = [];
  if (/\b(OL|DL|DE|DT|NT|OT|OG|LINE|LINEMAN|DLINE|OLINE)\b/.test(p)) out.push("line");
  if (/\bQB\b/.test(p)) out.push("qb");
  if (/\b(RB|WR|TE|FB|SLOT|RECEIVER|RUNNING BACK)\b/.test(p)) out.push("skill");
  if (/\b(LB|DB|CB|SS|FS|SAFETY|CORNER|LINEBACKER)\b/.test(p)) out.push("defense");
  return out.length ? [...out, "all"] : SKILL_GROUPS.map((g) => g.key);
}

// Drills filmed the same way each month, so this month's clip can sit next to last month's.
export const DRILLS: Record<string, string> = {
  get_off: "Lineman get-off",
  pass_set: "Pass set",
  qb_drop: "QB drop and throw",
  route_release: "Route release",
  form_tackle: "Form tackle",
  backpedal: "Backpedal and break",
  sprint_start: "Sprint start",
};
export const isDrill = (d: unknown): d is string => typeof d === "string" && d in DRILLS;

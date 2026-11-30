// The Game-Fit player application: the questions, their friendly labels, and how a saved answer reads back.
export type AppData = {
  experience?: string; level?: string; team?: string; positions?: string[]; goals?: string[]; improve?: string[];
  other_sports?: string[]; strengths?: string; why?: string; fav_player?: string; hype_song?: string; shirt_size?: string; how_heard?: string;
};

export const EXPERIENCE = [
  { v: "new", t: "Brand new", e: "🌱", s: "First time playing" },
  { v: "1-2", t: "1–2 years", e: "🏈", s: "Getting the hang of it" },
  { v: "3-4", t: "3–4 years", e: "🔥", s: "Been in the mix" },
  { v: "5+", t: "5+ years", e: "🏆", s: "A real vet" },
];
export const LEVEL = [
  { v: "none", t: "Not on a team yet" }, { v: "youth", t: "Youth league" }, { v: "middle_school", t: "Middle school" }, { v: "freshman", t: "Freshman" },
  { v: "jv", t: "JV" }, { v: "varsity", t: "Varsity" }, { v: "club", t: "Club / 7v7" },
];
export const POSITIONS = ["QB", "RB", "WR", "TE", "OL", "DL", "LB", "DB", "K/P", "Not sure yet"];
export const GOALS = [
  { t: "Make the team", e: "✅" }, { t: "Earn a starting spot", e: "⭐" }, { t: "Get faster", e: "⚡" }, { t: "Get stronger", e: "💪" },
  { t: "Play in college", e: "🎓" }, { t: "Learn my position", e: "🧠" }, { t: "Have fun, make friends", e: "🙌" }, { t: "Build confidence", e: "🦁" },
];
export const IMPROVE = [
  { t: "Speed", e: "⚡" }, { t: "Strength", e: "💪" }, { t: "Agility", e: "🌀" }, { t: "Hands", e: "🧤" }, { t: "Footwork", e: "👟" },
  { t: "Technique", e: "🎯" }, { t: "Football IQ", e: "🧠" }, { t: "Confidence", e: "🦁" }, { t: "Leadership", e: "📣" },
];
export const OTHER_SPORTS = ["Basketball", "Baseball", "Track", "Wrestling", "Soccer", "Lacrosse", "Volleyball", "None right now"];
export const SIZES = [
  { v: "YS", t: "Youth S" }, { v: "YM", t: "Youth M" }, { v: "YL", t: "Youth L" },
  { v: "AS", t: "Adult S" }, { v: "AM", t: "Adult M" }, { v: "AL", t: "Adult L" }, { v: "AXL", t: "Adult XL" }, { v: "A2XL", t: "Adult 2XL" },
];
export const HEARD = ["A friend", "Coach Parry", "Instagram", "My school", "Saw us at a game", "Somewhere else"];

export const label = (list: { v: string; t: string }[], v?: string | null) => list.find((x) => x.v === v)?.t ?? null;
const LEVEL_LABEL = (v?: string | null) => label(LEVEL, v);
const EXP_LABEL = (v?: string | null) => EXPERIENCE.find((x) => x.v === v)?.t ?? null;
export { LEVEL_LABEL, EXP_LABEL };

/** Only these two paths are allowed after the application, so a crafted link can't send a family elsewhere. */
export function safeNext(next: string | null | undefined, athlete: string): string {
  if (next && /^\/api\/stripe\/checkout\?athlete_id=[0-9a-f-]{36}$/.test(next)) return next;
  if (next === `/athlete/${athlete}/application`) return next;
  return "/family?welcome=1";
}

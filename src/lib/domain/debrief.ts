// The after-practice debrief: a coach talks for a minute ("Tommy first step four, hands three,
// keep his eyes up. Jake stance two, still false stepping, next focus his first step") and this
// turns it into ratings and notes for the coach to check before anything is saved.
// It is a plain word matcher, not AI: a rating is read only when a known skill is followed by a
// number from 1 to 5. Anything else stays in the note, word for word.
import { numberize, type RosterName } from "./voice";
import { SKILLS } from "./skills";

export type Rating = { skill: string; rating: number; heard: string };
export type DebriefItem = { athleteId: string; name: string; ratings: Rating[]; note: string | null; focus: string | null; heard: string };

const ALIASES = Object.entries(SKILLS)
  .flatMap(([key, s]) => s.say.map((p) => ({ key, words: p.toLowerCase().replace(/-/g, " ").split(/\s+/) })))
  .sort((a, b) => b.words.length - a.words.length); // longest phrase first ("hand placement" before "hands")

const clean = (t: string) => t.toLowerCase().replace(/[’']s\b/g, "").replace(/[^a-z0-9.\s-]/g, " ").replace(/(?<!\d)\.|\.(?!\d)/g, " ").replace(/-/g, " ").split(/\s+/).filter(Boolean);

/** Reads "skill N", "skill is a N", "skill N out of 5" at position i. */
function ratingAt(tokens: string[], i: number): { skill: string; rating: number; used: number } | null {
  for (const a of ALIASES) {
    if (a.words.every((w, k) => tokens[i + k] === w)) {
      let j = i + a.words.length;
      while (["is", "was", "a", "at", "about", "maybe"].includes(tokens[j])) j++;
      const n = tokens[j];
      if (!n || !/^[1-5]$/.test(n)) return null;
      let used = j + 1 - i;
      if (tokens[j + 1] === "out" && tokens[j + 2] === "of" && tokens[j + 3] === "5") used += 3;
      else if (tokens[j + 1] === "of" && tokens[j + 2] === "5") used += 2;
      return { skill: a.key, rating: Number(n), used };
    }
  }
  return null;
}

export function parseDebrief(transcript: string, roster: RosterName[]): { items: DebriefItem[]; leftover: string } {
  const words = clean(transcript);
  const firstCount = new Map<string, number>();
  for (const r of roster) firstCount.set(r.first.toLowerCase(), (firstCount.get(r.first.toLowerCase()) ?? 0) + 1);
  const hits: { at: number; len: number; r: RosterName }[] = [];
  for (let i = 0; i < words.length; i++) {
    for (const r of roster) {
      const f = r.first.toLowerCase(), l = r.last.toLowerCase();
      if (words[i] === f && words[i + 1] === l) { hits.push({ at: i, len: 2, r }); break; }
      if (words[i] === f && firstCount.get(f) === 1) { hits.push({ at: i, len: 1, r }); break; }
    }
  }
  const byId = new Map<string, DebriefItem>();
  hits.forEach((h, k) => {
    const seg = words.slice(h.at + h.len, hits[k + 1]?.at ?? words.length);
    const tokens = numberize(seg);
    const ratings: Rating[] = [];
    const rest: string[] = [];
    for (let i = 0; i < tokens.length;) {
      const r = ratingAt(tokens, i);
      if (r) { ratings.push({ skill: r.skill, rating: r.rating, heard: tokens.slice(i, i + r.used).join(" ") }); i += r.used; }
      else rest.push(tokens[i++]);
    }
    const text = rest.join(" ").replace(/^(and|also|,)\s+/, "").trim();
    let note: string | null = null, focus: string | null = null;
    if (text.split(" ").length >= 2) {
      const fx = text.match(/(.*?)(?:\b(?:next focus|focus on|work on)\b\s*(?:is\s+)?)(.+)$/);
      note = (fx ? fx[1] : text).trim() || null;
      focus = fx ? fx[2].trim() : null;
      if (note) note = note[0].toUpperCase() + note.slice(1);
    }
    const prev = byId.get(h.r.id);
    if (prev) {
      for (const r of ratings) { const i = prev.ratings.findIndex((x) => x.skill === r.skill); if (i >= 0) prev.ratings[i] = r; else prev.ratings.push(r); }
      prev.note = [prev.note, note].filter(Boolean).join(". ") || null;
      prev.focus = focus ?? prev.focus;
      prev.heard += ` ${seg.join(" ")}`;
      return;
    }
    // A skill said twice keeps the last number.
    const dedup = [...new Map(ratings.map((r) => [r.skill, r])).values()];
    byId.set(h.r.id, { athleteId: h.r.id, name: `${h.r.first} ${h.r.last}`, ratings: dedup, note, focus, heard: seg.join(" ") });
  });
  return { items: [...byId.values()], leftover: words.slice(0, hits[0]?.at ?? words.length).join(" ") };
}

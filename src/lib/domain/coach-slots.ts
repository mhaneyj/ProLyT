// Coach slots: positions a session needs coaches for. Keys are stored in session_coach_slots.pos.
export const SLOT_POSITIONS = {
  speed: "Speed and agility",
  qb: "Quarterbacks",
  skill: "Skill: RB, WR, TE",
  defense: "Defense: LB, DB",
  trenches: "Trenches: OL, DL",
  "7v7_10u": "7v7 10U",
  "7v7_12u": "7v7 12U",
  "7v7_14u": "7v7 14U",
  general: "Any position",
} as const;

export type SlotPosition = keyof typeof SLOT_POSITIONS;
export const isSlotPosition = (p: unknown): p is SlotPosition => typeof p === "string" && p in SLOT_POSITIONS;
export const slotLabel = (p: string) => (isSlotPosition(p) ? SLOT_POSITIONS[p] : p);

export type BoardRow = {
  session_id: string; title: string; starts_at: string; ends_at: string; location: string | null;
  slot_id: string; pos: string; needed: number; filled: number; coaches: string[]; coach_ids: string[]; mine: boolean;
};

export type BoardSession = { id: string; title: string; starts_at: string; location: string | null; slots: BoardRow[]; open: number; mine: boolean };

/** Group board rows by session, in start order. */
export function bySession(rows: BoardRow[]): BoardSession[] {
  const out = new Map<string, BoardSession>();
  for (const r of rows) {
    const s = out.get(r.session_id) ?? { id: r.session_id, title: r.title, starts_at: r.starts_at, location: r.location, slots: [], open: 0, mine: false };
    s.slots.push(r);
    s.open += Math.max(0, r.needed - r.filled);
    s.mine ||= r.mine;
    out.set(r.session_id, s);
  }
  return [...out.values()];
}

/** "2026-01" style key for a timestamp in the program's time zone. */
export const monthKey = (d: string | Date, tz = "America/Los_Angeles") => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" }).formatToParts(new Date(d));
  return `${p.find((x) => x.type === "year")!.value}-${p.find((x) => x.type === "month")!.value}`;
};
export const monthName = (key: string) =>
  new Date(`${key}-15T12:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

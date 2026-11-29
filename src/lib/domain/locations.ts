export type Location = { id: string; name: string; kind: "field" | "gym" | "other"; address: string | null; weekdays: number[]; notes: string | null };

const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** "Sundays", "Wed & Fri", "Mon, Wed & Fri", or "" when no days are set. */
export function daysLabel(days: number[]): string {
  const d = [...new Set(days)].filter((x) => x >= 0 && x <= 6).sort((a, b) => a - b);
  if (!d.length) return "";
  if (d.length === 1) return LONG[d[0]];
  return d.length === 2 ? `${SHORT[d[0]]} & ${SHORT[d[1]]}` : `${d.slice(0, -1).map((x) => SHORT[x]).join(", ")} & ${SHORT[d[d.length - 1]]}`;
}

export const mapsLink = (l: Pick<Location, "name" | "address">) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(l.address ? `${l.name}, ${l.address}` : l.name)}`;
export const KIND_LABEL: Record<Location["kind"], string> = { field: "Field", gym: "Gym", other: "Other" };

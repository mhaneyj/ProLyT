import { METRICS, formatValue, metricLabel } from "./domain/metrics";

export type WeeklyDigest = {
  first: string; attended: number; makeups: number;
  notes: { coach: string; body: string; focus: string | null }[];
  results: { metric: string; value: number; prior_min: number | null; prior_max: number | null }[];
  next: { title: string; starts_at: string }[];
};

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });

/** The Sunday email for one athlete, in plain words. Only real numbers; a personal best is called out only when it beats a prior result. */
export function weeklyLines(d: WeeklyDigest, program: string) {
  const pbs: string[] = [];
  const tests: string[] = [];
  for (const r of d.results) {
    const m = METRICS[r.metric as keyof typeof METRICS];
    if (!m) continue;
    const prior = m.lowerIsBetter ? r.prior_min : r.prior_max;
    const best = prior !== null && (m.lowerIsBetter ? r.value < prior : r.value > prior);
    const line = `${metricLabel(r.metric)}: ${formatValue(r.metric, r.value)}${best && prior !== null ? ` (was ${formatValue(r.metric, prior)})` : ""}`;
    (best ? pbs : tests).push(line);
  }
  const subject = pbs.length ? `${d.first} set a personal best this week` : `${d.first}'s week at ${program}`;
  const summary = d.attended
    ? `${d.first} trained ${d.attended} time${d.attended === 1 ? "" : "s"} this week${pbs.length ? ` and set ${pbs.length} personal best${pbs.length === 1 ? "" : "s"}` : ""}.`
    : `${d.first}'s coaches left a note this week.`;
  return {
    subject, summary, pbs, tests,
    notes: d.notes.map((n) => `${n.coach}: ${n.body}${n.focus && !n.body.includes(n.focus) ? ` Next focus: ${n.focus}.` : ""}`),
    next: d.next.map((s) => `${s.title}, ${when(s.starts_at)}`),
    makeups: d.makeups ? `${d.first} has ${d.makeups} make-up session${d.makeups === 1 ? "" : "s"} to use this month.` : null,
  };
}

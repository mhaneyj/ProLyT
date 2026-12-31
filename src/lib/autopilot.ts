import "server-only";
import { asService } from "./db";
import { sendNudgeEmail, sendReportEmail, sendWeeklyEmail } from "./email";
import { weeklyLines, type WeeklyDigest } from "./weekly";
import { lastMonth, reportLines, type MonthReport } from "./report";
import { programOrigin } from "./invite";
import { pushTo } from "./push";

type Due = { kind: "reminder" | "comeback" | "plan_left" | "challenges" | "missed"; org_id: string; athlete_id: string; ref: string; detail: Record<string, unknown> };
type Who = { user_id: string; email: string; has_push: boolean; slug: string; custom_domain: string | null; org_name: string };

const time = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });

/** The words for each follow-up. Plain, short, from the program. */
export function nudgeCopy(d: Due, program: string) {
  const x = d.detail as Record<string, string & number>;
  switch (d.kind) {
    case "reminder":
      return { title: `${x.first} has training tomorrow`, body: `${x.title} · ${time(x.starts_at)}${x.location ? ` · ${x.location}` : ""}`, url: "/schedule", cta: "See the schedule", email: true };
    case "comeback":
      return { title: `We miss ${x.first} at ${program}`, body: `${x.plan}${x.per_week ? ` includes ${x.per_week} session${x.per_week === 1 ? "" : "s"} a week` : " is active"}. Book one this week and keep ${x.first}'s card moving.`, url: "/schedule", cta: "Book a session", email: true };
    case "missed":
      return { title: `We missed ${x.first} at ${x.title}`, body: "Life happens. Pick another session this week and keep the momentum going.", url: "/schedule", cta: "Rebook", email: true };
    case "plan_left":
      return { title: `${x.first} has ${x.left} plan session${x.left === 1 ? "" : "s"} left this week`, body: "Open spots are still on the schedule.", url: "/schedule", cta: "Book now", email: false };
    case "challenges":
      return { title: `${x.first}'s new challenges are up`, body: "Plus this week's workouts from ProLyt Trainer.", url: "/family", cta: "Open the app", email: false };
  }
}

/** Finds and sends every follow-up that's due. Safe to run more than once: each nudge is claimed before it's sent. */
export async function runAutopilot(now?: Date) {
  const at = now?.toISOString() ?? null;
  const due = [
    ...(await asService((q) => q<Due>("select kind, org_id, athlete_id, ref, detail from due_nudges(coalesce($1::timestamptz, now()))", [at]))),
    ...(await asService((q) => q<Due>("select kind, org_id, athlete_id, ref, detail from missed_nudges(coalesce($1::timestamptz, now()))", [at]))),
  ];
  const sent: Record<string, number> = {};
  for (const d of due) {
    const who = await asService((q) => q<Who>("select * from claim_nudge($1, $2, $3, $4, $5::jsonb)", [d.kind, d.org_id, d.athlete_id, d.ref, JSON.stringify(d.detail)]));
    if (!who.length) continue;
    const c = nudgeCopy(d, who[0].org_name);
    await pushTo(who.filter((w) => w.has_push).map((w) => w.user_id), { title: c.title, body: c.body, url: c.url, tag: `${d.kind}-${d.athlete_id}` });
    if (c.email) {
      const origin = programOrigin(who[0], { proto: "https", host: who[0].custom_domain ?? "" });
      await Promise.allSettled(who.filter((w) => !w.has_push).map((w) =>
        sendNudgeEmail(w.email, { subject: c.title, heading: c.title, body: c.body, link: `${origin}${c.url}`, cta: c.cta, program: w.org_name })));
    }
    sent[d.kind] = (sent[d.kind] ?? 0) + 1;
  }
  return sent;
}

/** On the 1st: last month's progress report to every family with something to report. Emailed, plus a phone notification. */
export async function runReports(now?: Date) {
  const month = lastMonth(now);
  const due = await asService((q) => q<{ athlete_id: string; org_id: string }>("select athlete_id, org_id from due_reports($1::date)", [month]));
  let sent = 0;
  for (const d of due) {
    const [row] = await asService((q) => q<{ r: MonthReport }>("select monthly_report($1, $2::date) r", [d.athlete_id, month]));
    if (!row?.r) continue;
    const who = await asService((q) => q<Who>("select * from claim_nudge('report', $1, $2, $3, '{}'::jsonb)", [d.org_id, d.athlete_id, month]));
    if (!who.length) continue;
    const L = reportLines(row.r);
    const path = `/athlete/${d.athlete_id}/report?month=${month.slice(0, 7)}`;
    const origin = programOrigin(who[0], { proto: "https", host: who[0].custom_domain ?? "" });
    await pushTo(who.filter((w) => w.has_push).map((w) => w.user_id), { title: L.headline, body: L.summary, url: path, tag: `report-${d.athlete_id}` });
    await Promise.allSettled(who.map((w) => sendReportEmail(w.email, { headline: L.headline, summary: L.summary, tests: L.tests, link: `${origin}${path}`, program: w.org_name, sponsor: L.sponsor })));
    sent++;
  }
  return { month, sent };
}

/** Sunday evening: each family gets their athlete's week. Claimed per athlete and week, so a rerun never double-sends. */
export async function runWeekly(now?: Date) {
  const [{ week }] = await asService((q) => q<{ week: string }>("select week_start(coalesce($1::timestamptz, now()))::text week", [now?.toISOString() ?? null]));
  const due = await asService((q) => q<{ athlete_id: string; org_id: string }>("select athlete_id, org_id from due_weekly($1::date)", [week]));
  let sent = 0;
  for (const d of due) {
    const [row] = await asService((q) => q<{ d: WeeklyDigest }>("select weekly_digest($1, $2, $3::date) d", [d.athlete_id, d.org_id, week]));
    if (!row?.d) continue;
    const who = await asService((q) => q<Who>("select * from claim_nudge('weekly', $1, $2, $3, '{}'::jsonb)", [d.org_id, d.athlete_id, week]));
    if (!who.length) continue;
    const L = weeklyLines(row.d, who[0].org_name);
    const path = `/athlete/${d.athlete_id}/progress`;
    const origin = programOrigin(who[0], { proto: "https", host: who[0].custom_domain ?? "" });
    await pushTo(who.filter((w) => w.has_push).map((w) => w.user_id), { title: L.subject, body: L.summary, url: path, tag: `weekly-${d.athlete_id}` });
    await Promise.allSettled(who.map((w) => sendWeeklyEmail(w.email, { ...L, link: `${origin}${path}`, program: w.org_name })));
    sent++;
  }
  return { week, sent };
}

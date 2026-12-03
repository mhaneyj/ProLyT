import Link from "next/link";
import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";
import { AGE_GROUPS, groupForAge, teamForGroup } from "@/lib/registrations";
import { placeAllSuggested, placeAthlete, setBracket } from "./actions";

export const metadata = { title: "Registrations" };

type R = { athlete_id: string; name: string; age_at_cutoff: number; grad_year: number | null; pos: string | null; shirt_size: string | null; registered_at: string;
  parent_name: string | null; parent_email: string | null; parent_phone: string | null; plan_name: string | null; plan_status: string | null; team_id: string | null; team: string | null; placement_gap: string | null };

const FILTERS: [string, string][] = [["all", "All"], ["unplaced", "Not placed"], ["unpaid", "Not paid"]];
const status = (s: string | null) => s === "active" ? { tone: "good" as const, text: "Paid" } : s === "past_due" ? { tone: "bad" as const, text: "Payment failed" }
  : s === "canceled" ? { tone: "warn" as const, text: "Canceled" } : s === "paused" ? { tone: "warn" as const, text: "Paused" } : { tone: "warn" as const, text: "Not paid yet" };

// Who signed up, how old they are on the program's cutoff date, what they chose, and which team they're on. One tap places them.
export default async function Registrations({ searchParams }: { searchParams: Promise<{ f?: string; ok?: string; error?: string }> }) {
  const { f = "all", ok, error } = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("roster.manage")) redirect("/home");
  const { rows, teams, cutoff, over, dupes } = await asUser(me.id, async (q) => ({
    rows: await q<R>("select * from program_registrations($1)", [me.orgId]),
    dupes: (await q<{ n: number }>("select count(distinct grp)::int n from duplicate_athletes($1)", [me.orgId]))[0]?.n ?? 0,
    teams: await q<{ id: string; name: string }>("select id, name from teams where org_id = $1 and active order by name", [me.orgId]),
    over: new Map((await q<{ athlete_id: string; g: string }>("select athlete_id, bracket_override g from program_athletes where org_id = $1 and bracket_override is not null", [me.orgId])).map((o) => [o.athlete_id, o.g])),
    cutoff: (await q<{ d: string | null }>("select to_char(age_cutoff_on, 'FMMonth FMDD, YYYY') d from orgs where id = $1", [me.orgId]))[0]?.d ?? null,
  }));
  const groupOf = (r: R) => AGE_GROUPS.find((g) => g.key === over.get(r.athlete_id)) ?? groupForAge(r.age_at_cutoff);
  const suggest = (r: R) => teamForGroup(teams, groupOf(r));
  const unplaced = rows.filter((r) => !r.team_id);
  const placeable = unplaced.filter((r) => !r.placement_gap && suggest(r)).length;
  const waiting = unplaced.filter((r) => r.placement_gap).length;
  const unpaid = rows.filter((r) => r.plan_status !== "active").length;
  const shown = rows.filter((r) => f === "unplaced" ? !r.team_id : f === "unpaid" ? r.plan_status !== "active" : true);
  const missing = AGE_GROUPS.filter((g) => !teamForGroup(teams, g));
  return (
    <>
      <Link href="/owner" className="inline-flex min-h-11 items-center text-sm text-soft">← Dashboard</Link>
      <Title sub={`${rows.length} registered · ${unplaced.length} not placed · ${unpaid} not paid${cutoff ? ` · ages as of ${cutoff}` : ""}`}>Registrations</Title>
      {dupes ? <Link href="/owner/duplicates" className="flex min-h-12 items-center justify-between rounded-[14px] border border-gold bg-panel px-4 text-sm font-semibold">{dupes} possible duplicate {dupes === 1 ? "athlete" : "athletes"}<span aria-hidden="true" className="text-gold">Review →</span></Link> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {ok ? <Notice tone="good">{ok}</Notice> : null}
      {missing.length ? <Notice>Create a team named {missing.map((g) => g.name).join(", ")} in <Link href="/owner/settings#teams" className="font-semibold text-gold">Settings → Teams</Link> so athletes can be placed by age.</Notice> : null}
      <div className="grid grid-cols-3 gap-2">
        {AGE_GROUPS.map((g) => (
          <div key={g.key} className="rounded-[14px] border border-line bg-panel p-3 text-center">
            <div className="font-display text-[28px] leading-none">{rows.filter((r) => groupOf(r).key === g.key).length}</div>
            <div className="mt-1 text-[11px] uppercase tracking-wider text-muted">{g.name} · {g.range}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <div role="tablist" aria-label="Filter" className="flex flex-1 gap-2">
          {FILTERS.map(([k, label]) => (
            <Link key={k} href={`/owner/registrations?f=${k}`} aria-current={f === k ? "page" : undefined}
              className={`min-h-11 flex-1 rounded-full border px-3 py-2.5 text-center text-sm font-semibold ${f === k ? "border-gold bg-gold text-on-gold" : "border-line bg-panel"}`}>{label}</Link>
          ))}
        </div>
        <a href="/api/owner/registrations" className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-semibold text-gold">Export CSV</a>
      </div>
      {placeable ? (
        <form action={placeAllSuggested}>
          <button className="min-h-12 w-full rounded-md bg-gold font-cond text-[17px] font-extrabold uppercase tracking-[2px] text-on-gold">Place all {placeable} by age</button>
          {waiting ? <p className="mt-1.5 text-center text-[12px] text-muted">{waiting} more can be placed once they choose a plan and pay.</p> : null}
        </form>
      ) : null}
      {!shown.length ? <Empty title={rows.length ? "Nobody here" : "No registrations yet"}>{rows.length ? "Try another filter." : "Families who register show up here the moment they sign up."}</Empty> : null}
      {shown.map((r) => {
        const g = groupOf(r), natural = groupForAge(r.age_at_cutoff), t = suggest(r), s = status(r.plan_status);
        return (
          <Card key={r.athlete_id} className="flex flex-col gap-2 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Link href={`/athlete/${r.athlete_id}`} className="min-h-11 flex-1 truncate text-[17px] font-semibold leading-[44px]">{r.name}</Link>
              <span className="text-[12px] text-muted">Age {r.age_at_cutoff}{r.grad_year ? ` · Class of ${r.grad_year}` : ""}{r.pos ? ` · ${r.pos}` : ""}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {r.plan_name ? <Pill tone="gold">{r.plan_name}</Pill> : <Pill tone="warn">No plan picked</Pill>}
              <Pill tone={s.tone}>{s.text}</Pill>
              {r.shirt_size ? <Pill tone="gold">Shirt {r.shirt_size}</Pill> : null}
            </div>
            <div className="text-[12px] text-muted">
              {[r.parent_name, r.parent_email, r.parent_phone].filter(Boolean).join(" · ") || "No parent contact"}
              {" · registered "}{new Date(r.registered_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" })}
            </div>
            {r.team_id ? <div className="text-[13px]"><span className="text-muted">On team:</span> <span className="font-semibold">{r.team}</span></div> : (
              <form action={placeAthlete} className="flex items-center gap-2">
                <input type="hidden" name="athlete" value={r.athlete_id} />
                {r.placement_gap ? <span className="text-[12px] text-muted">{/membership/i.test(r.placement_gap) ? "Can be placed once they choose a plan and pay." : r.placement_gap}</span>
                  : t ? <><input type="hidden" name="team" value={t.id} />
                  <button className="min-h-11 rounded-md bg-gold px-4 text-sm font-bold text-on-gold">Place in {t.name}</button>
                  <span className="text-[12px] text-muted">{over.has(r.athlete_id) ? `Moved up from ${natural.name}` : `Suggested for age ${r.age_at_cutoff}`}</span></>
                  : <span className="text-[12px] text-muted">No {g.name} team yet</span>}
              </form>
            )}
            <form action={setBracket} className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
              <input type="hidden" name="athlete" value={r.athlete_id} />
              <label className="text-[12px] text-muted" htmlFor={`b-${r.athlete_id}`}>Bracket</label>
              <select id={`b-${r.athlete_id}`} name="group" defaultValue={over.get(r.athlete_id) ?? ""} className="min-h-11 rounded-md border border-[#333] bg-[#111] px-2.5 text-sm text-cream">
                <option value="">{natural.name} (by age)</option>
                {AGE_GROUPS.filter((x) => x.key !== natural.key).map((x) => <option key={x.key} value={x.key}>{x.name} · {x.range}</option>)}
              </select>
              <button className="min-h-11 rounded-md border border-line px-3 text-sm font-semibold hover:border-gold">Save</button>
            </form>
          </Card>
        );
      })}
      <p className="text-[12px] text-muted">To move someone to a different team, or remove them, use <Link href="/rosters" className="font-semibold text-gold">Rosters</Link>.</p>
    </>
  );
}

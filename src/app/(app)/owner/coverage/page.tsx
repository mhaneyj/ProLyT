import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";
import { decideRequest, endCoverage, grantCoverage } from "./actions";

export const metadata = { title: "Coverage" };

type Team = { id: string; name: string; members: number; grant_id: string | null; reason: string | null; funded_by: string | null; ends_on: string | null };
type Cov = { athlete_id: string; name: string; via: "athlete" | "team"; reason: string; funded_by: string | null; ends_on: string | null; grant_id: string; team: string | null };
type Opt = { id: string; name: string };
type Req = { id: string; athlete: string; team: string; age_ok: boolean };

const input = "min-h-11 w-full rounded-md border border-[#333] bg-[#111] px-2.5 text-[15px] text-cream";
const h2 = "font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft";

function CoverFields() {
  return (
    <>
      <input name="reason" required minLength={2} maxLength={200} placeholder="Why (field-use partner, scholarship, school team…)" className={input} />
      <input name="funded_by" maxLength={120} placeholder="Who covers it instead (optional): Sierra College, Del Oro boosters…" className={input} />
      <label className="text-xs text-soft">Ends on (optional, for example the end of the season)<input name="ends_on" type="date" className={`${input} mt-1`} /></label>
    </>
  );
}

/** Who trains free. A whole team or one athlete can be covered; covering a team covers everyone on it, now and later. */
export default async function Coverage({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("roster.manage")) notFound();
  const { teams, covered, options, reqs } = await asUser(me.id, async (q) => ({
    teams: await q<Team>(`select t.id, t.name, (select count(*)::int from stints s where s.team_id = t.id and s.ended_on is null) members,
        g.id grant_id, g.reason, g.funded_by, g.ends_on::text
      from teams t left join coverage_grants g on g.team_id = t.id and g.ended_at is null and (g.ends_on is null or g.ends_on >= current_date)
      where t.org_id = $1 order by (g.id is null), t.name`, [me.orgId]),
    covered: await q<Cov>("select athlete_id, name, via, reason, funded_by, ends_on::text, grant_id, team from covered_athletes($1)", [me.orgId]),
    options: await q<Opt>(`select a.id, a.first_name || ' ' || a.last_name name from athletes a
      where a.id in (select athlete_id from program_athletes where org_id = $1 and status = 'active')
        and not exists (select 1 from coverage_grants c where c.athlete_id = a.id and c.org_id = $1 and c.ended_at is null)
      order by a.first_name`, [me.orgId]),
    reqs: await q<Req>(`select r.id, a.first_name || ' ' || a.last_name athlete, t.name team, a.age_verified_at is not null age_ok
      from team_requests r join athletes a on a.id = r.athlete_id join teams t on t.id = r.team_id
      where r.org_id = $1 and r.status = 'pending' order by r.created_at`, [me.orgId]),
  }));
  const ended = (c: Cov | Team) => (c.ends_on ? ` · through ${c.ends_on}` : "");
  return (
    <>
      <Link href="/owner" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Dashboard</Link>
      <Title sub="Choose who trains free: a whole team, or individual athletes. Age verification still applies to everyone.">Coverage</Title>
      {sp.done ? <Notice tone="good">{{ approved: "Approved. The athlete is on the team.", declined: "Declined.", covered: "Covered. No membership needed.", ended: "Coverage ended." }[sp.done] ?? "Done."}</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}

      {reqs.length ? <h2 className={h2}>Requests ({reqs.length})</h2> : null}
      {reqs.map((r) => (
        <Card key={r.id} className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <div><div className="font-semibold">{r.athlete}</div><div className="text-[12px] text-muted">Asked to join {r.team}</div></div>
            <Pill tone={r.age_ok ? "good" : "warn"}>{r.age_ok ? "Age verified" : "Age not verified yet"}</Pill>
          </div>
          {!r.age_ok ? <p className="text-[12px] text-muted">Approve their age document in <Link href="/owner/age-checks" className="underline">Age checks</Link> first, then approve here.</p> : null}
          <div className="flex gap-2">
            <form action={decideRequest} className="flex-1"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="1" />
              <button className="min-h-12 w-full rounded-md bg-good font-bold text-ink">Approve</button></form>
            <form action={decideRequest}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="0" />
              <button className="min-h-12 rounded-md border border-bad px-4 font-semibold text-bad">Decline</button></form>
          </div>
        </Card>
      ))}

      <h2 className={h2}>Teams</h2>
      <p className="-mt-2 text-[12px] text-muted">A covered team is free for everyone on it, including players added later. Families can also ask to join it when they register.</p>
      {teams.length === 0 ? <Empty title="No teams yet">Create a team first, then cover it here.</Empty> : null}
      {teams.map((t) => (
        <Card key={t.id} className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0"><div className="font-semibold">{t.name}</div><div className="text-[12px] text-muted">{t.members} on the team</div></div>
            {t.grant_id ? <Pill tone="good">Covered</Pill> : <Pill>Pays a membership</Pill>}
          </div>
          {t.grant_id ? (
            <>
              <p className="text-[12px] text-muted">{[t.reason, t.funded_by && `Funded by ${t.funded_by}`].filter(Boolean).join(" · ")}{ended(t)}</p>
              <form action={endCoverage}><input type="hidden" name="grant" value={t.grant_id} /><button className="min-h-11 w-full rounded-md border border-line text-sm text-soft">Stop covering this team</button></form>
            </>
          ) : (
            <details>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center rounded-md bg-gold font-semibold text-ink">Cover this team</summary>
              <form action={grantCoverage} className="mt-2 flex flex-col gap-2"><input type="hidden" name="team" value={t.id} /><CoverFields />
                <button className="min-h-12 rounded-md bg-gold font-bold text-ink">Cover {t.name}</button></form>
            </details>
          )}
        </Card>
      ))}

      <h2 className={`${h2} mt-2`}>Athletes ({covered.length} covered)</h2>
      <Card>
        <details>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center rounded-md bg-gold font-semibold text-ink">Cover an athlete</summary>
          <form action={grantCoverage} className="mt-2 flex flex-col gap-2">
            <select name="athlete" required defaultValue="" className={input}><option value="" disabled>Pick an athlete…</option>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            <CoverFields />
            <button className="min-h-12 rounded-md bg-gold font-bold text-ink">Cover this athlete</button>
          </form>
        </details>
      </Card>
      {covered.length === 0 ? <Empty title="No one covered yet">Covered athletes and their reasons show up here.</Empty> : null}
      {covered.map((c) => (
        <Card key={`${c.via}-${c.grant_id}-${c.athlete_id}`} className="flex items-center justify-between gap-2">
          <div className="min-w-0"><div className="font-semibold">{c.name}</div>
            <div className="text-[12px] text-muted">{c.via === "team" ? `Through ${c.team}` : c.reason}{c.funded_by ? ` · ${c.funded_by}` : ""}{ended(c)}</div></div>
          {c.via === "athlete" ? <form action={endCoverage}><input type="hidden" name="grant" value={c.grant_id} /><button className="min-h-11 rounded-md border border-line px-3 text-sm text-soft">End</button></form> : <Pill>Team</Pill>}
        </Card>
      ))}
    </>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";
import { decideRequest, endCoverage, grantCoverage, setCovered } from "./actions";

export const metadata = { title: "Covered teams" };

type Team = { id: string; name: string; covered: boolean; covered_note: string | null; members: number };
type Cov = { athlete_id: string; name: string; reason: string; granted_at: string };
type Opt = { id: string; name: string };
type Req = { id: string; athlete: string; team: string; created_at: string; age_ok: boolean };

/** Teams whose athletes train free (a school, a field-use partner, a sponsor), and the families asking to join them. */
export default async function CoveredTeams({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("roster.manage")) notFound();
  const { teams, reqs, covered, options } = await asUser(me.id, async (q) => ({
    covered: await q<Cov>(`select c.athlete_id, a.first_name || ' ' || a.last_name name, c.reason, c.granted_at::text
      from athlete_coverage c join athletes a on a.id = c.athlete_id where c.org_id = $1 and c.ended_at is null order by a.first_name`, [me.orgId]),
    options: await q<Opt>(`select a.id, a.first_name || ' ' || a.last_name name from athletes a
      where a.id in (select athlete_id from program_athletes where org_id = $1 and status = 'active')
        and not exists (select 1 from athlete_coverage c where c.athlete_id = a.id and c.org_id = $1 and c.ended_at is null)
      order by a.first_name`, [me.orgId]),
    teams: await q<Team>(`select t.id, t.name, t.covered, t.covered_note,
      (select count(*)::int from stints s where s.team_id = t.id and s.ended_on is null) members
      from teams t where t.org_id = $1 order by t.covered desc, t.name`, [me.orgId]),
    reqs: await q<Req>(`select r.id, a.first_name || ' ' || a.last_name athlete, t.name team, r.created_at::text,
      a.age_verified_at is not null age_ok
      from team_requests r join athletes a on a.id = r.athlete_id join teams t on t.id = r.team_id
      where r.org_id = $1 and r.status = 'pending' order by r.created_at`, [me.orgId]),
  }));
  const input = "min-h-11 w-full rounded-md border border-[#333] bg-[#111] px-2.5 text-[15px] text-cream";
  return (
    <>
      <Link href="/owner" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Dashboard</Link>
      <Title sub="You choose which athletes train free. Age verification still applies to everyone.">Covered athletes</Title>
      {sp.done ? <Notice tone="good">{sp.done === "approved" ? "Approved. The athlete is covered and on the team." : sp.done === "declined" ? "Declined." : sp.done === "covered" ? "Covered. They no longer need a membership." : "Coverage ended."}</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}

      <h2 className="font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Covered ({covered.length})</h2>
      <Card>
        <form action={grantCoverage} className="flex flex-col gap-2">
          <select name="athlete" required defaultValue="" className={input}><option value="" disabled>Pick an athlete…</option>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          <input name="reason" required minLength={2} maxLength={200} placeholder="Why (Sierra College field use, scholarship…)" className={input} />
          <button className="min-h-12 rounded-md bg-gold font-bold text-ink">Cover this athlete</button>
        </form>
      </Card>
      {covered.map((c) => (
        <Card key={c.athlete_id} className="flex items-center justify-between gap-2">
          <div className="min-w-0"><div className="font-semibold">{c.name}</div><div className="text-[12px] text-muted">{c.reason}</div></div>
          <form action={endCoverage}><input type="hidden" name="athlete" value={c.athlete_id} /><button className="min-h-11 rounded-md border border-line px-3 text-sm text-soft">End</button></form>
        </Card>
      ))}

      <h2 className="mt-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Requests ({reqs.length})</h2>
      {reqs.length === 0 ? <Empty title="No requests">Families ask for a covered team when they register.</Empty> : null}
      {reqs.map((r) => (
        <Card key={r.id} className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <div><div className="font-semibold">{r.athlete}</div><div className="text-[12px] text-muted">Asked to join {r.team}</div></div>
            <Pill tone={r.age_ok ? "good" : "warn"}>{r.age_ok ? "Age verified" : "Age not verified yet"}</Pill>
          </div>
          {!r.age_ok ? <p className="text-[12px] text-muted">Approving covers this athlete only. Approve their age document in <Link href="/owner/age-checks" className="underline">Age checks</Link> first. You can approve them here once it is verified.</p> : null}
          <div className="flex gap-2">
            <form action={decideRequest} className="flex-1"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="1" />
              <button className="min-h-12 w-full rounded-md bg-good font-bold text-ink">Approve</button></form>
            <form action={decideRequest}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="0" />
              <button className="min-h-12 rounded-md border border-bad px-4 font-semibold text-bad">Decline</button></form>
          </div>
        </Card>
      ))}

      <h2 className="mt-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Teams families can ask to join free</h2>
      {teams.length === 0 ? <Empty title="No teams yet">Create a team first, then mark it covered here.</Empty> : null}
      {teams.map((t) => (
        <Card key={t.id}>
          <form action={setCovered} className="flex flex-col gap-2">
            <input type="hidden" name="team" value={t.id} /><input type="hidden" name="on" value={t.covered ? "0" : "1"} />
            <div className="flex items-center justify-between gap-2">
              <div><div className="font-semibold">{t.name}</div><div className="text-[12px] text-muted">{t.members} on the team</div></div>
              {t.covered ? <Pill tone="good">Open to requests</Pill> : <Pill>Not open</Pill>}
            </div>
            {!t.covered ? <input name="note" maxLength={200} placeholder="Reason shown on covered athletes (Sierra College field use…)" className={input} /> : <p className="text-[12px] text-muted">{t.covered_note ?? "No note"}</p>}
            <button className={`min-h-11 rounded-md font-semibold ${t.covered ? "border border-line text-soft" : "bg-gold text-ink"}`}>{t.covered ? "Close requests" : "Open to requests"}</button>
          </form>
        </Card>
      ))}
    </>
  );
}

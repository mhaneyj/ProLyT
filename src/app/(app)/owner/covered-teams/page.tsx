import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";
import { decideRequest, setCovered } from "./actions";

export const metadata = { title: "Covered teams" };

type Team = { id: string; name: string; covered: boolean; covered_note: string | null; members: number };
type Req = { id: string; athlete: string; team: string; created_at: string; age_ok: boolean };

/** Teams whose athletes train free (a school, a field-use partner, a sponsor), and the families asking to join them. */
export default async function CoveredTeams({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("roster.manage")) notFound();
  const { teams, reqs } = await asUser(me.id, async (q) => ({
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
      <Title sub="Athletes on a covered team join without a membership. Age verification still applies.">Covered teams</Title>
      {sp.done ? <Notice tone="good">{sp.done === "approved" ? "Approved. The athlete is on the team." : "Declined."}</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}

      <h2 className="font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Requests ({reqs.length})</h2>
      {reqs.length === 0 ? <Empty title="No requests">Families ask for a covered team when they register.</Empty> : null}
      {reqs.map((r) => (
        <Card key={r.id} className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <div><div className="font-semibold">{r.athlete}</div><div className="text-[12px] text-muted">Asked to join {r.team}</div></div>
            <Pill tone={r.age_ok ? "good" : "warn"}>{r.age_ok ? "Age verified" : "Age not verified yet"}</Pill>
          </div>
          {!r.age_ok ? <p className="text-[12px] text-muted">Approve their age document in <Link href="/owner/age-checks" className="underline">Age checks</Link> first. You can approve them here once it is verified.</p> : null}
          <div className="flex gap-2">
            <form action={decideRequest} className="flex-1"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="1" />
              <button className="min-h-12 w-full rounded-md bg-good font-bold text-ink">Approve</button></form>
            <form action={decideRequest}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="0" />
              <button className="min-h-12 rounded-md border border-bad px-4 font-semibold text-bad">Decline</button></form>
          </div>
        </Card>
      ))}

      <h2 className="mt-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Teams</h2>
      {teams.length === 0 ? <Empty title="No teams yet">Create a team first, then mark it covered here.</Empty> : null}
      {teams.map((t) => (
        <Card key={t.id}>
          <form action={setCovered} className="flex flex-col gap-2">
            <input type="hidden" name="team" value={t.id} /><input type="hidden" name="on" value={t.covered ? "0" : "1"} />
            <div className="flex items-center justify-between gap-2">
              <div><div className="font-semibold">{t.name}</div><div className="text-[12px] text-muted">{t.members} on the team</div></div>
              {t.covered ? <Pill tone="good">Covered</Pill> : <Pill>Pays a membership</Pill>}
            </div>
            {!t.covered ? <input name="note" maxLength={200} placeholder="Why it's covered (Sierra College field use, Del Oro boosters…)" className={input} /> : <p className="text-[12px] text-muted">{t.covered_note ?? "No note"}</p>}
            <button className={`min-h-11 rounded-md font-semibold ${t.covered ? "border border-line text-soft" : "bg-gold text-ink"}`}>{t.covered ? "Stop covering" : "Cover this team"}</button>
          </form>
        </Card>
      ))}
    </>
  );
}

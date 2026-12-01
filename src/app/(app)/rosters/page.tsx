import Link from "next/link";
import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Notice, SectionLabel, Title } from "@/components/ui";
import { levelLabel } from "@/lib/level";
import { invitePlayer, setTeamMember } from "./actions";
import { AddPlayer, ImportPlayers } from "./add-players";

export const metadata = { title: "Teams and rosters" };

type R = { stint_id: string | null; team_id: string; team: string; level: string | null; season: string | null; athlete_id: string | null; name: string | null; pos: string | null; grad_year: number | null };
type S = { stint_id: string; athlete_id: string; jersey: string | null; claimed: boolean; invite: "joined" | "sent" | "expired" | "none" };
type G = { athlete_id: string; age_at_cutoff: number | null; shirt_size: string | null; parent_name: string | null; parent_email: string | null; parent_phone: string | null; plan_name: string | null; plan_status: string | null };
type A = { athlete_id: string; name: string; pos: string | null; grad_year: number | null };

// Program admins and owners: every team and who's on it. Putting an athlete on a team updates their career.
export default async function Rosters({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { error, ok } = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("roster.manage")) redirect("/home");
  const { rows, athletes, status, regs } = await asUser(me.id, async (q) => ({
    rows: await q<R>("select stint_id, team_id, team, level, season, athlete_id, name, pos, grad_year from team_rosters($1)", [me.orgId]),
    athletes: await q<A>("select * from program_athletes_list($1)", [me.orgId]),
    status: await q<S>("select * from roster_status($1)", [me.orgId]),
    regs: await q<G>("select athlete_id, age_at_cutoff, shirt_size, parent_name, parent_email, parent_phone, plan_name, plan_status from program_registrations($1)", [me.orgId]),
  }));
  const reg = new Map(regs.map((x) => [x.athlete_id, x]));
  const paidLabel = (s: string | null | undefined) => s === "active" ? ["Paid", "text-good"] : s === "past_due" ? ["Past due", "text-bad"] : ["Not paid", "text-muted"];
  const st = new Map(status.map((x) => [x.stint_id, x]));
  const teams = [...new Map(rows.map((r) => [r.team_id, r])).values()];
  const onTeam = new Set(rows.filter((r) => r.athlete_id).map((r) => r.athlete_id));
  const unassigned = athletes.filter((a) => !onTeam.has(a.athlete_id));
  const input = "min-h-11 min-w-0 flex-1 rounded-md border border-[#333] bg-[#111] px-2.5 text-[15px] text-cream";
  return (
    <>
      <Title sub={`${athletes.length} athletes · ${teams.length} teams`}>Teams and rosters</Title>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {ok ? <Notice tone="good">{ok}</Notice> : null}
      {!teams.length ? <p className="text-sm text-soft">No teams yet. <Link href="/owner/settings" className="font-semibold text-gold">Add your first team</Link> in Settings.</p> : null}
      {teams.map((t) => {
        const players = rows.filter((r) => r.team_id === t.team_id && r.athlete_id);
        const others = athletes.filter((a) => !players.some((p) => p.athlete_id === a.athlete_id));
        return (
          <section key={t.team_id} id={`t-${t.team_id}`} className="flex scroll-mt-4 flex-col gap-2">
            <SectionLabel right={<span className="text-xs text-muted">{players.length} players</span>}>{t.team}</SectionLabel>
            {[t.level, t.season].some(Boolean) ? <p className="-mt-1 text-[12px] text-muted">{[levelLabel(t.level), t.season].filter(Boolean).join(" · ")}</p> : null}
            <Card className="flex flex-col divide-y divide-line p-0">
              {players.map((p) => {
                const x = p.stint_id ? st.get(p.stint_id) : undefined;
                const g = reg.get(p.athlete_id!);
                const [pl, plc] = paidLabel(g?.plan_status);
                const contact = g ? [g.parent_name, g.parent_phone, g.parent_email].filter(Boolean).join(" · ") : "";
                return (
                  <div key={p.athlete_id} className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-3 py-1">
                    <Link href={`/athlete/${p.athlete_id}`} className="min-w-0 flex-1"><span className="block truncate font-semibold">{x?.jersey ? `#${x.jersey} ` : ""}{p.name}</span>
                      <span className="block text-[12px] text-muted">{[p.pos, p.grad_year ? `Class of ${p.grad_year}` : null].filter(Boolean).join(" · ")}</span>
                      {g ? <span className="block text-[12px] text-soft">{[g.age_at_cutoff != null ? `Age ${g.age_at_cutoff}` : null, g.plan_name, g.shirt_size ? `Shirt ${g.shirt_size}` : null].filter(Boolean).join(" · ")} · <span className={plc}>{pl}</span></span> : null}
                      {contact ? <span className="block truncate text-[12px] text-muted">Parent: {contact}</span> : null}</Link>
                    <form action={setTeamMember}><input type="hidden" name="team" value={t.team_id} /><input type="hidden" name="athlete" value={p.athlete_id!} /><input type="hidden" name="on" value="0" />
                      <button aria-label={`Take ${p.name} off ${t.team}`} className="min-h-11 px-2 text-[13px] text-muted hover:text-bad">Remove</button></form>
                    {x && !x.claimed ? (
                      <form action={invitePlayer} className="flex w-full items-center gap-2 pb-2">
                        <input type="hidden" name="athlete" value={p.athlete_id!} /><input type="hidden" name="team" value={t.team_id} />
                        <span className="text-[11px] text-muted">{x.invite === "sent" ? "Invite sent" : x.invite === "expired" ? "Invite expired" : "Not claimed"}</span>
                        <label className="sr-only" htmlFor={`inv-${p.athlete_id}-${t.team_id}`}>Email for {p.name}</label>
                        <input id={`inv-${p.athlete_id}-${t.team_id}`} name="email" type="email" required placeholder="email" className="min-h-11 min-w-0 flex-1 rounded-md border border-[#333] bg-[#111] px-2 text-[13px] text-cream" />
                        <button className="min-h-11 px-2 text-[13px] font-semibold text-gold">{x.invite === "none" ? "Invite" : "Resend"}</button>
                      </form>
                    ) : null}
                  </div>
                );
              })}
              {!players.length ? <p className="px-3 py-3 text-sm text-muted">No players yet.</p> : null}
            </Card>
            {others.length ? (
              <form action={setTeamMember} className="flex gap-2">
                <input type="hidden" name="team" value={t.team_id} /><input type="hidden" name="on" value="1" />
                <label htmlFor={`add-${t.team_id}`} className="sr-only">Add a player to {t.team}</label>
                <select id={`add-${t.team_id}`} name="athlete" defaultValue="" className={input}>
                  <option value="" disabled>Add a player…</option>
                  {others.map((a) => <option key={a.athlete_id} value={a.athlete_id}>{a.name}{a.pos ? ` · ${a.pos}` : ""}</option>)}
                </select>
                <button className="min-h-11 rounded-md bg-gold px-4 text-sm font-bold text-on-gold">Add</button>
              </form>
            ) : null}
            <AddPlayer team={t.team_id} name={t.team} />
            <ImportPlayers team={t.team_id} name={t.team} />
          </section>
        );
      })}
      {unassigned.length && teams.length ? (
        <section className="flex flex-col gap-2">
          <SectionLabel>Not on a team · {unassigned.length}</SectionLabel>
          <Card className="flex flex-col divide-y divide-line p-0">
            {unassigned.map((a) => {
              const g = reg.get(a.athlete_id);
              const [pl, plc] = paidLabel(g?.plan_status);
              return (
                <Link key={a.athlete_id} href={`/athlete/${a.athlete_id}`} className="block min-h-12 px-3 py-1.5">
                  <span className="block truncate font-semibold">{a.name}</span>
                  <span className="block text-[12px] text-soft">{[g?.age_at_cutoff != null ? `Age ${g.age_at_cutoff}` : null, a.pos, g?.plan_name].filter(Boolean).join(" · ")}{g ? " · " : ""}{g ? <span className={plc}>{pl}</span> : null}</span>
                  {g?.parent_name || g?.parent_phone ? <span className="block truncate text-[12px] text-muted">Parent: {[g.parent_name, g.parent_phone, g.parent_email].filter(Boolean).join(" · ")}</span> : null}
                </Link>
              );
            })}
          </Card>
        </section>
      ) : null}
      <p className="text-[12px] text-muted">Add players here one at a time or import a list, or have families join from your program&apos;s sign-up page or a team link. Adding a player never makes them visible to colleges. Only the player, or a parent if they&apos;re under 18, can do that.</p>
    </>
  );
}

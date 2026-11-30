import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Notice, Title } from "@/components/ui";
import { EXP_LABEL, LEVEL_LABEL, SIZES, label, type AppData } from "@/lib/domain/application";
import { loadAthlete } from "../header";

export const metadata = { title: "Player application" };

type Row = AppData & { org: string; completed_at: string | null };

export default async function Application({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requireMe();
  const { a, switcher } = await loadAthlete(me, id, "/application");
  // Row-level security: the family, and coaches of a program the athlete is in.
  const rows = await asUser(me.id, (q) => q<Row>(
    `select o.name org, aa.completed_at, aa.experience, aa.level, aa.team, aa.positions, aa.goals, aa.improve, aa.other_sports, aa.strengths, aa.why,
            aa.fav_player, aa.hype_song, aa.shirt_size, aa.how_heard
     from athlete_applications aa join orgs o on o.id = aa.org_id where aa.athlete_id = $1 order by aa.updated_at desc`, [a.id]));
  const orgs = await asUser(me.id, (q) => q<{ id: string; name: string }>(
    `select o.id, o.name from program_athletes pa join orgs o on o.id = pa.org_id where pa.athlete_id = $1 and pa.status = 'active' and o.application_enabled`, [a.id]));
  const row = (k: string, v: string | null | undefined) => v ? (
    <div className="flex flex-col gap-0.5 border-b border-line py-2 last:border-0"><dt className="text-xs uppercase tracking-wide text-muted">{k}</dt><dd className="text-sm">{v}</dd></div>
  ) : null;
  return (
    <>
      {switcher}
      <Link href={`/athlete/${a.id}`} className="min-h-11 py-3 text-sm text-muted hover:text-cream">← {a.first_name}</Link>
      <Title sub="Answers from the player application. Only the family and the program's coaches can see them.">Player application</Title>
      {!rows.length ? <Notice>{a.family ? `${a.first_name} hasn't filled this in yet.` : "Nothing filled in yet."}</Notice> : null}
      {rows.map((r) => (
        <Card key={r.org}>
          <h2 className="mb-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">{r.org}{r.completed_at ? "" : " · in progress"}</h2>
          <dl>
            {row("Experience", EXP_LABEL(r.experience))}
            {row("Level", LEVEL_LABEL(r.level))}
            {row("Team or school", r.team)}
            {row("Position", r.positions?.join(" · "))}
            {row("Goals", r.goals?.join(" · "))}
            {row("Wants to level up", r.improve?.join(" · "))}
            {row("Best at", r.strengths)}
            {row("Why they play", r.why)}
            {row("Favorite player", r.fav_player)}
            {row("Walk-up song", r.hype_song)}
            {row("Other sports", r.other_sports?.join(" · "))}
            {row("Shirt size", label(SIZES, r.shirt_size))}
            {row("Heard about us from", r.how_heard)}
          </dl>
        </Card>
      ))}
      {a.family ? orgs.map((o) => (
        <Link key={o.id} href={`/register/application?athlete=${a.id}&next=${encodeURIComponent(`/athlete/${a.id}/application`)}`}
          className="flex min-h-12 items-center justify-center rounded-md bg-gold px-4 font-cond text-[17px] font-extrabold uppercase tracking-[2px] text-on-gold">
          {rows.some((r) => r.org === o.name && r.completed_at) ? "Edit answers" : "Finish the application"}
        </Link>
      )) : null}
    </>
  );
}

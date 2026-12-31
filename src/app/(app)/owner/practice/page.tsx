import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { dayTime } from "@/lib/domain/format";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";
import { HowTo } from "@/components/how-to";
import { applyTemplate, deletePlan } from "./actions";

export const metadata = { title: "Practice plans" };

type Sess = { id: string; title: string; starts_at: string; plan_id: string | null; published: boolean; blocks: number };
type Tpl = { id: string; name: string; blocks: number; minutes: number };
const h2 = "mt-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft";

/** Head coach: build the night once, reuse it, and every coach runs the same system. */
export default async function PracticePlans({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("sessions.manage_all") || !me.features.practice_plans) notFound();
  const { sessions, templates } = await asUser(me.id, async (q) => ({
    sessions: await q<Sess>(`
      select s.id, s.title, s.starts_at, p.id plan_id, p.published_at is not null published,
        (select count(*)::int from practice_blocks b where b.plan_id = p.id) blocks
      from sessions s left join practice_plans p on p.session_id = s.id
      where s.org_id = $1 and s.kind = 'group' and s.ends_at > now() and s.starts_at < now() + interval '35 days' and s.canceled_at is null
      order by s.starts_at`, [me.orgId]),
    templates: await q<Tpl>(`
      select p.id, p.name, count(b.id)::int blocks, coalesce(sum(b.minutes) filter (where not b.with_prev), 0)::int minutes
      from practice_plans p left join practice_blocks b on b.plan_id = p.id
      where p.org_id = $1 and p.template group by p.id order by p.name`, [me.orgId]),
  }));
  const unplanned = sessions.filter((s) => !s.published).length;

  return (
    <>
      <Link href="/owner" className="text-sm text-soft hover:text-cream">← Owner</Link>
      <Title sub="Build the night in blocks. Each coach sees the whole night on their phone, with their own block marked.">Practice plans</Title>
      {sp.ok ? <Notice tone="good">{sp.ok}</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}
      <HowTo open={templates.length === 0} title="How practice plans work (1 minute)" steps={[
        <>Tap <b className="text-cream">New template</b> and build your standard night: warm-up, speed, position blocks, 7v7, finish. Each block gets minutes, who it&apos;s for, drills and an optional focus.</>,
        <>Save it as a template. Then check the nights below and tap <b className="text-cream">Use on these nights</b>. It&apos;s published to them right away.</>,
        <>Want a different focus one night, like &ldquo;inside hands&rdquo;? Tap that night, change it, and publish. Only that night changes.</>,
        <>Coaches get a notification. On their session screen they see the full schedule with clock times, and their own block is marked so they know where to be.</>,
      ]} tip="A draft stays private to you until you publish it. Families never see practice plans." />

      <div className="flex items-center justify-between gap-3">
        <h2 className={h2}>Templates</h2>
        <Link href="/owner/practice/edit?template=1" className="flex min-h-11 items-center rounded-md bg-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold">New template</Link>
      </div>
      {templates.length === 0 ? <Empty title="No templates yet">Start with your standard Tuesday night.</Empty> : templates.map((t) => (
        <Card key={t.id} className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><div className="font-semibold">{t.name}</div><div className="text-xs text-soft">{t.blocks} blocks</div></div>
            <Link href={`/owner/practice/edit?plan=${t.id}`} className="flex min-h-11 flex-none items-center text-sm font-semibold text-gold">Edit</Link>
          </div>
          {sessions.length ? (
            <form action={applyTemplate} className="flex flex-col gap-2">
              <input type="hidden" name="template" value={t.id} />
              <details className="rounded-md border border-line p-2">
                <summary className="flex min-h-10 cursor-pointer items-center text-sm font-semibold">Pick nights to use it on</summary>
                <div className="mt-2 flex flex-col gap-1">
                  {sessions.map((s) => (
                    <label key={s.id} className="flex min-h-11 items-center gap-3 rounded-md px-2 text-sm hover:bg-white/5">
                      <input type="checkbox" name="session" value={s.id} defaultChecked={!s.published} className="h-5 w-5 accent-[var(--color-gold)]" />
                      <span className="min-w-0 flex-1">{s.title} <span className="text-soft">· {dayTime(s.starts_at)}</span></span>
                      {s.published ? <Pill>has a plan</Pill> : null}
                    </label>
                  ))}
                </div>
              </details>
              <button className="min-h-11 rounded-md border border-gold font-semibold text-gold hover:bg-gold/10">Use on these nights</button>
            </form>
          ) : null}
          <form action={deletePlan}><input type="hidden" name="plan" value={t.id} /><button className="text-xs text-muted hover:text-bad">Delete template</button></form>
        </Card>
      ))}

      <h2 className={h2}>Next 5 weeks {unplanned ? <span className="text-bad">· {unplanned} without a plan</span> : null}</h2>
      {sessions.length === 0 ? <Empty title="No sessions yet">No group sessions are posted for the next 5 weeks.</Empty> : (
        <Card className="flex flex-col divide-y divide-line p-0">
          {sessions.map((s) => (
            <Link key={s.id} href={s.plan_id ? `/owner/practice/edit?plan=${s.plan_id}` : `/owner/practice/edit?session=${s.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-white/5">
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{s.title}</span><span className="block text-xs text-soft">{dayTime(s.starts_at)}</span></span>
              {s.published ? <Pill tone="good">Published · {s.blocks}</Pill> : s.plan_id ? <Pill>Draft</Pill> : <span className="text-sm font-semibold text-gold">Build →</span>}
            </Link>
          ))}
        </Card>
      )}
    </>
  );
}

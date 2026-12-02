import Link from "next/link";
import { redirect } from "next/navigation";
import { homeFor, requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Title } from "@/components/ui";
import { BroadcastForm, type Row, type Tpl } from "./form";

export const metadata = { title: "Message several families" };

export default async function Broadcast({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const { f = "all" } = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.features.messaging || !me.perms.includes("roster.manage")) redirect(homeFor(me));
  const org = me.orgId;
  const { rows, plans, teams, templates } = await asUser(me.id, async (q) => ({
    rows: await q<Row & { paying: boolean; pending: boolean; past_due: boolean; plan_ids: string[]; team_ids: string[] }>(`
      select a.id, a.first_name || ' ' || a.last_name as name,
        coalesce((select string_agg(p.name, ' + ' order by p.class_only, p.name) from memberships m join plans p on p.id = m.plan_id where m.athlete_id = a.id and p.org_id = $1 and m.status in ('active','past_due')), '') plans,
        exists (select 1 from memberships m join plans p on p.id = m.plan_id where m.athlete_id = a.id and p.org_id = $1 and m.status = 'active') paying,
        exists (select 1 from memberships m join plans p on p.id = m.plan_id where m.athlete_id = a.id and p.org_id = $1 and m.status = 'pending') pending,
        exists (select 1 from memberships m join plans p on p.id = m.plan_id where m.athlete_id = a.id and p.org_id = $1 and m.status = 'past_due') past_due,
        coalesce((select array_agg(m.plan_id) from memberships m join plans p on p.id = m.plan_id where m.athlete_id = a.id and p.org_id = $1 and m.status in ('active','past_due','pending')), '{}') plan_ids,
        coalesce((select array_agg(s.team_id) from stints s where s.athlete_id = a.id and s.ended_on is null), '{}') team_ids,
        '' as state
      from athletes a join program_athletes pa on pa.athlete_id = a.id and pa.org_id = $1 and pa.status = 'active'
      order by a.first_name, a.last_name`, [org]),
    plans: await q<{ id: string; name: string }>("select id, name from plans where org_id = $1 and active order by price_cents desc", [org]),
    teams: await q<{ id: string; name: string }>("select id, name from teams where org_id = $1 and active order by name", [org]),
    templates: await q<Tpl>("select id, title, body from message_templates where org_id = $1 order by title", [org]),
  }));
  const unpaid = (r: (typeof rows)[number]) => r.past_due || (r.pending && !r.paying);
  const pick = rows.filter((r) => f === "all" ? true : f === "unpaid" ? unpaid(r) : f.startsWith("plan:") ? r.plan_ids.includes(f.slice(5)) : f.startsWith("team:") ? r.team_ids.includes(f.slice(5)) : true)
    .map((r) => ({ id: r.id, name: r.name, plans: r.plans, state: r.past_due ? "payment failed" : r.pending && !r.paying ? "unpaid" : r.paying ? "paid" : "no plan" }));
  const chips = [["all", `Everyone`], ["unpaid", "Unpaid"], ...plans.map((p) => [`plan:${p.id}`, p.name]), ...teams.map((t) => [`team:${t.id}`, t.name])];
  return (
    <>
      <Link href="/messages" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Messages</Link>
      <Title sub="Pick who gets it. Each family replies in their own private conversation.">Message several families</Title>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {chips.map(([k, label]) => (
          <Link key={k} href={`/messages/broadcast?f=${encodeURIComponent(k)}`} aria-current={f === k ? "page" : undefined}
            className={`flex min-h-11 flex-none items-center rounded-full border px-4 text-sm font-semibold ${f === k ? "border-gold bg-gold text-on-gold" : "border-line bg-panel"}`}>{label}</Link>
        ))}
      </div>
      <BroadcastForm key={f} rows={pick} templates={templates} />
    </>
  );
}

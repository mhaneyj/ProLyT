import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Empty, LinkButton, Pill, Title } from "@/components/ui";
import { money } from "@/lib/domain/format";

export const metadata = { title: "Plan members" };

type M = { athlete_id: string; name: string; grade: number | null; status: string; billed: boolean; since: string; parent: string | null; email: string | null; phone: string | null };

export default async function PlanMembers({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const me = await requirePerm("roster.manage");
  const data = await asUser(me.id, async (q) => {
    const [p] = await q<{ name: string; price_cents: number; seat_cap: number | null; taken: number }>(
      "select name, price_cents, seat_cap, plan_seats_taken(id) taken from plans where id = $1 and org_id = $2", [id, me.orgId]);
    if (!p) return null;
    const rows = await q<M>(`
      select a.id athlete_id, a.first_name || ' ' || a.last_name name, grade_of(a.grad_year) grade, m.status::text status, (m.stripe_subscription_id is not null) billed,
        m.created_at::date::text since, pr.name parent, pr.email, pr.phone
      from memberships m join athletes a on a.id = m.athlete_id
      left join lateral (select name, email, phone from athlete_parents(a.id) limit 1) pr on true
      where m.plan_id = $1 and m.status in ('active', 'past_due', 'pending', 'paused')
      order by case m.status::text when 'active' then 0 when 'past_due' then 1 when 'pending' then 2 else 3 end, a.first_name, a.last_name`, [id]);
    return { p, rows };
  });
  if (!data) notFound();
  const { p, rows } = data;
  const tone = (s: string) => (s === "active" ? "good" : s === "pending" ? "warn" : s === "past_due" ? "bad" : "muted") as "good" | "warn" | "bad" | "muted";
  return (
    <>
      <Link href="/owner/plans" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Training plans</Link>
      <Title sub={`${money(p.price_cents)}/mo · ${rows.length} ${rows.length === 1 ? "athlete" : "athletes"}${p.seat_cap ? ` · ${p.taken} of ${p.seat_cap} seats` : ""}`}>{p.name}</Title>
      {rows.length ? <LinkButton href={`/messages/broadcast?f=${encodeURIComponent(`plan:${id}`)}`}>Message these families</LinkButton> : null}
      {rows.length === 0 ? <Empty title="No one on this plan yet">Add an athlete from their profile under Plans and payment, or families can pick it when they sign up.</Empty> : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.athlete_id}>
              <Card className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <Link href={`/athlete/${r.athlete_id}`} className="min-h-11 flex-1 truncate text-[17px] font-semibold leading-[44px]">{r.name}</Link>
                  <Pill tone={tone(r.status)}>{r.status === "past_due" ? "payment failed" : r.status === "pending" ? "unpaid" : r.status}</Pill>
                </div>
                <div className="text-[12px] text-soft">{[r.grade !== null ? `Grade ${r.grade}` : null, r.billed ? "billed" : "comped / no billing", `since ${r.since}`].filter(Boolean).join(" · ")}</div>
                {r.parent || r.email ? (
                  <div className="flex flex-wrap items-center gap-x-3 text-[13px]">
                    <span>{r.parent ?? "Parent"}</span>
                    {r.email ? <a href={`mailto:${r.email}`} className="flex min-h-11 items-center text-gold">{r.email}</a> : null}
                    {r.phone ? <a href={`tel:${r.phone}`} className="flex min-h-11 items-center text-gold">{r.phone}</a> : null}
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

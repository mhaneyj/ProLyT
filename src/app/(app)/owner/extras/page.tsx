import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { dayTime, money } from "@/lib/domain/format";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";
import { HowTo } from "@/components/how-to";
import { chargeOne, setPrice, waive } from "./actions";

export const metadata = { title: "Extra sessions" };

type Row = { id: string; first: string; last: string; title: string; starts_at: string; status: string; amount_cents: number; note: string | null; plan: string | null; per_week: number | null };
const h2 = "mt-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft";
const LABEL: Record<string, [string, "muted" | "good" | "gold" | "warn" | "bad"]> = {
  free: ["Free (first in 90 days)", "muted"], makeup: ["Make-up credit", "muted"], waived: ["Waived", "muted"], charged: ["Charged", "good"], failed: ["Didn't go through", "bad"], pending: ["To charge", "gold"],
};

/** Owner: kids who trained past their plan's weekly sessions. Nobody is turned away at the field; this is the follow-up. */
export default async function Extras({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("billing.manage") || !me.features.extra_charges) notFound();
  const { rows, price } = await asUser(me.id, async (q) => ({
    rows: await q<Row>(`
      select e.id, a.first_name first, a.last_name last, s.title, s.starts_at, e.status, e.amount_cents, e.note, pl.plan, pl.per_week
      from extra_session_charges e join athletes a on a.id = e.athlete_id join sessions s on s.id = e.session_id
      cross join lateral (select * from athlete_plan(e.athlete_id, e.org_id)) pl
      where e.org_id = $1 and (e.status in ('pending', 'failed') or e.created_at > now() - interval '45 days')
      order by (e.status in ('pending', 'failed')) desc, s.starts_at desc limit 200`, [me.orgId]),
    price: (await q<{ c: number | null }>("select extra_price_cents c from orgs where id = $1", [me.orgId]))[0]?.c ?? null,
  }));
  const open = rows.filter((r) => r.status === "pending" || r.status === "failed");
  const rest = rows.filter((r) => !open.includes(r));
  const owed = open.reduce((t, r) => t + r.amount_cents, 0);

  return (
    <>
      <Link href="/owner" className="text-sm text-soft hover:text-cream">← Owner</Link>
      <Title sub="Kids who trained more than their plan includes in a week. Nobody gets turned away at the field; this is where you follow up.">Extra sessions</Title>
      {sp.ok ? <Notice tone="good">{sp.ok}</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}
      <HowTo open={rows.length === 0} title="How extra sessions work" steps={[
        <>Coaches check kids in like normal. When a kid trains more group sessions in a week than their plan covers, it shows up here.</>,
        <>A make-up credit covers it first (from a session the parent marked out of, or one called off for lightning). The first extra in 90 days is free, and the family gets a friendly heads-up.</>,
        <>After that, it waits here at your extra session price. Tap <b className="text-cream">Charge</b> to put it on the card the family pays their plan with, or <b className="text-cream">Waive</b> it. Nothing is charged until you tap.</>,
      ]} tip="Put it in your registration terms: “Extra sessions beyond your plan are charged to your card on file.” Families who agreed up front don't dispute it." />

      <Card className="flex flex-col gap-2">
        <form action={setPrice} className="flex items-end gap-2">
          <label className="min-w-0 flex-1 text-sm font-semibold">Extra session price
            <input name="price" inputMode="decimal" defaultValue={price ? (price / 100).toString() : ""} placeholder="50" className="mt-1 min-h-11 w-full rounded-md border border-[#333] bg-[#111] px-3 text-[16px] text-cream" /></label>
          <button className="min-h-11 rounded-md border border-line px-4 text-sm font-semibold hover:border-gold">Save</button>
        </form>
        <p className="text-xs text-muted">{price ? `Extras are ${money(price)}.` : "No price set, so extras are tracked but never charged."} Leave it blank to only track them.</p>
      </Card>

      <h2 className={h2}>To decide {open.length ? <span className="text-gold">· {open.length} · {money(owed)}</span> : null}</h2>
      {open.length === 0 ? <Empty title="Nothing to decide">Extra sessions that need a charge or a waive show up here.</Empty> : open.map((r) => (
        <Card key={r.id} className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold">{r.first} {r.last}</div>
              <div className="text-xs text-soft">{r.title} · {dayTime(r.starts_at)}{r.per_week ? ` · ${r.plan} plan, ${r.per_week} a week` : ""}</div>
              {r.status === "failed" && r.note ? <div className="mt-1 text-xs text-bad">{r.note}</div> : null}
            </div>
            <span className="tabular flex-none font-display text-xl">{money(r.amount_cents)}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <form action={chargeOne}><input type="hidden" name="id" value={r.id} />
              <button className="min-h-11 w-full rounded-md bg-gold font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold">{r.status === "failed" ? "Try again" : "Charge"}</button></form>
            <form action={waive}><input type="hidden" name="id" value={r.id} />
              <button className="min-h-11 w-full rounded-md border border-line font-semibold hover:border-gold">Waive</button></form>
          </div>
        </Card>
      ))}

      {rest.length ? (
        <>
          <h2 className={h2}>Last 45 days</h2>
          <Card className="flex flex-col divide-y divide-line p-0">
            {rest.map((r) => (
              <div key={r.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{r.first} {r.last}</span><span className="block text-xs text-soft">{r.title} · {dayTime(r.starts_at)}</span></span>
                <Pill tone={LABEL[r.status]?.[1]}>{LABEL[r.status]?.[0] ?? r.status}{r.status === "charged" ? ` ${money(r.amount_cents)}` : ""}</Pill>
              </div>
            ))}
          </Card>
        </>
      ) : null}
    </>
  );
}

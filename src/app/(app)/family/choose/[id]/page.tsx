import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { loadPlayerCard } from "@/lib/cards";
import { money } from "@/lib/domain/format";
import { formatValue, metricLabel, METRICS } from "@/lib/domain/metrics";
import { attrLabel } from "@/lib/domain/rating";
import { feePercent } from "@/lib/fees";
import { stripeConfigured } from "@/lib/stripe";
import { Notice } from "@/components/ui";

export const metadata = { title: "Training" };

type Plan = { id: string; name: string; price_cents: number; sessions_per_week: number | null; program: string; fee_paid_by: "program" | "family"; description: string | null; includes: string[]; featured: boolean; class_only: boolean; seat_group: string | null; reg: number; sib: number; bill_from: string | null };

/** Price per session, using an average month (52 weeks / 12). */
const perSession = (p: Plan) => (p.sessions_per_week ? Math.round(p.price_cents / (p.sessions_per_week * (52 / 12)) / 100) * 100 : null);

export default async function Training({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  const me = await requireRole("guardian");
  const data = await asUser(me.id, async (q) => {
    const [a] = await q<{ first_name: string }>(
      "select a.first_name from athletes a join guardians g on g.athlete_id = a.id and g.user_id = $2 where a.id = $1", [id, me.id]);
    if (!a) return null;
    const allPlans = await q<Plan>(`
      select to_char(o.billing_starts_on, 'YYYY-MM-DD') bill_from, p.id, p.name, p.price_cents, p.sessions_per_week, o.name program, o.fee_paid_by, p.description, p.includes, p.featured, p.class_only, p.seat_group,
        case when exists (select 1 from memberships m2 join plans p2 on p2.id = m2.plan_id where m2.athlete_id = $1 and p2.org_id = p.org_id and m2.registration_fee_cents > 0) then 0 else coalesce(o.registration_fee_cents, 0) end reg,
        case when exists (select 1 from guardians g2 join memberships m3 on m3.athlete_id = g2.athlete_id join plans p3 on p3.id = m3.plan_id
          where g2.user_id = $2 and g2.athlete_id <> $1 and p3.org_id = p.org_id and m3.status in ('active', 'past_due')) then coalesce(o.sibling_discount_cents, 0) else 0 end sib
      from plans p join orgs o on o.id = p.org_id
      join program_athletes pa on pa.org_id = p.org_id and pa.athlete_id = $1 and pa.status = 'active'
      join athletes ath on ath.id = pa.athlete_id
      where p.active and (not plan_full(p.id) or p.id = (select m9.plan_id from memberships m9 join plans p9 on p9.id = m9.plan_id where m9.athlete_id = $1 order by p9.class_only, m9.created_at desc limit 1)) and (p.min_grade is null and p.max_grade is null or grade_of(ath.grad_year) between coalesce(p.min_grade, 0) and coalesce(p.max_grade, 12)) order by o.name, p.sort, p.price_cents`, [id, me.id]);
    const [cur] = await q<{ plan_id: string; status: string }>(
      "select m.plan_id, m.status from memberships m join plans p on p.id = m.plan_id where m.athlete_id = $1 order by p.class_only, m.created_at desc limit 1", [id]);
    const held = await q<{ plan_id: string; class_only: boolean; seat_group: string | null }>(
      "select m.plan_id, p.class_only, p.seat_group from memberships m join plans p on p.id = m.plan_id where m.athlete_id = $1 and m.status in ('active', 'past_due')", [id]);
    return { a, plans: allPlans, held, cur: cur ?? null };
  });
  if (!data) notFound();
  const { a, plans: allPlans, held, cur } = data;
  // A family with a paid tiered plan can add a class-only plan (Lem's class) on top; it is shown as an add-on, not a replacement.
  const hasMain = held.some((h) => !h.class_only);
  const addons = allPlans.filter((p) => p.class_only && hasMain && !held.some((h) => h.plan_id === p.id || (p.seat_group && h.seat_group === p.seat_group)));
  const plans = allPlans.filter((p) => !addons.includes(p) && !(p.class_only && hasMain));
  const card = await loadPlayerCard(me.id, id);
  const goal = card?.goal ?? null;
  const pay = stripeConfigured && me.features.payments;
  const rates = plans.map(perSession).filter((n): n is number => n !== null);
  const best = rates.length > 1 ? Math.min(...rates) : null;
  const active = cur && cur.status === "active" ? cur.plan_id : null;
  const picked = cur?.plan_id ?? plans.find((p) => p.featured)?.id ?? plans[Math.min(1, plans.length - 1)]?.id; // their plan, else the program's featured one, else the middle
  const regFee = Math.max(0, ...plans.map((p) => p.reg));
  const sib = Math.max(0, ...plans.map((p) => p.sib));
  // A program can take registration now and start monthly billing later.
  const from = plans.find((p) => p.bill_from)?.bill_from ?? null;
  const billFrom = from && Date.parse(`${from}T08:00:00Z`) > Date.now() + 3 * 86400_000
    ? new Date(`${from}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : null;
  const familyFee = plans.some((p) => p.fee_paid_by === "family");
  const program = plans[0]?.program ?? "your program";

  return (
    <>
      <Link href="/family" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Home</Link>
      <div className="flex flex-col gap-1">
        <span className="font-cond text-[13px] font-extrabold uppercase tracking-[3px] text-gold">Train with {program}</span>
        <h1 className="font-display text-[38px] uppercase leading-none">{a.first_name}&apos;s training</h1>
        <p className="text-sm text-soft">Pick how often {a.first_name} trains. Billed monthly; book sessions from the schedule.</p>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}

      {card ? (
        <Link href={`/athlete/${id}/cards`} className="flex items-center gap-3 rounded-[14px] border border-line bg-panel p-3.5 hover:border-gold">
          <span className="grid size-14 flex-none place-items-center rounded-lg bg-ink font-display text-[26px] text-gold">{card.rating.ovr ?? "--"}</span>
          <span className="min-w-0 text-sm">
            {goal ? (
              <>
                <span className="block font-semibold">Next level: {METRICS[goal.metric]?.lowerIsBetter ? (METRICS[goal.metric]?.sport === "hockey" ? "skate" : "run") : "hit"} {formatValue(goal.metric, goal.target)} in the {metricLabel(goal.metric).toLowerCase()}</span>
                <span className="block text-[13px] text-muted">{attrLabel(goal.attr, card.rating.group)} up {goal.gain} on {a.first_name}&apos;s Player Card. Coaches log every test.</span>
              </>
            ) : (
              <>
                <span className="block font-semibold">{card.rating.ovr === null ? `Unlock ${a.first_name}'s rating` : `${a.first_name}'s Player Card`}</span>
                <span className="block text-[13px] text-muted">Coaches log tests at sessions. Every result moves the card.</span>
              </>
            )}
          </span>
        </Link>
      ) : null}

      {plans.length === 0 && !addons.length ? (
        <Notice>{program} hasn&apos;t posted training plans yet. You can still book free sessions from the schedule.</Notice>
      ) : (
        <form action="/api/stripe/checkout" method="post" className="flex flex-col gap-2.5">
          <input type="hidden" name="athlete_id" value={id} />
          <fieldset className="flex flex-col gap-2.5">
            <legend className="sr-only">Training plan</legend>
            {plans.map((p) => {
              const each = perSession(p);
              return (
                <label key={p.id} className="relative block cursor-pointer">
                  <input type="radio" name="plan_id" value={p.id} defaultChecked={p.id === picked} className="peer sr-only" />
                  <span className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border-2 border-line bg-panel p-4 transition-colors peer-checked:border-gold peer-checked:bg-gold/[0.07] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-gold">
                    <span className="flex w-16 flex-none flex-col items-center leading-none">
                      <span className="font-display text-[40px]">{p.sessions_per_week ?? "—"}<span className="text-[22px]">×</span></span>
                      <span className="mt-1 font-cond text-[12px] font-extrabold uppercase tracking-[1.5px] text-muted">a week</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{p.name}</span>
                        {active === p.id ? <span className="rounded-full bg-good/15 px-2 py-0.5 text-[11px] font-bold text-good">Current</span>
                          : p.featured ? <span className="rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-on-gold">Most popular</span>
                          : best !== null && each === best ? <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold text-gold">Best value</span> : null}
                      </span>
                      <span className="block text-[13px] text-muted">{each ? `About ${money(each)} a session` : "Sessions as scheduled"}</span>
                    </span>
                    <span className="flex-none text-right leading-none">
                      <span className="tabular font-display text-[26px]">{money(p.price_cents)}</span>
                      <span className="block text-[12px] text-muted">a month</span>
                    </span>
                    {p.description || p.includes.length ? (
                      <span className="block w-full border-t border-line pt-2.5">
                        {p.description ? <span className="block text-[13px] text-soft">{p.description}</span> : null}
                        {p.includes.length ? (
                          <span className="mt-1.5 grid gap-1">
                            {p.includes.map((i) => <span key={i} className="flex gap-2 text-[13px]"><span aria-hidden="true" className="text-gold">✓</span><span>{i}</span></span>)}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                  <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 hidden size-6 place-items-center rounded-full bg-gold text-[13px] font-bold text-on-gold peer-checked:grid">✓</span>
                </label>
              );
            })}
          </fieldset>
          <button className="mt-1 min-h-14 rounded-md bg-gold font-cond text-[19px] font-extrabold uppercase tracking-[2px] text-on-gold">
            {pay ? "Continue to payment" : "Choose this plan"}
          </button>
          <p className="text-center text-[12px] text-muted">
            {billFrom ? `${regFee > 0 ? `Today you pay only the one-time ${money(regFee)} registration fee. ` : "Nothing is charged today. "}Monthly billing starts ${billFrom}. ` : regFee > 0 ? `Your first payment also includes a one-time ${money(regFee)} registration fee. ` : ""}
            {sib > 0 ? `Sibling discount: ${money(sib)} off each month, applied at checkout. ` : ""}
            {pay ? `Secure checkout by Stripe.${familyFee ? ` A ${feePercent()} service fee is added at checkout.` : ""}` : `${program} will tell you how to pay.`}
            {cur && cur.status !== "active" ? " You can switch plans until you pay." : ""}
          </p>
        </form>
      )}

      {addons.length ? (
        <form action="/api/stripe/checkout" method="post" className="flex flex-col gap-2.5">
          <input type="hidden" name="athlete_id" value={id} />
          <h2 className="font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Add a class</h2>
          {addons.map((p, i) => (
            <label key={p.id} className="relative block cursor-pointer">
              <input type="radio" name="plan_id" value={p.id} defaultChecked={i === 0} className="peer sr-only" />
              <span className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border-2 border-line bg-panel p-4 transition-colors peer-checked:border-gold peer-checked:bg-gold/[0.07]">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{p.name}</span>
                  {p.description ? <span className="block text-[13px] text-soft">{p.description}</span> : null}
                  <span className="block text-[12px] text-muted">Added to {a.first_name}&apos;s current plan. Billed separately each month.</span>
                </span>
                <span className="flex-none text-right leading-none">
                  <span className="tabular font-display text-[26px]">{money(p.price_cents)}</span>
                  <span className="block text-[12px] text-muted">a month</span>
                </span>
              </span>
            </label>
          ))}
          <button className="min-h-14 rounded-md border-2 border-gold font-cond text-[19px] font-extrabold uppercase tracking-[2px] text-gold">
            {pay ? "Add and continue to payment" : "Add this class"}
          </button>
          <p className="text-center text-[12px] text-muted">{billFrom ? `Nothing is charged today. Monthly billing starts ${billFrom}.` : "Charged monthly through secure checkout."}</p>
        </form>
      ) : null}
    </>
  );
}

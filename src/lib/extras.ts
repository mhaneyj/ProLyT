import "server-only";
import { asService } from "./db";
import { pushTo, familyOf } from "./push";
import { stripe, stripeConfigured } from "./stripe";
import { programCharge, onAccount } from "./program-charge";
import { priceWithFee } from "./fees";

const dollars = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

/**
 * After a check-in: tell the family about any extra session it created, once.
 * Free and make-up ones are a friendly heads-up; a pending one says what it costs before anyone charges it.
 */
export async function notifyExtras(sessionId: string) {
  const rows = await asService((q) => q<{ id: string; athlete_id: string; status: string; amount_cents: number; first: string; plan: string | null; per_week: number | null; price: number | null }>(`
    with claimed as (
      update extra_session_charges set notified_at = now()
      where session_id = $1 and notified_at is null and status in ('free', 'makeup', 'pending')
      returning id, athlete_id, org_id, status, amount_cents)
    select c.id, c.athlete_id, c.status, c.amount_cents, a.first_name first, pl.plan, pl.per_week, o.extra_price_cents price
    from claimed c join athletes a on a.id = c.athlete_id join orgs o on o.id = c.org_id
    left join lateral (select * from athlete_plan(c.athlete_id, c.org_id)) pl on true`, [sessionId]));
  for (const r of rows) {
    const covers = r.per_week ? `Your ${r.plan ? `${r.plan} ` : ""}plan covers ${r.per_week} a week.` : "";
    const body = r.status === "makeup" ? `${r.first} trained an extra session this week. It used a make-up credit, so there's nothing to pay.`
      : r.status === "free" ? `${r.first} trained an extra session this week. ${covers} This one's on us.${r.price ? ` After this, extra sessions are ${dollars(r.price)}, charged to your card on file.` : ""}`
      : `${r.first} trained an extra session this week. ${covers} Extra sessions are ${dollars(r.amount_cents)}, charged to your card on file. Want more sessions every week? Ask about a bigger plan.`;
    await pushTo(await familyOf(r.athlete_id), { title: "Extra session", body, url: "/family", tag: `extra-${r.id}` });
  }
}

export type ChargeResult = { ok: true } | { ok: false; error: string };

/**
 * Charge one pending extra session to the card the family pays their membership with.
 * Only for programs paid directly (the program is the seller). The owner taps Charge; nothing runs on its own.
 */
export async function chargeExtra(chargeId: string, byUser: string): Promise<ChargeResult> {
  const [c] = await asService((q) => q<{ id: string; org_id: string; athlete_id: string; amount_cents: number; status: string; first: string; title: string; program: string; sub: string | null; paid_by: "program" | "family"; intent: string | null; canceled: boolean }>(`
    select e.id, e.org_id, e.athlete_id, e.amount_cents, e.status, e.stripe_payment_intent intent, s.canceled_at is not null canceled, a.first_name first, s.title, o.name program, o.fee_paid_by paid_by,
      (select m.stripe_subscription_id from memberships m join plans p on p.id = m.plan_id
        where m.athlete_id = e.athlete_id and p.org_id = e.org_id and m.status in ('active', 'past_due') and m.stripe_subscription_id is not null
        order by p.class_only, m.created_at desc limit 1) sub
    from extra_session_charges e join athletes a on a.id = e.athlete_id join sessions s on s.id = e.session_id join orgs o on o.id = e.org_id
    where e.id = $1`, [chargeId]));
  if (!c) return { ok: false, error: "Unknown charge" };
  if (c.status !== "pending" && c.status !== "failed") return { ok: false, error: "This one is already settled" };
  if (c.canceled) return { ok: false, error: "That session was called off, so there's nothing to charge." };
  if (!stripeConfigured) return { ok: false, error: "Payments aren't connected yet, so nothing was charged. Collect it in person or waive it." };
  const pc = await programCharge(c.org_id);
  if (!pc.direct || !pc.ready) return { ok: false, error: "Card charges need the program's own Stripe account to be set up. Collect it in person or waive it." };
  if (!c.sub) return { ok: false, error: `${c.first} has no card on file from a monthly plan. Collect it in person or waive it.` };
  const opts = onAccount(pc);
  const fail = async (msg: string, intent: string | null = null): Promise<ChargeResult> => {
    await asService((q) => q("select record_extra_charge($1, 'failed', $2, $3, $4)", [c.id, intent, msg, byUser]));
    return { ok: false, error: msg };
  };
  try {
    const sub = await stripe().subscriptions.retrieve(c.sub, { expand: ["customer"] }, opts);
    const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
    const custObj = typeof sub.customer === "string" ? null : sub.customer;
    const pmRaw = sub.default_payment_method ?? (custObj && !("deleted" in custObj && custObj.deleted) ? custObj.invoice_settings?.default_payment_method : null);
    const pm = typeof pmRaw === "string" ? pmRaw : pmRaw?.id;
    if (!pm) return fail("No saved card on the membership. Ask the family to update their card, or collect it in person.");
    const { feeCents, totalCents } = priceWithFee(c.amount_cents, c.paid_by);
    // One payment per extra session, ever. It's saved before it's confirmed, so a retry (after a decline, or after a
    // hiccup recording the result) reuses it and can never charge the family twice.
    let pi = c.intent ? await stripe().paymentIntents.retrieve(c.intent, {}, opts) : await stripe().paymentIntents.create({
      amount: totalCents, currency: "usd", customer, payment_method: pm, // confirmed below with off_session (Stripe only accepts off_session when confirming)
      description: `${c.program} · extra session · ${c.first} · ${c.title}`,
      metadata: { extra_charge_id: c.id, org_id: c.org_id, athlete_id: c.athlete_id },
      application_fee_amount: feeCents,
    }, { ...opts, idempotencyKey: `extra-${c.id}` });
    if (!c.intent) await asService((q) => q("select attach_extra_intent($1, $2)", [c.id, pi.id]));
    if (pi.status === "requires_payment_method" || pi.status === "requires_confirmation") {
      pi = await stripe().paymentIntents.confirm(pi.id, { payment_method: pm, off_session: true }, opts);
    }
    if (pi.status === "processing") return { ok: false, error: "Stripe is still processing this payment. Check back in a few minutes." };
    if (pi.status !== "succeeded") return fail(`The card needs the family's approval (${pi.status}). Ask them to update their card.`, pi.id);
    await asService((q) => q("select record_extra_charge($1, 'charged', $2, null, $3)", [c.id, pi.id, byUser]));
    await pushTo(await familyOf(c.athlete_id), { title: "Extra session charged", body: `${dollars(totalCents)} was charged to your card for ${c.first}'s extra session (${c.title}).`, url: "/family", tag: `extra-${c.id}` });
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error && "code" in e && (e as { code?: string }).code === "card_declined" ? "The card was declined. Ask the family to update their card." : "Stripe didn't accept the charge. Nothing was taken.";
    return fail(msg, c.intent);
  }
}

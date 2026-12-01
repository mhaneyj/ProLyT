import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { asService } from "@/lib/db";
import { stripe } from "@/lib/stripe";
import { feeOfCharged } from "@/lib/fees";
import { invoiceSubscriptionId } from "@/lib/stripe-events";

/** Stripe's actual card fee on an invoice's charge, or null if it can't be read right now (the payout then uses an estimate). */
async function processingFee(invoiceId: string, account?: string): Promise<number | null> {
  try {
    const inv = (await stripe().invoices.retrieve(invoiceId, { expand: ["charge.balance_transaction"] }, account ? { stripeAccount: account } : undefined)) as unknown as
      { charge?: { balance_transaction?: { fee?: number } | string | null } | string | null };
    const bt = typeof inv.charge === "object" && inv.charge ? inv.charge.balance_transaction : null;
    return bt && typeof bt === "object" && typeof bt.fee === "number" ? bt.fee : null;
  } catch {
    return null;
  }
}

// Stripe → database. Every handler is safe to run twice (Stripe retries).
export async function POST(request: NextRequest) {
  // Two endpoints can point here: one for ProLyt's own account, one for Connect events from programs' own Stripe accounts.
  // Each has its own signing secret; an event is accepted if it matches either.
  const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET].filter((x): x is string => Boolean(x));
  if (!secrets.length) return NextResponse.json({ error: "Webhook secret not set" }, { status: 500 });

  let event: Stripe.Event | null = null;
  const body = await request.text();
  for (const secret of secrets) {
    try { event = stripe().webhooks.constructEvent(body, request.headers.get("stripe-signature") ?? "", secret); break; } catch { /* try the next secret */ }
  }
  if (!event) return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  const account = event.account; // set only on events from a program's own Stripe account

  await asService(async (q) => {
    switch (event.type) {
      case "checkout.session.completed": {
        if (event.data.object.metadata?.family_plus) {
          const s = event.data.object;
          const sub = typeof s.subscription === "string" ? s.subscription : s.subscription?.id ?? null;
          await q(`insert into family_plans (user_id, status, subscription_id, customer_id) values ($1, 'active', $2, $3)
                   on conflict (user_id) do update set status = 'active', subscription_id = excluded.subscription_id,
                   customer_id = coalesce(family_plans.customer_id, excluded.customer_id), updated_at = now()`,
            [s.metadata!.family_plus, sub, typeof s.customer === "string" ? s.customer : null]);
          break;
        }
        if (event.data.object.metadata?.org_plan) {
          const s = event.data.object;
          const sub = typeof s.subscription === "string" ? s.subscription : s.subscription?.id ?? null;
          await q(`update orgs set plan = 'club', plan_status = 'active', plan_subscription_id = $2,
                   plan_customer_id = coalesce(plan_customer_id, $3) where id = $1`, [s.metadata!.org_plan, sub, typeof s.customer === "string" ? s.customer : null]);
          break;
        }
        const s = event.data.object;
        if (s.metadata?.org_license_id && s.payment_status === "paid") {
          await q("select complete_org_license($1, $2)", [s.metadata.org_license_id, s.id]);
          break;
        }
        if (s.metadata?.session_payment_id && s.payment_status === "paid") {
          await q("select complete_session_payment($1, $2)", [s.metadata.session_payment_id, s.id]);
          break;
        }
        if (s.metadata?.event_card_order_id && s.payment_status === "paid") {
          await q("select complete_event_card_order($1, $2, $3)", [s.metadata.event_card_order_id, s.id, s.metadata.organizer_transfer === "yes"]);
          break;
        }
        if (s.metadata?.pack_purchase_id && s.payment_status === "paid") {
          await q("select complete_pack_purchase($1, $2)", [s.metadata.pack_purchase_id, s.id]);
          break;
        }
        if (s.metadata?.trainer_booking_id && s.payment_status === "paid") {
          await q("update trainer_bookings set status = 'confirmed', paid_at = coalesce(paid_at, now()), stripe_checkout_id = $2 where id = $1 and status in ('pending_payment', 'confirmed')",
            [s.metadata.trainer_booking_id, s.id]);
          break;
        }
        const id = s.metadata?.membership_id;
        if (id && typeof s.subscription === "string") {
          const reg = Number(s.metadata?.registration_fee_cents);
          await q("update memberships set status = 'active', stripe_subscription_id = $2, registration_fee_cents = coalesce($3::int, registration_fee_cents) where id = $1",
            [id, s.subscription, Number.isInteger(reg) && reg > 0 ? reg : null]);
        }
        break;
      }
      case "invoice.paid": {
        const inv = event.data.object as Stripe.Invoice;
        const sub = invoiceSubscriptionId(inv);
        if (!sub) break;
        const [ms] = await q<{ id: string; org_id: string; paid_by: "program" | "family" }>(
          `select ms.id, p.org_id, coalesce(ms.fee_paid_by, o.fee_paid_by) paid_by from memberships ms join plans p on p.id = ms.plan_id
           join orgs o on o.id = p.org_id where ms.stripe_subscription_id = $1`, [sub]);
        if (!ms) break;
        const periodEnd = inv.lines?.data?.[0]?.period?.end;
        await q("update memberships set status = 'active', current_period_end = coalesce(to_timestamp($2), current_period_end) where id = $1",
          [ms.id, periodEnd ?? null]);
        if (inv.amount_paid > 0) await q(`insert into payments (org_id, membership_id, amount_cents, platform_fee_cents, status, stripe_invoice_id)
                 values ($1, $2, $3, $4, 'paid', $5) on conflict (stripe_invoice_id) do nothing`,
          [ms.org_id, ms.id, inv.amount_paid, feeOfCharged(inv.amount_paid, ms.paid_by), inv.id]);
        const fee = await processingFee(inv.id!, account);
        if (fee !== null) await q("update payments set processing_fee_cents = $2 where stripe_invoice_id = $1 and processing_fee_cents is null", [inv.id, fee]);
        break;
      }
      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice;
        const sub = invoiceSubscriptionId(inv);
        if (sub) {
          await q("update memberships set status = 'past_due' where stripe_subscription_id = $1", [sub]);
          await q("update orgs set plan_status = 'past_due' where plan_subscription_id = $1", [sub]);
          await q("update family_plans set status = 'past_due', updated_at = now() where subscription_id = $1", [sub]);
        }
        break;
      }
      case "customer.subscription.updated": {
        const sub = event.data.object as Stripe.Subscription & { current_period_end?: number };
        if (sub.metadata?.family_plus) {
          const end = sub.current_period_end ?? (sub.items?.data?.[0] as { current_period_end?: number } | undefined)?.current_period_end;
          const status = ["active", "trialing", "past_due"].includes(sub.status) ? sub.status : "canceled";
          await q("update family_plans set status = $2, plan_interval = $3, renews_at = $4, updated_at = now() where subscription_id = $1",
            [sub.id, status, sub.items?.data?.[0]?.price?.recurring?.interval ?? null, end ? new Date(end * 1000).toISOString() : null]);
        }
        if (sub.metadata?.org_plan) {
          const end = sub.current_period_end ?? (sub.items?.data?.[0] as { current_period_end?: number } | undefined)?.current_period_end;
          const status = ["active", "trialing", "past_due"].includes(sub.status) ? sub.status : "canceled";
          await q("update orgs set plan_status = $2, plan_interval = $3, plan_renews_at = $4 where plan_subscription_id = $1",
            [sub.id, status, sub.items?.data?.[0]?.price?.recurring?.interval ?? null, end ? new Date(end * 1000).toISOString() : null]);
        }
        break;
      }
      case "customer.subscription.deleted": {
        await q("update memberships set status = 'canceled' where stripe_subscription_id = $1", [event.data.object.id]);
        await q("update orgs set plan = 'starter', plan_status = 'canceled' where plan_subscription_id = $1", [event.data.object.id]);
        await q("update family_plans set status = 'canceled', updated_at = now() where subscription_id = $1", [event.data.object.id]);
        break;
      }
      case "account.updated": {
        const a = event.data.object;
        await q("update org_members set payouts_enabled = $2 where stripe_account_id = $1", [a.id, Boolean(a.payouts_enabled)]);
        // A program can take payments only when Stripe lets it both charge cards and pay out.
        await q("update orgs set payouts_enabled = $2 where stripe_account_id = $1", [a.id, Boolean(a.payouts_enabled) && Boolean(a.charges_enabled)]);
        await q("update trainer_profiles set payouts_enabled = $2 where stripe_account_id = $1", [a.id, Boolean(a.payouts_enabled) && Boolean(a.charges_enabled)]);
        break;
      }
    }
    await q("insert into audit_log (action, target) values ($1, $2)", [`stripe:${event.type}`, event.id]);
  });

  return NextResponse.json({ received: true });
}

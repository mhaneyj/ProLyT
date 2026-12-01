import { NextResponse, type NextRequest } from "next/server";
import { currentUserId } from "@/lib/auth";
import { asService, asUser, dbMessage } from "@/lib/db";
import { applicationFeePercent, feePercent, priceWithFee } from "@/lib/fees";
import { onAccount, programCharge } from "@/lib/program-charge";
import { payRoute, requestBase, stripe, stripeConfigured } from "@/lib/stripe";

// Starts a monthly membership checkout for one athlete the signed-in parent registered.
async function start(request: NextRequest, athleteId: string | null) {
  const base = requestBase(request);
  const uid = await currentUserId();
  if (!uid) return NextResponse.redirect(`${base}/login`, 303);
  if (!athleteId) return NextResponse.redirect(`${base}/family`, 303);
  if (!stripeConfigured) return NextResponse.redirect(`${base}/family?error=${encodeURIComponent("Online payments aren't switched on yet. Your coach will tell you how to pay.")}`, 303);

  const m = await asUser(uid, async (q) => {
    const [row] = await q<{ membership_id: string; org_id: string; program: string; plan: string; price_cents: number; first_name: string; email: string | null; reg: number | null; sib: number; reg_paid: boolean; bill_from: string | null }>(
      `select ms.id membership_id, p.org_id, o.name program, p.name plan, p.price_cents, a.first_name, pr.email, o.registration_fee_cents reg, to_char(o.billing_starts_on, 'YYYY-MM-DD') bill_from,
         case when exists (select 1 from guardians g2 join memberships m3 on m3.athlete_id = g2.athlete_id join plans p3 on p3.id = m3.plan_id
           where g2.user_id = $2 and g2.athlete_id <> a.id and p3.org_id = p.org_id and m3.status in ('active', 'past_due')) then coalesce(o.sibling_discount_cents, 0) else 0 end sib,
         exists (select 1 from memberships m2 join plans p2 on p2.id = m2.plan_id where m2.athlete_id = a.id and p2.org_id = p.org_id and m2.registration_fee_cents > 0) reg_paid
       from memberships ms join athletes a on a.id = ms.athlete_id join plans p on p.id = ms.plan_id
       join orgs o on o.id = p.org_id
       join guardians g on g.athlete_id = a.id and g.user_id = $2
       left join profiles pr on pr.id = $2
       where a.id = $1 and ms.status = 'pending' order by ms.created_at desc limit 1`,
      [athleteId, uid],
    );
    return row;
  });
  if (!m) return NextResponse.redirect(`${base}/family`, 303);
  // Programs that check age at registration don't take payment until the age document is in (or already verified).
  const [gate] = await asUser(uid, (q) => q<{ need: boolean }>(
    `select o.age_check_at_registration and a.age_verified_at is null
            and not exists (select 1 from age_verifications v where v.athlete_id = a.id and v.purpose = 'age' and v.status = 'pending') need
     from orgs o, athletes a where o.id = $1 and a.id = $2`, [m.org_id, athleteId]));
  if (gate?.need) {
    const back = `/api/stripe/checkout?athlete_id=${athleteId}`;
    return NextResponse.redirect(`${base}/register/application?athlete=${athleteId}&next=${encodeURIComponent(back)}`, 303);
  }
  // ProLyt can switch online payments off per program
  const [f] = await asUser(uid, (q) => q<{ enabled: boolean; paid_by: "program" | "family" }>("select has_feature(id, 'payments') enabled, fee_paid_by paid_by from orgs where id = $1", [m.org_id]));
  if (!f?.enabled) return NextResponse.redirect(`${base}/family?chosen=1`, 303);
  // A program that is paid directly takes the money on its own Stripe account, once that account is ready.
  const charge = await programCharge(m.org_id);
  if (!charge.ready) return NextResponse.redirect(`${base}/family?chosen=1&error=${encodeURIComponent("This program is finishing its payment setup. Your spot is saved; your coach will tell you when you can pay.")}`, 303);
  // Each additional child in a family pays the program's sibling discount less per month.
  const monthly = Math.max(0, m.price_cents - m.sib);
  const { feeCents } = priceWithFee(monthly, f.paid_by);
  // A one-time registration fee, charged with the first payment and never again for this athlete in this program.
  const regCents = !m.reg_paid && (m.reg ?? 0) > 0 ? m.reg! : 0;
  const regFeeCents = regCents && f.paid_by === "family" ? priceWithFee(regCents, "family").feeCents : 0;
  // A program that starts billing on a set date charges only the registration now; Stripe needs the trial to end at least 48 hours out.
  const trialEnd = m.bill_from ? Math.floor(Date.parse(`${m.bill_from}T08:00:00Z`) / 1000) : null;
  const delayBilling = trialEnd !== null && trialEnd > Math.floor(Date.now() / 1000) + 3 * 86400;
  await asService((q) => q("update memberships set fee_paid_by = $2 where id = $1", [m.membership_id, f.paid_by]));

  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    allow_promotion_codes: true,
    customer_email: m.email ?? undefined,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "usd",
        unit_amount: monthly,
        recurring: { interval: "month" },
        product_data: { name: `${m.program} · ${m.plan} membership · ${m.first_name}${m.sib ? " (sibling discount)" : ""}` },
      },
    }, ...(regCents ? [{
      quantity: 1,
      price_data: { currency: "usd", unit_amount: regCents, product_data: { name: `${m.program} · registration fee · ${m.first_name}` } },
    }] : []), ...(regFeeCents > 0 ? [{
      quantity: 1,
      price_data: { currency: "usd", unit_amount: regFeeCents, product_data: { name: `Service fee on registration (${feePercent()})` } },
    }] : []), ...(f.paid_by === "family" && feeCents > 0 ? [{
      quantity: 1,
      price_data: { currency: "usd", unit_amount: feeCents, recurring: { interval: "month" as const }, product_data: { name: `Service fee (${feePercent()})` } },
    }] : [])],
    metadata: { membership_id: m.membership_id, org_id: m.org_id, ...(regCents ? { registration_fee_cents: String(regCents) } : {}) },
    subscription_data: {
      metadata: { membership_id: m.membership_id, org_id: m.org_id },
      ...(delayBilling ? { trial_end: trialEnd! } : {}),
      ...(charge.direct ? { application_fee_percent: applicationFeePercent(f.paid_by) } : {}),
    },
    success_url: `${base}/family?paid=1`,
    cancel_url: `${base}/family`,
  }, onAccount(charge));
  return NextResponse.redirect(session.url!, 303);
}

export const GET = payRoute(async (request: NextRequest) => {
  return start(request, request.nextUrl.searchParams.get("athlete_id"));
}, "/family");

export const POST = payRoute(async (request: NextRequest) => {
  const form = await request.formData();
  const athlete = String(form.get("athlete_id") ?? "") || null;
  const plan = String(form.get("plan_id") ?? "");
  // Coming from the training page: save the pick first (so it sticks even if payment isn't on yet), then pay.
  if (athlete && /^[0-9a-f-]{36}$/.test(plan)) {
    const base = requestBase(request);
    const uid = await currentUserId();
    if (!uid) return NextResponse.redirect(`${base}/login`, 303);
    try {
      await asUser(uid, (q) => q("select choose_plan($1, $2)", [athlete, plan]));
    } catch (e) {
      return NextResponse.redirect(`${base}/family/choose/${athlete}?error=${encodeURIComponent(dbMessage(e))}`, 303);
    }
    if (!stripeConfigured) return NextResponse.redirect(`${base}/family?chosen=1`, 303);
  }
  return start(request, athlete);
}, "/family");

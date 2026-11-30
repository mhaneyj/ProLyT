import { NextResponse, type NextRequest } from "next/server";
import { getMe } from "@/lib/auth";
import { asService } from "@/lib/db";
import { payRoute, requestBase, stripe, stripeConfigured } from "@/lib/stripe";
import { track } from "@/lib/track";

// The owner pays ProLyt the one-time season fee for their program. Athletes pay nothing.
export const POST = payRoute(async (request: NextRequest) => {
  const base = requestBase(request);
  const back = `${base}/owner/season-fee`;
  const me = await getMe();
  if (!me?.orgId || !me.perms.includes("billing.manage")) return NextResponse.redirect(`${base}/home`, 303);
  if (!stripeConfigured) return NextResponse.redirect(`${back}?error=${encodeURIComponent("Billing isn't switched on yet. Contact ProLyt.")}`, 303);
  const id = String((await request.formData()).get("license") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.redirect(back, 303);
  const [l] = await asService((q) => q<{ season: string; amount_cents: number; name: string }>(
    "select l.season, l.amount_cents, o.name from org_licenses l join orgs o on o.id = l.org_id where l.id = $1 and l.org_id = $2 and l.status = 'due'", [id, me.orgId]));
  if (!l) return NextResponse.redirect(`${back}?error=${encodeURIComponent("That invoice isn't open.")}`, 303);
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    customer_email: me.email ?? undefined,
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: l.amount_cents, product_data: { name: `ProLyt ${l.season} season fee · ${l.name}` } } }],
    metadata: { org_license_id: id, org_id: me.orgId },
    success_url: `${back}?ok=1`,
    cancel_url: back,
  });
  await track("license_checkout", { userId: me.id, orgId: me.orgId });
  return NextResponse.redirect(session.url!, 303);
});

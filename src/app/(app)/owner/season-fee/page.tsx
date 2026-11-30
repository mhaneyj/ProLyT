import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { money } from "@/lib/domain/format";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";

export const metadata = { title: "Season fee" };

type L = { id: string; season: string; amount_cents: number; list_price_cents: number | null; discount_reason: string | null; status: string; expires_on: string | null; paid_at: string | null };

/** A school or club program pays ProLyt one time for the season; its athletes and families pay nothing. */
export default async function SeasonFee({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("billing.manage")) notFound();
  const rows = await asUser(me.id, (q) => q<L>("select id, season, amount_cents, list_price_cents, discount_reason, status, expires_on::text, paid_at::text from org_licenses where org_id = $1 and status <> 'void' order by created_at desc", [me.orgId]));
  return (
    <>
      <Link href="/owner/billing" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Billing</Link>
      <Title sub="One payment covers your whole season. Athletes and families pay nothing.">Season fee</Title>
      {sp.ok ? <Notice tone="good">Paid. Thank you. Your season is active.</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}
      {rows.length === 0 ? <Empty title="Nothing due">ProLyt sends your season invoice here.</Empty> : null}
      {rows.map((l) => (
        <Card key={l.id} className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div><div className="font-semibold">{l.season}</div>{l.expires_on ? <div className="text-[12px] text-muted">Through {l.expires_on}</div> : null}</div>
            <Pill tone={l.status === "paid" ? "good" : "warn"}>{l.status === "paid" ? "Paid" : "Due"}</Pill>
          </div>
          {l.list_price_cents && l.list_price_cents > l.amount_cents ? (
            <div className="text-sm text-soft"><span className="line-through">{money(l.list_price_cents)}</span> · {l.discount_reason ?? "Discount"} · you save {money(l.list_price_cents - l.amount_cents)}</div>
          ) : null}
          <div className="tabular font-display text-3xl">{l.amount_cents === 0 ? "No charge" : money(l.amount_cents)}</div>
          {l.status === "due" ? (
            <form action="/api/stripe/license" method="post"><input type="hidden" name="license" value={l.id} />
              <button className="min-h-12 w-full rounded-md bg-gold font-bold text-ink">Pay season fee</button></form>
          ) : null}
        </Card>
      ))}
    </>
  );
}

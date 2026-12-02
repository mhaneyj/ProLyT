import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { money } from "@/lib/domain/format";
import { PLATFORM_FEE_BPS, feePercent } from "@/lib/fees";
import { Card, SectionLabel, Stat, Title } from "@/components/ui";
import { AdminTabs } from "../tabs";

export const metadata = { title: "Revenue · ProLyt admin" };

type R = {
  gmv_all: number; fees_all: number; gmv_month: number; fees_month: number; gmv_last: number; fees_last: number;
  season_fees_paid: number; season_fees_due: number; mrr_cents: number;
  months: { month: string; gmv: number; fees: number }[];
  programs: { name: string; gmv: number; fees: number; members: number; mrr: number }[];
};

/** ProLyt's own revenue. Programs never see this page or the fee totals on it. */
export default async function Revenue() {
  const me = await requirePlatformAdmin();
  const [{ r }] = await asUser(me.id, (q) => q<{ r: R }>("select admin_revenue() r"));
  const projected = Math.round((r.mrr_cents * PLATFORM_FEE_BPS) / 10000);
  const max = Math.max(1, ...r.months.map((m) => m.gmv));
  return (
    <>
      <AdminTabs on="money" />
      <Title sub={`Money that reaches ProLyt: the ${feePercent()} platform fee on every payment, plus season fees. Program owners can't see this.`}>ProLyt revenue</Title>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label="Fees this month" value={money(r.fees_month)} tone="gold" />
        <Stat label="Fees last month" value={money(r.fees_last)} />
        <Stat label="Fees, all time" value={money(r.fees_all)} />
        <Stat label="Season fees paid" value={money(r.season_fees_paid)} />
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label="Collected this month" value={money(r.gmv_month)} />
        <Stat label="Collected last month" value={money(r.gmv_last)} />
        <Stat label="Monthly memberships" value={money(r.mrr_cents)} />
        <Stat label="Projected monthly fee" value={money(projected)} tone="good" />
      </div>
      <Link href="/admin/licenses" className="inline-flex min-h-11 items-center text-sm font-semibold text-gold">Bill a season fee →</Link>
      {r.season_fees_due ? <p className="text-sm text-muted">Season fees invoiced but unpaid: {money(r.season_fees_due)}</p> : null}
      <p className="text-xs text-muted">Projected monthly fee = {feePercent()} of active and past-due membership prices. It is before Stripe&apos;s card fees, which each program bears or passes on.</p>

      <SectionLabel>Last 6 months</SectionLabel>
      <Card>
        <ul className="flex flex-col gap-2 text-sm">
          {r.months.map((m) => (
            <li key={m.month} className="grid grid-cols-[72px_1fr_auto] items-center gap-3">
              <span className="text-muted">{m.month}</span>
              <span className="h-2 rounded-full bg-line"><span className="block h-2 rounded-full bg-gold" style={{ width: `${(m.gmv / max) * 100}%` }} /></span>
              <span className="tabular text-right">{money(m.gmv)} <span className="text-muted">· fee {money(m.fees)}</span></span>
            </li>
          ))}
        </ul>
      </Card>

      <SectionLabel>By program</SectionLabel>
      {r.programs.map((p) => (
        <Card key={p.name} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate font-semibold">{p.name}</div>
            <div className="text-[12px] text-muted">{p.members} paying members · {money(p.mrr)}/mo in memberships</div>
          </div>
          <div className="text-right"><div className="tabular font-semibold">{money(p.fees)}</div><div className="text-[12px] text-muted">of {money(p.gmv)} collected</div></div>
        </Card>
      ))}
    </>
  );
}

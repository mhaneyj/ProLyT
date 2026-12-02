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
      <Title sub={`What ProLyt earns: ${feePercent()} of every payment a program collects, plus season fees.`}>ProLyt revenue</Title>
      <Card>
        <div className="text-sm text-muted">ProLyt earned this month</div>
        <div className="tabular font-display text-[44px] leading-none text-gold">{money(r.fees_month)}</div>
        <div className="mt-1 text-sm text-soft">{feePercent()} of the {money(r.gmv_month)} programs collected this month.</div>
      </Card>
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Earned, all time" value={money(r.fees_all + r.season_fees_paid)} />
        <Stat label="Expected each month once billing starts" value={money(projected)} tone="good" />
      </div>
      <p className="text-xs text-muted">All time = platform fees ({money(r.fees_all)}) + season fees ({money(r.season_fees_paid)}). Expected each month = {feePercent()} of what all active members will be billed every month ({money(r.mrr_cents)}).</p>
      <Link href="/admin/licenses" className="inline-flex min-h-11 items-center text-sm font-semibold text-gold">Season fees{r.season_fees_due ? ` · ${money(r.season_fees_due)} unpaid` : ""} →</Link>

      <SectionLabel>By month</SectionLabel>
      <Card>
        <ul className="flex flex-col gap-2 text-sm">
          {r.months.map((m) => (
            <li key={m.month} className="grid grid-cols-[72px_1fr_auto] items-center gap-3">
              <span className="text-muted">{m.month}</span>
              <span className="h-2 rounded-full bg-line"><span className="block h-2 rounded-full bg-gold" style={{ width: `${(m.gmv / max) * 100}%` }} /></span>
              <span className="tabular text-right">{money(m.fees)} <span className="text-muted">of {money(m.gmv)}</span></span>
            </li>
          ))}
        </ul>
      </Card>

      <SectionLabel>By program</SectionLabel>
      {r.programs.map((p) => (
        <Card key={p.name} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate font-semibold">{p.name}</div>
            <div className="text-[12px] text-muted">{p.members} paying members · {money(p.mrr)} billed monthly</div>
          </div>
          <div className="text-right"><div className="tabular font-semibold">{money(p.fees)}</div><div className="text-[12px] text-muted">earned of {money(p.gmv)}</div></div>
        </Card>
      ))}
    </>
  );
}

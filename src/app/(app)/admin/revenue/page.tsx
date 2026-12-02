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

type PlanRev = { program: string; plan: string; price_cents: number; members: number; pending: number; monthly_cents: number };
type Pay = { id: string; created_at: string; program: string; item: string; amount_cents: number; fee_cents: number; status: string };

/** ProLyt's own revenue. Programs never see this page or the fee totals on it. */
export default async function Revenue() {
  const me = await requirePlatformAdmin();
  const { r, pays, plans } = await asUser(me.id, async (q) => ({
    plans: await q<PlanRev>("select program, plan, price_cents, members, pending, monthly_cents from admin_plan_revenue()"),
    r: (await q<{ r: R }>("select admin_revenue() r"))[0].r,
    pays: await q<Pay>("select id, created_at::text, program, item, amount_cents, fee_cents, status from admin_payments(300)"),
  }));
  const when = (d: string) => new Date(d).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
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
      <Card>
        <div className="text-sm text-muted">Monthly recurring revenue</div>
        <div className="tabular font-display text-[44px] leading-none">{money(r.mrr_cents)}<span className="text-[18px] text-muted"> /mo</span></div>
        <div className="mt-1 text-sm text-soft">What all active members are billed every month (first charge Jan 1, 2027).</div>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-center">
          <div><dd className="tabular font-display text-[24px] leading-none text-gold">{money(projected)}</dd><dt className="mt-1 text-[11px] text-muted">ProLyt&apos;s {feePercent()} per month</dt></div>
          <div><dd className="tabular font-display text-[24px] leading-none">{money(r.mrr_cents * 12)}</dd><dt className="mt-1 text-[11px] text-muted">Per year at this pace</dt></div>
        </dl>
      </Card>
      <Stat label="Earned so far, all time" value={money(r.fees_all + r.season_fees_paid)} />
      <p className="text-xs text-muted">Earned so far = platform fees ({money(r.fees_all)}) + season fees ({money(r.season_fees_paid)}). Monthly recurring counts active and past-due members only; families who haven&apos;t finished registering aren&apos;t included.</p>
      <Link href="/admin/licenses" className="inline-flex min-h-11 items-center text-sm font-semibold text-gold">Season fees{r.season_fees_due ? ` · ${money(r.season_fees_due)} unpaid` : ""} →</Link>

      <SectionLabel>Monthly revenue by plan</SectionLabel>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead><tr className="border-b border-line text-[12px] text-muted">
            <th className="px-3 py-2 font-normal">Plan</th><th className="px-3 py-2 text-right font-normal">Price</th><th className="px-3 py-2 text-right font-normal">Members</th>
            <th className="px-3 py-2 text-right font-normal">Per month</th><th className="px-3 py-2 text-right font-normal">ProLyt {feePercent()}</th></tr></thead>
          <tbody>
            {plans.map((x) => (
              <tr key={x.program + x.plan} className="border-b border-line/50 last:border-0">
                <td className="px-3 py-2"><div>{x.plan}</div><div className="text-[11px] text-muted">{x.program}{x.pending ? ` · ${x.pending} not paid yet` : ""}</div></td>
                <td className="tabular px-3 py-2 text-right">{money(x.price_cents)}</td><td className="tabular px-3 py-2 text-right">{x.members}</td>
                <td className="tabular px-3 py-2 text-right">{money(x.monthly_cents)}</td><td className="tabular px-3 py-2 text-right text-gold">{money(Math.round((x.monthly_cents * PLATFORM_FEE_BPS) / 10000))}</td></tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-line font-semibold"><td className="px-3 py-2">Total</td><td /><td className="tabular px-3 py-2 text-right">{plans.reduce((t, x) => t + x.members, 0)}</td>
            <td className="tabular px-3 py-2 text-right">{money(plans.reduce((t, x) => t + x.monthly_cents, 0))}</td><td className="tabular px-3 py-2 text-right text-gold">{money(Math.round((plans.reduce((t, x) => t + x.monthly_cents, 0) * PLATFORM_FEE_BPS) / 10000))}</td></tr></tfoot>
        </table>
      </Card>

      <SectionLabel>Every payment</SectionLabel>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead><tr className="border-b border-line text-[12px] text-muted">
            <th className="px-3 py-2 font-normal">Date</th><th className="px-3 py-2 font-normal">Program</th><th className="px-3 py-2 font-normal">For</th>
            <th className="px-3 py-2 text-right font-normal">Paid</th><th className="px-3 py-2 text-right font-normal">ProLyt fee</th><th className="px-3 py-2 font-normal">Status</th></tr></thead>
          <tbody>
            {pays.map((x) => (
              <tr key={x.id} className="border-b border-line/50 last:border-0">
                <td className="whitespace-nowrap px-3 py-2 text-muted">{when(x.created_at)}</td><td className="px-3 py-2">{x.program}</td><td className="px-3 py-2">{x.item}</td>
                <td className="tabular px-3 py-2 text-right">{money(x.amount_cents)}</td><td className="tabular px-3 py-2 text-right text-gold">{money(x.fee_cents)}</td>
                <td className="px-3 py-2">{x.status}</td></tr>
            ))}
            {pays.length === 0 ? <tr><td colSpan={6} className="px-3 py-4 text-center text-muted">No payments yet.</td></tr> : null}
          </tbody>
          {pays.length ? <tfoot><tr className="border-t border-line font-semibold"><td className="px-3 py-2" colSpan={3}>Total shown</td>
            <td className="tabular px-3 py-2 text-right">{money(pays.reduce((t, x) => t + x.amount_cents, 0))}</td><td className="tabular px-3 py-2 text-right text-gold">{money(pays.reduce((t, x) => t + x.fee_cents, 0))}</td><td /></tr></tfoot> : null}
        </table>
      </Card>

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

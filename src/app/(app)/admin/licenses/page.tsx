import { requirePlatformAdmin } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { money } from "@/lib/domain/format";
import { Card, Notice, Pill, Title } from "@/components/ui";
import { AdminTabs } from "../tabs";
import { createLicense, voidLicense } from "./actions";

export const metadata = { title: "Season fees · ProLyt admin" };

type Row = { id: string; org: string; season: string; amount_cents: number; status: string; expires_on: string | null };

/** Bill a school or club program its one-time season fee. The program's owner pays it from their dashboard. */
export default async function Licenses({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const me = await requirePlatformAdmin();
  const { orgs, rows } = await asUser(me.id, async (q) => ({
    orgs: await q<{ id: string; name: string }>("select id, name from orgs order by name"),
    rows: await q<Row>("select l.id, o.name org, l.season, l.amount_cents, l.status, l.expires_on::text from org_licenses l join orgs o on o.id = l.org_id where l.status <> 'void' order by l.created_at desc"),
  }));
  const input = "min-h-11 w-full rounded-md border border-[#333] bg-[#111] px-2.5 text-[15px] text-cream";
  return (
    <>
      <AdminTabs on="programs" />
      <Title sub="One payment per season. Athletes in the program pay nothing.">Season fees</Title>
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}
      <Card>
        <form action={createLicense} className="flex flex-col gap-2">
          <select name="org" required defaultValue="" className={input}><option value="" disabled>Program…</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          <input name="season" required placeholder="2027 football season" className={input} />
          <input name="dollars" required inputMode="decimal" placeholder="Amount in dollars" className={input} />
          <label className="text-xs text-soft">Good through (optional)<input name="expires" type="date" className={`${input} mt-1`} /></label>
          <button className="min-h-12 rounded-md bg-gold font-bold text-ink">Send invoice</button>
        </form>
      </Card>
      {rows.map((r) => (
        <Card key={r.id} className="flex items-center justify-between gap-2">
          <div className="min-w-0"><div className="font-semibold">{r.org}</div><div className="text-[12px] text-muted">{r.season} · {money(r.amount_cents)}</div></div>
          <div className="flex items-center gap-2"><Pill tone={r.status === "paid" ? "good" : "warn"}>{r.status === "paid" ? "Paid" : "Due"}</Pill>
            {r.status === "due" ? <form action={voidLicense}><input type="hidden" name="id" value={r.id} /><button className="min-h-11 px-2 text-sm text-bad">Void</button></form> : null}</div>
        </Card>
      ))}
    </>
  );
}

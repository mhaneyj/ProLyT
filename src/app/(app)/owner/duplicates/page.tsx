import Link from "next/link";
import { requirePerm } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Notice, Pill, Title } from "@/components/ui";
import { removeDuplicate } from "./actions";

export const metadata = { title: "Duplicate athletes" };

type D = { grp: string; athlete_id: string; name: string; birth_date: string; created_at: string; plans: string; billed: boolean; parent: string | null };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });

export default async function Duplicates({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await requirePerm("roster.manage");
  const rows = await asUser(me.id, (q) => q<D>("select * from duplicate_athletes($1)", [me.orgId]));
  const groups = new Map<string, D[]>();
  for (const r of rows) groups.set(r.grp, [...(groups.get(r.grp) ?? []), r]);
  return (
    <>
      <Link href="/owner/registrations" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Registrations</Link>
      <Title sub="Athletes with the same name and birth date. Keep the right one and remove the copy.">Duplicate athletes</Title>
      {sp.ok ? <Notice tone="good">{sp.ok}</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}
      {groups.size === 0 ? <Notice>No duplicates found.</Notice> : [...groups.values()].map((g) => (
        <Card key={g[0].grp} className="flex flex-col gap-3">
          <div className="font-semibold">{g[0].name} <span className="text-[13px] font-normal text-muted">born {g[0].birth_date}</span></div>
          {g.map((r) => {
            const others = g.filter((x) => x.athlete_id !== r.athlete_id);
            const other = others.find((x) => x.billed) ?? others[0]; // the copy that stays: the paying one if there is one
            return (
              <div key={r.athlete_id} className="flex flex-col gap-2 rounded-lg border border-line p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Link href={`/athlete/${r.athlete_id}`} className="font-semibold text-gold">Added {when(r.created_at)}</Link>
                  {r.billed ? <Pill tone="good">paying on Stripe</Pill> : null}
                </div>
                <div className="text-[13px] text-soft">{r.plans || "No plan"}{r.parent ? ` · ${r.parent}` : ""}</div>
                {r.billed ? <p className="text-[12px] text-muted">{other.billed ? "Both copies are paying, so this family may be billed twice. Cancel one plan, then contact support to merge them." : "This is the paying copy. Keep it."}</p> : (
                  <form action={removeDuplicate} className="flex flex-col gap-2">
                    <input type="hidden" name="remove" value={r.athlete_id} /><input type="hidden" name="keep" value={other.athlete_id} />
                    <label className="flex min-h-11 items-center gap-2 text-[13px]"><input type="checkbox" name="sure" className="size-5 accent-[var(--color-gold)]" /> Remove this one and keep the other. This can&apos;t be undone.</label>
                    <button className="min-h-11 rounded-md border-2 border-[#3a3a3a] text-sm font-bold hover:border-bad">Remove this copy</button>
                  </form>
                )}
              </div>
            );
          })}
        </Card>
      ))}
    </>
  );
}

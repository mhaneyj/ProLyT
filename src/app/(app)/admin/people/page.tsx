import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Pill } from "@/components/ui";
import { Icon } from "@/components/icons";
import { AdminTabs } from "../tabs";

export const metadata = { title: "People · ProLyt admin" };

export type Person = {
  user_id: string; email: string; full_name: string | null; created_at: string; disabled: boolean; is_admin: boolean; kids: number;
  memberships: { org_id: string; org: string; role: "owner" | "coach" | "guardian"; permissions: string[]; custom: boolean }[];
  last_sign_in?: string | null; kid_list?: { id: string; name: string; status: string | null }[];
};

const FILTERS = [["all", "All"], ["parents", "Parents"], ["coaches", "Coaches"], ["owners", "Owners"], ["unpaid", "Not paid"], ["nokids", "No athlete yet"]] as const;
const paid = (s: string | null) => s === "active" ? "Paid" : s === "past_due" ? "Past due" : "Not paid";
const day = (d: string | null | undefined) => d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" }) : null;
const keep = (p: Person, f: string) =>
  f === "parents" ? p.kids > 0 : f === "coaches" ? p.memberships.some((m) => m.role === "coach") : f === "owners" ? p.memberships.some((m) => m.role === "owner")
  : f === "unpaid" ? (p.kid_list ?? []).some((k) => k.status !== "active") : f === "nokids" ? p.kids === 0 && !p.memberships.some((m) => m.role !== "guardian") && !p.is_admin : true;

export default async function People({ searchParams }: { searchParams: Promise<{ q?: string; f?: string }> }) {
  const { q, f = "all" } = await searchParams;
  const me = await requirePlatformAdmin();
  const all = await asUser(me.id, (run) => run<Person>("select * from admin_people($1, 200)", [q ?? ""]));
  const people = all.filter((p) => keep(p, f));
  return (
    <>
      <h1 className="font-display text-[34px] uppercase leading-none">People</h1>
      <AdminTabs on="people" />
      <form className="flex gap-2" role="search">
        <label htmlFor="q" className="sr-only">Search people</label>
        <input id="q" name="q" type="search" defaultValue={q} placeholder="Search name or email" className="min-h-12 min-w-0 flex-1 rounded-md border border-[#333] bg-[#111] px-3 text-cream" />
        <button className="min-h-12 rounded-md border-2 border-[#3a3a3a] px-4 text-sm font-bold">Search</button>
      </form>
      <nav aria-label="Filter people" className="flex flex-wrap gap-1.5">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={`/admin/people?${new URLSearchParams({ ...(q ? { q } : {}), ...(k === "all" ? {} : { f: k }) })}`} aria-current={f === k ? "page" : undefined}
            className={`min-h-9 rounded-full border px-3 py-1.5 text-[13px] font-semibold ${f === k ? "border-gold bg-gold text-on-gold" : "border-[#3a3a3a] text-soft"}`}>{label}</Link>
        ))}
      </nav>
      <p className="text-xs text-muted">{people.length} {people.length === 1 ? "person" : "people"}{q ? ` matching “${q}”` : ", newest first"}.</p>
      {people.map((p) => (
        <Link key={p.user_id} href={`/admin/people/${p.user_id}`} className="block">
          <Card className="flex items-center gap-3 hover:border-gold">
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{p.full_name || p.email}</div>
              <div className="truncate text-xs text-muted">{p.full_name ? p.email : "No name on file"} · joined {day(p.created_at)}{p.last_sign_in ? ` · last in ${day(p.last_sign_in)}` : " · never signed in"}</div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {p.is_admin ? <Pill tone="gold">ProLyt admin</Pill> : null}
                {p.disabled ? <Pill tone="bad">Turned off</Pill> : null}
                {p.memberships.filter((m) => m.role !== "guardian").map((m) => <Pill key={m.org_id + m.role}>{m.role === "owner" ? "Owner" : "Coach"} · {m.org}</Pill>)}
                {p.kids ? <Pill tone="muted">Parent · {p.kids} athlete{p.kids > 1 ? "s" : ""}</Pill> : null}
              </div>
              {(p.kid_list ?? []).length ? (
                <ul className="mt-1.5 flex flex-col gap-0.5 text-[13px] text-soft">
                  {p.kid_list!.map((k) => <li key={k.id}>{k.name} · <span className={k.status === "active" ? "text-good" : k.status === "past_due" ? "text-bad" : "text-muted"}>{paid(k.status)}</span></li>)}
                </ul>
              ) : null}
            </div>
            <Icon name="chevron" size={18} className="text-muted" />
          </Card>
        </Link>
      ))}
    </>
  );
}

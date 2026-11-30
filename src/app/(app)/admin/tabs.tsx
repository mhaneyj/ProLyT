import Link from "next/link";
import { ScrollActive } from "@/components/scroll-active";

const MAIN = [
  ["overview", "/admin", "Overview"], ["health", "/admin/health", "Health"], ["people", "/admin/people", "People"],
  ["support", "/admin/support", "Support"], ["money", "/admin/licenses", "Money"],
] as const;
const MORE = [
  ["growth", "/admin/growth", "Growth"], ["reports", "/admin/reports", "Safety"], ["checks", "/admin/checks", "Ages"], ["trainers", "/admin/trainers", "Trainers"],
  ["activity", "/admin/activity", "Activity"], ["nil", "/admin/nil", "NIL"], ["colleges", "/admin/colleges", "Colleges"], ["cards", "/admin/cards", "Card orders"],
] as const;

type Key = (typeof MAIN)[number][0] | (typeof MORE)[number][0];

export function AdminTabs({ on }: { on: Key }) {
  const link = (k: Key, href: string, label: string) => (
    <Link key={k} href={href} aria-current={on === k ? "page" : undefined}
      className={`flex min-h-11 flex-none items-center justify-center whitespace-nowrap rounded-full px-3.5 text-sm font-bold ${on === k ? "bg-gold text-on-gold" : "text-soft hover:text-cream"}`}>{label}</Link>
  );
  return (
    <>
      <ScrollActive label="Admin" className="-mx-5 flex gap-1 overflow-x-auto px-5 [scrollbar-width:none]">
        {MAIN.map(([k, href, label]) => link(k, href, label))}
      </ScrollActive>
      <details open={MORE.some(([k]) => k === on)} className="text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-muted hover:text-cream">More</summary>
        <div className="flex flex-wrap gap-1">{MORE.map(([k, href, label]) => link(k, href, label))}</div>
      </details>
    </>
  );
}

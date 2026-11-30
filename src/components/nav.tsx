"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";

export type NavItem = { href: string; label: string; icon: IconName; match?: string; also?: string[]; badge?: number };

function useActive(items: NavItem[]) {
  const path = usePathname();
  // Most specific match wins, so /athlete/x/film lights "Film", not "Profile".
  const score = (i: NavItem) => {
    const m = i.match ?? i.href;
    if (path === m || path === i.href) return 1000;
    if (path.startsWith(m + "/")) return m.length;
    // Extra sections that belong to this tab (a family's athlete pages light up Home).
    const extra = (i.also ?? []).filter((p) => path === p || path.startsWith(p + "/")).map((p) => p.length);
    return extra.length ? Math.max(...extra) : -1;
  };
  const best = items.reduce((b, i) => (score(i) > score(b) ? i : b), items[0]);
  return best && score(best) >= 0 ? best.href : null;
}

const Badge = ({ n, side }: { n: number; side?: boolean }) => (
  <span className={`min-w-[18px] rounded-full bg-gold px-1 text-center text-[10px] leading-[18px] text-on-gold ${side ? "ml-auto" : "absolute -right-2.5 -top-1.5"}`} aria-label={`${n} unread`}>{n > 9 ? "9+" : n}</span>
);

/** Phone and tablet: the tab bar along the bottom. Desktop uses SideNav instead. */
export function NavLinks({ items }: { items: NavItem[] }) {
  const activeHref = useActive(items);
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 lg:hidden border-t border-[#1f1f1f] bg-[#0b0b0b]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex max-w-md px-1 md:max-w-2xl">
        {items.map((i) => {
          const on = i.href === activeHref;
          return (
            <li key={i.href} className="flex-1">
              <Link href={i.href} aria-current={on ? "page" : undefined}
                className={`flex min-h-[60px] flex-col items-center justify-center gap-1 text-[11px] font-semibold ${on ? "text-gold" : "text-[#8c877c] hover:text-cream"}`}>
                <span className="relative">
                  <Icon name={i.icon} />
                  {i.badge ? <Badge n={i.badge} /> : null}
                </span>
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Desktop (lg and up): the same tabs as a column down the left, with room for the labels. */
export function SideNav({ items }: { items: NavItem[] }) {
  const activeHref = useActive(items);
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {items.map((i) => {
        const on = i.href === activeHref;
        return (
          <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined}
            className={`flex min-h-11 items-center gap-3 rounded-md px-3 text-[15px] font-semibold ${on ? "bg-gold/10 text-gold" : "text-[#a8a39a] hover:bg-raised hover:text-cream"}`}>
            <Icon name={i.icon} />
            {i.label}
            {i.badge ? <Badge n={i.badge} side /> : null}
          </Link>
        );
      })}
    </nav>
  );
}

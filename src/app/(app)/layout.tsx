import Link from "next/link";
import { redirect } from "next/navigation";
import { homeFor, programStaffOnly, requireMe } from "@/lib/auth";
import { isDemo } from "@/lib/db";
import { brandById } from "@/lib/org";
import { themeVars } from "@/lib/domain/brand";
import { NavLinks, SideNav, type NavItem } from "@/components/nav";
import { unreadCount } from "@/lib/messages";
import { hasPasskeyHere } from "@/lib/passkeys";
import { PasskeyNudge } from "@/components/passkey";
import { NameNudge } from "@/components/name-nudge";
import { MARKETPLACE } from "@/lib/trainers";
import { asService, asUser } from "@/lib/db";
import { cookies } from "next/headers";

const isTrainer = (uid: string) => asUser(uid, (q) => q<{ t: boolean }>("select is_trainer() t")).then((r) => Boolean(r[0]?.t)).catch(() => false);
import { PoweredBy, ProgramLogo, ProLytMark } from "@/components/brand";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMe();
  // One "opened" per person per day, for weekly-active counts. Never blocks the page.
  void asService((q) => q("select note_open($1, $2)", [me.id, me.orgId ?? null])).catch(() => {});
  if (me.orgPaused && !me.isPlatformAdmin) redirect(homeFor(me));
  const brand = await brandById(me.orgId);
  const items: NavItem[] = [];
  const adminOnly = me.isPlatformAdmin && !me.orgId; // ProLyt staff on the bare domain: no program, just the console
  const staff = me.roles.includes("coach") || me.roles.includes("owner");
  const chat = me.features.messaging;
  const feed: NavItem = { href: "/feed", label: "Arena", icon: "feed", match: "/feed" };
  const msgs: NavItem | null = chat ? { href: "/messages", label: "Messages", icon: "chat", badge: await unreadCount(me.id) } : null;
  if (adminOnly) {
    items.push(
      { href: "/admin", label: "Overview", icon: "dashboard" },
      { href: "/admin/people", label: "People", icon: "profile" },
      { href: "/admin/support", label: "Support", icon: "chat" },
      { href: "/admin/licenses", label: "Money", icon: "money" },
    );
  } else if (staff) {
    if (me.roles.includes("owner")) items.push({ href: "/owner", label: "Dashboard", icon: "dashboard" });
    items.push({ href: "/coach", label: "Today", icon: "today" });
    if (!programStaffOnly(me)) items.push(feed);
    if (msgs) items.push(msgs);
    if (me.orgId) items.push({ href: "/schedule", label: "Schedule", icon: "schedule" });
    if (me.roles.includes("coach") && !me.roles.includes("owner")) items.push({ href: "/coach/earnings", label: "Earnings", icon: "money" });
    if (me.roles.includes("guardian") || me.isParent) items.push({ href: "/family", label: "Family", icon: "home" });
  } else if (me.roles.includes("guardian") || me.isParent) {
    // Four tabs: the kid lives on Home (card, progress, film, profile); booking gets its own tab.
    items.push({ href: "/family", label: "Home", icon: "home", also: ["/athlete", "/family"] });
    items.push({ href: "/schedule", label: "Schedule", icon: "schedule" });
    items.push(feed);
    if (msgs) items.push(msgs);
  } else if (me.athleteId) {
    items.push({ href: `/athlete/${me.athleteId}`, label: "Me", icon: "profile", also: [`/athlete/${me.athleteId}`] });
    items.push({ href: "/schedule", label: "Schedule", icon: "schedule" });
    items.push(feed);
    if (msgs) items.push(msgs);
  }
  if (!items.length && me.college) {
    items.push({ href: "/college", label: "Search", icon: "profile", match: "/college" });
    if (me.college.status === "active") {
      items.push({ href: "/college/watchlist", label: "Watchlist", icon: "feed" });
      if (me.college.role === "admin") items.push({ href: "/college/team", label: "Team", icon: "dashboard" });
    }
  }
  if (!items.length) {
    // Members without a program role yet (a scout, a new adult athlete): the network.
    items.push(feed, { href: "/discover", label: "Find", icon: "profile" });
    if (msgs) items.push(msgs);
  }
  if (MARKETPLACE && await isTrainer(me.id)) items.splice(Math.min(items.length, 4), 0, { href: "/trainer", label: "Trainer", icon: "schedule", match: "/trainer" });
  if (me.isPlatformAdmin && !adminOnly) items.push({ href: "/admin", label: "ProLyt", icon: "admin" });

  const initials = (me.name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("") || "?";
  const home = (size: number, mark: string, wrap = false) => (
    <Link href="/home" className="flex min-h-11 min-w-0 items-center gap-2.5">
      {brand ? (
        <>
          <ProgramLogo brand={brand} size={size} />
          <span className={`${wrap ? "leading-tight" : "truncate"} font-cond text-[15px] font-extrabold uppercase tracking-[2px]`}>{brand.name}</span>
        </>
      ) : (
        <ProLytMark className={mark} />
      )}
    </Link>
  );

  return (
    <div style={brand ? (themeVars(brand.brand_color) as React.CSSProperties) : undefined} className="min-h-dvh">
      {/* Laptop and desktop: the tabs become a sidebar; phones and tablets keep the bar along the bottom. */}
      <aside className="fixed inset-y-0 left-0 z-10 hidden w-60 flex-col gap-6 border-r border-line bg-[#0b0b0b] px-4 py-5 lg:flex">
        {home(44, "text-2xl", true)}
        <SideNav items={items} />
        <Link href="/account" aria-label={`Account and sign out: ${me.name ?? "you"}`}
          className="mt-auto flex min-h-12 items-center gap-3 rounded-md px-2 text-sm text-soft hover:bg-raised hover:text-cream">
          <span className="flex size-10 flex-none items-center justify-center rounded-full border border-line bg-panel font-cond text-[14px] font-extrabold uppercase tracking-[1px]">{initials}</span>
          <span className="min-w-0 truncate">{me.name ?? "Account"}</span>
        </Link>
      </aside>
      <div className="mx-auto flex min-h-dvh max-w-md flex-col md:max-w-2xl lg:ml-60 lg:max-w-none">
        <div className="mx-auto flex w-full flex-1 flex-col lg:max-w-4xl lg:px-6">
        <header className="flex items-center justify-between gap-3 px-5 pt-4 lg:hidden">
          {home(36, "text-2xl")}
          <Link href="/account" aria-label={`Account and sign out: ${me.name ?? "you"}`}
            className="flex size-11 flex-none items-center justify-center rounded-full border border-line bg-panel font-cond text-[14px] font-extrabold uppercase tracking-[1px] text-soft hover:border-gold hover:text-cream">
            {initials}
          </Link>
        </header>
        {isDemo ? <div className="mx-5 mt-2 rounded bg-gold/10 px-3 py-1 text-center text-[11px] text-gold lg:mx-0 lg:mt-4">Demo mode · sample data</div> : null}
        <main className="flex flex-1 flex-col gap-4 px-5 pb-36 pt-4 lg:px-0 lg:pb-12 lg:pt-6">
          {(!me.name || me.name === me.email || me.name === "Member") && !(await cookies()).get("name_later") ? <NameNudge /> : !isDemo && !(await hasPasskeyHere(me.id)) ? <PasskeyNudge /> : null}
          {children}
          {brand ? <div className="mt-6 text-center"><PoweredBy /></div> : null}
        </main>
        </div>
        <NavLinks items={items} />
      </div>
    </div>
  );
}

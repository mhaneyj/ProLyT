import Link from "next/link";
import { redirect } from "next/navigation";
import { getMe, homeFor } from "@/lib/auth";
import { brandBySlug, currentOrgSlug } from "@/lib/org";
import { asService } from "@/lib/db";
import { themeVars } from "@/lib/domain/brand";
import { Kicker, LinkButton } from "@/components/ui";
import { PoweredBy, ProgramLogo, ProLytMark } from "@/components/brand";
import { PlayerCard } from "@/components/player-card";
import { Marketing } from "@/components/marketing";

type Ev = { id: string; name: string; starts_on: string; location: string | null; status: string };

const FAMILY = [
  ["A Player Card that levels up", "Coaches test speed, agility and power. Every result moves the rating. Sign it, flip it, share it."],
  ["Verified numbers", "40, shuttle, vertical and more, measured by coaches and shown with a ✓."],
  ["Film that follows them", "Clips and highlights from every season in one profile."],
];
const PROGRAM = [
  ["Run your program", "Schedules, booking, payments, attendance and coach pay."],
  ["Host events", "Divisions, age checks, waivers, QR check-in, brackets and live scores."],
  ["Give every athlete a profile", "Verified stats, film and a record that grows with them."],
];

export default async function Welcome() {
  const me = await getMe();
  if (me) redirect(homeFor(me));
  const brand = await brandBySlug(await currentOrgSlug());
  if (!brand) return <Marketing />; // ProLyt's own address: the company site. Programs get their branded welcome below.
  // Upcoming public events from this program: a reason to come back, and a way in without an account.
  const events = brand ? await asService((q) => q<Ev>(`select id, name, starts_on::text, location, status from events
    where org_id = $1 and status in ('open', 'closed', 'live') and coalesce(ends_on, starts_on) >= current_date - 1 order by starts_on limit 3`, [brand.id])).catch(() => []) : [];
  const points = brand ? FAMILY : PROGRAM;

  return (
    <main style={brand ? (themeVars(brand.brand_color) as React.CSSProperties) : undefined} className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 py-8 md:max-w-2xl lg:grid lg:max-w-5xl lg:grid-cols-2 lg:content-center lg:gap-x-16 lg:gap-y-10 lg:px-10 lg:py-14">
      <div className="flex flex-col gap-6 lg:col-start-1 lg:row-start-1 lg:justify-end">
      {brand ? <ProgramLogo brand={brand} size={88} /> : <ProLytMark className="text-4xl" />}
      <div className="flex flex-col gap-4">
        <Kicker>{brand ? `${brand.name} · Athlete portal` : "Athlete development platform"}</Kicker>
        <h1 className="font-display text-[52px] uppercase leading-[0.95] lg:text-[88px]">
          Train it.
          <br />
          Track it.
          <br />
          <span className="text-gold">ProLyt.</span>
        </h1>
        <p className="text-soft lg:text-lg">{brand
          ? `Your athlete's progress with ${brand.name}, highlighted: schedule, verified results, film and coach notes in one place.`
          : "The athlete profile, team app and event platform for youth and high school football programs."}</p>
      </div>
      </div>

      {brand ? (
        <div aria-hidden="true" className="relative -my-1 flex justify-center py-2 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:items-center">
          <span className="absolute inset-x-6 top-1/2 h-1/2 -translate-y-1/2 rounded-full bg-gold/20 blur-3xl" />
          <div className="relative w-[58%] -rotate-[4deg] md:w-[46%] lg:w-[62%] drop-shadow-[0_18px_30px_rgba(0,0,0,0.6)]">
            <PlayerCard size="sm" tier="player" first="Your" last="Athlete" position="ATH" grad={null} photo={null} ovr={84} attrs={null}
              series="ProLyt" team={brand.name} number="7" foil />
          </div>
        </div>
      ) : null}

      {events.length ? (
        <section aria-label="Events" className="flex flex-col gap-2 lg:col-span-2 lg:grid lg:grid-cols-3 lg:gap-3">
          {events.map((e) => (
            <Link key={e.id} href={`/e/${e.id}`} className="flex min-h-16 items-center justify-between gap-3 rounded-[14px] border-2 border-gold bg-gold/10 px-4">
              <span className="min-w-0">
                <span className="block text-[11px] font-bold uppercase tracking-[2px] text-gold">{e.status === "live" ? "● Live now" : new Date(`${e.starts_on}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</span>
                <span className="block truncate font-semibold">{e.name}</span>
              </span>
              <span className="flex-none text-sm font-bold text-gold">{e.status === "live" ? "Scores →" : "Details →"}</span>
            </Link>
          ))}
        </section>
      ) : null}

      <ul className="flex flex-col gap-3 lg:col-span-2 lg:grid lg:grid-cols-3 lg:gap-8 lg:border-t lg:border-line lg:pt-8">
        {points.map(([h, t]) => (
          <li key={h} className="flex gap-3">
            <span aria-hidden="true" className="mt-1 size-2.5 flex-none rounded-full bg-gold" />
            <span><span className="block font-semibold">{h}</span><span className="block text-sm text-soft">{t}</span></span>
          </li>
        ))}
      </ul>

      <div className="mt-auto flex flex-col gap-3 lg:col-start-1 lg:row-start-2 lg:mt-0 lg:max-w-sm">
        <LinkButton href="/login">Sign in</LinkButton>
        {brand ? <LinkButton href="/register" kind="ghost">Register an athlete</LinkButton> : null}
        <nav aria-label="Legal" className="flex justify-center gap-4 text-[12px] text-muted">
          <Link href="/legal/privacy" className="min-h-11 py-3 hover:text-cream">Privacy</Link>
          <Link href="/legal/participation" className="min-h-11 py-3 hover:text-cream">Terms</Link>
        </nav>
        {brand ? <div className="text-center"><PoweredBy /></div> : null}
      </div>
    </main>
  );
}

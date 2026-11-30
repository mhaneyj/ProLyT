import Link from "next/link";
import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { brandBySlug, currentOrgSlug } from "@/lib/org";
import { themeVars } from "@/lib/domain/brand";
import { ProgramLogo } from "@/components/brand";
import { safeNext, type AppData } from "@/lib/domain/application";
import { Wizard, type AgeState } from "./wizard";
import { ageStatuses } from "@/lib/age-check";

export const metadata = { title: "Player application" };

export default async function ApplicationPage({ searchParams }: { searchParams: Promise<{ athlete?: string; next?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  const brand = await brandBySlug(await currentOrgSlug());
  if (!brand || !sp.athlete || !/^[0-9a-f-]{36}$/.test(sp.athlete)) redirect("/home");
  const next = safeNext(sp.next, sp.athlete);
  const found = await asUser(me.id, async (q) => {
    const [a] = await q<{ first_name: string; family: boolean; inorg: boolean }>(
      "select first_name, is_family(id) family, athlete_in_org(id, $2) inorg from athletes where id = $1", [sp.athlete, brand.id]);
    if (!a?.family || !a.inorg) return null;
    const [r] = await q<AppData>(
      `select experience, level, team, positions, goals, improve, other_sports, strengths, why, fav_player, hype_song, shirt_size, how_heard
       from athlete_applications where athlete_id = $1 and org_id = $2`, [sp.athlete, brand.id]);
    // Programs that check age at registration: is there already a verified or pending document?
    const [o] = await q<{ on: boolean }>("select age_check_at_registration \"on\" from orgs where id = $1", [brand.id]);
    const st = (await ageStatuses(q, [sp.athlete!])).get(sp.athlete!);
    const age: AgeState = !o?.on ? null : st?.age_verified ? "verified" : st?.pending_age ? "pending" : "needed";
    return { first: a.first_name, saved: r ?? {}, age };
  });
  if (!found) redirect(next);
  return (
    <main style={themeVars(brand.brand_color) as React.CSSProperties} className="mx-auto flex max-w-md flex-col gap-5 px-5 py-6 pb-16">
      <div className="flex items-center gap-3"><ProgramLogo brand={brand} size={40} /><span className="font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">{brand.name} application</span></div>
      <Wizard athlete={sp.athlete} first={found.first} initial={found.saved} next={next} program={brand.name} age={found.age} />
      <p className="text-center text-xs text-muted">Only {found.first}&apos;s family and {brand.name} coaches can see these answers. <Link href="/legal/privacy" target="_blank" className="underline">Privacy</Link></p>
    </main>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { programStaffOnly, requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { dayTime, isSameLocalDay } from "@/lib/domain/format";
import { Card, Empty, LinkButton, Notice, Pill, Title } from "@/components/ui";
import { Hero } from "@/components/athlete";
import { time } from "@/lib/domain/format";

export const metadata = { title: "Today" };

type S = { id: string; title: string; starts_at: string; location: string | null; booked: number; marked: number; mine: boolean };

async function makeMeOwner() {
  "use server";
  const me = await requireMe();
  if (!me.isPlatformAdmin || !me.orgId || !me.email) return;
  await asUser(me.id, async (q) => {
    await q("select invite_staff($1, $2, 'owner')", [me.orgId, me.email]);
    await q("select invite_staff($1, $2, 'coach')", [me.orgId, me.email]);
    await q("select claim_invites()");
  });
  revalidatePath("/", "layout");
  redirect("/coach");
}

export default async function CoachToday({ searchParams }: { searchParams: Promise<{ posted?: string }> }) {
  const { posted } = await searchParams;
  const me = await requireMe();
  if (!me.roles.includes("coach") && !me.roles.includes("owner")) {
    return (
      <>
        <Title sub={me.email ?? undefined}>Coach access</Title>
        <Card>
          <div className="font-semibold">You&apos;re signed in, but not set up as a coach here yet.</div>
          <p className="mt-1 text-sm text-soft">
            {me.isPlatformAdmin ? "You're a ProLyt admin, so you can add yourself in one tap." : "Ask your program owner for a coach invite link. Tap it and you're in."}
          </p>
          {me.isPlatformAdmin && me.orgId ? (
            <form action={makeMeOwner} className="mt-3">
              <button className="min-h-12 w-full rounded-md bg-gold font-cond text-[17px] font-extrabold uppercase tracking-[2px] text-on-gold">Add me as owner &amp; coach</button>
            </form>
          ) : null}
        </Card>
        {me.roles.includes("guardian") ? <Link href="/family" className="text-sm font-semibold">Go to my family page →</Link> : null}
      </>
    );
  }
  const sessions = await asUser(me.id, (q) =>
    q<S>(`
      select s.id, s.title, s.starts_at, s.location,
        (s.coach_id = $1 or exists (select 1 from session_coach_claims c where c.session_id = s.id and c.coach_id = $1)) mine,
        (select count(*)::int from session_athletes sa where sa.session_id = s.id) booked,
        (select count(*)::int from attendance at where at.session_id = s.id) marked
      from sessions s
      where s.starts_at > now() - interval '6 hours' and s.starts_at < now() + interval '3 days'
        and ($2::uuid is null or s.org_id = $2)
      order by s.starts_at`, [me.id, me.orgId ?? null]),
  );
  const mine = me.roles.includes("owner") ? sessions : sessions.filter((s) => s.mine);
  const due = me.orgId && me.perms.includes("results.log")
    ? await asUser(me.id, async (q) => (await q<{ due: number; total: number }>("select count(*) filter (where due)::int due, count(*)::int total from testing_roster($1)", [me.orgId]))[0])
    : null;
  const [pay] = me.roles.includes("coach") && me.orgId
    ? await asUser(me.id, (q) => q<{ pay_type: string | null; ready: boolean; welcomed: boolean }>("select pay_type, payouts_enabled ready, welcomed_at is not null welcomed from org_members where user_id = $1 and org_id = $2 and role = 'coach' limit 1", [me.id, me.orgId]))
    : [];
  const needsWelcome = Boolean(pay && !pay.welcomed);
  const needsPayout = !needsWelcome && Boolean(pay && pay.pay_type !== "employee" && !pay.ready);
  // Coach shifts: open spots in the next two weeks, and how many this coach has.
  const shifts = me.orgId && me.features.coach_shifts
    ? await asUser(me.id, async (q) => (await q<{ open: number; sessions: number; mine: number }>(`
        select coalesce(sum(greatest(needed - filled, 0)), 0)::int open,
          count(distinct session_id) filter (where needed > filled)::int sessions,
          count(distinct session_id) filter (where mine)::int mine
        from coach_slot_board($1, 14)`, [me.orgId]))[0])
    : null;
  const today = mine.filter((s) => isSameLocalDay(s.starts_at));
  const later = mine.filter((s) => !isSameLocalDay(s.starts_at));
  // The session happening now, or the next one today, gets the big card.
  const focus = today.find((s) => new Date(s.starts_at).getTime() > Date.now() - 2 * 3600_000 && !(s.marked >= s.booked && s.booked > 0)) ?? null;
  const rest = today.filter((s) => s !== focus);

  const row = (s: S) => (
    <Link key={s.id} href={`/coach/session/${s.id}`} className="block">
      <Card className="flex items-center gap-3 hover:border-gold">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{s.title}</div>
          <div className="text-sm text-muted">{dayTime(s.starts_at)}{s.location ? ` · ${s.location}` : ""}</div>
        </div>
        {s.marked >= s.booked && s.booked > 0 ? <Pill tone="good">Done</Pill> : <Pill tone="gold">{s.marked}/{s.booked}</Pill>}
      </Card>
    </Link>
  );

  return (
    <>
      <Title sub={me.name && me.name !== me.email ? me.name : undefined}>Today</Title>
      {posted ? <Notice tone="good">{posted === "1" ? "Session posted." : `${posted} weekly sessions posted.`} Families see it on their schedule.</Notice> : null}
      
      {needsWelcome ? (
        <Link href="/coach/start" className="flex items-center gap-3 rounded-[14px] border border-gold bg-gold/[0.1] p-4">
          <span className="min-w-0 flex-1 text-sm"><span className="block font-semibold">Welcome, coach. Finish your setup</span><span className="block text-[12px] text-soft">About 2 minutes: your positions, how you&apos;re paid, and your first shifts.</span></span>
          <span className="flex-none text-sm font-bold text-gold">Start →</span>
        </Link>
      ) : null}
      {needsPayout ? (
        <Link href="/coach/start" className="flex items-center gap-3 rounded-[14px] border border-gold/50 bg-gold/[0.07] p-4 hover:border-gold">
          <span className="min-w-0 flex-1 text-sm"><span className="block font-semibold">Set up your payouts</span><span className="block text-[12px] text-muted">About 5 minutes on Stripe. Your sessions can&apos;t pay out until it&apos;s done.</span></span>
          <span className="flex-none text-sm font-bold text-gold">Start →</span>
        </Link>
      ) : null}
      {focus ? (
        <Link href={`/coach/session/${focus.id}`} className="block">
          <Hero kicker={new Date(focus.starts_at).getTime() <= Date.now() ? "On now" : "Up next"} title={focus.title}
            sub={`${time(focus.starts_at)}${focus.location ? ` · ${focus.location}` : ""}`}>
            <div className="mt-2 flex items-center gap-3">
              <span className="inline-flex min-h-11 items-center rounded-md bg-gold px-4 font-cond text-[16px] font-extrabold uppercase tracking-[1.5px] text-on-gold">Check in</span>
              <span className="tabular text-sm text-soft">{focus.marked}/{focus.booked} marked</span>
            </div>
          </Hero>
        </Link>
      ) : null}
      {shifts && (shifts.open || shifts.mine) ? (
        <Link href="/coach/shifts" className={`flex items-center gap-3 rounded-[14px] border p-4 hover:border-gold ${shifts.open ? "border-gold/50 bg-gold/[0.07]" : "border-line bg-panel"}`}>
          <span className={`font-display text-[34px] leading-none ${shifts.open ? "text-gold" : "text-good"}`}>{shifts.open || "✓"}</span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="block font-semibold">{shifts.open ? `Open coach ${shifts.open === 1 ? "spot" : "spots"} in the next 2 weeks` : "Your shifts are set"}</span>
            <span className="block text-[12px] text-muted">{shifts.mine ? `You're on ${shifts.mine} ${shifts.mine === 1 ? "session" : "sessions"}.` : "You haven't picked any yet."}{shifts.open ? ` ${shifts.sessions} ${shifts.sessions === 1 ? "session needs" : "sessions need"} coaches.` : ""}</span>
          </span>
          <span className="flex-none text-sm font-bold text-gold">Pick shifts →</span>
        </Link>
      ) : null}
      {due && due.total ? (
        <Link href="/coach/testing" className={`flex items-center gap-3 rounded-[14px] border p-4 hover:border-gold ${due.due ? "border-warn/50 bg-warn/[0.07]" : "border-line bg-panel"}`}>
          <span className={`font-display text-[34px] leading-none ${due.due ? "text-warn" : "text-good"}`}>{due.due || "✓"}</span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="block font-semibold">{due.due ? `Due for a retest` : "Everyone tested this month"}</span>
            <span className="block text-[12px] text-muted">{due.due ? `${due.due} of ${due.total} athletes haven't been timed in 30 days. Their cards, ranks and challenges are waiting on it.` : "Run Testing Day any time to update cards."}</span>
          </span>
          <span className="flex-none text-sm font-bold text-gold">Testing Day →</span>
        </Link>
      ) : null}
      {rest.length ? rest.map(row) : !focus ? <Empty title="No sessions today">Post one and families can book it right away.</Empty> : null}
      {later.length ? (
        <>
          <h2 className="mt-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Coming up</h2>
          {later.map(row)}
        </>
      ) : null}
      {me.perms.includes("sessions.post") || me.perms.includes("sessions.manage_all") ? <LinkButton href="/coach/new" kind="ghost">+ New session</LinkButton> : null}
      <nav aria-label="Coach tools" className="grid grid-cols-2 gap-2">
        {[
          me.features.coach_shifts ? ["/coach/shifts", "Pick shifts"] : null,
          me.features.coach_shifts && me.perms.includes("sessions.manage_all") ? ["/owner/shifts", "Coach shifts"] : null,
          me.features.messaging ? ["/messages/new", "Message"] : null,
          me.perms.includes("results.log") ? ["/coach/roster", "Roster board"] : null,
          programStaffOnly(me) ? null : ["/feed?tab=rankings", "Power rankings"],
          me.perms.includes("film.manage") ? ["/coach/film", "Team film"] : null,
          me.perms.includes("roster.manage") ? ["/rosters", "Rosters"] : null,
          programStaffOnly(me) ? null : ["/host", "Events"],
          programStaffOnly(me) ? null : ["/trainer", "Coach profile"],
          ["/coach/testing", "Testing Day"],
          ["/guide", "Guide + Ask ProLyt"],
          ["/help", "Help"],
        ].filter((x): x is string[] => Boolean(x)).map(([href, label]) => (
          <Link key={href} href={href} className="flex min-h-12 items-center justify-center rounded-[10px] border border-line bg-panel px-2 text-center text-[14px] font-semibold hover:border-gold">{label}</Link>
        ))}
      </nav>
    </>
  );
}

import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { TZ, money, time } from "@/lib/domain/format";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";
import { book, cancel, joinWaitlist, leaveWaitlist, bookWithCredit, markOut, undoMarkOut } from "./actions";
import { stripeConfigured } from "@/lib/stripe";
import { daysLabel, mapsLink, KIND_LABEL, type Location } from "@/lib/domain/locations";

export const metadata = { title: "Schedule" };

type S = {
  id: string; org_id: string; title: string; starts_at: string; ends_at: string; location: string | null;
  coach: string | null; price_cents: number | null; spots: number | null; booked: string[]; kind: string; week: string; plan_name: string | null; covered: string[];
  outs: string[]; canceled: boolean; hold: string | null; min_age: number | null;
};
type Use = { athlete_id: string; org_id: string; week: string; plan: string; per_week: number | null; booked: number; plan_limit: "allow" | "block" | "charge"; extra_price_cents: number | null };
type Kid = { id: string; first_name: string; org_id: string };

export default async function Schedule({ searchParams }: { searchParams: Promise<{ error?: string; paid?: string; pack?: string; view?: string }> }) {
  const { error, paid: justPaid, pack: sp_pack, view } = await searchParams;
  const me = await requireMe();
  const payOnline = stripeConfigured && me.features.payments;
  const isFamily = me.roles.includes("guardian") && !me.roles.includes("coach") && !me.roles.includes("owner");
  const { sessions, kids, usage, paidExtras, wl, credits, packs, places, makeups } = await asUser(me.id, async (q) => {
    const sessions = await q<S>(`
      select s.id, s.org_id, s.title, s.starts_at, s.ends_at, s.location, p.full_name coach, s.price_cents, coalesce(spots_left_held(s.id), spots_left(s.id)) spots,
        s.kind::text kind, week_start(s.starts_at)::text week,
        coalesce((select array_agg(sa.athlete_id::text) from session_athletes sa
                  join guardians g on g.athlete_id = sa.athlete_id and g.user_id = $1 where sa.session_id = s.id), '{}') booked,
        (select name from plans where id = s.plan_id) plan_name,
        coalesce((select array_agg(m.athlete_id::text) from memberships m join guardians g on g.athlete_id = m.athlete_id and g.user_id = $1
                  where m.plan_id = s.plan_id and m.status = 'active'), '{}') covered,
        coalesce((select array_agg(o.athlete_id::text) from session_outs o join guardians g on g.athlete_id = o.athlete_id and g.user_id = $1
                  where o.session_id = s.id), '{}') outs,
        s.canceled_at is not null canceled, s.hold_state hold, s.min_age
      from sessions s left join profiles p on p.id = s.coach_id
      where s.starts_at > now() - interval '2 hours' and s.starts_at < now() + interval '21 days'
        and (s.org_id in (select my_org_ids()) or exists (select 1 from session_athletes x where x.session_id = s.id and x.athlete_id in (select my_athlete_ids())))
      order by s.starts_at`, [me.id]);
    const kids = await q<Kid>(`
      select a.id, a.first_name, pa.org_id from guardians g join athletes a on a.id = g.athlete_id
      join program_athletes pa on pa.athlete_id = a.id and pa.status = 'active'
      where g.user_id = $1 order by a.first_name`, [me.id]);
    const usage = isFamily ? await q<Use>("select athlete_id, org_id, week::text, plan, per_week, booked, plan_limit, extra_price_cents from family_plan_usage()") : [];
    const paidExtras = isFamily ? (await q<{ k: string }>("select session_id || ':' || athlete_id k from session_payments where extra and status = 'paid'")).map((r) => r.k) : [];
    const wl = isFamily ? await q<{ session_id: string; athlete_id: string; status: string; place: number; offer_expires_at: string | null }>("select * from my_waitlist()") : [];
    const credits = isFamily ? await q<{ org_id: string; name: string; remaining: number; cap_cents: number | null }>("select org_id, name, remaining, cap_cents from my_packs()") : [];
    const packs = isFamily && payOnline ? await q<{ id: string; org_id: string; name: string; sessions: number; price_cents: number; cap_cents: number | null; valid_days: number }>(
      "select id, org_id, name, sessions, price_cents, cap_cents, valid_days from session_packs where active order by price_cents") : [];
    const places = await q<Location & { org_id: string }>("select org_id, id, name, kind, address, weekdays::int[] weekdays, notes from program_locations where active order by org_id, sort, name");
    const makeups = isFamily ? await q<{ athlete_id: string; n: number; until: string }>(`
      select m.athlete_id, count(*)::int n, to_char(min(m.expires_on), 'Mon FMDD') until from makeup_credits m
      join guardians g on g.athlete_id = m.athlete_id and g.user_id = $1
      where m.used_at is null and m.expires_on >= (now() at time zone 'America/Los_Angeles')::date group by m.athlete_id`, [me.id]) : [];
    return { sessions, kids, usage, paidExtras, wl, credits, packs, places, makeups };
  });
  const creditFor = (org: string, price: number) => credits.find((c) => c.org_id === org && (c.cap_cents === null || price <= c.cap_cents));
  const use = (athlete: string, org: string, week: string) => usage.find((u) => u.athlete_id === athlete && u.org_id === org && u.week === week);
  const thisWeek = usage.filter((u) => u.week === usage.map((x) => x.week).sort()[0] && u.per_week);

  const byDay = new Map<string, S[]>();
  const mine = view === "mine";
  for (const s of sessions.filter((x) => !mine || x.booked.length || x.outs.length)) {
    const day = new Date(s.starts_at).toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "short", day: "numeric" });
    byDay.set(day, [...(byDay.get(day) ?? []), s]);
  }
  const now = Date.now();

  return (
    <>
      <Title sub={isFamily ? (me.features.booking ? "Tap Book to save a spot. Next 3 weeks." : "Next 3 weeks. Your coach books sessions for you.") : "All sessions, next 3 weeks."}>Schedule</Title>
      {justPaid ? <Notice tone="good">Paid. The booking shows here as soon as the payment clears (a few seconds).</Notice> : null}
      {isFamily ? (
        <nav aria-label="Show" className="flex gap-1">
          {([["", "All sessions"], ["mine", "My bookings"]] as const).map(([v, l]) => (
            <Link key={v} href={v ? `/schedule?view=${v}` : "/schedule"} aria-current={(mine ? "mine" : "") === v ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-full px-4 text-sm font-bold ${(mine ? "mine" : "") === v ? "bg-gold text-on-gold" : "text-soft hover:text-cream"}`}>{l}</Link>
          ))}
        </nav>
      ) : null}
      {places.length ? (
        <Card>
          <details>
          <summary className="flex min-h-11 cursor-pointer items-center font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Where we train · {places.length} location{places.length === 1 ? "" : "s"}</summary>
          <ul className="mt-2 flex flex-col">
            {places.map((l) => (
              <li key={l.id} className="flex flex-col gap-0.5 border-b border-line py-2.5 last:border-0">
                <span className="text-sm font-semibold">{l.name} <span className="font-normal text-muted">· {KIND_LABEL[l.kind]}{l.weekdays.length ? ` · ${daysLabel(l.weekdays)}` : ""}</span></span>
                <a href={mapsLink(l)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center text-[13px] text-gold underline">{l.address ?? "Open in Maps"}</a>
                {l.notes ? <span className="text-[12px] text-muted">{l.notes}</span> : null}
              </li>
            ))}
          </ul>
          </details>
        </Card>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {sp_pack ? <Notice tone="good">Pack bought. Your credits show up here as soon as the payment clears (a few seconds).</Notice> : null}
      {makeups.length ? <Notice tone="good">{makeups.map((m) => `${kids.find((k) => k.id === m.athlete_id)?.first_name ?? "Your athlete"} has ${m.n} make-up session${m.n === 1 ? "" : "s"} to use by ${m.until}`).join(" · ")}. Just come to any session; it&apos;s covered.</Notice> : null}
      {credits.length ? <Notice tone="good">{credits.map((c) => `${c.remaining} credit${c.remaining === 1 ? "" : "s"} left in ${c.name}`).join(" · ")}</Notice> : null}
      {packs.filter((p) => kids.some((k) => k.org_id === p.org_id)).length ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Save with a pack</h2>
          {packs.filter((p) => kids.some((k) => k.org_id === p.org_id)).map((p) => (
            <Card key={p.id} className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{p.name}</div>
                <div className="text-[12px] text-muted">{p.sessions} sessions · {money(Math.round(p.price_cents / p.sessions))} each · good for {p.valid_days} days · shared across your athletes{p.cap_cents ? ` · sessions up to ${money(p.cap_cents)}` : ""}</div>
              </div>
              <form action="/api/stripe/pack" method="post"><input type="hidden" name="pack" value={p.id} />
                <button aria-label={`Buy ${p.name}`} className="min-h-11 rounded-md bg-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold">{money(p.price_cents)}</button></form>
            </Card>
          ))}
        </section>
      ) : null}
      {thisWeek.length ? (
        <div className="flex flex-col gap-2">
          {thisWeek.map((u) => {
            const kid = kids.find((k) => k.id === u.athlete_id);
            const left = Math.max(0, u.per_week! - u.booked);
            return (
              <div key={`${u.athlete_id}${u.org_id}`} className="flex items-center gap-3 rounded-[14px] border border-line bg-panel px-4 py-3">
                <div className="flex gap-1" aria-hidden="true">
                  {Array.from({ length: Math.max(u.per_week!, u.booked) }, (_, i) => (
                    <span key={i} className={`h-7 w-2.5 rounded-sm ${i < u.booked ? (i >= u.per_week! ? "bg-warn" : "bg-gold") : "bg-line"}`} />
                  ))}
                </div>
                <div className="min-w-0 text-sm">
                  <div className="font-semibold">{kid?.first_name} · {u.booked} of {u.per_week} this week</div>
                  <div className="text-[12px] text-muted">{u.plan} plan · {u.booked > u.per_week! ? `${u.booked - u.per_week!} extra` : left ? `${left} left to book` : "All booked"}</div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      {byDay.size === 0 ? <Empty title={mine ? "No bookings yet" : "Nothing scheduled"}>{mine ? "Sessions you book show up here." : "New sessions show up here as soon as coaches post them."}</Empty> : null}
      {[...byDay].map(([day, list]) => (
        <section key={day} className="flex flex-col gap-2">
          <h2 className="font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">{day}</h2>
          <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2">
          {list.map((s) => {
            const myKids = kids.filter((k) => k.org_id === s.org_id);
            const started = new Date(s.starts_at).getTime() < now;
            const paid = (s.price_cents ?? 0) > 0;
            return (
              <Card key={s.id} className="flex flex-col gap-3">
                <div className="flex gap-4">
                  <div className="w-[84px] flex-none">
                    <div className="tabular whitespace-nowrap font-display text-lg leading-none">{time(s.starts_at)}</div>
                    <div className="mt-1 text-xs text-muted">to {time(s.ends_at)}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{s.title}{s.canceled ? <span className="ml-2 text-sm font-semibold text-bad">Called off</span> : s.hold === "hold" ? <span className="ml-2 text-sm font-semibold text-warn">⚡ Lightning hold</span> : null}{s.min_age ? <span className="ml-2 text-xs font-semibold text-soft">Ages {s.min_age}+</span> : null}</div>
                    <div className="text-sm text-muted">{[s.coach, s.location].filter(Boolean).join(" · ")}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {paid ? <Pill>{money(s.price_cents!)}</Pill> : null}
                      {s.booked.length ? <a href={`/api/schedule/ics?session=${s.id}`} className="-my-2 inline-flex min-h-11 items-center px-1 text-[13px] font-semibold text-gold underline">Add to calendar</a> : null}
                      {s.spots !== null ? <Pill tone={s.spots === 0 ? "bad" : s.spots <= 3 ? "warn" : "muted"}>{s.spots === 0 ? "Full" : `${s.spots} spot${s.spots === 1 ? "" : "s"} left`}</Pill> : null}
                    </div>
                  </div>
                </div>
                {myKids.length && !started && !s.canceled && (me.features.booking || me.features.mark_out) ? (
                  <div className="flex flex-col gap-2">
                    {myKids.map((k) => {
                      const booked = s.booked.includes(k.id);
                      // Booked in a group session: "Can't make it" keeps the head count right and earns a make-up this month.
                      if (s.outs.includes(k.id)) return (
                          <form key={k.id} action={undoMarkOut} className="flex items-center justify-between gap-3">
                            <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={k.id} />
                            <span className="text-sm text-soft"><Pill>{k.first_name} is out</Pill><span className="mt-1 block text-[12px] text-gold">Make-up credit added</span></span>
                            <button aria-label={`${k.first_name} can make it after all`} className="min-h-11 px-2 text-xs font-semibold text-soft hover:text-cream">Can make it now</button>
                          </form>
                      );
                      if (booked && me.features.mark_out && s.kind === "group" && !paid) {
                        return (
                          <div key={k.id} className="flex flex-col gap-2">
                            <div className="flex items-center justify-between gap-3">
                              <Pill tone="good">{k.first_name} is booked ✓</Pill>
                              <details className="group text-right">
                                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center px-2 text-xs font-semibold text-soft hover:text-cream">Can&apos;t make it</summary>
                                <form action={markOut} className="mt-1 flex w-[min(78vw,320px)] flex-col gap-2 rounded-md border border-line bg-[#111] p-3 text-left">
                                  <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={k.id} />
                                  <label className="text-xs text-soft">Reason (optional, the coach sees it)
                                    <input name="reason" maxLength={120} placeholder="Sick, family trip…" className="mt-1 min-h-11 w-full rounded-md border border-[#333] bg-black px-3 text-[16px] text-cream" /></label>
                                  <button className="min-h-11 rounded-md bg-gold font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold">Mark {k.first_name} out</button>
                                  <span className="text-[11px] text-muted">You get a make-up to use this month. Sessions don&apos;t roll over to next month.</span>
                                </form>
                              </details>
                            </div>
                          </div>
                        );
                      }
                      if (!me.features.booking) return null;
                      if (paid && !booked && s.covered.includes(k.id)) return (
                        <form key={k.id} action={book} className="flex items-center justify-between gap-3">
                          <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={k.id} />
                          <span className="text-sm text-soft">{k.first_name}<span className="block text-[12px] text-gold">Included in {s.plan_name}</span></span>
                          <button disabled={s.spots === 0} aria-label={`Book ${k.first_name}, included in ${s.plan_name}`}
                            className="min-h-11 rounded-md bg-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold disabled:opacity-40">Book</button>
                        </form>
                      );
                      const cr = paid && !booked ? creditFor(s.org_id, s.price_cents!) : undefined;
                      if (cr) return (
                        <form key={k.id} action={bookWithCredit} className="flex items-center justify-between gap-3">
                          <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={k.id} />
                          <span className="text-sm text-soft">{k.first_name}<span className="block text-[12px] text-gold">{cr.remaining} credit{cr.remaining === 1 ? "" : "s"} left</span></span>
                          <button disabled={s.spots === 0} aria-label={`Use a pack credit to book ${k.first_name}`}
                            className="min-h-11 rounded-md bg-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold disabled:opacity-40">Use 1 credit</button>
                        </form>
                      );
                      if (paid && !booked) return payOnline ? (
                        <form key={k.id} action="/api/stripe/session" method="post" className="flex items-center justify-between gap-3">
                          <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={k.id} />
                          <span className="text-sm text-soft">{k.first_name}</span>
                          <button disabled={s.spots === 0} aria-label={`Pay and book ${k.first_name}`}
                            className="min-h-11 rounded-md bg-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold disabled:opacity-40">Pay {money(s.price_cents!)} &amp; book</button>
                        </form>
                      ) : <p key={k.id} className="text-xs text-muted">Paid session · ask your coach to book {k.first_name}.</p>;
                      if (paid) return <div key={k.id} className="flex items-center justify-between gap-3"><Pill tone="good">{k.first_name} is booked ✓</Pill><span className="text-xs text-muted">Contact coach to cancel</span></div>;
                      // Past this week's plan sessions: an extra session, or blocked if the program says so.
                      const u = s.kind === "group" ? use(k.id, s.org_id, s.week) : undefined;
                      const over = !booked && u && u.per_week !== null && u.booked >= u.per_week;
                      if (booked && paidExtras.includes(`${s.id}:${k.id}`)) return (
                        <div key={k.id} className="flex items-center justify-between gap-3"><Pill tone="good">{k.first_name} is booked ✓</Pill><span className="text-xs text-muted">Paid extra · contact coach to cancel</span></div>
                      );
                      const crx = over && u.plan_limit === "charge" && u.extra_price_cents ? creditFor(s.org_id, u.extra_price_cents) : undefined;
                      if (crx) return (
                        <form key={k.id} action={bookWithCredit} className="flex items-center justify-between gap-3">
                          <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={k.id} />
                          <span className="text-sm text-soft">{k.first_name}<span className="block text-[12px] text-gold">Extra session · {crx.remaining} credit{crx.remaining === 1 ? "" : "s"} left</span></span>
                          <button disabled={s.spots === 0} aria-label={`Use a pack credit for an extra session for ${k.first_name}`}
                            className="min-h-11 rounded-md bg-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold disabled:opacity-40">Use 1 credit</button>
                        </form>
                      );
                      if (over && u.plan_limit === "charge" && u.extra_price_cents) return payOnline ? (
                        <form key={k.id} action="/api/stripe/session" method="post" className="flex items-center justify-between gap-3">
                          <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={k.id} />
                          <span className="text-sm text-soft">{k.first_name}<span className="block text-[12px] text-warn">Extra session · plan&apos;s {u.per_week} used</span></span>
                          <button disabled={s.spots === 0} aria-label={`Pay and book an extra session for ${k.first_name}`}
                            className="min-h-11 rounded-md bg-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold disabled:opacity-40">Extra · {money(u.extra_price_cents)}</button>
                        </form>
                      ) : (
                        <div key={k.id} className="flex items-center justify-between gap-3">
                          <span className="text-sm text-soft">{k.first_name}</span>
                          <span className="text-right text-xs text-muted">{u.per_week} of {u.per_week} booked this week.<br />Extras are {money(u.extra_price_cents)}: ask your coach.</span>
                        </div>
                      );
                      if (over && u.plan_limit !== "allow") return (
                        <div key={k.id} className="flex items-center justify-between gap-3">
                          <span className="text-sm text-soft">{k.first_name}</span>
                          <span className="text-right text-xs text-muted">{u.per_week} of {u.per_week} booked this week.<br />Ask your coach about an extra.</span>
                        </div>
                      );
                      const w = wl.find((x) => x.session_id === s.id && x.athlete_id === k.id);
                      const held = w?.status === "offered" && w.offer_expires_at && new Date(w.offer_expires_at).getTime() > now;
                      if (!booked && s.spots === 0 && !held) return (
                        <form key={k.id} action={w?.status === "waiting" ? leaveWaitlist : joinWaitlist} className="flex items-center justify-between gap-3">
                          <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={k.id} />
                          {w?.status === "waiting" ? <Pill tone="gold">{k.first_name} · waitlist #{w.place}</Pill> : <span className="text-sm text-soft">{k.first_name}</span>}
                          <button aria-label={`${w?.status === "waiting" ? "Leave the waitlist for" : "Join the waitlist for"} ${k.first_name}`}
                            className={w?.status === "waiting" ? "min-h-11 px-2 text-xs text-muted hover:text-cream" : "min-h-11 rounded-md border border-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-gold"}>
                            {w?.status === "waiting" ? "Leave" : "Join waitlist"}
                          </button>
                        </form>
                      );
                      return (
                        <form key={k.id} action={booked ? cancel : book} className="flex items-center justify-between gap-3">
                          <input type="hidden" name="session" value={s.id} />
                          <input type="hidden" name="athlete" value={k.id} />
                          {booked ? <Pill tone="good">{k.first_name} is booked ✓</Pill> : <span className="text-sm text-soft">{k.first_name}{held ? <span className="ml-2 text-[12px] text-gold">Spot held until {time(w!.offer_expires_at!)}</span> : null}{over ? <span className="ml-2 text-[12px] text-warn">Extra session</span> : null}</span>}
                          <button
                            disabled={!booked && s.spots === 0 && !held}
                            aria-label={`${booked ? "Cancel" : "Book"} ${k.first_name}`}
                            className={booked
                              ? "min-h-11 px-2 text-xs text-muted hover:text-cream"
                              : "min-h-11 rounded-md bg-gold px-5 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold disabled:opacity-40"}>
                            {booked ? "Cancel" : over ? "Book extra" : "Book"}
                          </button>
                        </form>
                      );
                    })}
                  </div>
                ) : s.booked.length ? (
                  <div><Pill tone="gold">{kids.filter((k) => s.booked.includes(k.id)).map((k) => k.first_name).filter((n, i, a) => a.indexOf(n) === i).join(", ")}</Pill></div>
                ) : null}
              </Card>
            );
          })}
          </div>
        </section>
      ))}
    </>
  );
}

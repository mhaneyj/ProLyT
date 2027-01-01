import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { ageOn, dayTime, money, time } from "@/lib/domain/format";
import { METRICS, performanceFor, bestOfficial, formatValue, metricLabel, metricShort, type Source } from "@/lib/domain/metrics";
import { Icon } from "@/components/icons";
import { Card, SectionLabel } from "@/components/ui";
import { addNote } from "@/app/(app)/athlete/[id]/actions";
import { addToSession, allHere, lightningHold, removeFromSession, sendRecap, toggleHere } from "./actions";
import { blockTimes, groupLabel } from "@/lib/domain/practice";
import { QuickEntry } from "./quick-entry";
import { VoiceEntry } from "./voice-entry";
import { DebriefEntry } from "./debrief-entry";

export const metadata = { title: "Session" };

type R = { id: string; first_name: string; last_name: string; position: string | null; birth_date: string; status: string | null; allergies: string | null; conditions: string | null; is_new: boolean; focus: string | null };
type PB = { minutes: number; title: string; grp: string; drills: string[]; focus: string | null; with_prev: boolean };

export default async function SessionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; mode?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await requireRole("coach", "owner");
  const data = await asUser(me.id, async (q) => {
    const [s] = await q<{ id: string; title: string; starts_at: string; ends_at: string; location: string | null; coach: string | null; hold_state: string | null; canceled: boolean; hold_open: boolean }>(
      `select s.id, s.title, s.starts_at, s.ends_at, s.location, p.full_name coach, s.hold_state, s.canceled_at is not null canceled,
         now() between s.starts_at - interval '1 hour' and s.ends_at + interval '2 hours' hold_open
       from sessions s left join profiles p on p.id = s.coach_id where s.id = $1`, [id]);
    if (!s) return null;
    const roster = await q<R>(`
      select a.id, a.first_name, a.last_name, a.position, a.birth_date::text, at.status, mn.allergies, mn.conditions,
        not exists (select 1 from attendance p join sessions ps on ps.id = p.session_id
                    where p.athlete_id = a.id and p.status = 'present' and p.session_id <> sa.session_id
                      and ps.starts_at < (select starts_at from sessions where id = sa.session_id)) is_new,
        (select n.focus from coach_notes n where n.athlete_id = a.id and n.focus is not null order by n.created_at desc limit 1) focus
      from session_athletes sa join athletes a on a.id = sa.athlete_id
      left join attendance at on at.session_id = sa.session_id and at.athlete_id = a.id
      left join medical_notes mn on mn.athlete_id = a.id
      where sa.session_id = $1 order by a.first_name`, [id]);
    const results = await q<{ athlete_id: string; metric: string; value: number; source: Source }>(
      "select athlete_id, metric, value::float value, source from results where athlete_id = any($1::uuid[])", [roster.map((r) => r.id)]);
    const others = await q<{ id: string; name: string }>(`
      select a.id, a.first_name || ' ' || a.last_name name from program_athletes pa join athletes a on a.id = pa.athlete_id
      where pa.org_id = (select org_id from sessions where id = $1) and pa.status = 'active'
        and not exists (select 1 from session_athletes sa where sa.session_id = $1 and sa.athlete_id = a.id)
      order by a.first_name`, [id]);
    // Tonight's plan (coaches see it once published; the head coach sees drafts too) and the positions this coach claimed.
    const [plan] = await q<{ id: string; name: string; focus: string | null; published: boolean }>(
      "select id, name, focus, published_at is not null published from practice_plans where session_id = $1", [id]);
    const blocks = plan ? await q<PB>("select minutes, title, grp, drills, focus, with_prev from practice_blocks where plan_id = $1 order by ord", [plan.id]) : [];
    const myPos = (await q<{ pos: string }>("select sl.pos from session_coach_claims c join session_coach_slots sl on sl.id = c.slot_id where c.session_id = $1 and c.coach_id = $2", [id, me.id])).map((r) => r.pos);
    const outs = await q<{ first_name: string; reason: string | null }>(
      "select a.first_name, o.reason from session_outs o join athletes a on a.id = o.athlete_id where o.session_id = $1 order by a.first_name", [id]);
    return { s, roster, results, others, plan, blocks, myPos, outs };
  });
  if (!data) notFound();
  const { s, roster, results, others, plan, blocks, myPos, outs } = data;
  const here = roster.filter((r) => r.status === "present").length;
  const unmarked = roster.filter((r) => !r.status).length;
  const [o] = await asUser(me.id, (q) => q<{ sports: string[] }>("select sports from orgs where id = $1", [me.orgId]));
  // What this coach is paid for this session: only if it's their session or they claimed a coach slot on it.
  const [pay] = me.roles.includes("coach") ? await asUser(me.id, (q) => q<{ cents: number | null; mode: string; employee: boolean; is_on: boolean; bonus: number; slots: boolean; one: boolean }>(`
    select coalesce(m.session_rate_cents, o.group_session_rate_cents) cents, m.pay_mode mode, m.pay_type = 'employee' employee,
      (s.coach_id = $2 or exists (select 1 from session_coach_claims c where c.session_id = s.id and c.coach_id = $2)) is_on,
      case when exists (select 1 from session_coach_claims c join session_coach_slots sl on sl.id = c.slot_id
                        where c.session_id = s.id and c.coach_id = $2 and sl.pos like '7v7%') then o.slot_bonus_7v7_cents else 0 end bonus,
      exists (select 1 from session_coach_slots sl where sl.session_id = s.id) slots, s.kind = 'one_on_one' one
    from org_members m join orgs o on o.id = m.org_id join sessions s on s.id = $3
    where m.org_id = $1 and m.user_id = $2 and m.role = 'coach'`, [me.orgId, me.id, id])) : [];
  const earnLine = !pay || pay.employee ? null
    : pay.mode === "pool" ? "Checking athletes in counts toward your share of the monthly pool."
    : !pay.is_on ? (pay.slots ? "You haven't claimed a shift on this session, so it isn't paid. Claim one on Pick shifts." : null)
    : pay.one ? "Check the athlete in and your 1-on-1 share is credited to you."
    : pay.cents ? `Check in at least one athlete and ${money(pay.cents + pay.bonus)} is credited to you for this session${pay.bonus ? " (includes the 7v7 bonus)" : ""}.` : null;
  const tests = [...new Set((o?.sports ?? ["football"]).flatMap((x) => performanceFor(x)))];
  const canRoster = me.perms.includes("roster.manage");
  const canLog = me.perms.includes("results.log");
  const voiceOn = me.features.voice;
  const t = sp.t && tests.includes(sp.t) ? sp.t : tests.includes("40yd") ? "40yd" : tests[0];
  const mode = sp.mode === "quick" || !voiceOn ? "quick" : "voice";
  const q = (o: { t?: string; mode?: string }) => `?t=${o.t ?? t}&mode=${o.mode ?? mode}#results`;
  const medical = (r: R) => [r.allergies, r.conditions].filter((x) => x && x.toLowerCase() !== "none").join(" · ");

  return (
    <>
      <Link href="/coach" className="inline-flex min-h-11 items-center text-sm font-semibold">← Today</Link>
      <div>
        <div className="font-cond text-[13px] font-extrabold uppercase tracking-[3px] text-gold">{[s.coach, dayTime(s.starts_at).split(" ")[0]].filter(Boolean).join(" · ")}</div>
        <h1 className="font-display text-[34px] uppercase leading-none">{s.title}</h1>
        <div className="mt-1 text-sm text-soft">{time(s.starts_at)}–{time(s.ends_at)}{s.location ? ` · ${s.location}` : ""}</div>
      </div>

      {earnLine ? <p className="-mt-2 text-[13px] text-soft">{earnLine}</p> : null}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-[10px] border border-line bg-panel p-3">
          <div className="text-[11px] uppercase tracking-[1px] text-muted">Here</div>
          <div className="tabular font-display text-[26px]">{here}/{roster.length}</div>
        </div>
        {canLog ? <>
        <a href="#results" className="rounded-[10px] border border-line bg-panel p-3 hover:border-gold">
          <div className="text-[11px] uppercase tracking-[1px] text-muted">To test</div>
          <div className="truncate font-display text-[22px] leading-[1.3] text-gold">{metricShort(t)}</div>
        </a>
        <a href="#notes" className="rounded-[10px] border border-line bg-panel p-3 hover:border-gold">
          <div className="text-[11px] uppercase tracking-[1px] text-muted">Notes</div>
          <div className="font-display text-[22px] leading-[1.3] text-gold">Add</div>
        </a>
        </> : null}
      </div>

      {roster.length || outs.length ? (() => {
        const fresh = roster.filter((r) => r.is_new), flagged = roster.filter((r) => medical(r)), focused = roster.filter((r) => r.focus);
        return (
          <Card className="flex flex-col gap-1.5">
            <SectionLabel>Before practice</SectionLabel>
            <p className="text-sm"><span className="font-semibold">{roster.length} expected.</span>{" "}
              {fresh.length ? <>{fresh.length} new: {fresh.map((r) => r.first_name).join(", ")}. Say hi first.</> : "No first-timers."}{" "}
              {flagged.length ? <span className="text-warn">{flagged.length} with a medical note.</span> : null}</p>
            {outs.length ? <p className="text-[13px] text-soft"><span className="font-semibold text-cream">Out (parent told us):</span> {outs.map((r) => `${r.first_name}${r.reason ? ` (${r.reason})` : ""}`).join(", ")}</p> : null}
            {focused.length ? <ul className="flex flex-col gap-0.5 text-[13px] text-soft">
              {focused.slice(0, 8).map((r) => <li key={r.id}><span className="font-semibold text-cream">{r.first_name}:</span> {r.focus}</li>)}
              {focused.length > 8 ? <li className="text-muted">+{focused.length - 8} more on the roster below</li> : null}
            </ul> : <p className="text-[13px] text-muted">No focus notes yet. Add one after practice and it shows here next time.</p>}
          </Card>
        );
      })() : null}

      {s.canceled ? <div role="status" className="rounded-[12px] border border-bad bg-bad/10 p-3 text-sm font-semibold">Called off for lightning. Every booked athlete got a make-up credit.</div>
        : s.hold_state === "hold" ? <div role="status" className="rounded-[12px] border border-warn bg-warn/10 p-3 text-sm font-semibold">⚡ Lightning hold. Everyone off the field. Families were told practice is paused. Wait 30 minutes after the last strike.</div> : null}

      {me.features.practice_plans && plan && blocks.length && (plan.published || me.perms.includes("sessions.manage_all")) ? (() => {
        const times = blockTimes(s.starts_at, blocks);
        return (
          <Card className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <SectionLabel>Tonight&apos;s plan</SectionLabel>
              {!plan.published ? <span className="text-xs text-warn">Draft · coaches can&apos;t see it yet</span> : null}
            </div>
            {plan.focus ? <p className="text-sm"><span className="font-semibold text-gold">Focus:</span> {plan.focus}</p> : null}
            <ol className="flex flex-col gap-1.5">
              {blocks.map((b, i) => {
                const mine = myPos.includes(b.grp);
                return (
                  <li key={i} className={`rounded-[10px] border p-2.5 ${mine ? "border-gold bg-gold/[0.08]" : "border-line"}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">{b.title}{mine ? <span className="ml-2 rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-on-gold">You</span> : null}</span>
                      <span className="tabular flex-none text-xs text-soft">{times[i].from}–{times[i].to}</span>
                    </div>
                    <div className="text-xs text-muted">{groupLabel(b.grp)} · {b.minutes} min{b.with_prev ? " · same time as above" : ""}</div>
                    {b.drills.length ? <div className="mt-1 text-[13px] text-soft">{b.drills.join(" · ")}</div> : null}
                    {b.focus ? <div className="mt-1 text-[13px]"><span className="font-semibold">Coaching point:</span> {b.focus}</div> : null}
                  </li>
                );
              })}
            </ol>
          </Card>
        );
      })() : null}

      {me.features.lightning && s.hold_open && !s.canceled ? (
        <details className="rounded-[12px] border border-line" open={s.hold_state === "hold"}>
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold">⚡ Lightning hold <Icon name="chevron" size={18} className="text-muted" /></summary>
          <div className="flex flex-col gap-2 px-4 pb-4 text-sm text-soft">
            <p>Thunder or lightning: everyone off the field. Rain alone doesn&apos;t stop practice. Restart 30 minutes after the last strike.</p>
            <div className="grid grid-cols-2 gap-2">
              {s.hold_state === "hold" ? (
                <form action={lightningHold}><input type="hidden" name="session" value={s.id} /><input type="hidden" name="action" value="resume" />
                  <button className="min-h-12 w-full rounded-md border border-good font-semibold text-good">Back on</button></form>
              ) : (
                <form action={lightningHold}><input type="hidden" name="session" value={s.id} /><input type="hidden" name="action" value="hold" />
                  <button className="min-h-12 w-full rounded-md bg-warn font-semibold text-ink">Start hold</button></form>
              )}
              <form action={lightningHold}><input type="hidden" name="session" value={s.id} /><input type="hidden" name="action" value="call" />
                <button className="min-h-12 w-full rounded-md border border-bad font-semibold text-bad">Call it off</button></form>
            </div>
            <p className="text-xs text-muted">Each tap notifies every family on this session. Calling it off gives every booked athlete a make-up credit.</p>
          </div>
        </details>
      ) : null}

      {me.perms.includes("sessions.manage_all") && !s.canceled && new Date(s.starts_at) > new Date() ? (
        <Link href={`/owner/session/${s.id}`} className="flex min-h-12 items-center justify-between rounded-[12px] border border-line px-4 text-sm font-semibold hover:border-gold">
          Edit time, place or price <Icon name="chevron" size={18} className="text-muted" />
        </Link>
      ) : null}

      <div className="flex items-center justify-between">
        <SectionLabel>Roster · tap to check in</SectionLabel>
        {unmarked ? (
          <form action={allHere}><input type="hidden" name="session" value={s.id} />
            <button className="min-h-11 rounded-full border border-good px-4 text-sm font-bold text-good hover:bg-good/10">All here</button>
          </form>
        ) : null}
      </div>
      {roster.length === 0 ? <p className="text-sm text-muted">No one is booked yet. Add athletes below, or families can book from their schedule.</p> : null}
      {roster.map((r) => {
        const on = r.status === "present";
        const med = medical(r);
        return (
          <div key={r.id} className={`flex items-stretch rounded-[12px] border ${on ? "border-[#2f5e44] bg-good/5" : "border-line bg-panel"}`}>
            <form action={toggleHere} className="min-w-0 flex-1">
              <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={r.id} />
              <input type="hidden" name="here" value={on ? "1" : "0"} />
              <button aria-pressed={on} aria-label={`${r.first_name} ${r.last_name}: ${on ? "here, tap to mark absent" : r.status === "absent" ? "absent, tap to mark here" : "tap to mark here"}`}
                className="flex min-h-[64px] w-full items-center gap-3 py-2 pl-3.5 text-left">
                <span className={`grid size-10 flex-none place-items-center rounded-full border-2 ${on ? "border-good bg-good text-ink" : "border-[#555]"} font-cond text-sm font-extrabold`}>
                  {on ? <Icon name="check" size={18} /> : `${r.first_name[0]}${r.last_name[0]}`}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2 font-semibold">{r.first_name} {r.last_name}
                    {r.is_new ? <span className="rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-on-gold">New</span> : null}
                    {med ? <span className="rounded-full bg-warn px-2 py-0.5 text-[11px] font-bold text-ink">Medical</span> : null}</span>
                  <span className="text-xs text-muted">{[r.position, `Age ${ageOn(r.birth_date)}`, r.status === "absent" ? "Absent" : r.status === "excused" ? "Excused" : null].filter(Boolean).join(" · ")}</span>
                  {med ? <span className="text-xs text-warn">{med}</span> : null}
                  {r.focus ? <span className="text-xs text-soft">Focus: {r.focus}</span> : null}
                </span>
              </button>
            </form>
            <Link href={`/athlete/${r.id}`} aria-label={`${r.first_name}'s profile`} className="grid w-12 flex-none place-items-center text-muted hover:text-gold">
              <Icon name="chevron" size={20} />
            </Link>
          </div>
        );
      })}

      {canRoster && (others.length || roster.some((r) => !r.status)) ? (
        <details className="rounded-[12px] border border-line">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold">Edit roster <Icon name="chevron" size={18} className="text-muted" /></summary>
          <div className="flex flex-col gap-2 px-4 pb-4">
            {others.length ? (
              <form action={addToSession} className="flex gap-2">
                <input type="hidden" name="session" value={s.id} />
                <label htmlFor="add-athlete" className="sr-only">Add an athlete</label>
                <select id="add-athlete" name="athlete" className="min-h-12 min-w-0 flex-1 rounded-md border border-[#333] bg-[#111] px-3 text-cream">
                  {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                <button className="min-h-12 rounded-md bg-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold">Add</button>
              </form>
            ) : null}
            {roster.filter((r) => !r.status).map((r) => (
              <form key={r.id} action={removeFromSession} className="flex min-h-11 items-center justify-between text-sm">
                <input type="hidden" name="session" value={s.id} /><input type="hidden" name="athlete" value={r.id} />
                <span>{r.first_name} {r.last_name}</span>
                <button aria-label={`Remove ${r.first_name} ${r.last_name}`} className="min-h-11 px-2 text-xs text-muted hover:text-bad">Remove</button>
              </form>
            ))}
          </div>
        </details>
      ) : null}

      {roster.length && canLog ? (
        <section id="results" className="flex scroll-mt-4 flex-col gap-2">
          <SectionLabel>Log results</SectionLabel>
          {voiceOn ? <div className="grid grid-cols-2 gap-1 rounded-full border border-line p-1" role="tablist" aria-label="How to log">
            {(["voice", "quick"] as const).map((x) => (
              <Link key={x} role="tab" aria-selected={mode === x} href={q({ mode: x })} scroll={false}
                className={`flex min-h-10 items-center justify-center rounded-full text-sm font-bold ${mode === x ? "bg-gold text-on-gold" : "text-soft"}`}>
                {x === "voice" ? "Voice" : "Quick entry"}
              </Link>
            ))}
          </div> : null}
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1" role="tablist" aria-label="Test">
            {tests.map((x) => (
              <Link key={x} role="tab" aria-selected={x === t} href={q({ t: x })} scroll={false}
                className={`flex min-h-11 flex-none items-center rounded-full px-4 text-sm font-semibold ${x === t ? "border-2 border-gold bg-gold text-on-gold" : "border border-line"}`}>
                {metricLabel(x)}
              </Link>
            ))}
          </div>
          {mode === "voice" ? (
            <VoiceEntry session={s.id} metric={t} athletes={roster.map((r) => ({
              id: r.id, first: r.first_name, last: r.last_name,
              best: bestOfficial(t, results.filter((x) => x.athlete_id === r.id && x.metric === t)),
            }))} />
          ) : <QuickEntry session={s.id} metric={t} unit={METRICS[t].unit}
            athletes={roster.map((r) => {
              const b = bestOfficial(t, results.filter((x) => x.athlete_id === r.id && x.metric === t));
              return { id: r.id, name: `${r.first_name} ${r.last_name}`, best: b === null ? null : formatValue(t, b) };
            })} />}
        </section>
      ) : null}

      {here && canLog && me.features.debrief ? (
        <Card>
          <section id="debrief" className="flex scroll-mt-4 flex-col gap-3">
            <SectionLabel>60-second debrief</SectionLabel>
            <p className="-mt-1 text-[13px] text-soft">Rate a few skills and leave notes by talking, right after practice. Nothing saves until you check it.</p>
            <DebriefEntry session={s.id} athletes={roster.filter((r) => r.status === "present").map((r) => ({ id: r.id, first: r.first_name, last: r.last_name, position: r.position }))} />
          </section>
        </Card>
      ) : null}

      {here && canLog && me.features.recaps ? (
        <Card accent>
          <section id="recap" className="flex scroll-mt-4 flex-col gap-3">
            <SectionLabel>After-action recap</SectionLabel>
            <p className="-mt-1 text-[13px] text-soft">Goes to all {here} {here === 1 ? "athlete" : "athletes"} checked in. It lands on each kid&apos;s progress page, and their family gets a notification.</p>
            <form action={sendRecap} className="flex flex-col gap-3">
              <input type="hidden" name="session" value={s.id} />
              <label htmlFor="recap-body" className="sr-only">What we worked on</label>
              <textarea id="recap-body" name="body" rows={3} required minLength={2} maxLength={1000} placeholder="What we worked on tonight, and what went well" className="rounded-md border border-[#333] bg-[#111] p-3 text-cream" />
              <label htmlFor="recap-focus" className="sr-only">Focus this week</label>
              <input id="recap-focus" name="focus" maxLength={200} placeholder="Focus this week (optional): get off the ball low" className="min-h-12 rounded-md border border-[#333] bg-[#111] px-3 text-cream" />
              <button className="min-h-12 rounded-md bg-gold font-cond text-[17px] font-extrabold uppercase tracking-[2px] text-on-gold">Send recap to {here}</button>
            </form>
          </section>
        </Card>
      ) : null}

      {roster.length && canLog ? (
        <Card>
          <section id="notes" className="flex scroll-mt-4 flex-col gap-3">
            <SectionLabel>Note for one athlete</SectionLabel>
            <form action={addNote} className="flex flex-col gap-3">
              <input type="hidden" name="session" value={s.id} />
              <label htmlFor="note-athlete" className="sr-only">Athlete</label>
              <select id="note-athlete" name="athlete" className="min-h-12 rounded-md border border-[#333] bg-[#111] px-3 text-cream">
                {roster.map((r) => <option key={r.id} value={r.id}>{r.first_name} {r.last_name}</option>)}
              </select>
              <label htmlFor="note-body" className="sr-only">What you saw</label>
              <textarea id="note-body" name="body" rows={2} required minLength={2} placeholder="What you saw today" className="rounded-md border border-[#333] bg-[#111] p-3 text-cream" />
              <label htmlFor="note-focus" className="sr-only">Next focus</label>
              <input id="note-focus" name="focus" placeholder="Next focus (optional)" className="min-h-12 rounded-md border border-[#333] bg-[#111] px-3 text-cream" />
              <button className="min-h-12 rounded-md border-2 border-gold font-cond text-[17px] font-extrabold uppercase tracking-[2px] text-gold">Send to family</button>
            </form>
          </section>
        </Card>
      ) : null}
    </>
  );
}

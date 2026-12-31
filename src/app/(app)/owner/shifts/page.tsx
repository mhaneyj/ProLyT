import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { dayTime } from "@/lib/domain/format";
import { bySession, slotLabel, SLOT_POSITIONS, type BoardRow } from "@/lib/domain/coach-slots";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";
import { HowTo } from "@/components/how-to";
import { removeCoach, setSlots } from "./actions";

export const metadata = { title: "Coach shifts" };

type Sess = { id: string; title: string; starts_at: string; location: string | null; slots: number };
const h2 = "mt-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft";
const field = "mt-1 min-h-11 rounded-md border border-[#333] bg-[#111] px-2 text-[15px] text-cream";

/** Owner: which sessions need coaches, by position and how many, and where the gaps are. */
export default async function CoachShifts({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("sessions.manage_all") || !me.features.coach_shifts) notFound();
  const { rows, upcoming } = await asUser(me.id, async (q) => ({
    rows: await q<BoardRow>("select * from coach_slot_board($1, 63)", [me.orgId]),
    upcoming: await q<Sess>(`select s.id, s.title, s.starts_at, s.location,
        (select count(*)::int from session_coach_slots sl where sl.session_id = s.id) slots
      from sessions s where s.org_id = $1 and s.starts_at > now() and s.starts_at < now() + interval '63 days'
      order by s.starts_at`, [me.orgId]),
  }));
  const board = bySession(rows);
  const gaps = board.reduce((t, s) => t + s.open, 0);
  const short = board.filter((s) => s.open > 0);

  return (
    <>
      <Link href="/owner" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Dashboard</Link>
      <Title sub="Add coach slots to the sessions that need coaches. Coaches claim them on their Pick shifts screen. Leave a session with no slots if it needs no coaches.">Coach shifts</Title>
      <HowTo open={rows.length === 0} title="How coach shifts work (1 minute)" steps={[
        <>Post your sessions first (Tuesday and Thursday practice, weekend camps). Lem&apos;s Wednesday class needs no coach slots, so leave it alone.</>,
        <>Below, check every session that needs coaches, pick a position, and set how many coaches it needs. Two is the default. Do the whole month at once.</>,
        <>Repeat for each position: QB, skill, defense, the Trenches, and each 7v7 team.</>,
        <>Coaches get them on their Pick shifts screen and can claim a whole month in one tap. A slot closes when it&apos;s full.</>,
        <>Watch the red open count. Each coach on a session is credited their session pay when the first kid is checked in, plus the 7v7 bonus on a 7v7 slot. It pays out Friday.</>,
      ]} tip="Need to swap someone? Tap Remove next to their name. Coaches can drop a shift themselves up to 24 hours before; after that it's yours to change." />
      {sp.ok ? <Notice tone="good">{sp.ok}</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}
      {board.length ? (
        <Card className={`flex items-center gap-3 ${gaps ? "border-bad/60" : ""}`}>
          <span className={`font-display text-[34px] leading-none ${gaps ? "text-bad" : "text-good"}`}>{gaps || "✓"}</span>
          <span className="text-sm">{gaps ? `open coach ${gaps === 1 ? "spot" : "spots"} across ${short.length} ${short.length === 1 ? "session" : "sessions"} in the next 9 weeks` : "Every slot is covered for the next 9 weeks"}</span>
        </Card>
      ) : null}

      <h2 className={h2}>Add or change slots</h2>
      {!upcoming.length ? <Empty title="No upcoming sessions">Post your weekly sessions first, then add coach slots here.</Empty> : (
        <Card>
          <form action={setSlots} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col text-xs text-soft">Position
                <select name="pos" className={field}>{Object.entries(SLOT_POSITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </label>
              <label className="flex flex-col text-xs text-soft">Coaches needed
                <select name="needed" defaultValue="2" className={field}>{[0, 1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n === 0 ? "0 (remove)" : n}</option>)}</select>
              </label>
              <button className="min-h-11 rounded-md bg-gold px-4 font-cond text-[15px] font-extrabold uppercase tracking-[1.5px] text-on-gold">Save on checked sessions</button>
            </div>
            <fieldset className="flex max-h-[420px] flex-col gap-1 overflow-y-auto rounded-md border border-line p-2">
              <legend className="px-1 text-xs text-soft">Sessions (check the ones that need this position)</legend>
              {upcoming.map((s) => (
                <label key={s.id} className="flex min-h-11 items-center gap-3 rounded px-2 hover:bg-white/5">
                  <input type="checkbox" name="session" value={s.id} className="h-5 w-5 accent-[var(--color-gold)]" />
                  <span className="min-w-0 flex-1 text-sm"><span className="font-semibold">{s.title}</span> <span className="text-muted">· {dayTime(s.starts_at)}</span></span>
                  {s.slots ? <Pill tone="gold">{s.slots} {s.slots === 1 ? "position" : "positions"}</Pill> : <span className="text-[12px] text-muted">No coaches needed</span>}
                </label>
              ))}
            </fieldset>
          </form>
        </Card>
      )}

      {board.length ? <h2 className={h2}>Who&apos;s on</h2> : null}
      {board.map((s) => (
        <Card key={s.id} className={`flex flex-col gap-2 ${s.open ? "border-bad/60" : ""}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><div className="font-semibold">{s.title}</div><div className="text-sm text-muted">{dayTime(s.starts_at)}{s.location ? ` · ${s.location}` : ""}</div></div>
            {s.open ? <Pill tone="bad">{s.open} open</Pill> : <Pill tone="good">Covered</Pill>}
          </div>
          <ul className="flex flex-col gap-1.5">
            {s.slots.map((sl) => (
              <li key={sl.slot_id} className="rounded-md border border-line px-3 py-2">
                <div className="text-[14px] font-semibold">{slotLabel(sl.pos)} <span className={`tabular font-normal ${sl.filled < sl.needed ? "text-bad" : "text-muted"}`}>· {sl.filled}/{sl.needed}</span></div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {sl.coaches.map((name, i) => (
                    <form key={sl.coach_ids[i]} action={removeCoach} className="flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[12px]">
                      <input type="hidden" name="slot" value={sl.slot_id} /><input type="hidden" name="coach" value={sl.coach_ids[i]} />
                      <span>{name}</span>
                      <button aria-label={`Remove ${name}`} className="min-h-6 px-1 text-muted hover:text-bad">✕</button>
                    </form>
                  ))}
                  {sl.filled < sl.needed ? <span className="text-[12px] text-bad">{sl.needed - sl.filled} needed</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </>
  );
}

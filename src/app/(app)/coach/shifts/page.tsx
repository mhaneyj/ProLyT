import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { dayTime, TZ } from "@/lib/domain/format";
import { bySession, monthKey, monthName, slotLabel, SLOT_POSITIONS, type BoardRow } from "@/lib/domain/coach-slots";
import { Card, Empty, Notice, Pill, Title } from "@/components/ui";
import { claimMonth, claimSlot, dropSlot } from "./actions";

export const metadata = { title: "Pick shifts" };

const h2 = "mt-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft";
const btn = "min-h-11 rounded-md px-3 font-cond text-[14px] font-extrabold uppercase tracking-[1.5px]";

/** Coaches choose their own schedule: claim open slots one date at a time, or a whole month for one position. */
export default async function PickShifts({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await requireRole("coach", "owner");
  if (!me.features.coach_shifts) notFound();
  const { rows, mine: myPos } = await asUser(me.id, async (q) => ({
    rows: await q<BoardRow>("select * from coach_slot_board($1, 63)", [me.orgId]),
    mine: ((await q<{ p: string[] }>("select coach_positions p from org_members where user_id = $1 and org_id = $2 and role = 'coach' limit 1", [me.id, me.orgId]))[0]?.p ?? []),
  }));
  const sessions = bySession(rows);
  const mine = sessions.filter((s) => s.mine);
  const months = [...new Set(rows.map((r) => monthKey(r.starts_at, TZ)))];
  // The coach's own positions first, so the month picker starts on what they coach.
  const positions = [...new Set(rows.map((r) => r.pos))].sort((a, b) => Number(myPos.includes(b)) - Number(myPos.includes(a)));

  return (
    <>
      <Link href="/coach" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Today</Link>
      <Title sub="Claim the sessions you'll coach. Each slot can take more than one coach. You can drop a slot up to 24 hours before.">Pick shifts</Title>
      {sp.ok ? <Notice tone="good">{sp.ok}</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}

      {!sessions.length ? (
        <Empty title="No shifts posted yet">When the program owner adds coach slots to sessions, they show up here to claim.</Empty>
      ) : (
        <>
          <Card className="flex flex-col gap-2">
            <div className="font-semibold">You&apos;re on {mine.length} of {sessions.length} upcoming {sessions.length === 1 ? "session" : "sessions"}</div>
            <form action={claimMonth} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col text-xs text-soft">Position
                <select name="pos" className="mt-1 min-h-11 rounded-md border border-[#333] bg-[#111] px-2 text-[15px] text-cream">
                  {positions.map((p) => <option key={p} value={p}>{slotLabel(p)}</option>)}
                </select>
              </label>
              <label className="flex flex-col text-xs text-soft">Month
                <select name="month" className="mt-1 min-h-11 rounded-md border border-[#333] bg-[#111] px-2 text-[15px] text-cream">
                  {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
                </select>
              </label>
              <button className={`${btn} bg-gold text-on-gold`}>Claim the whole month</button>
            </form>
            <p className="text-[12px] text-muted">Takes every open slot for that position in that month. Full slots and days you already have are skipped.</p>
          </Card>

          <h2 className={h2}>Upcoming sessions</h2>
          {sessions.map((s) => (
            <Card key={s.id} className="flex flex-col gap-2" accent={s.mine}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold">{s.title}</div>
                  <div className="text-sm text-muted">{dayTime(s.starts_at)}{s.location ? ` · ${s.location}` : ""}</div>
                </div>
                {s.mine ? <Pill tone="good">You&apos;re on</Pill> : s.open ? <Pill tone="warn">{s.open} open</Pill> : <Pill tone="muted">Full</Pill>}
              </div>
              <ul className="flex flex-col gap-1.5">
                {s.slots.map((sl) => {
                  const full = sl.filled >= sl.needed;
                  return (
                    <li key={sl.slot_id} className="flex flex-wrap items-center gap-2 rounded-md border border-line px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-semibold">{slotLabel(sl.pos)} <span className="tabular font-normal text-muted">· {sl.filled}/{sl.needed}</span></div>
                        <div className="text-[12px] text-muted">{sl.coaches.length ? sl.coaches.join(", ") : "No one yet"}</div>
                      </div>
                      {sl.mine ? (
                        <form action={dropSlot}><input type="hidden" name="slot" value={sl.slot_id} /><button className={`${btn} border border-line text-soft hover:border-gold`}>Drop</button></form>
                      ) : !full && !s.mine ? (
                        <form action={claimSlot}><input type="hidden" name="slot" value={sl.slot_id} /><button className={`${btn} bg-gold text-on-gold`}>Claim</button></form>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
          <p className="text-[12px] text-muted">Positions: {Object.values(SLOT_POSITIONS).slice(0, 5).join(" · ")}. Sessions that need no coaches, like a class one coach runs, aren&apos;t listed.</p>
        </>
      )}
    </>
  );
}

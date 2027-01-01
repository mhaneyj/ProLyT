import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Notice, Title } from "@/components/ui";
import { saveSession } from "./actions";

export const metadata = { title: "Edit session" };

const input = "mt-1 min-h-12 w-full rounded-md border border-[#333] bg-[#111] px-3 text-[16px] text-cream";
const label = "text-sm font-semibold";

/** Owner: change a posted session's time, length, place, name, price or spots; or the same for the rest of its series. */
export default async function EditSession({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ id }, sp, me] = await Promise.all([params, searchParams, requireMe()]);
  if (!/^[0-9a-f-]{36}$/.test(id) || !me.perms.includes("sessions.manage_all")) notFound();
  const [s] = await asUser(me.id, (q) => q<{ id: string; title: string; kind: string; date: string; time: string; minutes: number; location: string | null;
    price_cents: number | null; capacity: number | null; booked: number; later: number; started: boolean; plan: string | null }>(`
    select s.id, s.title, s.kind, to_char(s.starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD') date,
      to_char(s.starts_at at time zone 'America/Los_Angeles', 'HH24:MI') time, (extract(epoch from s.ends_at - s.starts_at) / 60)::int minutes,
      s.location, s.price_cents, s.capacity, (select count(*)::int from session_athletes where session_id = s.id) booked,
      (select count(*)::int from sessions x where x.org_id = s.org_id and x.canceled_at is null and x.starts_at > s.starts_at and x.title = s.title
         and x.kind = s.kind and x.program = s.program
         and extract(isodow from x.starts_at at time zone 'America/Los_Angeles') = extract(isodow from s.starts_at at time zone 'America/Los_Angeles')
         and (x.starts_at at time zone 'America/Los_Angeles')::time = (s.starts_at at time zone 'America/Los_Angeles')::time) later,
      s.starts_at <= now() started, p.name plan
    from sessions s left join plans p on p.id = s.plan_id where s.id = $1 and s.org_id = $2`, [id, me.orgId]));
  if (!s) notFound();

  return (
    <>
      <Link href={`/coach/session/${s.id}`} className="text-sm text-soft hover:text-cream">← Session</Link>
      <Title sub={`${s.booked} booked${s.plan ? ` · free for the ${s.plan} plan` : ""}`}>Edit session</Title>
      {sp.ok ? <Notice tone="good">{sp.ok}</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}
      {s.started ? <Notice>This session already started, so it can&apos;t be changed.</Notice> : (
        <Card>
          <form action={saveSession} className="flex flex-col gap-4">
            <input type="hidden" name="id" value={s.id} />
            <label className={label}>Name<input name="title" defaultValue={s.title} maxLength={80} required className={input} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className={label}>Date<input name="date" type="date" defaultValue={s.date} required className={input} /></label>
              <label className={label}>Start time<input name="time" type="time" step={900} defaultValue={s.time} required className={input} /></label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className={label}>Length (minutes)<input name="minutes" inputMode="numeric" defaultValue={s.minutes} required className={input} /></label>
              <label className={label}>Spots<input name="capacity" inputMode="numeric" defaultValue={s.capacity ?? ""} placeholder="No limit" className={input} /></label>
            </div>
            <label className={label}>Place<input name="location" defaultValue={s.location ?? ""} maxLength={120} className={input} /></label>
            <label className={label}>Price per athlete
              <input name="price" inputMode="decimal" defaultValue={s.price_cents ? (s.price_cents / 100).toString() : ""} placeholder="Free" className={input} />
              <span className="mt-1 block text-xs font-normal text-muted">Leave blank for free.{s.plan ? ` Athletes on the ${s.plan} plan stay free either way.` : ""}</span>
            </label>
            {s.later ? (
              <fieldset className="flex flex-col gap-2 text-sm">
                <legend className={label}>Apply to</legend>
                <label className="flex min-h-11 items-center gap-3"><input type="radio" name="following" value="one" defaultChecked className="h-5 w-5 accent-[var(--color-gold)]" />Just this one</label>
                <label className="flex min-h-11 items-center gap-3"><input type="radio" name="following" value="following" className="h-5 w-5 accent-[var(--color-gold)]" />This one and the {s.later} after it</label>
              </fieldset>
            ) : <input type="hidden" name="following" value="one" />}
            <p className="text-xs text-muted">Families already booked get a notification if the time or place changes.</p>
            <button className="min-h-12 rounded-md bg-gold font-cond text-[17px] font-extrabold uppercase tracking-[2px] text-on-gold">Save changes</button>
          </form>
        </Card>
      )}
    </>
  );
}

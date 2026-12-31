import Link from "next/link";
import { PayoutGuide } from "@/components/payout-guide";
import { requireRole } from "@/lib/auth";
import { asUser, isDemo } from "@/lib/db";
import { stripeConfigured } from "@/lib/stripe";
import { SLOT_POSITIONS } from "@/lib/domain/coach-slots";
import { Card, Notice, Title } from "@/components/ui";
import { finishWelcome, saveWelcome } from "./actions";

export const metadata = { title: "Welcome" };

type M = { pay_type: string | null; stripe_account_id: string | null; payouts_enabled: boolean; pay_mode: string; rate: number | null;
  bonus: number; positions: string[]; welcomed: boolean; name: string; program: string; has_photo: boolean; open: number };

const money = (c: number) => `$${(c / 100).toLocaleString(undefined, { minimumFractionDigits: c % 100 ? 2 : 0 })}`;
const field = "mt-1 min-h-12 w-full rounded-md border border-[#333] bg-[#111] px-3 text-[16px] text-cream";
const gold = "min-h-12 w-full rounded-md bg-gold font-cond text-[17px] font-extrabold uppercase tracking-[2px] text-on-gold";

// A new coach's first two minutes: who you are, how you're paid, then straight to picking shifts.
export default async function CoachWelcome({ searchParams }: { searchParams: Promise<{ setup?: string; saved?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await requireRole("coach");
  const [m] = await asUser(me.id, (q) => q<M>(`
    select m.pay_type, m.stripe_account_id, m.payouts_enabled, m.pay_mode, coalesce(m.session_rate_cents, o.group_session_rate_cents) rate,
      o.slot_bonus_7v7_cents bonus, m.coach_positions positions, m.welcomed_at is not null welcomed,
      coalesce(nullif(p.full_name, ''), '') name, o.name program, trainer_has_photo($1) has_photo,
      coalesce((select sum(greatest(needed - filled, 0)) from coach_slot_board(o.id, 21)), 0)::int open
    from org_members m join orgs o on o.id = m.org_id left join profiles p on p.id = m.user_id
    where m.user_id = $1 and m.org_id = $2 and m.role = 'coach' limit 1`, [me.id, me.orgId]));
  if (!m) return <p className="text-soft">You&apos;re not on a coaching staff here yet. Ask your program owner for an invite.</p>;

  const employee = m.pay_type === "employee";
  const paidReady = employee || m.payouts_enabled;
  const named = m.name.length >= 2 && m.name !== me.email;
  const aboutDone = named && m.positions.length > 0;
  const shifts = me.features.coach_shifts;
  const first = named ? m.name.split(" ")[0] : null;

  const step = (n: number, done: boolean, title: string, body: React.ReactNode, id?: string) => (
    <Card className="flex gap-3">
      <span aria-hidden className={`flex h-9 w-9 flex-none items-center justify-center rounded-full font-display text-lg ${done ? "bg-good text-black" : "border border-line"}`}>{done ? "✓" : n}</span>
      <section id={id} className="min-w-0 flex-1 scroll-mt-4">
        <h2 className="font-semibold">{title}</h2>
        <div className="mt-1 text-sm text-soft">{body}</div>
      </section>
    </Card>
  );

  return (
    <>
      <Title sub={`${first ? `${first}, you're` : "You're"} on the ${m.program} coaching staff. This takes about two minutes.`}>Welcome, coach</Title>
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}
      {sp.saved ? <Notice tone="good">Saved.</Notice> : null}
      {sp.setup === "done" ? <Notice tone="good">Thanks. Stripe is checking your details; your payout status updates once it confirms.</Notice> : null}

      {step(1, aboutDone, "Who you are", (
        <form action={saveWelcome} className="mt-2 flex flex-col gap-3">
          <label className="text-xs text-soft">Your name, the way kids and parents will see it
            <input name="name" required minLength={2} maxLength={80} defaultValue={named ? m.name : ""} autoComplete="name" placeholder="Coach first and last name" className={field} />
          </label>
          <fieldset className="flex flex-col gap-1">
            <legend className="text-xs text-soft">What you coach (pick all that fit)</legend>
            <div className="mt-1 grid grid-cols-2 gap-1.5">
              {Object.entries(SLOT_POSITIONS).filter(([k]) => k !== "general").map(([k, v]) => (
                <label key={k} className="flex min-h-11 items-center gap-2 rounded-md border border-line px-2.5 text-[13px] text-cream has-[:checked]:border-gold has-[:checked]:bg-gold/10">
                  <input type="checkbox" name="pos" value={k} defaultChecked={m.positions.includes(k)} className="h-5 w-5 accent-[var(--color-gold)]" />{v}
                </label>
              ))}
            </div>
          </fieldset>
          <button className={gold}>{aboutDone ? "Update" : "Save and continue"}</button>
        </form>
      ))}

      {step(2, paidReady, "How you're paid", (
        <>
          {employee ? <p>You&apos;re paid through {m.program}&apos;s payroll. Nothing to set up here.</p>
            : m.pay_mode === "pool" ? <p>You&apos;re paid a share of the monthly coach pool, based on the sessions you coach. It pays out once a month.</p>
            : m.rate ? (
              <ul className="mt-1 flex flex-col gap-1">
                <li><span className="font-semibold text-cream">{money(m.rate)}</span> for every session you work, once your first athlete is checked in.</li>
                {m.bonus ? <li><span className="font-semibold text-cream">+{money(m.bonus)}</span> when you coach a 7v7 team that night.</li> : null}
                <li>It adds up on your Earnings screen and <span className="font-semibold text-cream">pays out every Friday</span>.</li>
              </ul>
            ) : <p>Your program owner hasn&apos;t set the session rate yet. You&apos;ll see it here once they do.</p>}
          {!employee && !paidReady ? (
            <div className="mt-3">
              <p>To get paid, add your bank and tax info once on Stripe&apos;s secure page, about 5 minutes. ProLyt never sees your bank details and doesn&apos;t take a cut of your coaching pay.</p>
              <form action="/api/stripe/connect?from=start" method="post" className="mt-3">
                <button className={gold}>{m.stripe_account_id ? "Finish payout setup" : "Set up payouts"}</button>
              </form>
              <PayoutGuide />
              {!stripeConfigured ? <p className="mt-2 text-xs text-muted">{isDemo ? "Demo mode: Stripe isn't connected, so this button explains instead of opening Stripe." : "Payouts aren't switched on for this program yet. You can finish this later from Today."}</p> : null}
            </div>
          ) : null}
        </>
      ), "pay")}

      {me.features.coach_pages ? step(3, m.has_photo, "Your photo (optional)", (
        <p>Add a photo and a line about you so kids and parents know who you are. <Link href="/trainer" className="font-semibold text-gold">Add it on your coach page →</Link></p>
      )) : null}

      {step(me.features.coach_pages ? 4 : 3, m.welcomed, shifts ? "Pick your shifts" : "Start coaching", shifts ? (
        <>
          <p>{m.open ? `${m.open} coach ${m.open === 1 ? "spot is" : "spots are"} open in the next 3 weeks.` : "No open spots right now. New ones show up on Today."} Pick single nights, or a whole month for your position in one tap.</p>
          <form action={finishWelcome} className="mt-3"><input type="hidden" name="to" value="shifts" /><button className={gold}>Pick my shifts</button></form>
        </>
      ) : (
        <>
          <p>Your sessions, check-in and results are on the Today screen.</p>
          <form action={finishWelcome} className="mt-3"><input type="hidden" name="to" value="today" /><button className={gold}>Go to Today</button></form>
        </>
      ))}
      {!m.welcomed ? (
        <form action={finishWelcome}><input type="hidden" name="to" value="today" /><button className="min-h-12 w-full rounded-md border border-line bg-panel text-sm font-semibold hover:border-gold">Skip for now, go to Today</button></form>
      ) : <Link href="/coach" className="flex min-h-12 items-center justify-center rounded-md border border-line bg-panel font-semibold hover:border-gold">Go to Today</Link>}
    </>
  );
}

import { asUser } from "@/lib/db";
import { Notice, SectionLabel } from "@/components/ui";
import { startThread } from "../../messages/actions";
import { addMembership, endMembership } from "./staff-actions";
import { ActionShotButton } from "./action-shot-button";

type Mem = { id: string; plan: string; status: string; billed: boolean; price: number };
type Plan = { id: string; name: string; price: number };

/** Staff-only: message the family, and see or change which plans this athlete is on. */
export async function StaffPanel({ me, athleteId, first, canManage, canFilm = false, sp }: { me: { id: string; orgId: string | null }; athleteId: string; first: string; canManage: boolean; canFilm?: boolean; sp: { mem?: string; mem_error?: string } }) {
  const { mems, plans } = canManage && me.orgId ? await asUser(me.id, async (q) => ({
    mems: await q<Mem>(`select m.id, p.name plan, m.status::text status, (m.stripe_subscription_id is not null) billed, p.price_cents price
      from memberships m join plans p on p.id = m.plan_id where m.athlete_id = $1 and p.org_id = $2 and m.status in ('pending','active','past_due','paused') order by p.class_only, m.created_at desc`, [athleteId, me.orgId]),
    plans: await q<Plan>("select id, name, price_cents price from plans where org_id = $1 and active order by price_cents desc", [me.orgId]),
  })) : { mems: [] as Mem[], plans: [] as Plan[] };
  const have = new Set(mems.map((m) => m.plan));
  const money = (c: number) => `$${(c / 100).toLocaleString()}`;
  return (
    <section className="flex flex-col gap-3 rounded-[14px] border border-line bg-panel p-4">
      <form action={startThread}>
        <input type="hidden" name="kind" value="athlete" /><input type="hidden" name="target" value={athleteId} />
        <button className="min-h-12 w-full rounded-md bg-gold px-4 text-sm font-bold text-on-gold">Message {first} and family</button>
      </form>
      {canFilm ? <ActionShotButton athlete={athleteId} first={first} /> : null}
      {canManage ? (
        <>
          <SectionLabel>Plans and payment</SectionLabel>
          {sp.mem === "added" ? <Notice tone="good">Plan added.</Notice> : sp.mem === "ended" ? <Notice tone="good">Plan ended.</Notice> : null}
          {sp.mem_error ? <Notice tone="bad">{sp.mem_error}</Notice> : null}
          {mems.length ? mems.map((m) => (
            <form key={m.id} action={endMembership} className="flex items-center justify-between gap-2 text-sm">
              <input type="hidden" name="athlete" value={athleteId} /><input type="hidden" name="membership" value={m.id} />
              <span><span className="font-semibold">{m.plan}</span> <span className="text-muted">· {m.billed ? `${money(m.price)}/mo billed` : "no billing (comped)"} · {m.status}</span></span>
              <button className="min-h-11 rounded-md border border-line px-3 text-sm font-semibold hover:border-gold">End</button>
            </form>
          )) : <p className="text-sm text-muted">Not on a plan.</p>}
          <form action={addMembership} className="flex gap-2">
            <input type="hidden" name="athlete" value={athleteId} />
            <label htmlFor="add-plan" className="sr-only">Plan to add</label>
            <select id="add-plan" name="plan" required defaultValue="" className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-bg px-2 text-sm">
              <option value="" disabled>Add a plan, no charge…</option>
              {plans.filter((p) => !have.has(p.name)).map((p) => <option key={p.id} value={p.id}>{p.name} ({money(p.price)})</option>)}
            </select>
            <button className="min-h-11 rounded-md bg-gold px-4 text-sm font-bold text-on-gold">Add</button>
          </form>
          <p className="text-[12px] text-muted">Added plans are free to the family and can be outside the grade range. To change what a family pays on Stripe, change their subscription there.</p>
        </>
      ) : null}
    </section>
  );
}

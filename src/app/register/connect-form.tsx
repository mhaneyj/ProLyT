"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { connectAthlete, type RegisterState } from "./actions";
import { PolicyBlock, type Policy } from "./policy";
import { ReadFirst } from "./agreements";
import { ShirtField } from "./shirt-field";
import { OptionalConsents } from "./optional-consents";
import { ExtraSessionsNote, GuardianContact, LateFeeBox } from "./contact-fee";

type Plan = { id: string; name: string; price_cents: number };
const input = "min-h-12 w-full rounded-md border border-[#333] bg-[#111] px-3 text-cream";

export function ConnectForm({ athletes, plans, policy = null, program = "the program", lateFeeCents = 0, regFeeCents = 0, extraCents = 0, shirt = false }: { extraCents?: number; shirt?: boolean; athletes: { id: string; first_name: string; last_name: string; programs: string | null }[]; plans: Plan[]; policy?: Policy | null; program?: string; lateFeeCents?: number; regFeeCents?: number }) {
  const [state, action, pending] = useActionState<RegisterState, FormData>(connectAthlete, {});
  const v = state.values ?? {};
  const [plan, setPlan] = useState(v.plan ?? "");
  return (
    <form action={action} className="flex flex-col gap-3">
      <div>
        <label htmlFor="c-athlete" className="mb-1.5 block text-sm text-soft">Athlete</label>
        <select id="c-athlete" name="athlete" defaultValue={v.athlete} className={input}>
          {athletes.map((a) => (
            <option key={a.id} value={a.id}>{a.first_name} {a.last_name}{a.programs ? ` (trains with ${a.programs})` : ""}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="c-plan" className="mb-1.5 block text-sm text-soft">Membership</label>
        <select id="c-plan" name="plan" defaultValue={v.plan ?? ""} onChange={(e) => setPlan(e.target.value)} className={input}>
          {plans.length ? <option value="">Choose a membership…</option> : <option value="">No membership needed</option>}
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · ${p.price_cents / 100}/mo</option>)}
        </select>
      </div>
      {shirt ? <ShirtField id="c-shirt" value={v.shirt} className={input} /> : null}
      <ReadFirst program={program} hasCommitment={!!policy} hasFees={regFeeCents > 0 || lateFeeCents > 0 || plans.length > 0} />
      <label className="flex gap-3 text-sm text-soft">
        <input type="checkbox" name="agree" defaultChecked={v.agree === "on"} className="mt-0.5 size-5 flex-none accent-[var(--color-gold)]" />
        <span>I have read and agree to this program&apos;s participation terms and waiver, and to share my athlete&apos;s profile and results with them.</span>
      </label>
      <label className="flex gap-3 text-sm text-soft">
        <input type="checkbox" name="media" defaultChecked={v.media === "on"} className="mt-0.5 size-5 flex-none accent-[var(--color-gold)]" />
        <span>Optional: coaches may photograph and film my athlete for training. <Link href="/legal/media" target="_blank" className="underline">Read the photo permission</Link>.</span>
      </label>
      {extraCents > 0 && plan ? <ExtraSessionsNote cents={extraCents} /> : null}
      {lateFeeCents > 0 && plan ? <LateFeeBox cents={lateFeeCents} values={v} id="c-late-fee" /> : null}
      <details className="rounded-lg border border-line px-3 py-2 text-sm text-soft">
        <summary className="min-h-8 cursor-pointer font-semibold">Parent phone and address (optional)</summary>
        <div className="mt-3"><GuardianContact values={v} idp="c-g" /></div>
      </details>
      <OptionalConsents program={program} id="c-sms-phone" values={v} />
      {policy ? <PolicyBlock policy={policy} id="c-commit" value={v.commit} /> : null}
      <div>
        <label htmlFor="c-signer" className="mb-1.5 block text-sm text-soft">Type your full name to sign</label>
        <input id="c-signer" name="signer" autoComplete="name" defaultValue={v.signer} className={input} />
      </div>
      {state.error ? <div role="alert" className="rounded-lg border border-bad p-3 text-sm">{state.error}</div> : null}
      <button disabled={pending} className="min-h-12 w-full rounded-md bg-gold font-cond text-[18px] font-extrabold uppercase tracking-[2px] text-on-gold disabled:opacity-60">
        {pending ? "Connecting…" : "Connect"}
      </button>
    </form>
  );
}

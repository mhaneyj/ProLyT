"use client";
import { PolicyBlock, type Policy } from "./policy";
import { OptionalConsents } from "./optional-consents";
import { ExtraSessionsNote, GuardianContact, LateFeeBox } from "./contact-fee";
import { ReadFirst } from "./agreements";
import { ShirtField } from "./shirt-field";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { registerAthlete, type RegisterState } from "./actions";

type Plan = { id: string; name: string; price_cents: number; sessions_per_week: number | null; min_grade?: number | null; max_grade?: number | null; full?: boolean };

/** School grade from a class (graduation) year, the same rule the database uses (school year turns over in August). */
function gradeFrom(gy: string): number | null {
  const y = Number(gy);
  if (!/^\d{4}$/.test(gy.trim()) || !Number.isInteger(y)) return null;
  const n = new Date();
  return 12 - (y - (n.getFullYear() + (n.getMonth() >= 7 ? 1 : 0)));
}

const input = "min-h-12 w-full rounded-md border border-[#333] bg-[#111] px-3 text-cream";
const label = "mb-1.5 block text-sm text-soft";

function Field({ id, text, children, hint }: { id: string; text: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className={label}>{text}</label>
      {children}
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

function under13(birth: string) {
  if (!birth) return false;
  const b = new Date(birth), n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a < 13;
}

const PLACEHOLDER: Record<string, string> = { hockey: "C, LW, RW, D, G", football: "OL, WR, QB…" };
const title = (x: string) => x.replace(/\b\w/g, (c) => c.toUpperCase());

export function RegisterForm({ coveredTeams = [], plans, stripe, sports = ["football"], policy = null, program = "the program", lateFeeCents = 0, regFeeCents = 0, extraCents = 0, shirt = false }: { extraCents?: number; shirt?: boolean; coveredTeams?: { id: string; name: string; note: string | null }[]; plans: Plan[]; stripe: boolean; sports?: string[]; policy?: Policy | null; program?: string; lateFeeCents?: number; regFeeCents?: number }) {
  const [sport, setSport] = useState(sports[0]);
  const [state, action, pending] = useActionState<RegisterState, FormData>(registerAthlete, {});
  const [birth, setBirth] = useState(state.values?.birth ?? "");
  const [gy, setGy] = useState(state.values?.grad_year ?? "");
  const [plan, setPlan] = useState(state.values?.plan ?? ""); // "" until the family picks a membership
  const [team, setTeam] = useState(state.values?.covered_team ?? ""); // a covered team replaces the membership
  const young = under13(birth);
  const v = state.values ?? {};
  const formRef = useRef<HTMLFormElement>(null);
  const [same, setSame] = useState(v.same === "on"); // the parent is also the emergency contact
  const [restored, setRestored] = useState<Record<string, string> | null>(null);
  const KEY = `register-draft:${program}`;

  // Save every answer in this tab as they go, so a refresh, a back button or an error never wipes the form.
  const save = (fd?: FormData) => {
    try {
      const f = fd ?? (formRef.current ? new FormData(formRef.current) : null);
      if (f) sessionStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...f.entries()].filter(([k, x]) => !k.startsWith("$") && typeof x === "string"))));
    } catch { /* storage can be blocked; the form still works */ }
  };
  useEffect(() => { // restore a saved draft once, when the form first appears
    try {
      const raw = sessionStorage.getItem(KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Record<string, string>;
      setBirth(d.birth ?? ""); setGy(d.grad_year ?? ""); setPlan(d.plan ?? ""); setTeam(d.covered_team ?? ""); setSame(d.same === "on");
      if (d.sport && sports.includes(d.sport)) setSport(d.sport);
      setRestored(d);
    } catch { /* ignore a bad draft */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { // after the restored choices have rendered, fill in the plain fields
    const f = formRef.current;
    if (!restored || !f) return;
    for (const el of Array.from(f.elements)) {
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) || !el.name || el.type === "hidden" || el.name === "birth") continue;
      if (el instanceof HTMLInputElement && el.type === "checkbox") el.checked = restored[el.name] === "on";
      else if (restored[el.name] !== undefined) el.value = restored[el.name];
    }
  }, [restored]);
  // Plans limited to some grades (Lem's class) show once the class year says the athlete fits.
  const grade = gradeFrom(gy);
  const limited = (p: Plan) => (p.min_grade ?? null) !== null || (p.max_grade ?? null) !== null;
  const shown = plans.filter((p) => !limited(p) || (grade !== null && grade >= (p.min_grade ?? 0) && grade <= (p.max_grade ?? 12)));
  const hiddenLimited = plans.filter((p) => limited(p) && !shown.includes(p));
  useEffect(() => { if (plan && !shown.some((p) => p.id === plan)) setPlan(""); }, [gy]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = useRef(true);
  useEffect(() => { // choices held in React state (plan, team, birth date, "same") are saved once they have rendered
    if (first.current) { first.current = false; return; }
    save();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, team, birth, same, sport, restored]);
  useEffect(() => { // the server sent an error back: keep everything they typed
    if (state.error && state.values) save(Object.entries(state.values).reduce((f, [k, x]) => (f.set(k, x), f), new FormData()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Submit without React's automatic form reset, so an error never clears what was typed.
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (same) { // the parent is the emergency contact too: no second phone number to type
      fd.set("emergency_name", String(fd.get("signer") || "").trim() || "Parent or guardian");
      fd.set("emergency_phone", String(fd.get("guardian_phone") || ""));
    }
    save(fd);
    startTransition(() => action(fd));
  }

  return (
    <form ref={formRef} onSubmit={submit} onChange={() => save()} className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">1 · Athlete</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field id="first" text="First name"><input id="first" name="first" defaultValue={v.first} autoComplete="off" className={input} required /></Field>
          <Field id="last" text="Last name"><input id="last" name="last" defaultValue={v.last} autoComplete="off" className={input} required /></Field>
        </div>
        <Field id="birth" text="Birth date">
          <input id="birth" name="birth" type="date" className={input} required value={birth} onChange={(e) => setBirth(e.target.value)} />
        </Field>
        {sports.length > 1 ? (
          <Field id="sport" text="Sport">
            <select id="sport" name="sport" value={sport} onChange={(e) => setSport(e.target.value)} className={input}>
              {sports.map((x) => <option key={x} value={x}>{title(x)}</option>)}
            </select>
          </Field>
        ) : <input type="hidden" name="sport" value={sports[0]} />}
        <div className="grid grid-cols-2 gap-3">
          <Field id="position" text="Position"><input id="position" name="position" defaultValue={v.position} placeholder={PLACEHOLDER[sport] ?? "Position"} className={input} /></Field>
          <Field id="grad_year" text="Class of"><input id="grad_year" name="grad_year" defaultValue={v.grad_year} onChange={(e) => setGy(e.target.value)} inputMode="numeric" placeholder="2030" className={input} /></Field>
        </div>
        <Field id="school" text="School" hint="Only coaches see this. It's never shown publicly."><input id="school" name="school" defaultValue={v.school} className={input} /></Field>
        {shirt ? <ShirtField id="shirt" value={v.shirt} className={input} /> : null}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">2 · Choose your membership</legend>
        <input type="hidden" name="plan" value={team ? "" : plan} />
        <input type="hidden" name="covered_team" value={team} />
        {plans.length === 0 ? <p className="rounded-lg border border-line p-3 text-sm text-soft">This program has no paid membership. You can register now.</p> : null}
        {shown.map((p) => (
          <label key={p.id} className={`flex min-h-16 items-center gap-3 rounded-xl border px-4 ${p.full ? "pointer-events-none opacity-50 " : "cursor-pointer "}${!team && plan === p.id ? "border-2 border-gold bg-gold/5" : "border-line bg-panel"}`}>
            <input type="radio" value={p.id} disabled={p.full} checked={!team && plan === p.id} onChange={() => { setPlan(p.id); setTeam(""); }} className="size-5 accent-[var(--color-gold)]" />
            <span className="flex-1">
              <span className="block font-semibold">{p.name}{p.full ? " · Full" : ""}</span>
              {p.sessions_per_week ? <span className="block text-xs text-muted">{p.sessions_per_week} session{p.sessions_per_week > 1 ? "s" : ""} a week</span> : null}
            </span>
            <span className="tabular font-display text-2xl">${p.price_cents / 100}<span className="font-sans text-xs text-muted">/mo</span></span>
          </label>
        ))}
        {hiddenLimited.length ? <p className="rounded-lg border border-line p-3 text-sm text-soft">{hiddenLimited.map((p) => p.name).join(", ")} {hiddenLimited.length > 1 ? "are" : "is"} for grades {Math.min(...hiddenLimited.map((p) => p.min_grade ?? 0))} to {Math.max(...hiddenLimited.map((p) => p.max_grade ?? 12))}. Enter the athlete&apos;s &quot;Class of&quot; year above to see {hiddenLimited.length > 1 ? "them" : "it"}.</p> : null}
        {coveredTeams.map((t) => (
          <label key={t.id} className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border px-4 ${team === t.id ? "border-2 border-gold bg-gold/5" : "border-line bg-panel"}`}>
            <input type="radio" checked={team === t.id} onChange={() => { setTeam(t.id); setPlan(""); }} className="size-5 accent-[var(--color-gold)]" />
            <span className="flex-1">
              <span className="block font-semibold">I&apos;m on {t.name}</span>
              <span className="block text-xs text-muted">No membership needed. A coach picks who is covered and approves your spot.</span>
            </span>
            <span className="tabular font-display text-2xl">$0</span>
          </label>
        ))}
        {regFeeCents > 0 && plan && !team ? <p className="rounded-lg border border-line p-3 text-sm text-soft">Plus a one-time <span className="font-semibold text-cream">${regFeeCents % 100 ? (regFeeCents / 100).toFixed(2) : regFeeCents / 100} registration fee</span>, added to your first payment. It is not charged again.</p> : null}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">3 · Safety</legend>
        <GuardianContact values={v} required label="Your phone (parent or guardian)">
        <label className="flex gap-3 text-sm text-soft">
          <input type="checkbox" name="same" checked={same} onChange={(e) => setSame(e.target.checked)} className="mt-0.5 size-5 flex-none accent-[var(--color-gold)]" />
          <span>I&apos;m also the emergency contact. Use my name and phone.</span>
        </label>
        {!same ? (
          <div className="grid grid-cols-2 gap-3">
            <Field id="emergency_name" text="Emergency contact name"><input id="emergency_name" name="emergency_name" defaultValue={v.emergency_name} autoComplete="off" className={input} required /></Field>
            <Field id="emergency_phone" text="Emergency contact phone"><input id="emergency_phone" name="emergency_phone" defaultValue={v.emergency_phone} type="tel" autoComplete="off" className={input} required /></Field>
          </div>
        ) : null}
        </GuardianContact>
        <Field id="allergies" text="Allergies (optional)"><input id="allergies" name="allergies" defaultValue={v.allergies} className={input} /></Field>
        <Field id="conditions" text="Medical notes for coaches (optional)" hint="Seen only by you and the program's coaches.">
          <textarea id="conditions" name="conditions" defaultValue={v.conditions} rows={2} className={`${input} py-2`} />
        </Field>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">4 · Agreements</legend>
        <ReadFirst program={program} hasCommitment={!!policy} hasFees={regFeeCents > 0 || lateFeeCents > 0 || plans.length > 0} />
        <label className="flex gap-3 text-sm text-soft">
          <input type="checkbox" name="agree" required defaultChecked={v.agree === "on"} className="mt-0.5 size-5 flex-none accent-[var(--color-gold)]" />
          <span>I have read and agree to the participation terms, liability waiver and family privacy notice{plans.length || regFeeCents || lateFeeCents ? ", and the fees and billing terms" : ""}.</span>
        </label>
        <label className="flex gap-3 text-sm text-soft">
          <input type="checkbox" name="media" defaultChecked={v.media === "on"} className="mt-0.5 size-5 flex-none accent-[var(--color-gold)]" />
          <span>Optional: coaches may photograph and film my athlete for training and program use. Nothing is posted publicly without my approval each time. <Link href="/legal/media" target="_blank" className="underline">Read the photo permission</Link>.</span>
        </label>
        <OptionalConsents program={program} id="sms_phone" values={v} />
        {extraCents > 0 && plan && !team ? <ExtraSessionsNote cents={extraCents} /> : null}
        {lateFeeCents > 0 && plan && !team ? <LateFeeBox cents={lateFeeCents} values={v} /> : null}
        {young ? (
          <label className="flex gap-3 rounded-lg border border-gold p-3 text-sm text-soft">
            <input type="checkbox" name="verify" required defaultChecked={v.verify === "on"} className="mt-0.5 size-5 flex-none accent-[var(--color-gold)]" />
            <span>My athlete is under 13. I confirm I am their parent or legal guardian and consent to the program collecting the information above. My card payment is used to verify this.</span>
          </label>
        ) : null}
        {policy ? <PolicyBlock policy={policy} id="commit" value={v.commit} /> : null}
        <Field id="signer" text="Type your full name to sign"><input id="signer" name="signer" defaultValue={v.signer} autoComplete="name" className={input} required /></Field>
      </fieldset>

      {state.error ? <div role="alert" className="rounded-lg border border-bad p-3 text-sm text-cream">{state.error}</div> : null}
      <button disabled={pending || (plans.length > 0 && !plan)} className="min-h-14 w-full rounded-md bg-gold font-cond text-[19px] font-extrabold uppercase tracking-[2px] text-on-gold disabled:opacity-60">
        {pending ? "Saving…" : plans.length && !plan ? "Pick a membership first" : stripe && plan ? "Continue to payment" : "Register"}
      </button>
    </form>
  );
}

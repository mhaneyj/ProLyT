"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { saveApplication, skipApplication } from "./actions";
import { AgeCheckUpload } from "@/components/age-check-upload";
import { EXPERIENCE, LEVEL, POSITIONS, GOALS, IMPROVE, OTHER_SPORTS, SIZES, HEARD, EXP_LABEL, LEVEL_LABEL, type AppData } from "@/lib/domain/application";

const BASE = ["Welcome", "Your game", "Position", "Goals", "Level up", "About you"] as const;
const text = "min-h-12 w-full rounded-md border border-[#333] bg-[#111] px-3 text-cream";

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`min-h-12 rounded-full border-2 px-4 text-[15px] font-semibold motion-safe:transition motion-safe:active:scale-95 ${on ? "border-gold bg-gold text-on-gold" : "border-line bg-panel text-cream hover:border-gold"}`}>
      {children}
    </button>
  );
}

function Big({ on, onClick, emoji, title, sub }: { on: boolean; onClick: () => void; emoji: string; title: string; sub: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`flex min-h-24 flex-col items-start justify-center gap-0.5 rounded-2xl border-2 p-3 text-left motion-safe:transition motion-safe:active:scale-95 ${on ? "border-gold bg-gold/10" : "border-line bg-panel hover:border-gold"}`}>
      <span className="text-3xl" aria-hidden="true">{emoji}</span>
      <span className="font-semibold">{title}</span>
      <span className="text-xs text-muted">{sub}</span>
    </button>
  );
}

export type AgeState = "needed" | "pending" | "verified" | null;

export function Wizard({ athlete, first, initial, next, program, age }: { athlete: string; first: string; initial: AppData; next: string | null; program: string; age: AgeState }) {
  const STEPS = age ? [...BASE, "Age check", "Done"] : [...BASE, "Done"];
  const AGE_STEP = age ? STEPS.length - 2 : -1;
  const [sent, setSent] = useState(age === "pending");
  const [step, setStep] = useState(0);
  const [d, setD] = useState<AppData>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus(); window.scrollTo({ top: 0 }); }, [step]);

  const set = <K extends keyof AppData>(k: K, v: AppData[K]) => setD((x) => ({ ...x, [k]: v }));
  const toggle = (k: "positions" | "goals" | "improve" | "other_sports", v: string, max: number) => {
    const cur = d[k] ?? [];
    set(k, cur.includes(v) ? cur.filter((x) => x !== v) : cur.length >= max ? cur : [...cur, v]);
  };
  const has = (k: "positions" | "goals" | "improve" | "other_sports", v: string) => (d[k] ?? []).includes(v);
  const left = (k: "positions" | "goals" | "improve", max: number) => max - (d[k]?.length ?? 0);

  // Every step saves in the background, so closing the page never loses answers.
  const go = (to: number) => {
    setError(null);
    if (step > 0 && to > step) start(async () => { const r = await saveApplication(athlete, d, false, next); if (r.error) setError(r.error); });
    setStep(to);
  };
  const finish = () => start(async () => {
    setError(null);
    const r = await saveApplication(athlete, d, true, next); // redirects on success
    if (r?.error) setError(r.error);
  });

  const pct = Math.round((step / (STEPS.length - 1)) * 100);
  const h = "font-display text-[34px] uppercase leading-[0.95] outline-none";
  const sub = "mt-2 text-[15px] text-soft";

  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="mb-1 flex justify-between text-xs font-semibold uppercase tracking-[2px] text-muted"><span>{STEPS[step]}</span><span>{step === 0 ? "2 minutes" : step === STEPS.length - 1 ? "All set" : `Step ${step} of ${STEPS.length - 2}`}</span></div>
        <div role="progressbar" aria-label="Application progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-2 overflow-hidden rounded-full bg-panel">
          <div className="h-full rounded-full bg-gold motion-safe:transition-all" style={{ width: `${Math.max(pct, 6)}%` }} />
        </div>
      </div>

      <div aria-live="polite" className="flex min-h-[340px] flex-col gap-4">
        {step === 0 ? (<>
          <div className="text-6xl" aria-hidden="true">🏈</div>
          <h1 ref={head} tabIndex={-1} className={h}>Let&apos;s build {first}&apos;s player card</h1>
          <p className={sub}>Tap your answers. No wrong ones, no essays. Coaches use this to plan {first}&apos;s training from day one, and it becomes part of the profile that grows with every session.</p>
          <p className="rounded-lg border border-line p-3 text-sm text-soft">Parents: sit down together. It&apos;s more fun, and the best answers come from the player.</p>
        </>) : null}

        {step === 1 ? (<>
          <h1 ref={head} tabIndex={-1} className={h}>How long have you played?</h1>
          <div className="grid grid-cols-2 gap-3">
            {EXPERIENCE.map((x) => <Big key={x.v} on={d.experience === x.v} onClick={() => set("experience", x.v)} emoji={x.e} title={x.t} sub={x.s} />)}
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold text-soft">What level are you at right now?</div>
            <div className="flex flex-wrap gap-2">{LEVEL.map((x) => <Chip key={x.v} on={d.level === x.v} onClick={() => set("level", x.v)}>{x.t}</Chip>)}</div>
          </div>
          <label className="text-sm font-semibold text-soft">Team or school (optional)
            <input className={`${text} mt-1 font-normal`} value={d.team ?? ""} maxLength={80} onChange={(e) => set("team", e.target.value)} placeholder="Del Oro, Loomis Raiders…" />
          </label>
        </>) : null}

        {step === 2 ? (<>
          <h1 ref={head} tabIndex={-1} className={h}>Where do you line up?</h1>
          <p className={sub}>Pick up to 3. It&apos;s fine to be unsure, coaches will help you find it.</p>
          <div className="flex flex-wrap gap-2">{POSITIONS.map((p) => <Chip key={p} on={has("positions", p)} onClick={() => toggle("positions", p, 3)}>{p}</Chip>)}</div>
          <p className="text-xs text-muted">{left("positions", 3)} pick{left("positions", 3) === 1 ? "" : "s"} left</p>
        </>) : null}

        {step === 3 ? (<>
          <h1 ref={head} tabIndex={-1} className={h}>What are you after?</h1>
          <p className={sub}>Pick up to 3 goals.</p>
          <div className="flex flex-wrap gap-2">{GOALS.map((g) => <Chip key={g.t} on={has("goals", g.t)} onClick={() => toggle("goals", g.t, 3)}>{g.e} {g.t}</Chip>)}</div>
          <p className="text-xs text-muted">{left("goals", 3)} pick{left("goals", 3) === 1 ? "" : "s"} left</p>
        </>) : null}

        {step === 4 ? (<>
          <h1 ref={head} tabIndex={-1} className={h}>What do you want to level up?</h1>
          <p className={sub}>Pick up to 3. Your coaches build your plan around these.</p>
          <div className="flex flex-wrap gap-2">{IMPROVE.map((g) => <Chip key={g.t} on={has("improve", g.t)} onClick={() => toggle("improve", g.t, 3)}>{g.e} {g.t}</Chip>)}</div>
          <p className="text-xs text-muted">{left("improve", 3)} pick{left("improve", 3) === 1 ? "" : "s"} left</p>
        </>) : null}

        {step === 5 ? (<>
          <h1 ref={head} tabIndex={-1} className={h}>Tell us about you</h1>
          <label className="text-sm font-semibold text-soft">What are you best at?
            <input className={`${text} mt-1 font-normal`} value={d.strengths ?? ""} maxLength={200} onChange={(e) => set("strengths", e.target.value)} placeholder="Catching in traffic, getting off the ball fast…" />
          </label>
          <label className="text-sm font-semibold text-soft">Why do you play?
            <input className={`${text} mt-1 font-normal`} value={d.why ?? ""} maxLength={200} onChange={(e) => set("why", e.target.value)} placeholder="Friday nights, my team, I love to compete…" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-semibold text-soft">Favorite player
              <input className={`${text} mt-1 font-normal`} value={d.fav_player ?? ""} maxLength={60} onChange={(e) => set("fav_player", e.target.value)} />
            </label>
            <label className="text-sm font-semibold text-soft">Walk-up song 🎧
              <input className={`${text} mt-1 font-normal`} value={d.hype_song ?? ""} maxLength={80} onChange={(e) => set("hype_song", e.target.value)} />
            </label>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold text-soft">Other sports you play</div>
            <div className="flex flex-wrap gap-2">{OTHER_SPORTS.map((s) => <Chip key={s} on={has("other_sports", s)} onClick={() => toggle("other_sports", s, 4)}>{s}</Chip>)}</div>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold text-soft">Shirt size (for your gear)</div>
            <div className="flex flex-wrap gap-2">{SIZES.map((s) => <Chip key={s.v} on={d.shirt_size === s.v} onClick={() => set("shirt_size", s.v)}>{s.t}</Chip>)}</div>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold text-soft">How did you hear about {program}?</div>
            <div className="flex flex-wrap gap-2">{HEARD.map((s) => <Chip key={s} on={d.how_heard === s} onClick={() => set("how_heard", s)}>{s}</Chip>)}</div>
          </div>
        </>) : null}

        {step === AGE_STEP ? (<>
          <div className="text-6xl" aria-hidden="true">🪪</div>
          <h1 ref={head} tabIndex={-1} className={h}>One quick age check</h1>
          {age === "verified" ? <p className="rounded-lg border border-good p-3 text-sm text-cream">{first}&apos;s age is already verified. Nothing to do here.</p> : sent ? (
            <p role="status" className="rounded-lg border border-good p-3 text-sm text-cream">Got it. A {program} coach will check it, then the document is deleted. You&apos;ll get an email with the result.</p>
          ) : (<>
            <p className={sub}>{program} groups athletes by age, so we check one document for every athlete. Take a photo of {first}&apos;s birth certificate, passport, ID or a school record that shows the birth date.</p>
            <div className="rounded-xl border border-line bg-panel p-3"><AgeCheckUpload athlete={athlete} first={first} onDone={() => setSent(true)} /></div>
            <p className="text-xs text-muted">Required to finish registration. Takes a few seconds, and the document is deleted once a coach checks it.</p>
          </>)}
        </>) : null}

        {step === STEPS.length - 1 ? (<>
          <div className="text-6xl motion-safe:animate-bounce" aria-hidden="true">🙌</div>
          <h1 ref={head} tabIndex={-1} className={h}>{first}&apos;s card is ready</h1>
          <p className={sub}>Here&apos;s what coaches will see. You can change any of it later from {first}&apos;s profile.</p>
          <div className="rounded-2xl border-2 border-gold bg-gold/5 p-4">
            <div className="font-display text-3xl uppercase leading-none">{first}</div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              {[
                ["Experience", EXP_LABEL(d.experience)], ["Level", LEVEL_LABEL(d.level)],
                ["Position", d.positions?.join(" · ")], ["Goals", d.goals?.join(" · ")],
                ["Leveling up", d.improve?.join(" · ")], ["Best at", d.strengths], ["Walk-up song", d.hype_song],
              ].filter(([, v]) => v).map(([k, v]) => <div key={k as string} className="col-span-2"><dt className="text-xs uppercase tracking-wide text-muted">{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </div>
        </>) : null}
      </div>

      {error ? <div role="alert" className="rounded-lg border border-bad p-3 text-sm text-cream">{error}</div> : null}

      <div className="flex flex-col gap-2">
        {step < STEPS.length - 1 ? (
          <button type="button" onClick={() => go(step + 1)} disabled={pending || (step === AGE_STEP && age === "needed" && !sent)}
            className="min-h-14 w-full rounded-md bg-gold font-cond text-[19px] font-extrabold uppercase tracking-[2px] text-on-gold disabled:opacity-60">
            {step === AGE_STEP && age === "needed" && !sent ? "Upload the document to continue" : step === 0 ? "Let's go" : "Next"}
          </button>
        ) : (
          <button type="button" onClick={finish} disabled={pending}
            className="min-h-14 w-full rounded-md bg-gold font-cond text-[19px] font-extrabold uppercase tracking-[2px] text-on-gold disabled:opacity-60">
            {pending ? "Saving…" : "Save the card"}
          </button>
        )}
        <div className="flex justify-between">
          {step > 0 ? <button type="button" onClick={() => go(step - 1)} disabled={pending} className="min-h-11 px-2 text-sm font-semibold text-muted">← Back</button> : <span />}
          {step < STEPS.length - 1 && !(age === "needed" && !sent) ? (
            <button type="button" disabled={pending} onClick={() => start(async () => { await skipApplication(athlete, next); })} className="min-h-11 px-2 text-sm font-semibold text-muted">Skip for now</button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

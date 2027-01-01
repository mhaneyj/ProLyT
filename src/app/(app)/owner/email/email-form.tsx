"use client";
import { useActionState, useMemo, useState } from "react";
import { announcementHtml } from "@/lib/announcement";
import { sendToFamilies, type SendState } from "./actions";

type Family = { athlete_id: string; first_name: string; last_name: string; grad_year: number | null; plan: string | null; emails: string[] };
const NO_PLAN = "No plan";
const field = "mt-1 w-full rounded-md border border-[#333] bg-[#111] px-3 text-[16px] text-cream";

export function EmailForm({ families, program, replyTo }: { families: Family[]; program: string; replyTo: string | null }) {
  const [state, action, pending] = useActionState<SendState, FormData>(sendToFamilies, {});
  const [token] = useState(() => crypto.randomUUID());
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [off, setOff] = useState<Set<string>>(new Set());
  // Pick by plan: with any plan chosen, only families on those plans are included (then untick individuals as usual).
  const plans = useMemo(() => [...new Set(families.map((f) => f.plan ?? NO_PLAN))].sort(), [families]);
  const [only, setOnly] = useState<Set<string>>(new Set());
  const inPlan = (f: Family) => !only.size || only.has(f.plan ?? NO_PLAN);
  const picked = families.filter((f) => f.emails.length && inPlan(f) && !off.has(f.athlete_id));
  const addresses = useMemo(() => new Set(picked.flatMap((f) => f.emails)).size, [picked]);
  const noEmail = families.filter((f) => !f.emails.length).length;
  const preview = useMemo(() => announcementHtml(body || "Your message shows here.", program), [body, program]);
  const sent = Boolean(state.ok);

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <label className="text-sm font-semibold">Subject
        <input name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={140} required disabled={sent} className={`${field} min-h-12`} />
      </label>
      <label className="text-sm font-semibold">Message
        <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={8000} rows={12} required disabled={sent} className={`${field} py-2 leading-relaxed`} />
        <span className="mt-1 block text-xs font-normal text-muted">Plain text. A blank line starts a new paragraph; start a line with &ldquo;- &rdquo; for a bullet.</span>
      </label>

      <details className="rounded-[12px] border border-line">
        <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-semibold">Preview the email</summary>
        <div className="border-t border-line bg-white p-2">
          <div className="px-3 pb-2 pt-1 text-xs text-[#555]">From {program} · {replyTo ? `replies to ${replyTo}` : ""}<br /><b className="text-[#111]">{subject || "(no subject)"}</b></div>
          <iframe title="Email preview" srcDoc={preview} sandbox="" className="h-[420px] w-full rounded bg-white" />
        </div>
      </details>

      {plans.length > 1 ? (
        <div className="flex flex-col gap-2">
          <div className="text-sm font-semibold">Send to plans <span className="font-normal text-muted">(none picked = everyone)</span></div>
          <div className="flex flex-wrap gap-1.5">
            {plans.map((p) => {
              const on = only.has(p);
              const n = families.filter((f) => (f.plan ?? NO_PLAN) === p).length;
              return (
                <button type="button" key={p} aria-pressed={on} disabled={sent}
                  onClick={() => setOnly((s) => { const x = new Set(s); if (on) x.delete(p); else x.add(p); return x; })}
                  className={`min-h-11 rounded-full border px-3.5 text-sm ${on ? "border-gold bg-gold/15 text-cream" : "border-line text-soft hover:border-gold/60"}`}>
                  {on ? "✓ " : ""}{p} · {n}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <details className="rounded-[12px] border border-line">
        <summary className="flex min-h-12 cursor-pointer items-center justify-between px-4 text-sm font-semibold">
          <span>Families: {picked.length} of {families.length} · {addresses} {addresses === 1 ? "address" : "addresses"}</span><span className="text-xs text-gold">Edit</span>
        </summary>
        <div className="flex flex-col border-t border-line">
          {families.map((f) => (
            !inPlan(f) ? null : <label key={f.athlete_id} className="flex min-h-12 items-center gap-3 border-b border-line px-4 py-1.5 text-sm last:border-b-0">
              <input type="checkbox" name="athlete" value={f.athlete_id} checked={f.emails.length > 0 && inPlan(f) && !off.has(f.athlete_id)} disabled={sent || !f.emails.length}
                onChange={(e) => setOff((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.athlete_id); else n.add(f.athlete_id); return n; })}
                className="h-5 w-5 flex-none accent-[var(--color-gold)]" />
              <span className="min-w-0 flex-1">{f.first_name} {f.last_name}<span className="text-muted"> · {f.plan ?? NO_PLAN}{f.grad_year ? ` · ${f.grad_year}` : ""}</span>
                <span className="block truncate text-xs text-muted">{f.emails.length ? f.emails.join(", ") : "No email on file"}</span></span>
            </label>
          ))}
        </div>
      </details>
      {noEmail ? <p className="-mt-2 text-xs text-muted">{noEmail} {noEmail === 1 ? "athlete has" : "athletes have"} no parent email on file and won&apos;t get it.</p> : null}

      {state.error ? <p role="alert" className="rounded-md border border-bad p-3 text-sm">{state.error}</p> : null}
      {state.ok ? <p role="status" className="rounded-md border border-good p-3 text-sm">{state.ok}</p> : (
        <>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="confirm" required className="mt-0.5 h-5 w-5 flex-none accent-[var(--color-gold)]" />
            <span>I&apos;ve read the preview. Send this to {picked.length} {picked.length === 1 ? "family" : "families"} ({addresses} {addresses === 1 ? "address" : "addresses"}) now.</span>
          </label>
          <button disabled={pending || !picked.length || !addresses} className="min-h-14 rounded-md bg-gold font-cond text-[18px] font-extrabold uppercase tracking-[2px] text-on-gold disabled:opacity-50">
            {pending ? "Sending…" : `Send to ${picked.length} ${picked.length === 1 ? "family" : "families"}`}
          </button>
        </>
      )}
    </form>
  );
}

"use client";
import { useActionState } from "react";
import { Notice } from "@/components/ui";
import { addPlayer, importPlayers, type AddState } from "./actions";

const input = "min-h-11 w-full rounded-md border border-[#333] bg-[#111] px-2.5 text-[15px] text-cream";
const btn = "min-h-11 rounded-md bg-gold px-4 text-sm font-bold text-on-gold disabled:opacity-60";
const init: AddState = {};

function Result({ s }: { s: AddState }) {
  return (
    <>
      {s.error ? <Notice tone="bad">{s.error}</Notice> : null}
      {s.ok ? <Notice tone="good">{s.ok}</Notice> : null}
      {s.lines?.length ? (
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto text-[13px]">
          {s.lines.map((l, i) => <li key={i} className={l.bad ? "text-bad" : "text-soft"}><span className="font-semibold">{l.name}</span>: {l.note}</li>)}
        </ul>
      ) : null}
    </>
  );
}

const InviteToggle = () => (
  <label className="flex items-start gap-2 text-[13px] text-soft">
    <input type="checkbox" name="invite" value="1" defaultChecked className="mt-0.5 size-5 flex-none accent-[var(--color-gold)]" />
    <span>Email invites to players who have an email. 18 and over claim their own profile; 13 to 17 go to a parent to approve.</span>
  </label>
);

export function AddPlayer({ team, name }: { team: string; name: string }) {
  const [s, act, pending] = useActionState(addPlayer, init);
  return (
    <details className="rounded-xl border border-dashed border-line">
      <summary className="flex min-h-12 cursor-pointer list-none items-center px-3 text-sm font-semibold text-gold">+ Add a new player to {name}</summary>
      <form action={act} className="flex flex-col gap-2 px-3 pb-3">
        <input type="hidden" name="team" value={team} />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-soft">First name<input name="first" required autoComplete="off" className={`${input} mt-1`} /></label>
          <label className="text-xs text-soft">Last name<input name="last" required autoComplete="off" className={`${input} mt-1`} /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-soft">Birth date<input name="birth" type="date" required className={`${input} mt-1`} /></label>
          <label className="text-xs text-soft">Graduation year<input name="grad" inputMode="numeric" placeholder="2027" className={`${input} mt-1`} /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-soft">Position<input name="position" placeholder="OL" className={`${input} mt-1`} /></label>
          <label className="text-xs text-soft">Jersey #<input name="jersey" maxLength={4} placeholder="72" className={`${input} mt-1`} /></label>
        </div>
        <label className="text-xs text-soft">Email (the player&apos;s, or a parent&apos;s if under 18, optional)<input name="email" type="email" autoComplete="off" className={`${input} mt-1`} /></label>
        <InviteToggle />
        <Result s={s} />
        <button disabled={pending} className={btn}>{pending ? "Adding…" : "Add player"}</button>
        <p className="text-[12px] text-muted">Players under 13 can only join through a parent&apos;s sign-up. Adding a player never makes them visible to colleges. Only the player, or a parent under 18, can turn that on.</p>
      </form>
    </details>
  );
}

export function ImportPlayers({ team, name }: { team: string; name: string }) {
  const [s, act, pending] = useActionState(importPlayers, init);
  return (
    <details className="rounded-xl border border-dashed border-line">
      <summary className="flex min-h-12 cursor-pointer list-none items-center px-3 text-sm font-semibold text-gold">+ Import a list into {name}</summary>
      <form action={act} className="flex flex-col gap-2 px-3 pb-3">
        <input type="hidden" name="team" value={team} />
        <p className="text-[13px] text-soft">Paste from a spreadsheet or upload a CSV, up to 150 players. Columns: first, last, birth date, grad year, position, jersey, email. A header row is fine in any order; a single Name column works too.</p>
        <label htmlFor={`list-${team}`} className="sr-only">Roster list</label>
        <textarea id={`list-${team}`} name="list" rows={6} placeholder={"first,last,birth,grad,position,jersey,email\nMarcus,Lee,2009-03-14,2027,OL,72,marcus@example.com"} className={`${input} py-2 font-mono text-[13px]`} />
        <label className="text-xs text-soft">…or a CSV file<input name="file" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className={`${input} mt-1 py-2`} /></label>
        <InviteToggle />
        <Result s={s} />
        <button disabled={pending} className={btn}>{pending ? "Importing…" : "Import players"}</button>
      </form>
    </details>
  );
}

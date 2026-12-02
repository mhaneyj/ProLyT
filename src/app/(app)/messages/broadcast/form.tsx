"use client";
import { useActionState, useMemo, useRef, useState } from "react";
import { sendBroadcast, deleteTemplate, type BroadcastState } from "../actions";

export type Row = { id: string; name: string; plans: string; state: string };
export type Tpl = { id: string; title: string; body: string };

export function BroadcastForm({ rows, templates }: { rows: Row[]; templates: Tpl[] }) {
  const [state, action, pending] = useActionState<BroadcastState, FormData>(sendBroadcast, {});
  const [on, setOn] = useState<Set<string>>(() => new Set(rows.map((r) => r.id)));
  const [body, setBody] = useState("");
  const [q, setQ] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const shown = useMemo(() => rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())), [rows, q]);
  const first = rows.find((r) => on.has(r.id))?.name.split(" ")[0] ?? "Sam";
  const preview = body.replaceAll("{first_name}", first).replaceAll("{full_name}", rows.find((r) => on.has(r.id))?.name ?? "Sam Smith");
  const toggle = (id: string) => setOn((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-3">
        {[...on].map((id) => <input key={id} type="hidden" name="athlete" value={id} />)}
        {templates.length ? (
          <div className="flex flex-wrap gap-2">
            {templates.map((t) => (
              <button key={t.id} type="button" onClick={() => { setBody(t.body); area.current?.focus(); }} className="min-h-9 rounded-full border border-line bg-panel px-3 text-[12px] font-semibold hover:border-gold">{t.title}</button>
            ))}
          </div>
        ) : null}
        <label htmlFor="bc-body" className="text-sm font-semibold">Message</label>
        <textarea ref={area} id="bc-body" name="body" rows={5} maxLength={1500} required value={body} onChange={(e) => setBody(e.target.value)}
          placeholder="Hi, this is Game-Fit Loomis. {first_name}'s registration still needs a payment…"
          className="min-h-32 rounded-lg border border-line bg-panel px-3 py-3 text-[16px] focus:border-gold focus:outline-none" />
        <p className="text-[12px] text-muted">Use <code>{"{first_name}"}</code> or <code>{"{full_name}"}</code> to personalise. Each family gets it in their own conversation, parents included for anyone under 18.</p>
        {body ? <div className="rounded-xl border border-line bg-panel p-3 text-sm"><span className="mb-1 block text-[11px] uppercase tracking-[2px] text-muted">Preview</span><span className="whitespace-pre-wrap">{preview}</span></div> : null}
        <label className="flex flex-col gap-1 text-sm"><span className="font-semibold">Save as a template <span className="font-normal text-muted">(optional name)</span></span>
          <input name="save_as" maxLength={60} className="min-h-11 rounded-lg border border-line bg-panel px-3 text-[16px]" placeholder="e.g. Registration reminder" />
        </label>
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold">{on.size} of {rows.length} families selected</span>
          <span className="flex gap-3">
            <button type="button" onClick={() => setOn(new Set(rows.map((r) => r.id)))} className="min-h-11 text-gold">All</button>
            <button type="button" onClick={() => setOn(new Set())} className="min-h-11 text-gold">None</button>
          </span>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names" aria-label="Search names" className="min-h-11 rounded-lg border border-line bg-panel px-3 text-[16px]" />
        <ul className="flex max-h-96 flex-col gap-1.5 overflow-y-auto">
          {shown.map((r) => (
            <li key={r.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2 text-sm">
                <input type="checkbox" checked={on.has(r.id)} onChange={() => toggle(r.id)} className="size-5 accent-[var(--color-gold)]" />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{r.name}</span><span className="block truncate text-[12px] text-muted">{r.plans || "No plan"} · {r.state}</span></span>
              </label>
            </li>
          ))}
        </ul>
        {state.error ? <p role="alert" className="text-sm text-bad">{state.error}</p> : null}
        <button disabled={pending || !on.size} className="sticky bottom-[76px] min-h-12 rounded-md bg-gold px-4 font-bold text-on-gold disabled:opacity-50">
          {pending ? "Sending…" : `Send to ${on.size} ${on.size === 1 ? "family" : "families"}`}
        </button>
      </form>
      {templates.length ? (
        <details className="rounded-xl border border-line p-3">
          <summary className="min-h-9 cursor-pointer text-sm font-semibold">Manage templates</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {templates.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{t.title}</span>
                <form action={deleteTemplate}><input type="hidden" name="id" value={t.id} /><button className="min-h-11 px-2 text-[13px] font-semibold text-soft hover:text-cream">Delete</button></form>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

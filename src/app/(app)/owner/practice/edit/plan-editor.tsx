"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BLOCK_GROUPS, DRILL_LIBRARY, blockTimes, nightMinutes, type Block } from "@/lib/domain/practice";
import { savePracticePlan } from "../actions";

const field = "min-h-11 w-full rounded-md border border-[#333] bg-[#111] px-3 text-[16px] text-cream";
const small = "min-h-11 rounded-md border border-line px-3 text-sm font-semibold hover:border-gold disabled:opacity-40";

type Props = {
  planId: string | null; sessionId: string | null; startsAt: string | null; sessionMinutes: number | null;
  isTemplate: boolean; published: boolean; initialName: string; initialFocus: string; initialBlocks: Block[];
};

export function PlanEditor(p: Props) {
  const router = useRouter();
  const [name, setName] = useState(p.initialName);
  const [focus, setFocus] = useState(p.initialFocus);
  const [blocks, setBlocks] = useState<Block[]>(p.initialBlocks.map((b) => ({ ...b, focus: b.focus ?? "", with_prev: Boolean(b.with_prev) })));
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const [planId, setPlanId] = useState(p.planId);
  const [live, setLive] = useState(p.published);

  const total = nightMinutes(blocks.map((b) => ({ minutes: Number(b.minutes) || 0, with_prev: b.with_prev })));
  const times = useMemo(() => (p.startsAt ? blockTimes(p.startsAt, blocks.map((b) => ({ minutes: Number(b.minutes) || 0, with_prev: b.with_prev }))) : null), [p.startsAt, blocks]);
  const set = (i: number, patch: Partial<Block>) => setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const move = (i: number, d: -1 | 1) => setBlocks((bs) => { const n = [...bs]; const j = i + d; if (j < 0 || j >= n.length) return bs; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const remove = (i: number) => setBlocks((bs) => bs.filter((_, j) => j !== i));
  const add = () => setBlocks((bs) => [...bs, { minutes: 15, title: "", grp: "all", drills: [], focus: "" }]);

  const save = (mode: "draft" | "publish" | "template") => start(async () => {
    setMsg({});
    const r = await savePracticePlan({
      plan: mode === "template" ? null : planId, session: p.sessionId, name, focus: focus.trim() || null, mode,
      blocks: blocks.map((b, i) => ({ minutes: Number(b.minutes), title: b.title, grp: b.grp, drills: b.drills, focus: (b.focus ?? "").trim() || null, with_prev: i > 0 && Boolean(b.with_prev) })),
    });
    setMsg(r);
    if (r.id && mode !== "template") { setPlanId(r.id); setLive(mode === "publish"); }
    if (r.ok) router.refresh();
  });

  return (
    <div className="flex flex-col gap-4 pb-28">
      <label className="text-sm font-semibold">Plan name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={`${field} mt-1`} />
      </label>
      <label className="text-sm font-semibold">Focus for the night <span className="font-normal text-muted">(optional, shown to every coach)</span>
        <input value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={200} placeholder="Win the get-off" className={`${field} mt-1`} />
      </label>

      {blocks.map((b, i) => {
        const lib = DRILL_LIBRARY[b.grp] ?? DRILL_LIBRARY.all;
        return (
          <section key={i} className="flex flex-col gap-2.5 rounded-[14px] border border-line bg-panel p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-cond text-[13px] font-extrabold uppercase tracking-[2px] text-gold">Block {i + 1}{times ? ` · ${times[i].from}–${times[i].to}` : ""}</span>
              <div className="flex gap-1">
                <button type="button" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0} className={`${small} w-11 px-0`}>↑</button>
                <button type="button" aria-label="Move down" onClick={() => move(i, 1)} disabled={i === blocks.length - 1} className={`${small} w-11 px-0`}>↓</button>
                <button type="button" aria-label="Remove block" onClick={() => remove(i)} disabled={blocks.length === 1} className={`${small} w-11 px-0 hover:border-bad`}>✕</button>
              </div>
            </div>
            <div className="grid grid-cols-[1fr_88px] gap-2">
              <input aria-label="Block name" value={b.title} onChange={(e) => set(i, { title: e.target.value })} maxLength={60} placeholder="Block name" className={field} />
              <label className="relative"><span className="sr-only">Minutes</span>
                <input inputMode="numeric" value={b.minutes} onChange={(e) => set(i, { minutes: Number(e.target.value.replace(/\D/g, "").slice(0, 3)) || 0 })} className={`${field} pr-10 text-right`} />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">min</span>
              </label>
            </div>
            {i > 0 ? (
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" checked={Boolean(b.with_prev)} onChange={(e) => set(i, { with_prev: e.target.checked })} className="h-5 w-5 accent-[var(--color-gold)]" />
                <span>Same time as the block above <span className="text-muted">(stations)</span></span>
              </label>
            ) : null}
            <label className="text-xs text-soft">Who it&apos;s for
              <select value={b.grp} onChange={(e) => set(i, { grp: e.target.value })} className={`${field} mt-1`}>
                {Object.entries(BLOCK_GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <div className="text-xs text-soft">Drills <span className="text-muted">(tap to add or remove)</span></div>
            <div className="flex flex-wrap gap-1.5">
              {[...new Set([...b.drills, ...lib])].map((d) => {
                const on = b.drills.includes(d);
                return (
                  <button type="button" key={d} aria-pressed={on} onClick={() => set(i, { drills: on ? b.drills.filter((x) => x !== d) : [...b.drills, d].slice(0, 12) })}
                    className={`min-h-10 rounded-full border px-3 text-[13px] ${on ? "border-gold bg-gold/15 text-cream" : "border-line text-soft hover:border-gold/60"}`}>{on ? "✓ " : ""}{d}</button>
                );
              })}
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const el = e.currentTarget.elements.namedItem("drill") as HTMLInputElement; const v = el.value.trim(); if (v.length >= 2 && !b.drills.includes(v)) set(i, { drills: [...b.drills, v].slice(0, 12) }); el.value = ""; }}>
              <input name="drill" maxLength={80} placeholder="Your own drill" aria-label="Add your own drill" className={field} />
              <button className={small}>Add</button>
            </form>
            <input aria-label="Block focus" value={b.focus ?? ""} onChange={(e) => set(i, { focus: e.target.value })} maxLength={200} placeholder="Coaching point for this block (optional)" className={field} />
          </section>
        );
      })}
      <button type="button" onClick={add} disabled={blocks.length >= 30} className={`${small} min-h-12 border-dashed`}>+ Add a block</button>

      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-line bg-[#0b0b0b]/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-xl flex-col gap-2">
          <div className="flex items-center justify-between text-sm">
            <span>Total <b>{total} min</b>{p.sessionMinutes ? <span className={total > p.sessionMinutes ? " text-bad" : " text-soft"}> of {p.sessionMinutes}{total > p.sessionMinutes ? ", too long" : ""}</span> : null}</span>
            {p.sessionId ? <span className="text-xs text-soft">{live ? "Coaches can see this" : "Draft · coaches can't see it"}</span> : null}
          </div>
          {msg.error ? <p role="alert" className="text-sm text-bad">{msg.error}</p> : msg.ok ? <p role="status" className="text-sm text-good">{msg.ok}</p> : null}
          <div className="flex gap-2">
            {p.isTemplate ? (
              <button disabled={pending} onClick={() => save("draft")} className="min-h-12 flex-1 rounded-md bg-gold font-cond text-[16px] font-extrabold uppercase tracking-[1.5px] text-on-gold disabled:opacity-50">{pending ? "Saving…" : "Save template"}</button>
            ) : (
              <>
                <button disabled={pending} onClick={() => save("draft")} className={`${small} min-h-12 flex-1`}>{live ? "Unpublish, save draft" : "Save draft"}</button>
                <button disabled={pending} onClick={() => save("publish")} className="min-h-12 flex-[1.4] rounded-md bg-gold font-cond text-[16px] font-extrabold uppercase tracking-[1.5px] text-on-gold disabled:opacity-50">{pending ? "Saving…" : live ? "Publish changes" : "Publish to coaches"}</button>
              </>
            )}
          </div>
          {!p.isTemplate ? <button disabled={pending} onClick={() => save("template")} className="text-xs font-semibold text-gold">Also save this as a template</button> : null}
        </div>
      </div>
    </div>
  );
}

"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { parseDebrief, type DebriefItem } from "@/lib/domain/debrief";
import { SKILL_GROUPS, groupsForPosition, skillLabel } from "@/lib/domain/skills";
import { saveDebrief } from "./actions";

type Athlete = { id: string; first: string; last: string; position: string | null };
type Rec = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
type Edit = { ratings: Record<string, number | null>; note?: string; dropped?: boolean };

const field = "min-h-11 rounded-md border border-[#333] bg-[#111] px-2 text-[15px] text-cream";

/** After practice: talk for a minute, check what was heard, save. Only what the coach confirms is saved. */
export function DebriefEntry({ session, athletes }: { session: string; athletes: Athlete[] }) {
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(false);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const rec = useRef<Rec | null>(null);

  useEffect(() => {
    const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    setSupported(!!(W.SpeechRecognition ?? W.webkitSpeechRecognition));
  }, []);

  const heard = useMemo(() => parseDebrief(text, athletes), [text, athletes]);
  const items = useMemo(() => heard.items.map((p) => {
    const e = edits[p.athleteId];
    const ratings = new Map(p.ratings.map((r) => [r.skill, r.rating as number | null]));
    for (const [k, v] of Object.entries(e?.ratings ?? {})) ratings.set(k, v);
    return { ...p, note: e?.note ?? p.note, dropped: e?.dropped ?? false,
      ratings: [...ratings].filter((x): x is [string, number] => x[1] !== null).map(([skill, rating]) => ({ skill, rating, heard: "" })) } as DebriefItem & { dropped: boolean };
  }), [heard, edits]);
  const keep = items.filter((i) => !i.dropped && (i.ratings.length || i.note || i.focus));

  const edit = (id: string, f: (e: Edit) => Edit) => { setMsg({}); setEdits((x) => ({ ...x, [id]: f(x[id] ?? { ratings: {} }) })); };

  function listen() {
    const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const C = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!C) return;
    if (listening) { rec.current?.stop(); return; }
    const r = new C();
    r.lang = "en-US"; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      let fin = "", mid = "";
      for (let i = e.resultIndex; i < e.results.length; i++) { const res = e.results[i]; if (res.isFinal) fin += res[0].transcript + " "; else mid += res[0].transcript; }
      if (fin) setText((t) => (t ? `${t.trim()} ` : "") + fin.trim());
      setInterim(mid);
    };
    r.onend = () => { setListening(false); setInterim(""); };
    r.onerror = (e) => { setListening(false); if (e.error === "not-allowed") setMsg({ error: "Allow the microphone for this site, or type below." }); };
    rec.current = r; setMsg({}); r.start(); setListening(true);
  }

  function save() {
    setMsg({});
    start(async () => {
      const r = await saveDebrief({ session, items: keep.map((i) => ({ athleteId: i.athleteId, ratings: i.ratings.map(({ skill, rating }) => ({ skill, rating })), note: i.note ?? null, focus: i.focus ?? null })) });
      setMsg(r);
      if (r.ok) { setText(""); setEdits({}); }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {supported ? (
        <div className="flex flex-col items-center gap-2 py-1 text-center">
          <button type="button" onClick={listen} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Start the debrief"}
            className={`grid size-20 place-items-center rounded-full ${listening ? "animate-pulse bg-bad" : "bg-gold"} text-on-gold`}>
            <svg width="38" height="38" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              {listening ? <rect x="7" y="7" width="10" height="10" rx="1.5" /> : <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>}
            </svg>
          </button>
          <div className="font-semibold">{listening ? "Listening… tap to stop" : "Tap and talk"}</div>
        </div>
      ) : null}
      <p className="text-xs text-muted">Name each kid, then a skill and a number from 1 to 5: &ldquo;Tommy first step four, hands three, keep his eyes up. Jake stance two, next focus his first step.&rdquo; Anything else you say becomes the note.</p>
      <label htmlFor="debrief-text" className="sr-only">What you said</label>
      <textarea id="debrief-text" rows={3} value={text + (interim ? ` ${interim}` : "")} onChange={(e) => { setText(e.target.value); setMsg({}); }}
        placeholder="What you said shows here. You can fix words too." className="rounded-md border border-[#333] bg-[#111] p-3 text-[15px] italic text-soft" />

      {items.length ? (
        <div className="flex flex-col gap-2">
          <div className="font-cond text-[13px] font-extrabold uppercase tracking-[2px] text-gold">Check before saving</div>
          {items.map((i) => {
            const a = athletes.find((x) => x.id === i.athleteId);
            const groups = groupsForPosition(a?.position ?? null);
            const options = SKILL_GROUPS.filter((g) => groups.includes(g.key)).flatMap((g) => g.skills);
            const unrated = options.filter((s) => !i.ratings.some((r) => r.skill === s.key));
            return (
              <div key={i.athleteId} className={`rounded-[10px] border border-line bg-panel px-3.5 py-2.5 ${i.dropped ? "opacity-40" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold">{i.name}<span className="ml-2 text-xs font-normal text-muted">{a?.position ?? ""}</span></div>
                  <button type="button" onClick={() => edit(i.athleteId, (e) => ({ ...e, dropped: !i.dropped }))} className="min-h-11 px-2 text-xs text-muted hover:text-cream">{i.dropped ? "Keep" : "Skip"}</button>
                </div>
                {!i.dropped ? <>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {i.ratings.map((r) => (
                      <label key={r.skill} className="flex items-center gap-1 rounded-full border border-gold/60 bg-gold/10 py-0.5 pl-3 pr-1 text-[13px]">
                        {skillLabel(r.skill)}
                        <select aria-label={`${i.name} ${skillLabel(r.skill)}`} value={r.rating}
                          onChange={(e) => edit(i.athleteId, (x) => ({ ...x, ratings: { ...x.ratings, [r.skill]: e.target.value === "" ? null : Number(e.target.value) } }))}
                          className="min-h-9 rounded-full bg-transparent px-1 font-bold text-gold">
                          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}<option value="">remove</option>
                        </select>
                      </label>
                    ))}
                    {unrated.length ? (
                      <select aria-label={`Add a rating for ${i.name}`} value="" className={`${field} min-h-9 text-[13px]`}
                        onChange={(e) => { const k = e.target.value; if (k) edit(i.athleteId, (x) => ({ ...x, ratings: { ...x.ratings, [k]: 3 } })); }}>
                        <option value="">+ Rate a skill</option>{unrated.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                      </select>
                    ) : null}
                  </div>
                  <label className="sr-only" htmlFor={`n-${i.athleteId}`}>Note for {i.name}</label>
                  <input id={`n-${i.athleteId}`} value={i.note ?? ""} placeholder="Note (optional)" onChange={(e) => edit(i.athleteId, (x) => ({ ...x, note: e.target.value }))}
                    className={`${field} mt-2 w-full text-sm`} />
                  {i.focus ? <div className="mt-1 text-[13px] font-semibold text-gold">Next focus: {i.focus}</div> : null}
                </> : null}
              </div>
            );
          })}
        </div>
      ) : text.trim() ? <p className="text-sm text-warn">I didn&apos;t catch a name from the kids checked in. Start each one with a name.</p> : null}

      {msg.error ? <div role="alert" className="rounded-lg border border-bad p-3 text-sm">{msg.error}</div> : null}
      {msg.ok ? <div role="status" className="rounded-lg border border-good p-3 text-sm text-good">{msg.ok}</div> : null}
      <button type="button" onClick={save} disabled={pending || !keep.length}
        className="min-h-14 w-full rounded-md bg-gold font-cond text-[19px] font-extrabold uppercase tracking-[2px] text-on-gold disabled:opacity-40">
        {pending ? "Saving…" : keep.length ? `Save for ${keep.length} ${keep.length === 1 ? "athlete" : "athletes"}` : "Save"}
      </button>
    </div>
  );
}

"use client";
import { useRef, useState } from "react";
import { shrinkImage } from "@/lib/client/image";

/** Coach: send a real photo from practice or a tournament. It waits for the family to pick it for the card. */
export function ActionShotButton({ athlete, first }: { athlete: string; first: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy?: boolean; ok?: string; error?: string }>({});
  async function pick(file: File) {
    setState({ busy: true });
    try {
      const jpg = await shrinkImage(file, 1400);
      const r = await fetch(`/api/action-shot/${athlete}`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: jpg });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Upload failed. Try again.");
      setState({ ok: `Sent. ${first}'s family picks whether it goes on the card.` });
    } catch (e) {
      setState({ error: e instanceof Error ? e.message : "Upload failed. Try again." });
    }
    if (ref.current) ref.current.value = "";
  }
  return (
    <div className="flex flex-col gap-1.5">
      <input ref={ref} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); }} />
      <button type="button" onClick={() => ref.current?.click()} disabled={state.busy}
        className="min-h-12 w-full rounded-md border border-gold px-4 text-sm font-bold text-gold disabled:opacity-50">{state.busy ? "Sending…" : "Add an action shot for the card"}</button>
      {state.ok ? <p role="status" className="text-[13px] text-good">{state.ok}</p> : null}
      {state.error ? <p role="alert" className="text-[13px] text-bad">{state.error}</p> : null}
    </div>
  );
}

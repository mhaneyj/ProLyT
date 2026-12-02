"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { sendMessage, type SendState } from "./actions";
import { Icon } from "@/components/icons";
import { shrinkImage } from "@/lib/client/image";

/** Refreshes the conversation every few seconds while the screen is visible. */
export function LiveRefresh({ every = 5000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, every);
    const onShow = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onShow); };
  }, [router, every]);
  return null;
}

/** Keeps the newest message in view when the conversation grows. */
export function ScrollToEnd({ count }: { count: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: "end" }); }, [count]);
  return <div ref={ref} />;
}

/** Shows what you just sent right away, until the saved message arrives. */
export function PendingBubbles({ count }: { count: number }) {
  const [items, setItems] = useState<string[]>([]);
  useEffect(() => {
    const add = (e: Event) => setItems((p) => [...p, String((e as CustomEvent).detail ?? "")]);
    const drop = () => setItems([]);
    window.addEventListener("msg:pending", add);
    window.addEventListener("msg:failed", drop);
    return () => { window.removeEventListener("msg:pending", add); window.removeEventListener("msg:failed", drop); };
  }, []);
  useEffect(() => { setItems([]); }, [count]);
  if (!items.length) return null;
  return (
    <div className="flex flex-col items-end gap-1" aria-live="polite">
      {items.map((t, i) => (
        <div key={i} className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-gold/70 px-3.5 py-2.5 text-[15px] leading-snug text-on-gold">{t}<span className="ml-2 text-[11px] opacity-70">Sending…</span></div>
      ))}
    </div>
  );
}

export type Template = { id: string; title: string; body: string };

export function Composer({ thread, placeholder, templates = [] }: { thread: string; placeholder: string; templates?: Template[] }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<SendState, FormData>(sendMessage, {});
  const form = useRef<HTMLFormElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (state.sent) form.current?.reset(); }, [state.sent]);
  useEffect(() => { if (state.error) window.dispatchEvent(new Event("msg:failed")); }, [state.error]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const text = area.current?.value.trim() ?? "";
    if (!photo) { if (text) window.dispatchEvent(new CustomEvent("msg:pending", { detail: text })); return; }
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const small = await shrinkImage(photo, 1280, 0.82);
      const fd = new FormData();
      fd.set("thread", thread); fd.set("body", text); fd.set("photo", new File([small], "photo.jpg", { type: "image/jpeg" }));
      const r = await fetch("/api/message-photo", { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't send the photo");
      form.current?.reset(); setPhoto(null); router.refresh();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Couldn't send the photo");
    } finally { setBusy(false); }
  }

  return (
    <form ref={form} action={action} onSubmit={onSubmit} className="sticky bottom-[76px] z-[5] -mx-1 rounded-xl border border-line bg-ink/95 p-2 backdrop-blur">
      <input type="hidden" name="thread" value={thread} />
      {state.error || err ? <p role="alert" className="px-2 pb-1 text-[13px] text-bad">{err ?? state.error}</p> : null}
      {photo ? (
        <p className="flex items-center justify-between px-2 pb-1 text-[13px] text-soft">
          <span className="truncate">📷 {photo.name}</span>
          <button type="button" onClick={() => setPhoto(null)} className="min-h-9 px-2 text-muted hover:text-cream">Remove</button>
        </p>
      ) : null}
      {templates.length ? (
        <div className="flex gap-2 overflow-x-auto px-1 pb-2">
          {templates.map((t) => (
            <button key={t.id} type="button" onClick={() => { if (area.current) { area.current.value = t.body; area.current.focus(); } }}
              className="min-h-9 flex-none rounded-full border border-line bg-panel px-3 text-[12px] font-semibold hover:border-gold">{t.title}</button>
          ))}
        </div>
      ) : null}
      <div className="flex items-end gap-2">
        <label className="flex size-12 flex-none cursor-pointer items-center justify-center rounded-lg border border-line bg-panel text-soft hover:border-gold" aria-label="Attach a photo">
          <Icon name="camera" size={20} />
          <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        </label>
        <label className="sr-only" htmlFor="msg-body">Message</label>
        <textarea ref={area} id="msg-body" name="body" rows={1} maxLength={2000} required={!photo} placeholder={placeholder}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); form.current?.requestSubmit(); } }}
          className="max-h-40 min-h-12 flex-1 resize-none rounded-lg border border-line bg-panel px-3 py-3 text-[16px] [field-sizing:content] focus:border-gold focus:outline-none" />
        <button disabled={pending || busy} aria-label="Send" className="flex size-12 flex-none items-center justify-center rounded-lg bg-gold text-on-gold disabled:opacity-50">
          <Icon name="send" size={20} />
        </button>
      </div>
    </form>
  );
}

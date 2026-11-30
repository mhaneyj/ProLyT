export type Policy = { title: string; text: string };

/** The program's own commitment policy, accepted by typing I ACCEPT. Shown only if the program set one. */
export function PolicyBlock({ policy, id, value }: { policy: Policy; id: string; value?: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-gold p-3">
      <div className="font-semibold">{policy.title}</div>
      <a href="/legal/commitment" target="_blank" rel="noreferrer" className="text-sm font-semibold underline">Read the {policy.title} ↗<span className="sr-only"> (opens in a new tab)</span></a>
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm text-soft">Type I ACCEPT once you have read and understood these expectations</label>
        <input id={id} name="commit" defaultValue={value} autoComplete="off" autoCapitalize="characters" required
          className="min-h-12 w-full rounded-md border border-[#333] bg-[#111] px-3 text-cream" />
        <p className="mt-1 text-xs text-muted">This lets the coaches finalize team rosters.</p>
      </div>
    </div>
  );
}

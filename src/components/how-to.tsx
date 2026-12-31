// A short "how this works" walkthrough at the top of a setup screen.
// Open by default until the screen has something in it, then folds away to one line.
export function HowTo({ title, steps, open, tip }: { title: string; steps: React.ReactNode[]; open: boolean; tip?: React.ReactNode }) {
  return (
    <details open={open} className="group rounded-[14px] border border-gold/40 bg-gold/[0.06] p-4">
      <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold">
        <span>{title}</span>
        <span aria-hidden className="text-gold group-open:rotate-45 transition-transform">+</span>
      </summary>
      <ol className="mt-3 flex flex-col gap-2.5">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3 text-sm text-soft">
            <span aria-hidden className="flex h-6 w-6 flex-none items-center justify-center rounded-full border border-gold/60 font-display text-[13px] text-gold">{i + 1}</span>
            <span className="min-w-0 pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      {tip ? <p className="mt-3 border-t border-gold/20 pt-3 text-[13px] text-soft">{tip}</p> : null}
    </details>
  );
}

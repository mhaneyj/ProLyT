import Link from "next/link";

type Doc = { href: string; label: string; note: string };

/** Every agreement as a tap-to-read link. Opens in a new tab so the family never loses their place in the form. */
export function ReadFirst({ program, hasCommitment, hasFees }: { program: string; hasCommitment: boolean; hasFees: boolean }) {
  const docs: Doc[] = [
    { href: "/legal/participation", label: "Participation terms", note: "How training, groups and conduct work" },
    { href: "/legal/waiver", label: "Liability waiver", note: "Football risks and medical care" },
    { href: "/legal/privacy", label: "Family privacy notice", note: "What we keep and who can see it" },
    ...(hasFees ? [{ href: "/legal/fees", label: "Fees and billing", note: "Monthly billing, registration and late fees" }] : []),
    ...(hasCommitment ? [{ href: "/legal/commitment", label: `${program} commitment`, note: "What we expect from athletes and families" }] : []),
  ];
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <div className="mb-2 text-sm font-semibold">Tap to read before you sign</div>
      <ul className="flex flex-col">
        {docs.map((d) => (
          <li key={d.href}>
            <Link href={d.href} target="_blank" className="flex min-h-14 items-center gap-3 border-t border-line py-2 first:border-t-0">
              <span className="flex-1"><span className="block text-sm font-semibold text-cream">{d.label}</span><span className="block text-xs text-muted">{d.note}</span></span>
              <span aria-hidden="true" className="font-cond text-sm font-extrabold uppercase tracking-[1px] text-gold">Read ↗</span>
              <span className="sr-only">(opens in a new tab)</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

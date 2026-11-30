import Link from "next/link";
import { notFound } from "next/navigation";
import { brandBySlug, currentOrgSlug } from "@/lib/org";
import { LEGAL, LEGAL_UPDATED, type LegalDoc } from "@/lib/legal";
import { asService } from "@/lib/db";

/** The program's own commitment policy, written by the owner in settings. Shown as a document families can read before they accept. */
async function commitmentDoc(slug: string): Promise<LegalDoc | null> {
  const [o] = await asService((q) => q<{ t: string | null; x: string | null }>("select commitment_title t, commitment_text x from orgs where slug = $1", [slug]));
  if (!o?.x) return null;
  const paras = o.x.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean);
  return { title: o.t ?? "Program commitment", intro: "What {program} expects from athletes and families. You confirm this at registration by typing I ACCEPT.", sections: [{ h: "The commitment", p: paras }] };
}

async function loadDoc(doc: string): Promise<LegalDoc | null> {
  if (doc === "commitment") return commitmentDoc((await currentOrgSlug()) ?? "");
  return LEGAL[doc] ?? null;
}

export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }) {
  return { title: (await loadDoc((await params).doc))?.title ?? "Legal" };
}

export default async function LegalDoc({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  const d = await loadDoc(doc);
  if (!d) notFound();
  const hasCommitment = doc !== "commitment" && !!(await commitmentDoc((await currentOrgSlug()) ?? ""));
  const brand = await brandBySlug(await currentOrgSlug());
  const email = process.env.SUPPORT_EMAIL;
  const [org] = brand ? await asService((q) => q<{ legal_name: string | null }>("select legal_name from orgs where id = $1", [brand.id])) : [];
  const program = brand?.name ?? "your program";
  // A program that is a "doing business as" name shows the legal entity behind it.
  const operator = org?.legal_name ? `${org.legal_name}, doing business as ${program}` : program;
  const fill = (s: string) => s.replaceAll("{operator}", operator).replaceAll("{program}", program).replaceAll("{contact}", email ? email : "ask your coach, or use Account in the app");
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 px-5 py-6">
      <Link href="/register" className="min-h-11 py-3 text-sm font-semibold">← Back</Link>
      <h1 className="font-display text-[32px] uppercase leading-none">{d.title}</h1>
      <p className="text-[12px] text-muted">Last updated {LEGAL_UPDATED}</p>
      <p className="text-[15px] leading-relaxed text-soft">{fill(d.intro)}</p>
      {d.sections.map((s) => (
        <section key={s.h} className="flex flex-col gap-2">
          <h2 className="font-cond text-[15px] font-extrabold uppercase tracking-[2px]">{s.h}</h2>
          {s.p?.map((t, i) => <p key={i} className="text-[15px] leading-relaxed text-soft">{fill(t)}</p>)}
          {s.list ? <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-relaxed text-soft">{s.list.map((t, i) => <li key={i}>{fill(t)}</li>)}</ul> : null}
        </section>
      ))}
      <nav aria-label="Other documents" className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-4 text-sm">
        {Object.entries(LEGAL).filter(([k]) => k !== doc).map(([k, v]) => <Link key={k} href={`/legal/${k}`} className="min-h-11 py-2 font-semibold text-gold">{v.title}</Link>)}
        {hasCommitment ? <Link href="/legal/commitment" className="min-h-11 py-2 font-semibold text-gold">Program commitment</Link> : null}
      </nav>
    </main>
  );
}

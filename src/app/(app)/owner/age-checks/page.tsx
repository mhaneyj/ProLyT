import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Title } from "@/components/ui";
import { AgeReviewList, type QueueRow } from "@/components/age-review-list";

export const metadata = { title: "Age checks" };

/** Age documents families uploaded while registering for this program. Roster managers and owners only (enforced in the database). */
export default async function ProgramAgeChecks({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("roster.manage")) notFound();
  const rows = await asUser(me.id, (q) => q<QueueRow>(
    "select id, athlete_id, name, purpose, doc_kind, submitted_at, profile_birth::text, profile_grad, team, division, has_doc from program_age_queue($1)", [me.orgId]));
  return (
    <>
      <Link href="/owner" className="min-h-11 py-3 text-sm text-muted hover:text-cream">← Dashboard</Link>
      <Title sub={`${rows.length} waiting`}>Age checks</Title>
      <AgeReviewList rows={rows} back="/owner/age-checks" sp={sp} />
    </>
  );
}

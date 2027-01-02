import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Title } from "@/components/ui";
import { EmailForm } from "./email-form";

export const metadata = { title: "Email all families" };

export default async function EmailFamilies() {
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("billing.manage")) notFound();
  const { families, recent, program } = await asUser(me.id, async (q) => ({
    families: await q<{ athlete_id: string; first_name: string; last_name: string; grad_year: number | null; plan: string | null; emails: string[] }>(
      "select * from email_audience($1)", [me.orgId]),
    recent: await q<{ subject: string; recipients: number; delivered: number | null; created_at: string }>(
      "select subject, recipients, delivered, created_at from program_emails where org_id = $1 order by created_at desc limit 5", [me.orgId]),
    program: (await q<{ name: string }>("select name from orgs where id = $1", [me.orgId]))[0]?.name ?? "Your program",
  }));

  return (
    <>
      <Link href="/owner" className="text-sm text-soft hover:text-cream">← Owner</Link>
      <Title sub={`One email to your registered families, from ${program}. Each family gets their own copy. Questions come back through Messages in the app, where the front desk answers the easy ones.`}>Email all families</Title>
      <EmailForm families={families} program={program} replyTo={me.email ?? null} />
      {recent.length ? (
        <Card className="flex flex-col gap-1">
          <div className="text-sm font-semibold">Recently sent</div>
          {recent.map((r, i) => (
            <div key={i} className="flex justify-between gap-3 text-sm text-soft">
              <span className="min-w-0 truncate">{r.subject}</span>
              <span className="flex-none tabular">{r.delivered ?? "…"}/{r.recipients} · {new Date(r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" })}</span>
            </div>
          ))}
        </Card>
      ) : null}
    </>
  );
}

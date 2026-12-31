import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { dayTime } from "@/lib/domain/format";
import { STARTER_BLOCKS, type Block } from "@/lib/domain/practice";
import { Title } from "@/components/ui";
import { PlanEditor } from "./plan-editor";

export const metadata = { title: "Build a practice plan" };

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);

export default async function EditPlan({ searchParams }: { searchParams: Promise<{ plan?: string; session?: string; template?: string }> }) {
  const sp = await searchParams;
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("sessions.manage_all") || !me.features.practice_plans) notFound();
  const d = await asUser(me.id, async (q) => {
    const [plan] = isId(sp.plan) ? await q<{ id: string; name: string; focus: string | null; template: boolean; session_id: string | null; published: boolean }>(
      "select id, name, focus, template, session_id, published_at is not null published from practice_plans where id = $1 and org_id = $2", [sp.plan, me.orgId]) : [];
    const sid = plan?.session_id ?? (isId(sp.session) ? sp.session : null);
    const [session] = sid ? await q<{ id: string; title: string; starts_at: string; minutes: number }>(
      "select id, title, starts_at, (extract(epoch from ends_at - starts_at) / 60)::int minutes from sessions where id = $1 and org_id = $2", [sid, me.orgId]) : [];
    const blocks = plan ? await q<Block>("select minutes, title, grp, drills, focus, with_prev from practice_blocks where plan_id = $1 order by ord", [plan.id]) : [];
    return { plan, session, blocks };
  });
  if (isId(sp.plan) && !d.plan) notFound();
  if (!d.plan && !d.session && sp.template !== "1") notFound();
  const isTemplate = d.plan ? d.plan.template : !d.session;

  return (
    <>
      <Link href="/owner/practice" className="text-sm text-soft hover:text-cream">← Practice plans</Link>
      <Title sub={d.session ? `${d.session.title} · ${dayTime(d.session.starts_at)} · ${d.session.minutes} min` : "A reusable night. Use it on as many sessions as you like."}>
        {isTemplate ? (d.plan ? "Edit template" : "New template") : "Plan this night"}
      </Title>
      <PlanEditor
        planId={d.plan?.id ?? null}
        sessionId={d.session?.id ?? null}
        startsAt={d.session?.starts_at ?? null}
        sessionMinutes={d.session?.minutes ?? null}
        isTemplate={isTemplate}
        published={d.plan?.published ?? false}
        initialName={d.plan?.name ?? (d.session ? d.session.title : "Standard Tuesday")}
        initialFocus={d.plan?.focus ?? ""}
        initialBlocks={d.blocks.length ? d.blocks : STARTER_BLOCKS}
      />
    </>
  );
}

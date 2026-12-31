"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requirePerm } from "@/lib/auth";
import { asService, asUser, dbMessage } from "@/lib/db";
import { isBlockGroup } from "@/lib/domain/practice";
import { pushTo } from "@/lib/push";

const BACK = "/owner/practice";
const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);

const planSchema = z.object({
  plan: z.guid().nullable(),
  session: z.guid().nullable(),
  name: z.string().trim().min(2, "Name the plan").max(60),
  focus: z.string().trim().max(200).nullable(),
  mode: z.enum(["draft", "publish", "template"]),
  blocks: z.array(z.object({
    minutes: z.number().int().min(1, "Each block needs minutes").max(180),
    title: z.string().trim().min(2, "Name each block").max(60),
    grp: z.string().refine(isBlockGroup, "Pick who each block is for"),
    drills: z.array(z.string().trim().min(2).max(80)).max(12),
    focus: z.string().trim().max(200).nullable(),
    with_prev: z.boolean(),
  })).min(1, "Add at least one block").max(30),
});

/** Tell the coaches on a session that tonight's plan is up. */
async function notifyCoaches(sessionId: string) {
  const rows = await asService((q) => q<{ uid: string; title: string; when: string }>(`
    select distinct c.uid, s.title, to_char(s.starts_at at time zone 'America/Los_Angeles', 'Dy FMHH12:MI am') "when"
    from sessions s cross join lateral (select s.coach_id uid union select coach_id from session_coach_claims where session_id = s.id) c
    where s.id = $1 and c.uid is not null`, [sessionId]));
  if (!rows.length) return;
  await pushTo(rows.map((r) => r.uid), { title: "Practice plan is up", body: `${rows[0].title}, ${rows[0].when}: see the night and your block.`, url: `/coach/session/${sessionId}`, tag: `plan-${sessionId}` });
}

export async function savePracticePlan(input: z.infer<typeof planSchema>): Promise<{ ok?: string; id?: string; error?: string }> {
  const me = await requirePerm("sessions.manage_all");
  if (!me.features.practice_plans) return { error: "Practice plans are switched off for this program" };
  const p = planSchema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the plan" };
  const d = p.data;
  const asTemplate = d.mode === "template";
  try {
    const id = await asUser(me.id, async (q) => {
      // "Save as template" always makes a new template from what's on screen; it never touches the session plan.
      const [r] = await q<{ id: string }>("select save_practice_plan($1, $2, $3, $4, $5, $6::jsonb) id",
        [me.orgId, asTemplate ? null : d.plan, d.name, d.focus, asTemplate ? null : d.session, JSON.stringify(d.blocks)]);
      if (d.mode === "publish") await q("select publish_practice_plan($1)", [r.id]);
      return r.id;
    });
    revalidatePath(BACK);
    if (d.session) revalidatePath(`/coach/session/${d.session}`);
    if (d.mode === "publish" && d.session) after(() => notifyCoaches(d.session!).catch((e) => console.error("[practice] notify failed:", e)));
    return { id, ok: d.mode === "publish" ? "Published. The coaches on this session were notified." : asTemplate ? "Saved as a template. Use it on other nights from Practice plans." : "Draft saved. Coaches don't see it until you publish." };
  } catch (e) {
    return { error: dbMessage(e) };
  }
}

/** Put a template on the checked sessions and publish them. */
export async function applyTemplate(form: FormData) {
  const me = await requirePerm("sessions.manage_all");
  const tpl = form.get("template"), sessions = form.getAll("session").filter(isId);
  if (!isId(tpl)) return;
  if (!sessions.length) redirect(`${BACK}?error=${encodeURIComponent("Check at least one session")}`);
  let n = 0;
  try { n = (await asUser(me.id, (q) => q<{ n: number }>("select apply_practice_template($1, $2::uuid[]) n", [tpl, sessions])))[0].n; }
  catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  after(async () => { for (const s of sessions) await notifyCoaches(s).catch((e) => console.error("[practice] notify failed:", e)); });
  revalidatePath(BACK);
  redirect(`${BACK}?ok=${encodeURIComponent(`Published on ${n} ${n === 1 ? "session" : "sessions"}. Their coaches were notified.`)}`);
}

export async function deletePlan(form: FormData) {
  const me = await requirePerm("sessions.manage_all");
  const id = form.get("plan");
  if (!isId(id)) return;
  try { await asUser(me.id, (q) => q("select delete_practice_plan($1)", [id])); }
  catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath(BACK);
  redirect(`${BACK}?ok=${encodeURIComponent("Deleted.")}`);
}

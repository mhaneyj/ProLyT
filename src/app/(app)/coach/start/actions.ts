"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { isSlotPosition } from "@/lib/domain/coach-slots";

/** Step 1: name and positions. Saved together so the coach answers once. */
export async function saveWelcome(form: FormData) {
  const me = await requireRole("coach");
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const positions = form.getAll("pos").filter(isSlotPosition);
  if (name.length < 2) redirect("/coach/start?error=" + encodeURIComponent("Add the name families and kids will see"));
  try {
    await asUser(me.id, async (q) => {
      await q("update profiles set full_name = $2 where id = $1", [me.id, name]);
      await q("select save_coach_welcome($1, $2::text[], false)", [me.orgId, positions]);
    });
  } catch (e) {
    redirect("/coach/start?error=" + encodeURIComponent(dbMessage(e)));
  }
  revalidatePath("/coach/start");
  redirect("/coach/start?saved=1#pay");
}

/** Last step: done. Goes straight to picking shifts when the program uses them. */
export async function finishWelcome(form: FormData) {
  const me = await requireRole("coach");
  const to = form.get("to") === "shifts" ? "/coach/shifts" : "/coach";
  try { await asUser(me.id, (q) => q("select save_coach_welcome($1, null, true)", [me.orgId])); }
  catch (e) { redirect("/coach/start?error=" + encodeURIComponent(dbMessage(e))); }
  revalidatePath("/coach");
  redirect(to);
}

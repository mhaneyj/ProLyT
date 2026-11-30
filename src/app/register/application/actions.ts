"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { currentOrgSlug } from "@/lib/org";
import { safeNext, type AppData } from "@/lib/domain/application";

/** Saves the answers so far (the wizard saves on every step). With complete = true it marks the application finished and moves on. */
export async function saveApplication(athlete: string, data: AppData, complete: boolean, next: string | null): Promise<{ error?: string }> {
  if (!/^[0-9a-f-]{36}$/.test(athlete)) return { error: "Athlete not found" };
  const me = await requireMe();
  try {
    await asUser(me.id, async (q) => {
      const [org] = await q<{ id: string }>("select id from orgs where slug = $1", [await currentOrgSlug()]);
      if (!org) throw new Error("Program not found");
      await q("select save_application($1, $2, $3::jsonb, $4)", [athlete, org.id, JSON.stringify(data), complete]);
    });
  } catch (e) {
    return { error: dbMessage(e) };
  }
  if (complete) {
    revalidatePath(`/athlete/${athlete}`, "layout");
    redirect(safeNext(next, athlete));
  }
  return {};
}

/** "Skip for now": nothing more is saved, the family just carries on. */
export async function skipApplication(athlete: string, next: string | null): Promise<void> {
  await requireMe();
  redirect(safeNext(next, athlete));
}

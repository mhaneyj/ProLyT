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
      if (complete) {
        const [g] = await q<{ need: boolean }>(
          `select o.age_check_at_registration and a.age_verified_at is null
                  and not exists (select 1 from age_verifications v where v.athlete_id = a.id and v.purpose = 'age' and v.status = 'pending') need
           from orgs o, athletes a where o.id = $1 and a.id = $2`, [org.id, athlete]);
        if (g?.need) throw new Error("Upload the age document to finish. A coach checks it, then it is deleted.");
      }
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
  const me = await requireMe();
  // Not allowed while the program still needs an age document for this athlete.
  const slug = await currentOrgSlug();
  const [g] = await asUser(me.id, (q) => q<{ need: boolean }>(
    `select o.age_check_at_registration and a.age_verified_at is null
            and not exists (select 1 from age_verifications v where v.athlete_id = a.id and v.purpose = 'age' and v.status = 'pending') need
     from orgs o, athletes a where o.slug = $1 and a.id = $2 and is_family(a.id)`, [slug, athlete]));
  if (g?.need) return;
  redirect(safeNext(next, athlete));
}

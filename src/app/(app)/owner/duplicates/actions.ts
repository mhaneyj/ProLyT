"use server";
import { redirect } from "next/navigation";
import { requirePerm } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";

const isId = (s: string) => /^[0-9a-f-]{36}$/.test(s);

/** Keep one record, remove its duplicate. The database refuses if the copy is billing or has history. */
export async function removeDuplicate(form: FormData) {
  const me = await requirePerm("roster.manage");
  const keep = String(form.get("keep")), remove = String(form.get("remove"));
  if (!isId(keep) || !isId(remove) || form.get("sure") !== "on") redirect("/owner/duplicates?error=" + encodeURIComponent("Tick the box to confirm"));
  try {
    await asUser(me.id, (q) => q("select remove_duplicate_athlete($1, $2)", [remove, keep]));
  } catch (e) {
    redirect("/owner/duplicates?error=" + encodeURIComponent(dbMessage(e)));
  }
  redirect("/owner/duplicates?ok=" + encodeURIComponent("Duplicate removed."));
}

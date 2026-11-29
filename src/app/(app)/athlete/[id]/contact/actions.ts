"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";

export async function saveContact(form: FormData) {
  const me = await requireMe();
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) redirect("/family");
  const f = (k: string) => String(form.get(k) ?? "");
  let err: string | null = null;
  try {
    await asUser(me.id, (q) => q("select set_guardian_contact($1, $2, $3, $4, $5, $6)", [id, f("phone"), f("street"), f("city"), f("state"), f("zip")]));
  } catch (e) {
    err = dbMessage(e);
  }
  revalidatePath(`/athlete/${id}/contact`);
  redirect(`/athlete/${id}/contact?${err ? `error=${encodeURIComponent(err)}` : "ok=saved"}`);
}

"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";

const isId = (s: string) => /^[0-9a-f-]{36}$/.test(s);

export async function addMembership(form: FormData) {
  const me = await requireMe();
  const athlete = String(form.get("athlete")), plan = String(form.get("plan"));
  if (!isId(athlete) || !isId(plan)) return;
  let err: string | null = null;
  try { await asUser(me.id, (q) => q("select staff_add_membership($1, $2)", [athlete, plan])); } catch (e) { err = dbMessage(e); }
  revalidatePath(`/athlete/${athlete}`);
  redirect(`/athlete/${athlete}?${err ? `mem_error=${encodeURIComponent(err)}` : "mem=added"}`);
}

export async function endMembership(form: FormData) {
  const me = await requireMe();
  const athlete = String(form.get("athlete")), id = String(form.get("membership"));
  if (!isId(athlete) || !isId(id)) return;
  let err: string | null = null;
  try { await asUser(me.id, (q) => q("select staff_end_membership($1)", [id])); } catch (e) { err = dbMessage(e); }
  revalidatePath(`/athlete/${athlete}`);
  redirect(`/athlete/${athlete}?${err ? `mem_error=${encodeURIComponent(err)}` : "mem=ended"}`);
}

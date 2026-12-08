"use server";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";

export async function answerHeardFrom(form: FormData) {
  const me = await requireMe();
  const answer = String(form.get("answer") ?? "");
  try {
    await asUser(me.id, (q) => q("select answer_heard_from($1)", [answer]));
  } catch (e) {
    // Measurement must never get in a family's way.
    console.error("[heard-from]", e instanceof Error ? e.message : e);
  }
  revalidatePath("/family");
}

"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { stripe, stripeConfigured } from "@/lib/stripe";
import { onAccount, programCharge } from "@/lib/program-charge";

/** Leave a program. History (results, film, past teams) stays with the athlete; plans stop at the end of the period already paid. */
export async function leaveProgram(form: FormData) {
  const me = await requireMe();
  const athlete = String(form.get("athlete") ?? "");
  const org = String(form.get("org") ?? "");
  if (form.get("confirm") !== "yes") redirect(`/family/programs?athlete=${athlete}&error=${encodeURIComponent("Tick the box to confirm.")}`);
  let subs: string[] = [];
  try {
    subs = (await asUser(me.id, (q) => q<{ subscription_id: string }>("select subscription_id from leave_program($1, $2)", [athlete, org]))).map((r) => r.subscription_id);
  } catch (e) {
    redirect(`/family/programs?athlete=${athlete}&error=${encodeURIComponent(dbMessage(e))}`);
  }
  let billing = "";
  if (subs.length) {
    if (stripeConfigured) {
      try {
        // A direct program's subscriptions live on its own Stripe account, so the call has to be made there.
        const on = onAccount(await programCharge(org));
        for (const s of subs) await stripe().subscriptions.update(s, { cancel_at_period_end: true }, on);
        billing = " Your plan will not renew.";
      } catch (e) {
        console.error("[leave] could not stop subscription", subs, e);
        billing = " We could not stop your plan automatically, so please contact the program and ProLyt support so you are not billed again.";
      }
    } else billing = " Please ask the program to cancel your plan.";
  }
  revalidatePath("/", "layout");
  redirect(`/family/programs?athlete=${athlete}&done=${encodeURIComponent("You left the program." + billing)}`);
}

/** Turn the optional permissions for one athlete in one program on or off. Takes effect straight away. */
export async function savePermissions(form: FormData) {
  const me = await requireMe();
  const athlete = String(form.get("athlete") ?? "");
  const org = String(form.get("org") ?? "");
  const on = (k: string) => form.get(k) === "on";
  try {
    await asUser(me.id, (q) => q("select set_optional_consents($1, $2, $3, $4, $5, $6, null)",
      [athlete, org, on("media"), on("promo"), on("sms"), String(form.get("sms_phone") ?? "") || null]));
  } catch (e) {
    redirect(`/family/programs?athlete=${athlete}&error=${encodeURIComponent(dbMessage(e))}`);
  }
  revalidatePath("/family/programs");
  redirect(`/family/programs?athlete=${athlete}&done=${encodeURIComponent("Permissions saved.")}`);
}

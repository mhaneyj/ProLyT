"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePerm } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { chargeExtra } from "@/lib/extras";

const BACK = "/owner/extras";
const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);
const done = (k: "ok" | "error", m: string) => redirect(`${BACK}?${k}=${encodeURIComponent(m)}`);

/** Charge one extra session to the family's card on file. The owner's tap is the only thing that charges. */
export async function chargeOne(form: FormData) {
  const me = await requirePerm("billing.manage");
  const id = form.get("id");
  if (!isId(id) || !me.features.extra_charges) return;
  // Make sure it belongs to this owner's program before the service-side charge runs.
  const [mine] = await asUser(me.id, (q) => q<{ id: string }>("select id from extra_session_charges where id = $1 and org_id = $2", [id, me.orgId]));
  if (!mine) done("error", "Unknown charge");
  const r = await chargeExtra(id, me.id);
  revalidatePath(BACK);
  if (r.ok) done("ok", "Charged. The family got a receipt notification.");
  else done("error", r.error);
}

export async function waive(form: FormData) {
  const me = await requirePerm("billing.manage");
  const id = form.get("id");
  if (!isId(id)) return;
  try { await asUser(me.id, (q) => q("select decide_extra_charge($1, 'waive', null)", [id])); }
  catch (e) { done("error", dbMessage(e)); }
  revalidatePath(BACK);
  done("ok", "Waived. Nothing was charged.");
}

export async function setPrice(form: FormData) {
  const me = await requirePerm("billing.manage");
  const raw = String(form.get("price") ?? "").replace(/[$,\s]/g, "");
  const cents = raw === "" ? null : Math.round(Number(raw) * 100);
  if (cents !== null && (!Number.isFinite(cents) || cents < 100 || cents > 50000)) done("error", "Enter a price between $1 and $500, or leave it blank");
  try { await asUser(me.id, (q) => q("select set_extra_price($1, $2)", [me.orgId, cents])); }
  catch (e) { done("error", dbMessage(e)); }
  revalidatePath(BACK);
  done("ok", cents === null ? "Price cleared. Extras are tracked, never charged." : "Saved.");
}

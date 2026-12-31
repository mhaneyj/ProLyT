"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePerm } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { isSlotPosition } from "@/lib/domain/coach-slots";

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);
const BACK = "/owner/shifts";

/** Set how many coaches one position needs on the checked sessions (0 removes it). */
export async function setSlots(form: FormData) {
  const me = await requirePerm("sessions.manage_all");
  if (!me.features.coach_shifts) return;
  const sessions = form.getAll("session").filter(isId);
  const pos = form.get("pos"), needed = Number(form.get("needed"));
  if (!isSlotPosition(pos) || !Number.isInteger(needed)) redirect(`${BACK}?error=${encodeURIComponent("Pick a position and how many coaches")}`);
  if (!sessions.length) redirect(`${BACK}?error=${encodeURIComponent("Check at least one session")}`);
  let n = 0;
  try { n = (await asUser(me.id, (q) => q<{ n: number }>("select set_coach_slots($1::uuid[], $2, $3) n", [sessions, pos, needed])))[0].n; }
  catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath(BACK); revalidatePath("/coach/shifts");
  redirect(`${BACK}?ok=${encodeURIComponent(needed === 0 ? `Removed from ${n} sessions.` : `Saved on ${n} ${n === 1 ? "session" : "sessions"}. Coaches can claim them now.`)}`);
}

/** Take a coach off a slot (any time, for example when they can't make it). */
export async function removeCoach(form: FormData) {
  const me = await requirePerm("sessions.manage_all");
  const slot = form.get("slot"), coach = form.get("coach");
  if (!isId(slot) || !isId(coach)) return;
  try { await asUser(me.id, (q) => q("select drop_coach_slot($1, $2)", [slot, coach])); }
  catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath(BACK); revalidatePath("/coach/shifts");
  redirect(`${BACK}?ok=${encodeURIComponent("Removed. The slot is open again.")}`);
}

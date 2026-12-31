"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { monthKey, isSlotPosition, type BoardRow } from "@/lib/domain/coach-slots";
import { TZ } from "@/lib/domain/format";

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);
const BACK = "/coach/shifts";
const done = (msg: string) => { revalidatePath(BACK); revalidatePath("/coach"); redirect(`${BACK}?ok=${encodeURIComponent(msg)}`); };
const fail = (e: unknown) => redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`);

/** Claim one slot. */
export async function claimSlot(form: FormData) {
  const me = await requireRole("coach", "owner");
  if (!me.features.coach_shifts) return;
  const slot = form.get("slot");
  if (!isId(slot)) return;
  let n = 0;
  try { n = (await asUser(me.id, (q) => q<{ n: number }>("select claim_coach_slots($1::uuid[]) n", [[slot]])))[0].n; }
  catch (e) { fail(e); }
  done(n ? "You're on it. It's on your Today screen." : "Nothing claimed.");
}

/** Claim every open slot for one position in one month (skips full ones and days you already have). */
export async function claimMonth(form: FormData) {
  const me = await requireRole("coach", "owner");
  if (!me.features.coach_shifts) return;
  const pos = form.get("pos"), month = String(form.get("month") ?? "");
  if (!isSlotPosition(pos) || !/^\d{4}-\d{2}$/.test(month)) return;
  let n = 0;
  try {
    n = await asUser(me.id, async (q) => {
      const rows = await q<BoardRow>("select * from coach_slot_board($1, 120)", [me.orgId]);
      const ids = rows.filter((r) => r.pos === pos && monthKey(r.starts_at, TZ) === month && r.filled < r.needed && !r.mine).map((r) => r.slot_id);
      if (!ids.length) return 0;
      return (await q<{ n: number }>("select claim_coach_slots($1::uuid[]) n", [ids]))[0].n;
    });
  } catch (e) { fail(e); }
  done(n ? `Claimed ${n} ${n === 1 ? "session" : "sessions"}.` : "No open slots left for that position that month.");
}

export async function dropSlot(form: FormData) {
  const me = await requireRole("coach", "owner");
  const slot = form.get("slot");
  if (!isId(slot)) return;
  try { await asUser(me.id, (q) => q("select drop_coach_slot($1)", [slot])); }
  catch (e) { fail(e); }
  done("Dropped. The slot is open for another coach.");
}

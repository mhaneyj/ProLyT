"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);
const BACK = "/owner/coverage";

/** Cover one athlete or one team (every athlete on it, now and later). */
export async function grantCoverage(form: FormData) {
  const me = await requireMe();
  if (!me.orgId) return;
  const athlete = form.get("athlete"), team = form.get("team");
  const reason = String(form.get("reason") ?? "").slice(0, 200);
  const funded = String(form.get("funded_by") ?? "").slice(0, 120) || null;
  const ends = String(form.get("ends_on") ?? "") || null;
  try {
    await asUser(me.id, (q) => q("select grant_coverage($1, $2, $3, $4, $5, $6::date)",
      [me.orgId, isId(athlete) ? athlete : null, isId(team) ? team : null, reason, funded, ends]));
  } catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath(BACK);
  redirect(`${BACK}?done=covered`);
}

export async function endCoverage(form: FormData) {
  const me = await requireMe();
  const id = form.get("grant");
  if (!isId(id)) return;
  try { await asUser(me.id, (q) => q("select end_coverage($1)", [id])); }
  catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath(BACK);
  redirect(`${BACK}?done=ended`);
}

export async function decideRequest(form: FormData) {
  const me = await requireMe();
  const id = form.get("id");
  if (!isId(id)) return;
  const approve = form.get("approve") === "1";
  try { await asUser(me.id, (q) => q("select decide_team_request($1, $2)", [id, approve])); }
  catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath(BACK);
  redirect(`${BACK}?done=${approve ? "approved" : "declined"}`);
}

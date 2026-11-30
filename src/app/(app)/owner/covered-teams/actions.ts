"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);
const BACK = "/owner/covered-teams";

export async function setCovered(form: FormData) {
  const me = await requireMe();
  const id = form.get("team");
  if (!isId(id)) return;
  const on = form.get("on") === "1";
  const note = String(form.get("note") ?? "").slice(0, 200);
  try { await asUser(me.id, (q) => q("select set_team_covered($1, $2, $3)", [id, on, note])); }
  catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath(BACK);
  redirect(BACK);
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

export async function grantCoverage(form: FormData) {
  const me = await requireMe();
  const athlete = form.get("athlete");
  if (!isId(athlete) || !me.orgId) return;
  const reason = String(form.get("reason") ?? "").slice(0, 200);
  try { await asUser(me.id, (q) => q("select grant_coverage($1, $2, $3)", [athlete, me.orgId, reason])); }
  catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath(BACK);
  redirect(`${BACK}?done=covered`);
}

export async function endCoverage(form: FormData) {
  const me = await requireMe();
  const athlete = form.get("athlete");
  if (!isId(athlete) || !me.orgId) return;
  try { await asUser(me.id, (q) => q("select end_coverage($1, $2)", [athlete, me.orgId])); }
  catch (e) { redirect(`${BACK}?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath(BACK);
  redirect(`${BACK}?done=ended`);
}

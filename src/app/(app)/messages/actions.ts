"use server";
import { after } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { alertThread } from "@/lib/messages";
import { handleFamilyMessage } from "@/lib/front-desk";

export type SendState = { error?: string; sent?: number };
const isId = (s: string) => /^[0-9a-f-]{36}$/.test(s);

export async function sendMessage(_: SendState, form: FormData): Promise<SendState> {
  const me = await requireMe();
  const thread = String(form.get("thread") ?? "");
  const body = String(form.get("body") ?? "").trim();
  if (!isId(thread)) return { error: "Unknown conversation" };
  if (!body) return { error: "Write a message first" };
  try {
    await asUser(me.id, (q) => q("select send_message($1, $2)", [thread, body]));
  } catch (e) {
    return { error: dbMessage(e) };
  }
  const h = await headers();
  const current = { proto: (h.get("x-forwarded-proto") ?? "https").split(",")[0].trim(), host: h.get("host") ?? "" };
  // A parent's message goes to the front desk first; it answers or hands off, and alerts the right people either way.
  after(() => handleFamilyMessage(thread, me.id, current).catch((e) => console.error("[messages] alert failed", e)));
  revalidatePath(`/messages/${thread}`);
  return { sent: Date.now() };
}

export async function deleteMessage(form: FormData) {
  const me = await requireMe();
  const thread = String(form.get("thread")), id = String(form.get("id"));
  if (!isId(thread) || !isId(id)) return;
  await asUser(me.id, (q) => q("select delete_message($1)", [id])).catch(() => undefined);
  revalidatePath(`/messages/${thread}`);
}

export async function reportMessage(form: FormData) {
  const me = await requireMe();
  const thread = String(form.get("thread")), id = String(form.get("id"));
  const reason = String(form.get("reason") ?? "").trim() || "Reported from the app";
  if (!isId(thread) || !isId(id)) return;
  await asUser(me.id, (q) => q("select report_message($1, $2)", [id, reason]));
  redirect(`/messages/${thread}?reported=1`);
}

export async function setBlock(form: FormData) {
  const me = await requireMe();
  const thread = String(form.get("thread")), athlete = String(form.get("athlete")), user = String(form.get("user"));
  if (![thread, athlete, user].every(isId)) return;
  await asUser(me.id, (q) => q("select set_block($1, $2, $3)", [athlete, user, form.get("on") === "1"]));
  revalidatePath(`/messages/${thread}`);
}

export async function setMuted(form: FormData) {
  const me = await requireMe();
  const thread = String(form.get("thread"));
  if (!isId(thread)) return;
  await asUser(me.id, (q) => q(`insert into thread_reads (thread_id, user_id, muted) values ($1, auth.uid(), $2)
    on conflict (thread_id, user_id) do update set muted = excluded.muted`, [thread, form.get("on") === "1"]));
  revalidatePath(`/messages/${thread}`);
}

export async function startThread(form: FormData) {
  const me = await requireMe();
  const kind = String(form.get("kind"));
  const target = String(form.get("target") ?? "");
  if (!me.orgId || !["announcements", "team", "athlete"].includes(kind)) return;
  let id: string;
  try {
    const [r] = await asUser(me.id, (q) => q<{ id: string }>("select open_thread($1, $2, $3, $4) id",
      [me.orgId, kind, kind === "team" && isId(target) ? target : null, kind === "athlete" && isId(target) ? target : null]));
    id = r.id;
  } catch (e) {
    redirect(`/messages/new?error=${encodeURIComponent(dbMessage(e))}`);
  }
  redirect(`/messages/${id}`);
}

export type BroadcastState = { error?: string };

/** One message, personalised, into each chosen family's own conversation. Owners only. */
export async function sendBroadcast(_: BroadcastState, form: FormData): Promise<BroadcastState> {
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("roster.manage")) return { error: "Only owners can send to several families" };
  const ids = [...new Set(form.getAll("athlete").map(String).filter(isId))];
  const body = String(form.get("body") ?? "").trim();
  const saveAs = String(form.get("save_as") ?? "").trim();
  if (!ids.length) return { error: "Pick at least one family" };
  if (ids.length > 200) return { error: "Send to 200 families or fewer at a time" };
  if (!body) return { error: "Write a message first" };
  if (body.length > 1500) return { error: "Keep it under 1,500 characters" };
  const names = await asUser(me.id, (q) => q<{ id: string; first: string; full: string }>(
    "select id, first_name first, first_name || ' ' || last_name full from athletes where id = any($1::uuid[])", [ids]));
  const byId = new Map(names.map((n) => [n.id, n]));
  const threads: string[] = [];
  let skipped = 0;
  try {
    for (const id of ids) {
      const n = byId.get(id);
      if (!n) { skipped++; continue; }
      const text = body.replaceAll("{first_name}", n.first).replaceAll("{full_name}", n.full);
      const [r] = await asUser(me.id, (q) => q<{ id: string | null }>("select staff_broadcast($1, $2, $3) id", [me.orgId, id, text]));
      if (r?.id) threads.push(r.id); else skipped++;
    }
    if (saveAs.length >= 2) await asUser(me.id, (q) => q("insert into message_templates (org_id, title, body, created_by) values ($1, $2, $3, auth.uid())", [me.orgId, saveAs.slice(0, 60), body]));
  } catch (e) {
    return { error: `${dbMessage(e)}${threads.length ? ` (${threads.length} already sent)` : ""}` };
  }
  const h = await headers();
  const current = { proto: (h.get("x-forwarded-proto") ?? "https").split(",")[0].trim(), host: h.get("host") ?? "" };
  after(async () => { for (const t of threads) await alertThread(t, me.id, current).catch((e) => console.error("[messages] alert failed", e)); });
  redirect(`/messages?sent=${threads.length}&skipped=${skipped}`);
}

export async function deleteTemplate(form: FormData) {
  const me = await requireMe();
  const id = String(form.get("id"));
  if (!isId(id)) return;
  await asUser(me.id, (q) => q("delete from message_templates where id = $1", [id])).catch(() => undefined);
  revalidatePath("/messages/broadcast");
}

/** A parent opens (or returns to) their own conversation with the program. */
export async function messageProgram(form: FormData) {
  const me = await requireMe();
  const athlete = String(form.get("athlete") ?? ""), org = String(form.get("org") ?? "");
  if (!isId(athlete) || !isId(org)) return;
  let id: string;
  try {
    const [r] = await asUser(me.id, (q) => q<{ id: string }>("select family_open_thread($1, $2) id", [org, athlete]));
    id = r.id;
  } catch (e) {
    redirect(`/messages?error=${encodeURIComponent(dbMessage(e))}`);
  }
  redirect(`/messages/${id}`);
}

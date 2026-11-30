"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);

export async function createLicense(form: FormData) {
  const me = await requirePlatformAdmin();
  const org = form.get("org"), season = String(form.get("season") ?? "").trim().slice(0, 80);
  const list = Math.round(Number(form.get("list")) * 100);
  // Discount is dollars off, or a percent when the box ends in %.
  const raw = String(form.get("discount") ?? "").trim();
  const discount = !raw ? 0 : raw.endsWith("%") ? Math.round(list * Math.min(100, Math.max(0, Number(raw.slice(0, -1)))) / 100) : Math.round(Number(raw.replace(/^\$/, "")) * 100);
  const reason = String(form.get("reason") ?? "").trim().slice(0, 200);
  const expires = String(form.get("expires") ?? "") || null;
  if (!isId(org) || !season || !(list > 0) || Number.isNaN(discount)) redirect("/admin/licenses?error=" + encodeURIComponent("Pick a program, a season and an amount."));
  try { await asUser(me.id, (q) => q("select create_org_license($1, $2, $3, $4, $5, $6::date)", [org, season, list, discount, reason, expires])); }
  catch (e) { redirect(`/admin/licenses?error=${encodeURIComponent(dbMessage(e))}`); }
  revalidatePath("/admin/licenses");
  redirect("/admin/licenses");
}

export async function voidLicense(form: FormData) {
  const me = await requirePlatformAdmin();
  const id = form.get("id");
  if (!isId(id)) return;
  await asUser(me.id, (q) => q("select void_org_license($1)", [id]));
  revalidatePath("/admin/licenses");
}

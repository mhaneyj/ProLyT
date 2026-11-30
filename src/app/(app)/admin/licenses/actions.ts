"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);

export async function createLicense(form: FormData) {
  const me = await requirePlatformAdmin();
  const org = form.get("org"), season = String(form.get("season") ?? "").trim().slice(0, 80);
  const cents = Math.round(Number(form.get("dollars")) * 100);
  const expires = String(form.get("expires") ?? "") || null;
  if (!isId(org) || !season || !(cents > 0)) redirect("/admin/licenses?error=" + encodeURIComponent("Pick a program, a season and an amount."));
  try { await asUser(me.id, (q) => q("select create_org_license($1, $2, $3, $4::date)", [org, season, cents, expires])); }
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

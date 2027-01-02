"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePerm } from "@/lib/auth";
import { asService, asUser, dbMessage } from "@/lib/db";
import { headers } from "next/headers";
import { sendAnnouncement } from "@/lib/email";
import { programOrigin } from "@/lib/invite";

export type SendState = { ok?: string; error?: string };

const schema = z.object({
  token: z.guid(),
  subject: z.string().trim().min(3, "Add a subject").max(140),
  body: z.string().trim().min(10, "Write the message").max(8000),
  athletes: z.array(z.guid()).min(1, "Pick at least one family"),
  confirm: z.literal("on", { error: "Tick the box to confirm" }),
});

/** Send one email to the families picked. The owner's explicit confirm is the only thing that sends. */
export async function sendToFamilies(_: SendState, form: FormData): Promise<SendState> {
  const me = await requirePerm("billing.manage");
  const p = schema.safeParse({
    token: form.get("token"), subject: form.get("subject"), body: form.get("body"),
    athletes: form.getAll("athlete"), confirm: form.get("confirm") ?? undefined,
  });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the email" };
  const d = p.data;
  let rows: { email_id: string; email: string }[];
  try {
    rows = await asUser(me.id, (q) => q<{ email_id: string; email: string }>(
      "select * from begin_program_email($1, $2, $3, $4, $5::uuid[])", [me.orgId, d.token, d.subject, d.body, d.athletes]));
  } catch (e) {
    return { error: dbMessage(e) };
  }
  if (!rows.length) return { ok: "Already sent. This email went out once; it won't send twice." };
  const [org] = await asService((q) => q<{ name: string; slug: string; custom_domain: string | null }>("select name, slug, custom_domain from orgs where id = $1", [me.orgId]));
  // Families answer in the app, not by email: the email carries a "Message us in the app" button and no reply address.
  const h = await headers();
  const app = `${programOrigin(org, { proto: (h.get("x-forwarded-proto") ?? "https").split(",")[0].trim(), host: h.get("host") ?? "" })}/messages`;
  const delivered = await sendAnnouncement(rows.map((r) => r.email), d.subject, d.body, org.name, null, app);
  await asService((q) => q("select finish_program_email($1, $2)", [rows[0].email_id, delivered]));
  revalidatePath("/owner/email");
  return delivered === rows.length
    ? { ok: `Sent to ${delivered} ${delivered === 1 ? "address" : "addresses"}. Families reply in the app's Messages.` }
    : { error: `Sent to ${delivered} of ${rows.length} addresses. The email service refused the rest; try again in a few minutes.` };
}

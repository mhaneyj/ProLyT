"use server";
import { track } from "@/lib/track";
import { cookies } from "next/headers";
import { KID_COOKIE } from "@/lib/kid";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { ageOn } from "@/lib/domain/format";
import { stripeConfigured } from "@/lib/stripe";
import { currentOrgSlug } from "@/lib/org";
import { isShirtSize } from "@/lib/registrations";

const schema = z.object({
  first: z.string().trim().min(1, "Enter the athlete's first name"),
  last: z.string().trim().min(1, "Enter the athlete's last name"),
  birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the athlete's birth date"),
  grad_year: z.coerce.number().int().min(2026).max(2040).optional().or(z.literal("").transform(() => undefined)),
  position: z.string().trim().max(20).optional(),
  sport: z.string().trim().max(40).optional(),
  school: z.string().trim().max(120).optional(),
  plan: z.union([z.guid(), z.literal("")]).optional(),
  covered_team: z.union([z.guid(), z.literal("")]).optional(),
  emergency_name: z.string().trim().min(1, "Add an emergency contact"),
  emergency_phone: z.string().trim().min(7, "Add an emergency phone number"),
  allergies: z.string().trim().max(500).optional(),
  conditions: z.string().trim().max(500).optional(),
  signer: z.string().trim().min(2, "Type your full name to sign"),
  agree: z.literal("on", { error: "Agree to the participation terms and waiver" }),
  media: z.string().optional(),
  verify: z.string().optional(),
  commit: z.string().optional(),
  promo: z.string().optional(),
  sms: z.string().optional(),
  sms_phone: z.string().trim().max(30).optional(),
  guardian_phone: z.string().trim().min(7, "Add a parent or guardian phone number").max(30),
  street: z.string().trim().max(120).optional(),
  city: z.string().trim().max(60).optional(),
  state: z.string().trim().max(30).optional(),
  zip: z.string().trim().max(12).optional(),
  late_fee: z.string().optional(),
  shirt: z.string().optional(),
});

/** Programs with memberships have no free tier: the family must pick one to register. Checked on the server. */
async function requirePlan(q: <T>(sql: string, p?: unknown[]) => Promise<T[]>, orgId: string, plan: string | undefined) {
  if (plan) return;
  const [n] = await q<{ n: number }>("select count(*)::int n from plans where org_id = $1 and active", [orgId]);
  if ((n?.n ?? 0) > 0) throw new Error("Pick a membership to finish registering.");
}

/** If the program has a late fee and the family picked a paid package, they must tick the box. Checked on the server. */
async function requireLateFee(q: <T>(sql: string, p?: unknown[]) => Promise<T[]>, orgId: string, plan: string | undefined, ticked: string | undefined) {
  if (!plan) return;
  const [o] = await q<{ c: number | null }>("select late_fee_cents c from orgs where id = $1", [orgId]);
  if ((o?.c ?? 0) > 0 && ticked !== "on") throw new Error("Please agree to the late payment fee to choose a paid package.");
}

/** If the program has a commitment policy, the family must type I ACCEPT. Checked on the server, not just in the form. */
async function requireCommitment(q: <T>(sql: string, p?: unknown[]) => Promise<T[]>, orgId: string, typed: string | undefined) {
  const [o] = await q<{ x: string | null }>("select commitment_text x from orgs where id = $1", [orgId]);
  if (o?.x && !/^\s*i\s+accept\s*$/i.test(typed ?? "")) throw new Error("Type I ACCEPT to confirm the program commitment.");
}

function textOptInProblem(sms: string | undefined, phone: string | undefined) {
  return sms === "on" && (phone ?? "").replace(/\D/g, "").length < 10 ? "Enter a mobile number to receive texts, or uncheck the text box." : null;
}

export type RegisterState = { error?: string; values?: Record<string, string> };

export async function registerAthlete(prev: RegisterState, form: FormData): Promise<RegisterState> {
  const result = await register(form);
  // React clears the form after each submit; hand the answers back so nothing is lost on an error.
  if (result?.error) {
    const values = Object.fromEntries([...form.entries()].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v)]));
    return { error: result.error, values };
  }
  return result ?? {};
}

async function register(form: FormData): Promise<RegisterState | void> {
  const me = await requireMe();
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;

  const age = ageOn(d.birth);
  if (age < 5 || age > 19) return { error: "Check the birth date. Athletes must be 5 to 19." };
  if (age < 13 && d.verify !== "on") {
    return { error: "Athletes under 13 need you to confirm you are their parent or legal guardian." };
  }

  const smsProblem = textOptInProblem(d.sms, d.sms_phone);
  if (smsProblem) return { error: smsProblem };

  let athleteId: string;
  let wantsApp = false;
  try {
    athleteId = await asUser(me.id, async (q) => {
      const slug = await currentOrgSlug();
      const [org] = await q<{ id: string; app: boolean; shirt: boolean }>("select id, application_enabled app, shirt_included shirt from orgs where slug = $1", [slug]);
      if (!org) throw new Error("Program not found");
      if (org.shirt && !isShirtSize(d.shirt)) throw new Error("Choose a T-shirt size.");
      wantsApp = org.app;
      if (!d.covered_team) await requirePlan(q, org.id, d.plan || undefined);
      await requireCommitment(q, org.id, d.commit);
      await requireLateFee(q, org.id, d.plan || undefined, d.late_fee);
      const [r] = await q<{ id: string }>(
        `select register_athlete($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) id`,
        [org.id, d.first, d.last, d.birth, d.grad_year ?? null, d.position || null, d.school || null, d.covered_team ? null : d.plan || null, d.signer,
         d.media === "on", age < 13 && d.verify === "on", d.emergency_name, d.emergency_phone, d.allergies || null, d.conditions || null],
      );
      await q("select accept_program_policy($1, $2, $3)", [r.id, org.id, d.signer]);
      await q("select capture_parent_details($1, $2)", [d.signer, d.guardian_phone]);
      await q("select set_guardian_contact($1, $2, $3, $4, $5, $6)", [r.id, d.guardian_phone, d.street || null, d.city || null, d.state || null, d.zip || null]);
      if (d.plan) await q("select accept_late_fee($1, $2, $3)", [r.id, org.id, d.signer]);
      await q("select set_optional_consents($1, $2, null, $3, $4, $5, $6)", [r.id, org.id, d.promo === "on", d.sms === "on", d.sms_phone || null, d.signer]);
      if (org.shirt) await q("select set_shirt_size($1, $2, $3)", [r.id, org.id, d.shirt]);
      if (d.sport) await q("select set_athlete_sport($1, $2)", [r.id, d.sport]);
      if (d.covered_team) await q("select request_covered_team($1, $2)", [r.id, d.covered_team]);
      return r.id;
    });
  } catch (e) {
    return { error: dbMessage(e) };
  }

  revalidatePath("/", "layout"); // new program membership changes the header and menu
  // Show the new athlete on home, with a welcome
  (await cookies()).set(KID_COOKIE, athleteId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  await track("athlete_added", { userId: me.id, orgId: me.orgId, props: { via: "program" } });
  const after = stripeConfigured && me.features.payments && d.plan && !d.covered_team ? `/api/stripe/checkout?athlete_id=${athleteId}` : "/family?welcome=1";
  // Programs with a digital application send the family there next, then on to payment or home.
  redirect(wantsApp ? `/register/application?athlete=${athleteId}&next=${encodeURIComponent(after)}` : after);
}

const connectSchema = z.object({
  athlete: z.guid("Pick an athlete"),
  plan: z.union([z.guid(), z.literal("")]).optional(),
  signer: z.string().trim().min(2, "Type your full name to sign"),
  agree: z.literal("on", { error: "Agree to the program's terms and waiver" }),
  media: z.string().optional(),
  commit: z.string().optional(),
  promo: z.string().optional(),
  sms: z.string().optional(),
  sms_phone: z.string().trim().max(30).optional(),
  guardian_phone: z.string().trim().max(30).optional(),
  street: z.string().trim().max(120).optional(),
  city: z.string().trim().max(60).optional(),
  state: z.string().trim().max(30).optional(),
  zip: z.string().trim().max(12).optional(),
  late_fee: z.string().optional(),
  shirt: z.string().optional(),
});

/** Connects an athlete who already has a ProLyt profile to this program. */
export async function connectAthlete(prev: RegisterState, form: FormData): Promise<RegisterState> {
  const me = await requireMe();
  const values = Object.fromEntries([...form.entries()].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v)]));
  const parsed = connectSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message, values };
  const d = parsed.data;
  const smsProblem = textOptInProblem(d.sms, d.sms_phone);
  if (smsProblem) return { error: smsProblem, values };
  let wantsApp = false;
  try {
    await asUser(me.id, async (q) => {
      const [org] = await q<{ id: string; app: boolean; shirt: boolean }>("select id, application_enabled app, shirt_included shirt from orgs where slug = $1", [await currentOrgSlug()]);
      if (!org) throw new Error("Program not found");
      if (org.shirt && !isShirtSize(d.shirt)) throw new Error("Choose a T-shirt size.");
      wantsApp = org.app && !(await q("select 1 from athlete_applications where athlete_id = $1 and org_id = $2 and completed_at is not null", [d.athlete, org.id])).length;
      await requirePlan(q, org.id, d.plan || undefined);
      await requireCommitment(q, org.id, d.commit);
      await requireLateFee(q, org.id, d.plan || undefined, d.late_fee);
      await q("select connect_athlete($1, $2, $3, $4, $5)", [org.id, d.athlete, d.plan || null, d.signer, d.media === "on"]);
      if (org.shirt) await q("select set_shirt_size($1, $2, $3)", [d.athlete, org.id, d.shirt]);
      await q("select accept_program_policy($1, $2, $3)", [d.athlete, org.id, d.signer]);
      if (d.plan) await q("select accept_late_fee($1, $2, $3)", [d.athlete, org.id, d.signer]);
      // Only touch contact details if the parent typed some; this never wipes what is already saved.
      if (d.guardian_phone || d.street || d.city || d.zip) {
        const [cur] = await q<{ p: string | null; s: string | null; c: string | null; st: string | null; z: string | null }>(
          "select guardian_phone p, guardian_street s, guardian_city c, guardian_state st, guardian_zip z from medical_notes where athlete_id = $1", [d.athlete]);
        await q("select set_guardian_contact($1, $2, $3, $4, $5, $6)", [d.athlete, d.guardian_phone || cur?.p || null, d.street || cur?.s || null, d.city || cur?.c || null, d.state || cur?.st || null, d.zip || cur?.z || null]);
      }
      await q("select set_optional_consents($1, $2, null, $3, $4, $5, $6)", [d.athlete, org.id, d.promo === "on", d.sms === "on", d.sms_phone || null, d.signer]);
    });
  } catch (e) {
    return { error: dbMessage(e), values };
  }
  revalidatePath("/", "layout");
  (await cookies()).set(KID_COOKIE, d.athlete, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  const after = stripeConfigured && me.features.payments && d.plan ? `/api/stripe/checkout?athlete_id=${d.athlete}` : "/family?welcome=1";
  redirect(wantsApp ? `/register/application?athlete=${d.athlete}&next=${encodeURIComponent(after)}` : stripeConfigured && me.features.payments && d.plan ? after : "/family?connected=1");
}

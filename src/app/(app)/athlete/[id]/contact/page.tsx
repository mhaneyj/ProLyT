import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { Card, Notice, Title } from "@/components/ui";
import { loadAthlete } from "../header";
import { saveContact } from "./actions";

export const metadata = { title: "Contact and emergency info" };
const input = "min-h-11 w-full rounded-md border border-[#333] bg-[#111] px-3 text-sm text-cream";

export default async function Contact({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await requireMe();
  const { a, switcher } = await loadAthlete(me, id, "/contact");
  // Row-level security decides who sees this: the family, and staff with the medical permission in this athlete's program.
  const [m] = await asUser(me.id, (q) => q<{ emergency_name: string; emergency_phone: string; allergies: string | null; conditions: string | null;
    gphone: string | null; street: string | null; city: string | null; st: string | null; zip: string | null }>(
    `select emergency_name, emergency_phone, allergies, conditions, guardian_phone gphone, guardian_street street, guardian_city city, guardian_state st, guardian_zip zip
     from medical_notes where athlete_id = $1`, [a.id]));
  const address = m ? [m.street, [m.city, m.st].filter(Boolean).join(", "), m.zip].filter(Boolean).join(" · ") : "";
  const row = (k: string, v: string | null | undefined) => (
    <div className="flex flex-col gap-0.5 border-b border-line py-2 last:border-0"><dt className="text-xs uppercase tracking-wide text-muted">{k}</dt><dd className="text-sm">{v || <span className="text-muted">Not given</span>}</dd></div>
  );
  return (
    <>
      {switcher}
      <Link href={`/athlete/${a.id}`} className="min-h-11 py-3 text-sm text-muted hover:text-cream">← {a.first_name}</Link>
      <Title sub="Only the family and this program's staff with medical access can see this.">Contact and emergency info</Title>
      {sp.ok ? <Notice tone="good">Saved.</Notice> : null}
      {sp.error ? <Notice tone="bad">{sp.error}</Notice> : null}
      {!m ? <Notice>Nothing is on file, or you don&apos;t have access to it.</Notice> : (
        <Card>
          <dl>
            {row("Emergency contact", m.emergency_name)}
            {row("Emergency phone", m.emergency_phone)}
            {row("Parent or guardian phone", m.gphone)}
            {row("Mailing address", address)}
            {row("Allergies", m.allergies)}
            {row("Medical notes", m.conditions)}
          </dl>
        </Card>
      )}
      {a.guardian ? (
        <Card>
          <h2 className="mb-2 font-cond text-[15px] font-extrabold uppercase tracking-[2px] text-soft">Update parent phone and address</h2>
          <form action={saveContact} className="flex flex-col gap-2">
            <input type="hidden" name="id" value={a.id} />
            <label className="text-xs text-soft">Phone<input name="phone" type="tel" autoComplete="tel" defaultValue={m?.gphone ?? ""} className={`${input} mt-1`} /></label>
            <label className="text-xs text-soft">Street<input name="street" autoComplete="street-address" defaultValue={m?.street ?? ""} className={`${input} mt-1`} /></label>
            <div className="grid grid-cols-5 gap-2">
              <label className="col-span-3 text-xs text-soft">City<input name="city" defaultValue={m?.city ?? ""} className={`${input} mt-1`} /></label>
              <label className="col-span-1 text-xs text-soft">State<input name="state" defaultValue={m?.st ?? ""} className={`${input} mt-1`} /></label>
              <label className="col-span-1 text-xs text-soft">ZIP<input name="zip" inputMode="numeric" defaultValue={m?.zip ?? ""} className={`${input} mt-1`} /></label>
            </div>
            <button className="min-h-11 rounded-md border-2 border-[#3a3a3a] text-sm font-bold hover:border-gold">Save</button>
          </form>
        </Card>
      ) : null}
    </>
  );
}

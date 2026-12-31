"use client";
import Link from "next/link";
const input = "min-h-12 w-full rounded-md border border-[#333] bg-[#111] px-3 text-cream";
const label = "mb-1.5 block text-sm text-soft";

/** Parent phone and mailing address. The phone is required on a new registration. */
export function GuardianContact({ values, required = false, idp = "g", label: text, children }: { values: Record<string, string>; required?: boolean; idp?: string; label?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <label htmlFor={`${idp}-phone`} className={label}>{text ?? "Parent or guardian phone"}{required ? "" : " (optional)"}</label>
        <input id={`${idp}-phone`} name="guardian_phone" type="tel" autoComplete="tel" defaultValue={values.guardian_phone} className={input} required={required} />
      </div>
      {children}
      <div>
        <label htmlFor={`${idp}-street`} className={label}>Mailing address (optional)</label>
        <input id={`${idp}-street`} name="street" autoComplete="street-address" defaultValue={values.street} className={input} />
      </div>
      <div className="grid grid-cols-5 gap-3">
        <div className="col-span-3"><label htmlFor={`${idp}-city`} className={label}>City</label><input id={`${idp}-city`} name="city" autoComplete="address-level2" defaultValue={values.city} className={input} /></div>
        <div className="col-span-1"><label htmlFor={`${idp}-state`} className={label}>State</label><input id={`${idp}-state`} name="state" autoComplete="address-level1" defaultValue={values.state} maxLength={30} className={input} /></div>
        <div className="col-span-1"><label htmlFor={`${idp}-zip`} className={label}>ZIP</label><input id={`${idp}-zip`} name="zip" autoComplete="postal-code" inputMode="numeric" defaultValue={values.zip} className={input} /></div>
      </div>
    </div>
  );
}

/** Shown when the program charges for extra sessions and a membership is chosen. Part of the fees and billing terms the family agrees to. */
export function ExtraSessionsNote({ cents }: { cents: number }) {
  const dollars = cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100);
  return (
    <div className="rounded-lg border border-line p-3 text-sm text-soft">
      <span className="font-semibold text-cream">Extra sessions:</span> sessions beyond your membership&apos;s weekly sessions are ${dollars} each, charged to your card on file. The first one in any 90 days is free.
      Sessions don&apos;t roll over to the next month; mark your athlete out in the app before a session and you get a make-up that month. <Link href="/legal/fees" target="_blank" className="underline">Read the fees and billing terms</Link>.
    </div>
  );
}

/** Shown only when the program has a late fee and a paid package is chosen. */
export function LateFeeBox({ cents, values, id = "late_fee" }: { cents: number; values: Record<string, string>; id?: string }) {
  const dollars = cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100);
  return (
    <label className="flex gap-3 rounded-lg border border-line p-3 text-sm text-soft">
      <input id={id} type="checkbox" name="late_fee" defaultChecked={values.late_fee === "on"} className="mt-0.5 size-5 flex-none accent-[var(--color-gold)]" />
      <span>I understand that any overdue or unpaid balances will be subject to a late payment fee of ${dollars} after the due date has passed. <Link href="/legal/fees" target="_blank" className="underline">Read the fees and billing terms</Link>.</span>
    </label>
  );
}

const box = "mt-0.5 size-5 flex-none accent-[var(--color-gold)]";

/** The optional permissions: promotional use and texts. (Photos for training is its own checkbox in each form.) */
export function OptionalConsents({ program, id, values }: { program: string; id: string; values: Record<string, string> }) {
  return (
    <>
      <label className="flex gap-3 text-sm text-soft">
        <input type="checkbox" name="promo" defaultChecked={values.promo === "on"} className={box} />
        <span>Optional: {program} may use my athlete&apos;s photos, video and name in its marketing, such as its website, social media and print. I can turn this off any time under Programs.</span>
      </label>
      <label className="flex gap-3 text-sm text-soft">
        <input type="checkbox" name="sms" defaultChecked={values.sms === "on"} className={box} />
        <span>Optional: {program} may text me about schedules and updates. Message and data rates may apply. I can turn this off any time under Programs.</span>
      </label>
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm text-soft">Mobile number for texts (only if you checked the box above)</label>
        <input id={id} name="sms_phone" type="tel" autoComplete="tel" defaultValue={values.sms_phone}
          className="min-h-12 w-full rounded-md border border-[#333] bg-[#111] px-3 text-cream" />
      </div>
    </>
  );
}

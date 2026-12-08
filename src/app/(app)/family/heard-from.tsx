import { HEARD_FROM } from "@/lib/domain/heard-from";
import { answerHeardFrom } from "./heard-actions";

/** One tap, asked once, so ProLyt knows which word of mouth is working. Skip hides it for good. */
export function HeardFrom() {
  return (
    <section aria-labelledby="heard-from" className="rounded-[14px] border border-line p-4">
      <h2 id="heard-from" className="text-[16px] font-semibold">How did you hear about ProLyt?</h2>
      <p className="mt-0.5 text-[13px] text-muted">One tap. It helps us reach more athletes.</p>
      <form action={answerHeardFrom} className="mt-3 flex flex-wrap gap-2">
        {HEARD_FROM.map(([v, label]) => (
          <button key={v} name="answer" value={v} className="min-h-10 rounded-full border border-line px-3.5 text-[13px] font-semibold hover:border-gold">{label}</button>
        ))}
        <button name="answer" value="skip" className="min-h-10 px-2 text-[13px] text-muted underline">Skip</button>
      </form>
    </section>
  );
}

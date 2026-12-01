import { SHIRT_SIZES } from "@/lib/registrations";

/** Shown only for programs whose registration includes a T-shirt. */
export function ShirtField({ id, value, className }: { id: string; value?: string; className: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm text-soft">T-shirt size</label>
      <select id={id} name="shirt" defaultValue={value ?? ""} className={className} required>
        <option value="" disabled>Choose a size…</option>
        {SHIRT_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <p className="mt-1 text-xs text-muted">Your registration includes a program T-shirt.</p>
    </div>
  );
}

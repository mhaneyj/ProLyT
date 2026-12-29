/** Stripe won't start a delayed subscription less than 48 hours out. The extra hour covers clock drift and a slow click. */
const STRIPE_MIN_DELAY = 49 * 3600;

/**
 * When the first monthly payment is taken, in Unix seconds, for a program that starts billing on a set date (midnight Pacific).
 * Null once that date has passed: billing then starts at checkout. A family that signs up in the last two days before it is
 * charged as soon after it as Stripe allows (a day or two later), never before it.
 */
export function firstBillingAt(billFrom: string | null, now = Date.now()): number | null {
  if (!billFrom) return null;
  const start = Math.floor(Date.parse(`${billFrom}T08:00:00Z`) / 1000);
  const at = Math.floor(now / 1000);
  return start > at ? Math.max(start, at + STRIPE_MIN_DELAY) : null;
}

export const billingDay = (at: number) =>
  new Date(at * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

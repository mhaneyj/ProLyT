// ProLyt's one platform fee, in basis points (5% = 500), on top of Stripe's processing.
// The program chooses who covers it: the program (taken out of its payout) or the family (added to their total).
export const PLATFORM_FEE_BPS = Math.max(0, Math.min(1000, Number(process.env.PLATFORM_FEE_BPS ?? 500)));
export const feePercent = () => `${(PLATFORM_FEE_BPS / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

/** Fee on a price, and what the family pays. */
export function priceWithFee(baseCents: number, paidBy: "program" | "family", bps = PLATFORM_FEE_BPS) {
  const fee = Math.round((baseCents * bps) / 10000);
  return { feeCents: fee, totalCents: paidBy === "family" ? baseCents + fee : baseCents };
}

/** ProLyt's share of an amount already charged (used for monthly renewals). */
export function feeOfCharged(chargedCents: number, paidBy: "program" | "family", bps = PLATFORM_FEE_BPS) {
  return paidBy === "family" ? Math.round((chargedCents * bps) / (10000 + bps)) : Math.round((chargedCents * bps) / 10000);
}

/**
 * Stripe's card fee on a charge: 2.9% + 30 cents for US cards. Used only when Stripe's actual fee wasn't recorded
 * on the payment. It is charged to ProLyt's account, so the weekly settlement passes it on to the program.
 */
export const estimateProcessingCents = (chargedCents: number) => (chargedCents > 0 ? Math.round(chargedCents * 0.029) + 30 : 0);

/** ProLyt's cut of a subscription invoice as a percent of what the family is charged (Stripe's application_fee_percent). */
export function applicationFeePercent(paidBy: "program" | "family", bps = PLATFORM_FEE_BPS) {
  const pct = paidBy === "family" ? (bps / (10000 + bps)) * 100 : bps / 100;
  return Math.round(pct * 100) / 100;
}

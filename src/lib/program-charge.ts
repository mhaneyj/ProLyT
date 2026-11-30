import "server-only";
import { asService } from "./db";
export { applicationFeePercent } from "./fees";

export type ProgramCharge = { direct: boolean; account: string | null; ready: boolean };

/**
 * How a program takes family payments. A "direct" program is the seller: the charge is made on its own Stripe account and
 * ProLyt takes an application fee. It can take payments only once that account has finished Stripe's setup (`ready`).
 */
export async function programCharge(orgId: string): Promise<ProgramCharge> {
  const [o] = await asService((q) => q<{ payment_model: string; stripe_account_id: string | null; payouts_enabled: boolean }>(
    "select payment_model, stripe_account_id, payouts_enabled from orgs where id = $1", [orgId]));
  const direct = o?.payment_model === "direct";
  return { direct, account: direct ? o?.stripe_account_id ?? null : null, ready: !direct || Boolean(o?.stripe_account_id && o.payouts_enabled) };
}

/** Stripe request options that put a charge on the program's own account. Empty for the older platform flow. */
export const onAccount = (c: ProgramCharge) => (c.direct && c.account ? { stripeAccount: c.account } : undefined);

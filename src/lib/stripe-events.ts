/**
 * The subscription an invoice belongs to. Older Stripe API versions put it on `invoice.subscription`; newer ones
 * (2025-03-31 "basil" and later, the default for new accounts) moved it to `invoice.parent.subscription_details.subscription`.
 * Reading only the old field meant renewals were silently never recorded, so no program would be paid.
 */
export function invoiceSubscriptionId(inv: unknown): string | null {
  const i = inv as { subscription?: string | { id?: string } | null; parent?: { subscription_details?: { subscription?: string | { id?: string } | null } | null } | null };
  const v = i.subscription ?? i.parent?.subscription_details?.subscription ?? null;
  return typeof v === "string" ? v : v?.id ?? null;
}


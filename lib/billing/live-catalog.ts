// Verified Stripe Live catalog, 2026-12-13. Server-side use only.
// Free access is provisioned locally; never create a paid checkout for free.
export const LIVE_CATALOG = {
  free: { priceId: 'price_1Twb4q6wG7X6hawPY7ooVRss', amountSatang: 0 },
  growth: { priceId: 'price_1Twb7c6wG7X6hawPpNbYReIw', amountSatang: 149000 },
  advanced: { priceId: 'price_1TwbDj6wG7X6hawPcvlhbkzC', amountSatang: 590000 },
} as const;
export type PaidPlan = 'growth' | 'advanced';
export function resolvePaidPlan(plan: unknown) {
  if (plan !== 'growth' && plan !== 'advanced') throw new Error('Invalid paid plan');
  return LIVE_CATALOG[plan];
}
export const BILLING_CURRENCY = 'thb';
export const BILLING_INTERVAL = 'month';
// Release gate: validate tax treatment, authenticated ownership, webhook fulfillment,
// sandbox price mapping and production deployment before enabling live checkout.

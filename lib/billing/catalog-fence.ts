// B24 only. Runtime config is server-side and intentionally disabled until reviewed.
// Historical catalog entries belonged to CEO AI Thailand; never accept them here.
const rejectedPrices = new Set([
  'price_1Twb4q6wG7X6hawPY7ooVRss',
  'price_1Twb7c6wG7X6hawPpNbYReIw',
  'price_1TwbDj6wG7X6hawPcvlhbkzC',
])
const rejectedProducts = new Set(['prod_UwU2c4x87wxRK8', 'prod_UwU5x3CSeobxwu', 'prod_UwUCvTnK6Q8KjQ'])
export const PROJECT_MARKER = 'business24steps'
export type PaidPlan = 'growth' | 'advanced'
type Env = Record<string, string | undefined>
export type Catalog = { live: boolean; account: string; plan: PaidPlan; priceId: string; productId: string; amount: number; gross: number; interval: "month" | "year"; tax: "inclusive" | "exclusive" }
const validId = (id: string | undefined, prefix: string): id is string => !!id && id.startsWith(prefix) && /^[A-Za-z0-9_]+$/.test(id)

export function readCatalog(env: Env, live: boolean, plan: unknown): Catalog | null {
  if (plan !== 'growth' && plan !== 'advanced') return null
  const lane = live ? 'LIVE' : 'TEST'
  const gate = live ? 'BILLING_LIVE_CATALOG_VERIFIED' : 'BILLING_QA_CATALOG_VERIFIED'
  if (env[gate] !== 'true') return null
  const p = plan.toUpperCase()
  const account = env['STRIPE_' + lane + '_ACCOUNT_ID']
  const priceId = env['STRIPE_' + lane + '_' + p + '_PRICE_ID']
  const productId = env['STRIPE_' + lane + '_' + p + '_PRODUCT_ID']
  if (!validId(account, 'acct_') || !validId(priceId, 'price_') || !validId(productId, 'prod_') ||
      rejectedPrices.has(priceId) || rejectedProducts.has(productId)) return null
  const other = plan === 'growth' ? 'ADVANCED' : 'GROWTH'
  if (priceId === env['STRIPE_' + lane + '_' + other + '_PRICE_ID'] ||
      productId === env['STRIPE_' + lane + '_' + other + '_PRODUCT_ID']) return null
  // No legacy amounts or intervals are defaults: the financial contract is reviewed separately.
  const cents = env['STRIPE_' + lane + '_' + p + '_AMOUNT_SATANG']
  const interval = env['STRIPE_' + lane + '_' + p + '_INTERVAL']
  const tax = env['BILLING_' + (live ? 'LIVE' : 'QA') + '_VAT_TREATMENT']
  const taxGate = live ? 'BILLING_LIVE_TAX_VERIFIED' : 'BILLING_QA_TAX_VERIFIED'
  if (!cents || !/^[1-9][0-9]{0,8}$/.test(cents) || (interval !== 'month' && interval !== 'year') ||
      (tax !== 'inclusive' && tax !== 'exclusive') || env[taxGate] !== 'true') return null
  const amount = Number(cents)
  return { live, account, plan, priceId, productId, amount, gross: tax === 'inclusive' ? amount : amount + Math.round(amount * 7 / 100), interval, tax }
}

type StripePrice = {id?: string; livemode?: boolean; active?: boolean; product?: string; currency?: string; unit_amount?: number; type?: string; billing_scheme?: string; tax_behavior?: string; recurring?: {interval?: string; interval_count?: number; usage_type?: string}; transform_quantity?: unknown; custom_unit_amount?: unknown}
type StripeProduct = {id?: string; livemode?: boolean; active?: boolean; metadata?: Record<string, string>}
export function priceMatches(c: Catalog, p: StripePrice, allowUnspecified = false): boolean {
  return p.id === c.priceId && p.livemode === c.live && p.active === true && p.product === c.productId &&
    p.currency === 'thb' && p.unit_amount === c.amount && p.type === 'recurring' && p.billing_scheme === 'per_unit' &&
    !p.transform_quantity && !p.custom_unit_amount && p.recurring?.interval === c.interval &&
    p.recurring?.interval_count === 1 && p.recurring?.usage_type === 'licensed' &&
    (p.tax_behavior === c.tax || (allowUnspecified && p.tax_behavior === 'unspecified'))
}
export function productMatches(c: Catalog, p: StripeProduct): boolean {
  return p.id === c.productId && p.livemode === c.live && p.active === true &&
    p.metadata?.btc_project === PROJECT_MARKER && p.metadata?.btc_plan === c.plan
}
type Reader = (path: string) => Promise<unknown>
export async function verifyCatalog(c: Catalog, read: Reader, allowUnspecified = false): Promise<boolean> {
  try {
    const account = await read('account') as {id?: string}
    if (account?.id !== c.account) return false
    const price = await read('prices/' + c.priceId) as StripePrice
    if (!priceMatches(c, price, allowUnspecified)) return false
    return productMatches(c, await read('products/' + c.productId) as StripeProduct)
  } catch { return false }
}

import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { readCatalog, verifyCatalog, priceMatches, PROJECT_MARKER } from '@/lib/billing/catalog-fence'

export const runtime = 'edge'
const reply = (status: number) => NextResponse.json({ received: status === 200 }, { status })

async function verify(raw: string, header: string, secret: string) {
  const parts = header.split(',')
  const ts = parts.find(p => p.startsWith('t='))?.slice(2)
  if (!ts || !/^\d+$/.test(ts) || Math.abs(Date.now()/1000 - Number(ts)) > 300) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), {name:'HMAC',hash:'SHA-256'},false,['verify'])
  for (const part of parts.filter(p => p.startsWith('v1='))) {
    const hex = part.slice(3)
    if (!/^[a-f0-9]{64}$/i.test(hex)) continue
    const sig = Uint8Array.from(hex.match(/../g)!, x => parseInt(x,16))
    if (await crypto.subtle.verify('HMAC',key,sig,new TextEncoder().encode(ts+'.'+raw))) return true
  }
  return false
}

export async function POST(request: Request) {
  const live = process.env.BILLING_MODE === 'live'
  const sandbox = (process.env.BILLING_MODE === 'sandbox' || process.env.BILLING_MODE === 'test') && process.env.VERCEL_ENV !== 'production'
  const key = process.env.STRIPE_SECRET_KEY
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  const project = live ? process.env.BILLING_LIVE_SUPABASE_URL : process.env.BILLING_QA_SUPABASE_URL
  const service = live ? process.env.BILLING_LIVE_SERVICE_ROLE_KEY : process.env.BILLING_QA_SERVICE_ROLE_KEY
  const enabled = live ? process.env.VERCEL_ENV === 'production' && process.env.BILLING_LIVE_WEBHOOK_ENABLED === 'true' : sandbox && process.env.BILLING_SANDBOX_ENABLED === 'true'
  const vatId = live ? process.env.STRIPE_LIVE_VAT_RATE_ID : process.env.STRIPE_TEST_VAT_RATE_ID
  if (!enabled || !vatId || !key?.startsWith(live ? 'sk_live_' : 'sk_test_') ||
      !secret?.startsWith('whsec_') || project !== (live ? 'https://vilpnuccpcxhathttzuh.supabase.co' : 'https://cujtebhtiayeeqndesxh.supabase.co') ||
      project !== process.env.NEXT_PUBLIC_SUPABASE_URL || !service) return reply(503)
  const raw = await request.text()
  if (!(await verify(raw,request.headers.get('stripe-signature') ?? '',secret))) return reply(400)
  try {
    const event = JSON.parse(raw)
    if (event.livemode !== live || !/^evt_[a-zA-Z0-9]+$/.test(event.id)) return reply(400)
    const object = event.data?.object
    let id: unknown
    if (['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted'].includes(event.type)) id = object?.id
    else if (['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) id = object?.subscription
    else if (['invoice.paid','invoice.payment_failed'].includes(event.type)) id = object?.parent?.subscription_details?.subscription ?? object?.subscription
    else return reply(200)
    if (typeof id !== 'string' || !/^sub_[a-zA-Z0-9]+$/.test(id)) return reply(400)
    const headers = {Authorization:'Bearer '+key}
    const reader = async (path: string) => {
      const response = await fetch('https://api.stripe.com/v1/'+path,{headers,cache:'no-store'})
      if (!response.ok) throw new Error('Stripe readback failed')
      return response.json()
    }
    // Prove the account before fetching subscription data. A shared company merchant
    // is acceptable only when the catalog and metadata are explicitly isolated.
    const configuredAccount = live ? process.env.STRIPE_LIVE_ACCOUNT_ID : process.env.STRIPE_TEST_ACCOUNT_ID
    if (!configuredAccount || (event.account && event.account !== configuredAccount) || (await reader('account')).id !== configuredAccount) return reply(400)
    const response = await fetch('https://api.stripe.com/v1/subscriptions/'+id+'?expand[]=latest_invoice',{headers,cache:'no-store'})
    if (!response.ok) return reply(502)
    const sub = await response.json()
    const member = sub.metadata?.member_id
    const item = sub.items?.data?.[0]
    const price = item?.price
    // Account-wide events for other projects must not mutate B24.
    if (sub.metadata?.btc_project !== PROJECT_MARKER) return reply(200)
    const catalog = readCatalog(process.env, live, sub.metadata?.btc_plan)
    if (!catalog) return reply(503)
    const plan = catalog.plan
    const allowUnspecified = (live ? process.env.BILLING_LIVE_MANUAL_TAX_UNSPECIFIED_VERIFIED : process.env.BILLING_QA_MANUAL_TAX_UNSPECIFIED_VERIFIED) === 'true'
    if (sub.livemode !== live || sub.id !== id || typeof member !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(member) ||
        typeof sub.customer !== 'string' || sub.items?.data?.length !== 1 || item.quantity !== 1 ||
        !price || !priceMatches(catalog, price, allowUnspecified) ||
        !await verifyCatalog(catalog, reader, allowUnspecified)) return reply(400)
    const end = item.current_period_end ?? sub.current_period_end
    if (!Number.isFinite(end)) return reply(400)
    const rates = sub.default_tax_rates
    const taxMatches = Array.isArray(rates) && rates.length === 1 && rates[0]?.id === vatId && rates[0]?.percentage === 7 && rates[0]?.inclusive === (catalog.tax === 'inclusive')
    const invoice = sub.latest_invoice
    const expected = catalog.gross
    const active = taxMatches && invoice?.currency === 'thb' && invoice?.amount_paid === expected && invoice?.total === expected && sub.status === 'active' && sub.latest_invoice?.status === 'paid' && end > Date.now()/1000
    const db = createClient(project,service,{auth:{persistSession:false,autoRefreshToken:false}})
    const {error} = await db.rpc('b24_apply_stripe_event',{p_event:event.id,p_member:member,p_customer:sub.customer,p_subscription:id,p_plan:plan,p_status:active?'active':'inactive',p_until:new Date(end*1000).toISOString()})
    return reply(error ? 500 : 200)
  } catch { return reply(500) }
}

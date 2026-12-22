import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { readCatalog, verifyCatalog, PROJECT_MARKER } from '@/lib/billing/catalog-fence'

export const runtime = 'edge'

export async function POST(request: Request) {
  const live = process.env.BILLING_MODE === 'live'
  const sandbox = (process.env.BILLING_MODE === 'sandbox' || process.env.BILLING_MODE === 'test') && process.env.VERCEL_ENV !== 'production'
  const key = process.env.STRIPE_SECRET_KEY
  const origin = live ? process.env.BILLING_LIVE_ORIGIN : process.env.BILLING_QA_ORIGIN
  const project = live ? process.env.BILLING_LIVE_SUPABASE_URL : process.env.BILLING_QA_SUPABASE_URL
  const expectedProject = live ? 'https://vilpnuccpcxhathttzuh.supabase.co' : 'https://cujtebhtiayeeqndesxh.supabase.co'
  const enabled = live ? process.env.VERCEL_ENV === 'production' && process.env.BILLING_LIVE_ACCEPTANCE_VERIFIED === 'true' && process.env.BILLING_LIVE_ENABLED === 'true' : sandbox && process.env.BILLING_SANDBOX_ENABLED === 'true'
  if (!enabled || !key?.startsWith(live ? 'sk_live_' : 'sk_test_') ||
      !origin || !project || project !== process.env.NEXT_PUBLIC_SUPABASE_URL || project !== expectedProject) {
    return NextResponse.json({ error: 'Checkout disabled' }, { status: 503 })
  }
  if (request.headers.get('origin') !== origin) return NextResponse.json({error:'Forbidden'}, {status:403})
  const store = await cookies()
  const supabase = createServerClient(project, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => store.getAll(), setAll: (values) => values.forEach(({name,value,options}) => store.set(name,value,options)) }
  })
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user || user.is_anonymous) return NextResponse.json({error:'Unauthorized'}, {status:401})
  const body = await request.json().catch(() => null)
  if (!body || !['growth','advanced'].includes(body.plan) || typeof body.attemptId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.attemptId)) {
    return NextResponse.json({error:'Invalid checkout request'}, {status:400})
  }
  const catalog = readCatalog(process.env, live, body.plan)
  if (!catalog) return NextResponse.json({error:'Business 24 Steps catalog not approved'}, {status:503})
  const price = catalog.priceId
  const headers = { Authorization: 'Bearer '+key }
  const reader = async (path: string) => {
    const response = await fetch('https://api.stripe.com/v1/'+path,{headers,cache:'no-store'})
    if (!response.ok) throw new Error('Stripe readback failed')
    return response.json()
  }
  const allowUnspecified = (live ? process.env.BILLING_LIVE_MANUAL_TAX_UNSPECIFIED_VERIFIED : process.env.BILLING_QA_MANUAL_TAX_UNSPECIFIED_VERIFIED) === 'true'
  if (!await verifyCatalog(catalog, reader, allowUnspecified)) {
    return NextResponse.json({error:'Business 24 Steps catalog validation failed'}, {status:503})
  }
  const vatId = live ? process.env.STRIPE_LIVE_VAT_RATE_ID : process.env.STRIPE_TEST_VAT_RATE_ID
  if (!vatId || !/^txr_[a-zA-Z0-9]+$/.test(vatId)) return NextResponse.json({error:'VAT configuration missing'}, {status:503})
  const vatResponse = await fetch('https://api.stripe.com/v1/tax_rates/'+vatId,{headers,cache:'no-store'})
  const vat = await vatResponse.json()
  if (!vatResponse.ok || vat.livemode !== live || vat.active !== true || vat.inclusive !== (catalog.tax === 'inclusive') || vat.percentage !== 7 || vat.country !== 'TH') {
    return NextResponse.json({error:'VAT validation failed'}, {status:503})
  }
  // Require a separately verified fulfillment deployment before creating sessions.
  if ((live ? process.env.BILLING_LIVE_FULFILLMENT_VERIFIED : process.env.BILLING_QA_FULFILLMENT_VERIFIED) !== 'true') return NextResponse.json({error:'Fulfillment not ready'}, {status:503})
  const params = new URLSearchParams({
    mode:'subscription', 'line_items[0][price]':price, 'line_items[0][quantity]':'1',
    'subscription_data[default_tax_rates][0]':vatId, 'automatic_tax[enabled]':'false',
    billing_address_collection:'required',
    client_reference_id:user.id, 'metadata[member_id]':user.id,
    'subscription_data[metadata][member_id]':user.id,
    'metadata[btc_project]':PROJECT_MARKER, 'metadata[btc_plan]':catalog.plan,
    'subscription_data[metadata][btc_project]':PROJECT_MARKER, 'subscription_data[metadata][btc_plan]':catalog.plan,
    success_url:origin+'/membership?checkout=returned',
    cancel_url:origin+'/membership?checkout=cancelled'
  })
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions',{
    method:'POST', headers:{...headers,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':(live ? 'business24-live-' : 'business24-qa-')+user.id+'-'+body.attemptId},body:params
  })
  const session = await res.json()
  if (!res.ok || session.amount_total !== catalog.gross || session.currency !== 'thb' || session.mode !== 'subscription' || session.client_reference_id !== user.id || session.metadata?.btc_project !== PROJECT_MARKER || session.metadata?.btc_plan !== catalog.plan || session.livemode !== live || typeof session.url !== 'string' || !session.url.startsWith('https://checkout.stripe.com/')) {
    return NextResponse.json({error:'Checkout unavailable'}, {status:502})
  }
  return NextResponse.json({url:session.url})
}

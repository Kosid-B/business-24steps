import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

export const runtime = 'edge'

export async function POST(request: Request) {
  // Live payments deliberately unavailable until production acceptance.
  const key = process.env.STRIPE_SECRET_KEY
  const origin = process.env.BILLING_QA_ORIGIN
  const project = process.env.BILLING_QA_SUPABASE_URL
  if (process.env.BILLING_SANDBOX_ENABLED !== 'true' || !key?.startsWith('sk_test_') ||
      !origin || !project || project !== process.env.NEXT_PUBLIC_SUPABASE_URL ||
      project !== 'https://cujtebhtiayeeqndesxh.supabase.co') {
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
  const price = body.plan === 'growth' ? process.env.STRIPE_TEST_GROWTH_PRICE_ID : process.env.STRIPE_TEST_ADVANCED_PRICE_ID
  if (!price || !/^price_[a-zA-Z0-9]+$/.test(price)) return NextResponse.json({error:'Price unavailable'}, {status:503})
  const headers = { Authorization: 'Bearer '+key }
  const checked = await fetch('https://api.stripe.com/v1/prices/'+price,{headers,cache:'no-store'})
  const p = await checked.json()
  if (!checked.ok || p.livemode !== false || !p.active || p.currency !== 'thb' ||
      p.unit_amount !== (body.plan === 'growth' ? 149000 : 590000) ||
      p.recurring?.interval !== 'month' || p.recurring?.interval_count !== 1) {
    return NextResponse.json({error:'Price validation failed'}, {status:503})
  }
  const vatId = process.env.STRIPE_TEST_VAT_RATE_ID
  if (!vatId || !/^txr_[a-zA-Z0-9]+$/.test(vatId)) return NextResponse.json({error:'VAT configuration missing'}, {status:503})
  const vatResponse = await fetch('https://api.stripe.com/v1/tax_rates/'+vatId,{headers,cache:'no-store'})
  const vat = await vatResponse.json()
  if (!vatResponse.ok || vat.livemode !== false || vat.active !== true || vat.inclusive !== false || vat.percentage !== 7 || vat.country !== 'TH') {
    return NextResponse.json({error:'VAT validation failed'}, {status:503})
  }
  // Require a separately verified fulfillment deployment before creating sessions.
  if (process.env.BILLING_QA_FULFILLMENT_VERIFIED !== 'true') return NextResponse.json({error:'Fulfillment not ready'}, {status:503})
  const params = new URLSearchParams({
    mode:'subscription', 'line_items[0][price]':price, 'line_items[0][quantity]':'1',
    'subscription_data[default_tax_rates][0]':vatId, 'automatic_tax[enabled]':'false',
    billing_address_collection:'required',
    client_reference_id:user.id, 'metadata[member_id]':user.id,
    'subscription_data[metadata][member_id]':user.id,
    success_url:origin+'/membership?checkout=returned',
    cancel_url:origin+'/membership?checkout=cancelled'
  })
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions',{
    method:'POST', headers:{...headers,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'business24-qa-'+user.id+'-'+body.attemptId},body:params
  })
  const session = await res.json()
  if (!res.ok || session.livemode !== false || typeof session.url !== 'string' || !session.url.startsWith('https://checkout.stripe.com/')) {
    return NextResponse.json({error:'Checkout unavailable'}, {status:502})
  }
  return NextResponse.json({url:session.url})
}

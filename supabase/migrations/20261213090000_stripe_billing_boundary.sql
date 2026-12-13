-- Additive migration: legacy members and billings remain unchanged.
create table public.ceo_stripe_customers (
 user_id uuid primary key references auth.users(id) on delete restrict,
 stripe_customer_id text not null unique,
 livemode boolean not null
);
create table public.ceo_stripe_entitlements (
 user_id uuid primary key references auth.users(id) on delete restrict,
 stripe_subscription_id text not null unique,
 plan text not null check (plan in ('growth','advanced')),
 status text not null,
 valid_until timestamptz not null,
 livemode boolean not null,
 updated_at timestamptz not null default now()
);
create table public.ceo_stripe_events (
 event_id text primary key,
 event_type text not null,
 livemode boolean not null,
 processed_at timestamptz not null default now()
);
alter table public.ceo_stripe_customers enable row level security;
alter table public.ceo_stripe_entitlements enable row level security;
alter table public.ceo_stripe_events enable row level security;
revoke all on public.ceo_stripe_customers, public.ceo_stripe_entitlements, public.ceo_stripe_events from anon, authenticated;
grant select on public.ceo_stripe_entitlements to authenticated;
grant select, insert, update, delete on public.ceo_stripe_customers, public.ceo_stripe_entitlements, public.ceo_stripe_events to service_role;
create policy ceo_entitlement_read_own on public.ceo_stripe_entitlements for select to authenticated using (auth.uid() = user_id);
-- No client mutation policies. Existing legacy membership requires separate audit.

-- Business 24 Steps only. Apply after verified backup/restore and target check.
-- Atomic, additive migration. Existing members and billings are not modified.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table public.b24_stripe_entitlements (
  member_id uuid primary key references auth.users(id),
  stripe_customer_id text not null unique,
  stripe_subscription_id text not null unique,
  plan text not null check (plan in ('growth','advanced')),
  status text not null,
  valid_until timestamptz not null,
  updated_at timestamptz not null default now()
);

create table public.b24_stripe_events (
  event_id text primary key,
  processed_at timestamptz not null default now()
);

alter table public.b24_stripe_entitlements enable row level security;
alter table public.b24_stripe_events enable row level security;

revoke all on public.b24_stripe_entitlements, public.b24_stripe_events from public, anon, authenticated;
grant select on public.b24_stripe_entitlements to authenticated;
grant select, insert, update on public.b24_stripe_entitlements, public.b24_stripe_events to service_role;
create policy b24_read_own on public.b24_stripe_entitlements
  for select to authenticated using ((select auth.uid()) = member_id);

create function public.b24_apply_stripe_event(
  p_event text, p_member uuid, p_customer text, p_subscription text,
  p_plan text, p_status text, p_until timestamptz
) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_member::text,0));
  insert into public.b24_stripe_events(event_id) values(p_event) on conflict do nothing;
  if not found then return false; end if;
  insert into public.b24_stripe_entitlements(
    member_id,stripe_customer_id,stripe_subscription_id,plan,status,valid_until
  ) values(p_member,p_customer,p_subscription,p_plan,p_status,p_until)
  on conflict(member_id) do update
    set plan=excluded.plan,status=excluded.status,valid_until=excluded.valid_until,updated_at=now()
  where b24_stripe_entitlements.stripe_customer_id=excluded.stripe_customer_id
    and b24_stripe_entitlements.stripe_subscription_id=excluded.stripe_subscription_id;
  if not found then raise exception 'subscription ownership conflict'; end if;
  return true;
end;
$$;
revoke all on function public.b24_apply_stripe_event(text,uuid,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.b24_apply_stripe_event(text,uuid,text,text,text,text,timestamptz) to service_role;
commit;

create function public.b24_apply_stripe_event(p_event text,p_member uuid,p_customer text,p_subscription text,p_plan text,p_status text,p_until timestamptz) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_member::text,0));
 insert into public.b24_stripe_events(event_id) values(p_event) on conflict do nothing;
 if not found then return false; end if;
 insert into public.b24_stripe_entitlements(member_id,stripe_customer_id,stripe_subscription_id,plan,status,valid_until)
 values(p_member,p_customer,p_subscription,p_plan,p_status,p_until)
 on conflict(member_id) do update set plan=excluded.plan,status=excluded.status,valid_until=excluded.valid_until,updated_at=now()
 where b24_stripe_entitlements.stripe_customer_id=excluded.stripe_customer_id and b24_stripe_entitlements.stripe_subscription_id=excluded.stripe_subscription_id;
 if not found then raise exception 'subscription ownership conflict'; end if;
 return true;
end; $$;
revoke all on function public.b24_apply_stripe_event(text,uuid,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.b24_apply_stripe_event(text,uuid,text,text,text,text,timestamptz) to service_role;
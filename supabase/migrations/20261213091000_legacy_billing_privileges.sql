-- Restrict legacy membership writes to non-billing fields.
-- Preserve existing rows, read policies and service-role payment processing.
revoke insert, update, delete on public.members from public, anon, authenticated;
revoke insert (plan,hours,plan_expires_at), update (plan,hours,plan_expires_at) on public.members from public, anon, authenticated;
grant insert (id,email,name,venture_name,state,updated_at) on public.members to authenticated;
grant update (email,name,venture_name,state,updated_at) on public.members to authenticated;
revoke insert, update, delete on public.billings from public, anon, authenticated;
revoke insert (plan,status,paid_at,expires_at), update (plan,status,paid_at,expires_at) on public.billings from public, anon, authenticated;
drop policy if exists "billings: insert own" on public.billings;
-- Existing admin UI must migrate privileged changes to a verified server endpoint.
-- JSON state remains untrusted and must never authorize paid features.

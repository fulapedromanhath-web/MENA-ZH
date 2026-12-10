-- MENA ZH migration 002: centralized role permissions.
-- Apply after 001_initial_schema.sql. This creates server-side authorization helpers.
-- Financial/inventory writes must still be implemented as validated RPCs; do not grant direct ledger writes.
create or replace function public.has_module_access(p_module text)
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((
    select case p.role
      when 'admin' then true
      when 'manager' then p_module = any(array['dashboard','sales','products','stock','purchases','employees','employee_credits','expenses','cash','transfers','reports','audit'])
      when 'cashier' then p_module = any(array['dashboard','sales','cash'])
      when 'seller' then p_module = any(array['dashboard','sales','products'])
      when 'stockkeeper' then p_module = any(array['dashboard','products','stock','purchases','transfers','reports'])
      when 'finance' then p_module = any(array['dashboard','employee_credits','expenses','cash','reports','audit'])
      else false end
    from public.profiles p where p.user_id = auth.uid() and p.active = true
  ), false);
$$;

create or replace function public.can_manage_store(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((
    select p.role = 'admin' or (p.store_id = p_store_id and s.company_id = p.company_id)
    from public.profiles p join public.stores s on s.id = p_store_id
    where p.user_id = auth.uid() and p.active = true
  ), false);
$$;

create or replace function public.has_action_access(p_action text)
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((
    select case p.role
      when 'admin' then true
      when 'manager' then p_action = any(array['sale','product','stock','purchase','credit','expense','cash','transfer'])
      when 'cashier' then p_action = any(array['sale','cash'])
      when 'seller' then p_action = 'sale'
      when 'stockkeeper' then p_action = any(array['product','stock','purchase','transfer'])
      when 'finance' then p_action = any(array['credit','expense','cash'])
      else false end
    from public.profiles p where p.user_id = auth.uid() and p.active = true
  ), false);
$$;

comment on function public.has_module_access(text) is 'MENA ZH: checks module-level role access. Must be used in RLS policies.';
comment on function public.can_manage_store(uuid) is 'MENA ZH: validates company and assigned-store scope.';
comment on function public.has_action_access(text) is 'MENA ZH: checks operation-level role access. Must be used in RPC functions.';

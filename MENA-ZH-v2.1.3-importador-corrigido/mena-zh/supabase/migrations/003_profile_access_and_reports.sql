-- MENA ZH migration 003: employee profile photos and store-scoped finance access.
-- Apply after migrations 001 and 002. Authentication passwords remain in Supabase Auth;
-- never store plaintext passwords in public tables.
alter table public.profiles add column if not exists avatar_url text;

-- Finance users are assigned to a store like other operational profiles.
alter table public.profiles drop constraint if exists profiles_check;
alter table public.profiles add constraint profiles_store_assignment_check
  check ((role = 'admin' and store_id is null) or (role <> 'admin' and store_id is not null));

create or replace function public.can_manage_store(p_store_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((
    select (p.role = 'admin' or p.store_id = p_store_id)
      and s.company_id = p.company_id
    from public.profiles p join public.stores s on s.id = p_store_id
    where p.user_id = auth.uid() and p.active = true
  ), false);
$$;

comment on column public.profiles.avatar_url is 'URL da fotografia de perfil do funcionário, armazenada num bucket privado ou público controlado.';
comment on function public.can_manage_store(uuid) is 'Administrador vê ambas as lojas; todos os restantes perfis ficam limitados à loja atribuída.';

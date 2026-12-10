-- MENA ZH 006: explicit store stock-loss register with transactional stock decrement.
create table if not exists public.stock_losses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  product_id uuid not null references public.products(id),
  quantity numeric(14,3) not null check(quantity>0),
  unit_cost numeric(14,2) not null check(unit_cost>=0),
  total_cost numeric(14,2) generated always as (quantity*unit_cost) stored,
  reason text not null,
  reported_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists idx_stock_losses_store_date on public.stock_losses(store_id,created_at desc);
alter table public.stock_losses enable row level security;
create policy "read stock losses by store" on public.stock_losses for select
using(company_id=public.current_company_id() and (public.is_company_admin() or store_id=public.current_store_id()));

create or replace function public.has_action_access(p_action text)
returns boolean language sql stable security definer set search_path=public
as $$
  select coalesce((select case p.role
    when 'admin' then true
    when 'manager' then p_action = any(array['sale','product','stock','purchase','loss','credit','expense','cash','transfer'])
    when 'cashier' then p_action = any(array['sale','cash'])
    when 'seller' then p_action = 'sale'
    when 'stockkeeper' then p_action = any(array['product','stock','purchase','loss','transfer'])
    when 'finance' then p_action = any(array['credit','expense','cash'])
    else false end from public.profiles p where p.user_id=auth.uid() and p.active=true),false);
$$;

create or replace function public.record_stock_loss(
  p_store_id uuid,p_product_id uuid,p_quantity numeric,p_reason text
) returns uuid language plpgsql security definer set search_path=public as $$
declare v_company uuid;v_cost numeric(14,2);v_balance numeric(14,3);v_loss_id uuid;
begin
  if auth.uid() is null or not public.has_action_access('loss') then raise exception 'Acesso negado'; end if;
  if p_quantity is null or p_quantity<=0 or length(trim(coalesce(p_reason,'')))=0 then raise exception 'Quantidade e motivo são obrigatórios'; end if;
  if not public.can_manage_store(p_store_id) then raise exception 'Loja não autorizada'; end if;
  select company_id,purchase_cost into v_company,v_cost from public.products where id=p_product_id and company_id=public.current_company_id() and active=true;
  if not found then raise exception 'Produto não encontrado'; end if;
  select quantity into v_balance from public.stock_balances where store_id=p_store_id and product_id=p_product_id for update;
  if not found or v_balance<p_quantity then raise exception 'Stock insuficiente para esta perda'; end if;
  update public.stock_balances set quantity=quantity-p_quantity,updated_at=now() where store_id=p_store_id and product_id=p_product_id;
  insert into public.stock_losses(company_id,store_id,product_id,quantity,unit_cost,reason,reported_by)
  values(v_company,p_store_id,p_product_id,p_quantity,v_cost,trim(p_reason),auth.uid()) returning id into v_loss_id;
  insert into public.stock_movements(company_id,store_id,product_id,movement_type,quantity,unit_cost,reference_type,reference_id,notes,performed_by)
  values(v_company,p_store_id,p_product_id,'loss_out',p_quantity,v_cost,'stock_loss',v_loss_id,trim(p_reason),auth.uid());
  insert into public.audit_logs(company_id,store_id,actor_user_id,action,entity_table,entity_id,details)
  values(v_company,p_store_id,auth.uid(),'stock_loss_recorded','stock_losses',v_loss_id,jsonb_build_object('product_id',p_product_id,'quantity',p_quantity,'unit_cost',v_cost));
  return v_loss_id;
end; $$;
revoke all on function public.record_stock_loss(uuid,uuid,numeric,text) from public;
grant execute on function public.record_stock_loss(uuid,uuid,numeric,text) to authenticated;

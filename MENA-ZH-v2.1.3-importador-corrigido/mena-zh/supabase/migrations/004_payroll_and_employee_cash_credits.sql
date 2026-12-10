-- MENA ZH 004: payroll and monetary employee advances/loans.
-- Apply after migrations 001-003. Payroll posting is server-side and idempotent per employee/month.

alter table public.profiles
  add column if not exists salary_base numeric(14,2) not null default 0 check (salary_base >= 0);

create table if not exists public.employee_cash_credits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  employee_user_id uuid not null references auth.users(id),
  credit_type text not null check (credit_type in ('cash_advance','cash_loan')),
  principal_amount numeric(14,2) not null check (principal_amount > 0),
  paid_amount numeric(14,2) not null default 0 check (paid_amount >= 0 and paid_amount <= principal_amount),
  reason text not null,
  status text not null default 'open' check (status in ('open','partially_paid','settled','cancelled')),
  authorized_by uuid references auth.users(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (store_id is not null)
);

create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  employee_user_id uuid not null references auth.users(id),
  period_start date not null,
  period_end date not null,
  currency char(3) not null default 'AOA' check(currency='AOA'),
  base_salary numeric(14,2) not null check(base_salary >= 0),
  allowances numeric(14,2) not null default 0 check(allowances >= 0),
  bonus numeric(14,2) not null default 0 check(bonus >= 0),
  product_credit_deduction numeric(14,2) not null default 0 check(product_credit_deduction >= 0),
  cash_credit_deduction numeric(14,2) not null default 0 check(cash_credit_deduction >= 0),
  other_deductions numeric(14,2) not null default 0 check(other_deductions >= 0),
  gross_pay numeric(14,2) generated always as (base_salary + allowances + bonus) stored,
  total_deductions numeric(14,2) generated always as (product_credit_deduction + cash_credit_deduction + other_deductions) stored,
  net_pay numeric(14,2) generated always as (base_salary + allowances + bonus - product_credit_deduction - cash_credit_deduction - other_deductions) stored,
  status text not null default 'calculated' check(status in ('calculated','approved','paid','void')),
  notes text,
  created_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique(employee_user_id, period_start),
  check(period_end >= period_start),
  check(product_credit_deduction + cash_credit_deduction + other_deductions <= base_salary + allowances + bonus)
);

create table if not exists public.payroll_credit_allocations (
  id uuid primary key default gen_random_uuid(),
  payroll_run_id uuid not null references public.payroll_runs(id) on delete cascade,
  credit_kind text not null check(credit_kind in ('product','cash')),
  product_credit_id uuid references public.employee_credits(id),
  cash_credit_id uuid references public.employee_cash_credits(id),
  amount numeric(14,2) not null check(amount > 0),
  created_at timestamptz not null default now(),
  check ((credit_kind='product' and product_credit_id is not null and cash_credit_id is null)
      or (credit_kind='cash' and cash_credit_id is not null and product_credit_id is null))
);

create index if not exists idx_cash_credits_employee on public.employee_cash_credits(employee_user_id, created_at desc);
create index if not exists idx_payroll_store_period on public.payroll_runs(store_id, period_start desc);
create index if not exists idx_payroll_employee_period on public.payroll_runs(employee_user_id, period_start desc);

alter table public.employee_cash_credits enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_credit_allocations enable row level security;

create policy "read cash credits within assigned store" on public.employee_cash_credits for select
using (company_id=public.current_company_id() and (public.is_company_admin() or store_id=public.current_store_id() or employee_user_id=auth.uid()));
create policy "admin finance read payroll" on public.payroll_runs for select
using (company_id=public.current_company_id() and (public.is_company_admin() or (public.current_role()='finance' and store_id=public.current_store_id()) or employee_user_id=auth.uid()));
create policy "payroll allocations visible with payroll" on public.payroll_credit_allocations for select
using (exists(select 1 from public.payroll_runs p where p.id=payroll_run_id and p.company_id=public.current_company_id()
  and (public.is_company_admin() or p.store_id=public.current_store_id() or p.employee_user_id=auth.uid())));

-- Create a single company and the two known store identities if not already provisioned.
insert into public.companies(name,legal_name)
select 'MENA ZH', 'MENA ZH' where not exists(select 1 from public.companies where name='MENA ZH');
insert into public.stores(company_id,code,name)
select c.id, x.code, x.name from public.companies c
cross join (values ('LG','Loja Grande'),('LP','Loja Pequena')) as x(code,name)
where c.name='MENA ZH' and not exists(select 1 from public.stores s where s.company_id=c.id and s.code=x.code);


create or replace function public.record_employee_cash_credit(
  p_employee_user_id uuid,
  p_store_id uuid,
  p_amount numeric,
  p_credit_type text,
  p_reason text
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare v_profile public.profiles%rowtype; v_id uuid;
begin
  if auth.uid() is null or not public.has_action_access('credit') then raise exception 'Acesso negado'; end if;
  if p_amount is null or p_amount <= 0 or p_credit_type not in ('cash_advance','cash_loan') or length(trim(coalesce(p_reason,'')))=0 then
    raise exception 'Dados do crédito inválidos';
  end if;
  select * into v_profile from public.profiles where user_id=p_employee_user_id and company_id=public.current_company_id() and active=true;
  if not found or v_profile.store_id <> p_store_id then raise exception 'Funcionário não pertence à loja indicada'; end if;
  if not public.is_company_admin() and p_store_id <> public.current_store_id() then raise exception 'Loja não autorizada'; end if;
  insert into public.employee_cash_credits(company_id,store_id,employee_user_id,credit_type,principal_amount,reason,authorized_by,created_by)
  values(v_profile.company_id,p_store_id,p_employee_user_id,p_credit_type,p_amount,trim(p_reason),auth.uid(),auth.uid()) returning id into v_id;
  insert into public.audit_logs(company_id,store_id,actor_user_id,action,entity_table,entity_id,details)
  values(v_profile.company_id,p_store_id,auth.uid(),'employee_cash_credit_created','employee_cash_credits',v_id,jsonb_build_object('employee_user_id',p_employee_user_id,'amount',p_amount,'credit_type',p_credit_type));
  return v_id;
end;
$$;
revoke all on function public.record_employee_cash_credit(uuid,uuid,numeric,text,text) from public;
grant execute on function public.record_employee_cash_credit(uuid,uuid,numeric,text,text) to authenticated;

-- Server-side payroll calculation. Only admin/finance can invoke; duplicate periods are rejected.
create or replace function public.process_employee_payroll(
  p_employee_user_id uuid,
  p_period_start date,
  p_period_end date,
  p_allowances numeric default 0,
  p_bonus numeric default 0,
  p_other_deductions numeric default 0,
  p_notes text default null
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare
  v_profile public.profiles%rowtype;
  v_payroll_id uuid;
  v_product_due numeric(14,2) := 0;
  v_cash_due numeric(14,2) := 0;
  v_available numeric(14,2);
  v_product_take numeric(14,2) := 0;
  v_cash_take numeric(14,2) := 0;
  v_take numeric(14,2);
  v_credit record;
begin
  if auth.uid() is null or public.current_role() not in ('admin','finance') then
    raise exception 'Acesso negado: apenas administração/financeiro pode processar payroll';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start
     or date_trunc('month',p_period_start)::date <> p_period_start
     or p_allowances < 0 or p_bonus < 0 or p_other_deductions < 0 then
    raise exception 'Período ou valores inválidos';
  end if;
  select * into v_profile from public.profiles where user_id=p_employee_user_id and company_id=public.current_company_id() and active=true for update;
  if not found then raise exception 'Funcionário não encontrado ou inativo'; end if;
  if not public.is_company_admin() and v_profile.store_id <> public.current_store_id() then
    raise exception 'Funcionário fora da loja autorizada';
  end if;
  if exists(select 1 from public.payroll_runs where employee_user_id=p_employee_user_id and period_start=p_period_start and status <> 'void') then
    raise exception 'A folha deste funcionário já existe para o período';
  end if;
  select coalesce(sum(total_amount-paid_amount),0) into v_product_due
    from public.employee_credits where employee_user_id=p_employee_user_id and store_id=v_profile.store_id and status in ('pending','approved','completed') and total_amount>paid_amount;
  select coalesce(sum(principal_amount-paid_amount),0) into v_cash_due
    from public.employee_cash_credits where employee_user_id=p_employee_user_id and store_id=v_profile.store_id and status in ('open','partially_paid') and principal_amount>paid_amount;
  v_available := v_profile.salary_base + p_allowances + p_bonus - p_other_deductions;
  if v_available < 0 then raise exception 'Descontos excedem o valor bruto'; end if;
  v_product_take := least(v_available,v_product_due);
  v_cash_take := least(greatest(v_available-v_product_take,0),v_cash_due);
  insert into public.payroll_runs(company_id,store_id,employee_user_id,period_start,period_end,base_salary,allowances,bonus,product_credit_deduction,cash_credit_deduction,other_deductions,notes,created_by)
  values(v_profile.company_id,v_profile.store_id,p_employee_user_id,p_period_start,p_period_end,v_profile.salary_base,p_allowances,p_bonus,v_product_take,v_cash_take,p_other_deductions,p_notes,auth.uid())
  returning id into v_payroll_id;

  v_available := v_product_take;
  for v_credit in select id,total_amount,paid_amount from public.employee_credits
    where employee_user_id=p_employee_user_id and store_id=v_profile.store_id and total_amount>paid_amount
    order by created_at,id for update loop
    exit when v_available <= 0;
    v_take := least(v_available,v_credit.total_amount-v_credit.paid_amount);
    update public.employee_credits set paid_amount=paid_amount+v_take,
      status=case when paid_amount+v_take>=total_amount then 'completed' else 'approved' end where id=v_credit.id;
    insert into public.payroll_credit_allocations(payroll_run_id,credit_kind,product_credit_id,amount) values(v_payroll_id,'product',v_credit.id,v_take);
    v_available := v_available-v_take;
  end loop;

  v_available := v_cash_take;
  for v_credit in select id,principal_amount,paid_amount from public.employee_cash_credits
    where employee_user_id=p_employee_user_id and store_id=v_profile.store_id and principal_amount>paid_amount
    order by created_at,id for update loop
    exit when v_available <= 0;
    v_take := least(v_available,v_credit.principal_amount-v_credit.paid_amount);
    update public.employee_cash_credits set paid_amount=paid_amount+v_take,
      status=case when paid_amount+v_take>=principal_amount then 'settled' else 'partially_paid' end where id=v_credit.id;
    insert into public.payroll_credit_allocations(payroll_run_id,credit_kind,cash_credit_id,amount) values(v_payroll_id,'cash',v_credit.id,v_take);
    v_available := v_available-v_take;
  end loop;
  insert into public.audit_logs(company_id,store_id,actor_user_id,action,entity_table,entity_id,details)
  values(v_profile.company_id,v_profile.store_id,auth.uid(),'payroll_calculated','payroll_runs',v_payroll_id,
    jsonb_build_object('employee_user_id',p_employee_user_id,'period_start',p_period_start,'period_end',p_period_end));
  return v_payroll_id;
end;
$$;
revoke all on function public.process_employee_payroll(uuid,date,date,numeric,numeric,numeric,text) from public;
grant execute on function public.process_employee_payroll(uuid,date,date,numeric,numeric,numeric,text) to authenticated;

create table if not exists public.employee_cash_credit_payments (
  id uuid primary key default gen_random_uuid(),
  credit_id uuid not null references public.employee_cash_credits(id),
  amount numeric(14,2) not null check(amount > 0),
  payment_method text not null,
  received_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.employee_cash_credit_payments enable row level security;
create policy "read own or assigned cash credit payments" on public.employee_cash_credit_payments for select
using (exists(select 1 from public.employee_cash_credits c where c.id=credit_id and c.company_id=public.current_company_id()
  and (public.is_company_admin() or c.store_id=public.current_store_id() or c.employee_user_id=auth.uid())));

create or replace function public.pay_employee_cash_credit(
  p_credit_id uuid, p_amount numeric, p_payment_method text
) returns void language plpgsql security definer set search_path=public as $$
declare v_credit public.employee_cash_credits%rowtype;
begin
  if auth.uid() is null or not public.has_action_access('credit') then raise exception 'Acesso negado'; end if;
  if p_amount is null or p_amount<=0 or length(trim(coalesce(p_payment_method,'')))=0 then raise exception 'Pagamento inválido'; end if;
  select * into v_credit from public.employee_cash_credits where id=p_credit_id and company_id=public.current_company_id() for update;
  if not found or (not public.is_company_admin() and v_credit.store_id<>public.current_store_id()) then raise exception 'Crédito não encontrado ou sem acesso'; end if;
  if p_amount>v_credit.principal_amount-v_credit.paid_amount then raise exception 'O pagamento excede o saldo'; end if;
  update public.employee_cash_credits set paid_amount=paid_amount+p_amount,
    status=case when paid_amount+p_amount>=principal_amount then 'settled' else 'partially_paid' end where id=p_credit_id;
  insert into public.employee_cash_credit_payments(credit_id,amount,payment_method,received_by) values(p_credit_id,p_amount,p_payment_method,auth.uid());
  insert into public.audit_logs(company_id,store_id,actor_user_id,action,entity_table,entity_id,details)
  values(v_credit.company_id,v_credit.store_id,auth.uid(),'employee_cash_credit_payment','employee_cash_credits',p_credit_id,jsonb_build_object('amount',p_amount,'method',p_payment_method));
end; $$;
revoke all on function public.pay_employee_cash_credit(uuid,numeric,text) from public;
grant execute on function public.pay_employee_cash_credit(uuid,numeric,text) to authenticated;

create or replace function public.set_payroll_run_status(p_payroll_id uuid,p_new_status text)
returns void language plpgsql security definer set search_path=public as $$
declare v_run public.payroll_runs%rowtype;
begin
  if auth.uid() is null or public.current_role()<>'admin' then raise exception 'Apenas a administração pode aprovar ou liquidar payroll'; end if;
  if p_new_status not in ('approved','paid','void') then raise exception 'Estado inválido'; end if;
  select * into v_run from public.payroll_runs where id=p_payroll_id and company_id=public.current_company_id() for update;
  if not found then raise exception 'Folha não encontrada'; end if;
  if v_run.status='paid' or v_run.status='void' then raise exception 'Esta folha já foi encerrada'; end if;
  if p_new_status='paid' and v_run.status<>'approved' then raise exception 'A folha precisa ser aprovada antes de ser liquidada'; end if;
  update public.payroll_runs set status=p_new_status,approved_by=case when p_new_status='approved' then auth.uid() else approved_by end,
    paid_at=case when p_new_status='paid' then now() else paid_at end where id=p_payroll_id;
  insert into public.audit_logs(company_id,store_id,actor_user_id,action,entity_table,entity_id,details)
  values(v_run.company_id,v_run.store_id,auth.uid(),'payroll_status_changed','payroll_runs',p_payroll_id,jsonb_build_object('from',v_run.status,'to',p_new_status));
end; $$;
revoke all on function public.set_payroll_run_status(uuid,text) from public;
grant execute on function public.set_payroll_run_status(uuid,text) to authenticated;

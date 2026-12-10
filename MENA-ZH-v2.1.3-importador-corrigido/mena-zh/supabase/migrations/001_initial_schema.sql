-- MENA ZH | Initial PostgreSQL schema
-- Execute in Supabase SQL Editor after creating a project.
create extension if not exists pgcrypto;

-- Re-entrant enum creation: keep existing types and their dependencies intact.
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'manager', 'cashier', 'seller', 'stockkeeper', 'finance');
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE public.stock_movement_type AS ENUM ('purchase_in', 'sale_out', 'employee_credit_out', 'transfer_in', 'transfer_out', 'adjustment_in', 'adjustment_out', 'loss_out', 'return_in');
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE public.document_status AS ENUM ('draft', 'pending', 'approved', 'rejected', 'completed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text,
  tax_number text,
  currency char(3) not null default 'AOA' check (currency = 'AOA'),
  created_at timestamptz not null default now()
);

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  code text not null,
  name text not null,
  address text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(company_id, code)
);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id),
  store_id uuid references public.stores(id),
  full_name text not null,
  role public.app_role not null default 'seller',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((role in ('admin','finance') and store_id is null) or role not in ('admin','finance'))
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null,
  parent_id uuid references public.categories(id),
  active boolean not null default true,
  unique(company_id, name)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  category_id uuid references public.categories(id),
  sku text not null,
  barcode text,
  name text not null,
  brand text,
  base_unit text not null check (base_unit in ('Unidade','Pacote','Caixa','Quilograma','Litro','Grama','Metro','Fardo','Saco')),
  units_per_pack numeric(14,3) not null default 1 check (units_per_pack > 0),
  purchase_cost numeric(14,2) not null default 0 check (purchase_cost >= 0),
  sale_price numeric(14,2) not null default 0 check (sale_price >= 0),
  manages_expiry boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(company_id, sku)
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null,
  phone text,
  tax_number text,
  address text,
  created_at timestamptz not null default now()
);

create table public.stock_balances (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  product_id uuid not null references public.products(id),
  quantity numeric(14,3) not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  unique(store_id, product_id)
);

create table public.product_lots (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  product_id uuid not null references public.products(id),
  lot_code text,
  expiry_date date,
  quantity_received numeric(14,3) not null check (quantity_received > 0),
  quantity_remaining numeric(14,3) not null check (quantity_remaining >= 0),
  created_at timestamptz not null default now()
);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  product_id uuid not null references public.products(id),
  lot_id uuid references public.product_lots(id),
  movement_type public.stock_movement_type not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_cost numeric(14,2) not null default 0,
  reference_type text,
  reference_id uuid,
  notes text,
  performed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  receipt_number text not null,
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  status public.document_status not null default 'completed',
  sold_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique(store_id, receipt_number),
  check (subtotal >= 0 and discount >= 0 and total >= 0)
);

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  unit_cost numeric(14,2) not null default 0,
  line_total numeric(14,2) not null check (line_total >= 0)
);

create table public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  method text not null check (method in ('Dinheiro','Transferência bancária','Multicaixa/TPA','Multicaixa Express')),
  amount numeric(14,2) not null check (amount > 0),
  reference text,
  created_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  category text not null,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text,
  document_reference text,
  status public.document_status not null default 'pending',
  registered_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.employee_credits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  employee_user_id uuid not null references auth.users(id),
  total_amount numeric(14,2) not null check (total_amount > 0),
  paid_amount numeric(14,2) not null default 0 check (paid_amount >= 0 and paid_amount <= total_amount),
  status public.document_status not null default 'pending',
  reason text,
  authorized_by uuid references auth.users(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.employee_credit_items (
  id uuid primary key default gen_random_uuid(),
  credit_id uuid not null references public.employee_credits(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) not null check (line_total >= 0)
);

create table public.employee_credit_payments (
  id uuid primary key default gen_random_uuid(),
  credit_id uuid not null references public.employee_credits(id),
  amount numeric(14,2) not null check (amount > 0),
  payment_method text not null,
  received_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  opened_by uuid not null references auth.users(id),
  closed_by uuid references auth.users(id),
  opening_amount numeric(14,2) not null default 0,
  expected_amount numeric(14,2),
  counted_amount numeric(14,2),
  difference_amount numeric(14,2),
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);

create table public.store_transfers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  source_store_id uuid not null references public.stores(id),
  destination_store_id uuid not null references public.stores(id),
  status public.document_status not null default 'pending',
  requested_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  received_by uuid references auth.users(id),
  notes text,
  created_at timestamptz not null default now(),
  check (source_store_id <> destination_store_id)
);

create table public.store_transfer_items (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.store_transfers(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity numeric(14,3) not null check (quantity > 0)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  store_id uuid references public.stores(id),
  actor_user_id uuid references auth.users(id),
  action text not null,
  entity_table text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_stock_movements_store_date on public.stock_movements(store_id, created_at desc);
create index idx_sales_store_date on public.sales(store_id, created_at desc);
create index idx_products_company_name on public.products(company_id, name);
create index idx_lots_expiry on public.product_lots(store_id, expiry_date) where quantity_remaining > 0;
create index idx_credits_employee on public.employee_credits(employee_user_id, created_at desc);

-- Security helpers. These read the signed-in user's own profile.
create or replace function public.current_company_id()
returns uuid language sql stable security definer set search_path = public
as $$ select company_id from public.profiles where user_id = auth.uid() and active = true $$;

create or replace function public.current_store_id()
returns uuid language sql stable security definer set search_path = public
as $$ select store_id from public.profiles where user_id = auth.uid() and active = true $$;

create or replace function public.current_role()
returns public.app_role language sql stable security definer set search_path = public
as $$ select role from public.profiles where user_id = auth.uid() and active = true $$;

create or replace function public.is_company_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_role() = 'admin', false) $$;

-- Enable RLS on all business tables. Policies are deliberately restrictive;
-- deploy only after the initial company, stores and user profiles are provisioned.
do $$ declare t text; begin
  foreach t in array array['companies','stores','profiles','categories','products','suppliers','stock_balances','product_lots','stock_movements','sales','sale_items','sale_payments','expenses','employee_credits','employee_credit_items','employee_credit_payments','cash_sessions','store_transfers','store_transfer_items','audit_logs'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Company scope policies
create policy "company members read own company" on public.companies for select using (id = public.current_company_id());
create policy "company admins update own company" on public.companies for update using (id = public.current_company_id() and public.is_company_admin()) with check (id = public.current_company_id());
create policy "members read company stores" on public.stores for select using (company_id = public.current_company_id());
create policy "admins manage stores" on public.stores for all using (company_id = public.current_company_id() and public.is_company_admin()) with check (company_id = public.current_company_id() and public.is_company_admin());
create policy "users read own profile or admin reads company" on public.profiles for select using (user_id = auth.uid() or (company_id = public.current_company_id() and public.is_company_admin()));
create policy "admins manage company profiles" on public.profiles for all using (company_id = public.current_company_id() and public.is_company_admin()) with check (company_id = public.current_company_id() and public.is_company_admin());

-- Store-level policies for operational records
create policy "company members read categories" on public.categories for select using (company_id = public.current_company_id());
create policy "admins manage categories" on public.categories for all using (company_id = public.current_company_id() and public.is_company_admin()) with check (company_id = public.current_company_id() and public.is_company_admin());
create policy "company members read products" on public.products for select using (company_id = public.current_company_id());
create policy "admins manage products" on public.products for all using (company_id = public.current_company_id() and public.is_company_admin()) with check (company_id = public.current_company_id() and public.is_company_admin());
create policy "company members read suppliers" on public.suppliers for select using (company_id = public.current_company_id());
create policy "admins manage suppliers" on public.suppliers for all using (company_id = public.current_company_id() and public.is_company_admin()) with check (company_id = public.current_company_id() and public.is_company_admin());

-- Helper pattern: managers see their assigned store; admin/finance see all company stores.
create policy "read stock by store" on public.stock_balances for select using (exists(select 1 from public.stores s where s.id=store_id and s.company_id=public.current_company_id()) and (public.is_company_admin() or public.current_role()='finance' or store_id=public.current_store_id()));
create policy "read lots by store" on public.product_lots for select using (exists(select 1 from public.stores s where s.id=store_id and s.company_id=public.current_company_id()) and (public.is_company_admin() or public.current_role()='finance' or store_id=public.current_store_id()));
create policy "read movements by store" on public.stock_movements for select using (company_id=public.current_company_id() and (public.is_company_admin() or public.current_role()='finance' or store_id=public.current_store_id()));
create policy "read sales by store" on public.sales for select using (company_id=public.current_company_id() and (public.is_company_admin() or public.current_role()='finance' or store_id=public.current_store_id()));
create policy "read expenses by store" on public.expenses for select using (company_id=public.current_company_id() and (public.is_company_admin() or public.current_role()='finance' or store_id=public.current_store_id()));
create policy "read credits by store or own" on public.employee_credits for select using (company_id=public.current_company_id() and (public.is_company_admin() or store_id=public.current_store_id() or employee_user_id=auth.uid()));
create policy "read cash sessions by store" on public.cash_sessions for select using (exists(select 1 from public.stores s where s.id=store_id and s.company_id=public.current_company_id()) and (public.is_company_admin() or store_id=public.current_store_id()));
create policy "read transfers company" on public.store_transfers for select using (company_id=public.current_company_id() and (public.is_company_admin() or source_store_id=public.current_store_id() or destination_store_id=public.current_store_id()));
create policy "read audit company" on public.audit_logs for select using (company_id=public.current_company_id() and public.is_company_admin());

-- NOTE: writes for sales, stock, credits, cash and transfers must be implemented
-- through validated PostgreSQL RPC functions in the next migration. Do not expose
-- direct client INSERT/UPDATE/DELETE policies for these ledger-like tables.

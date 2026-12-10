-- MENA ZH 005: private, auditable staging for full MariaDB backup snapshots.
-- Raw source rows are not financial ledger entries and must not be counted as such.

create table if not exists public.legacy_import_batches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  source_system text not null default 'MariaDB / MySqlBackup.NET',
  source_file_name text not null,
  source_sha256 text not null check(source_sha256 ~ '^[a-f0-9]{64}$'),
  source_dump_time timestamptz,
  source_server_version text,
  status text not null default 'queued' check(status in ('queued','loading','staged','validated','failed','rejected')),
  tables_seen integer not null default 0,
  rows_seen bigint not null default 0,
  rows_staged bigint not null default 0,
  error_summary text,
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.legacy_import_rows (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  import_batch_id uuid not null references public.legacy_import_batches(id) on delete cascade,
  last_seen_batch_id uuid not null references public.legacy_import_batches(id) on delete cascade,
  source_table text not null,
  source_key text not null,
  row_sha256 text not null check(row_sha256 ~ '^[a-f0-9]{64}$'),
  row_data jsonb not null,
  is_current_snapshot boolean not null default false,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique(store_id,source_table,source_key,row_sha256)
);

create index if not exists idx_legacy_rows_batch on public.legacy_import_rows(import_batch_id,source_table);
create index if not exists idx_legacy_rows_store_table on public.legacy_import_rows(store_id,source_table);
create index if not exists idx_legacy_batches_store_date on public.legacy_import_batches(store_id,created_at desc);

alter table public.legacy_import_batches enable row level security;
alter table public.legacy_import_rows enable row level security;
create policy "admin reads legacy import batches" on public.legacy_import_batches for select
using(company_id=public.current_company_id() and public.is_company_admin());
create policy "admin reads legacy import rows" on public.legacy_import_rows for select
using(company_id=public.current_company_id() and public.is_company_admin());
-- No browser writes are allowed. The importer uses a service-role key from a trusted local environment.
-- Keep first-seen batch immutable and only advance the last-seen markers for identical rows.
create or replace function public.stage_legacy_import_rows(p_rows jsonb)
returns integer language plpgsql security definer set search_path=public as $$
declare v_count integer;
begin
  if auth.role() <> 'service_role' then raise exception 'Only the trusted import service may stage legacy rows'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Batch inválido (máximo 500 linhas)'; end if;
  insert into public.legacy_import_rows(company_id,store_id,import_batch_id,last_seen_batch_id,source_table,source_key,row_sha256,row_data,last_seen_at)
  select x.company_id,x.store_id,x.import_batch_id,x.last_seen_batch_id,x.source_table,x.source_key,x.row_sha256,x.row_data,now()
  from jsonb_to_recordset(p_rows) as x(
    company_id uuid, store_id uuid, import_batch_id uuid, last_seen_batch_id uuid,
    source_table text, source_key text, row_sha256 text, row_data jsonb
  )
  on conflict(store_id,source_table,source_key,row_sha256) do update
    set last_seen_batch_id=excluded.last_seen_batch_id,last_seen_at=now();
  get diagnostics v_count = row_count;
  return v_count;
end; $$;
revoke all on function public.stage_legacy_import_rows(jsonb) from public, anon, authenticated;
grant execute on function public.stage_legacy_import_rows(jsonb) to service_role;

create or replace function public.finalize_legacy_import_batch(p_batch_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_store_id uuid;
begin
  if auth.role() <> 'service_role' then raise exception 'Only the trusted import service may finalize a batch'; end if;
  select store_id into v_store_id from public.legacy_import_batches where id=p_batch_id and status='loading';
  if v_store_id is null then raise exception 'Import batch not found or not loading'; end if;
  update public.legacy_import_rows set is_current_snapshot=(last_seen_batch_id=p_batch_id) where store_id=v_store_id;
end; $$;
revoke all on function public.finalize_legacy_import_batch(uuid) from public, anon, authenticated;
grant execute on function public.finalize_legacy_import_batch(uuid) to service_role;

-- Document-type classification is explicit: do not assume undocumented POS numeric codes.
create table if not exists public.legacy_document_type_map (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  source_document_type_id integer not null,
  classification text not null check(classification in ('sale','purchase','transfer','expense','revenue','ignored','unmapped')),
  description text,
  include_in_financial_reports boolean not null default false,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique(store_id,source_document_type_id)
);
alter table public.legacy_document_type_map enable row level security;
create policy "admins manage legacy document mappings" on public.legacy_document_type_map for all
using(company_id=public.current_company_id() and public.is_company_admin())
with check(company_id=public.current_company_id() and public.is_company_admin());

create or replace view public.legacy_document_headers_unmapped as
select r.company_id,r.store_id,r.source_key,r.row_sha256,r.last_seen_at,
  nullif(r.row_data->>'Id','')::bigint as source_document_id,
  nullif(r.row_data->>'DocumentTypeId','')::integer as document_type_id,
  nullif(r.row_data->>'IdShop','')::integer as source_shop_id,
  coalesce(nullif(r.row_data->>'CreationDate',''),nullif(r.row_data->>'OsDate','')) as source_document_date,
  nullif(r.row_data->>'Number','')::bigint as document_number,
  nullif(r.row_data->>'SerieId','')::integer as series_id,
  nullif(r.row_data->>'Total','')::numeric as total_amount,
  nullif(r.row_data->>'TotalDiscounts','')::numeric as total_discounts,
  nullif(r.row_data->>'TotalTaxes','')::numeric as total_taxes,
  nullif(r.row_data->>'PaidAmount','')::numeric as paid_amount,
  nullif(r.row_data->>'DueValue','')::numeric as due_amount,
  coalesce(nullif(r.row_data->>'Deleted','')::integer,0) as is_deleted,
  coalesce(nullif(r.row_data->>'DocumentCopy','')::integer,0) as is_document_copy,
  r.row_data as source_record
from public.legacy_import_rows r
where r.source_table='documentsheaders' and r.is_current_snapshot=true;

create or replace view public.legacy_document_headers_classified as
select d.*,m.classification,m.include_in_financial_reports,m.description as mapping_description,
  m.approved_at as mapping_approved_at
from public.legacy_document_headers_unmapped d
left join public.legacy_document_type_map m
  on m.store_id=d.store_id and m.source_document_type_id=d.document_type_id
where d.is_deleted=0 and d.is_document_copy=0;

alter view public.legacy_document_headers_unmapped set (security_invoker=true);
alter view public.legacy_document_headers_classified set (security_invoker=true);

comment on view public.legacy_document_headers_unmapped is 'Raw document headers extracted from staging. DocumentTypeId must be classified before financial reporting.';
comment on view public.legacy_document_headers_classified is 'Document headers joined to an explicit per-store type map. Unmapped rows remain classification NULL.';

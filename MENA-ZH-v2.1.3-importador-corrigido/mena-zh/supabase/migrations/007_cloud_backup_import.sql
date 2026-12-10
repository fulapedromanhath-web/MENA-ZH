-- MENA ZH 007: cloud-only backup import jobs and private upload bucket.
-- Apply after migrations 001-006. The worker uses the service role privately.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('mena-private-backups','mena-private-backups',false,2147483648,array['application/zip','application/x-zip-compressed','application/sql','text/plain','application/octet-stream'])
on conflict (id) do update set public=false, file_size_limit=2147483648;

create table if not exists public.legacy_import_jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  store_id uuid not null references public.stores(id),
  store_code text not null check(store_code in ('LG','LP')),
  source_file_name text not null,
  storage_path text not null unique,
  status text not null default 'uploaded'
    check(status in ('uploaded','queued','downloading','restoring','staging','staged','failed')),
  source_sha256 text,
  progress_message text,
  error_summary text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);
create index if not exists idx_legacy_import_jobs_company_created
  on public.legacy_import_jobs(company_id,created_at desc);
alter table public.legacy_import_jobs enable row level security;
create policy "admins read legacy import jobs" on public.legacy_import_jobs
for select using(company_id=public.current_company_id() and public.is_company_admin());

-- Uploads are restricted to authenticated company administrators in their own company.
create policy "admins upload private backup files" on storage.objects
for insert to authenticated
with check (
  bucket_id='mena-private-backups'
  and exists (
    select 1 from public.profiles p
    where p.user_id=auth.uid() and p.active=true and p.role='admin'
  )
);
create policy "admins read private backup files" on storage.objects
for select to authenticated
using (
  bucket_id='mena-private-backups'
  and exists (
    select 1 from public.profiles p
    where p.user_id=auth.uid() and p.active=true and p.role='admin'
  )
);

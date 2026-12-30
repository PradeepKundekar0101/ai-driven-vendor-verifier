create type member_role as enum ('admin', 'analyst', 'viewer');

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table members (
  org_id uuid not null references organizations on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role member_role not null,
  primary key (org_id, user_id)
);
create index on members (user_id);

-- Security definer, so the policy on members does not recurse into itself.
create function my_orgs() returns setof uuid
language sql stable security definer set search_path = '' as
$$ select org_id from public.members where user_id = auth.uid() $$;

create table candidate_searches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  query jsonb not null,
  candidates jsonb not null,
  cost_usd numeric not null default 0,
  created_at timestamptz not null default now()
);

create table vendors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  name text not null,
  country text not null,
  region text,
  registration_number text,
  website text,
  lei text,
  registry_source text,
  registry_ref text,
  identity_key text not null,
  is_sample boolean not null default false,
  paused boolean not null default false,
  notes text not null default '',
  risk_level text,
  risk_label text,
  open_matches int not null default 0,
  last_checked_at timestamptz,
  next_check_at timestamptz,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, identity_key)
);
create index on vendors (org_id, name);
create index on vendors (next_check_at) where not paused;

create table screenings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  vendor_id uuid not null references vendors on delete cascade,
  trigger text not null check (trigger in ('new', 'refresh', 'scheduled')),
  status text not null default 'queued' check (status in ('queued', 'running', 'complete', 'partial', 'failed')),
  note text,
  cost_usd numeric not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index on screenings (vendor_id, created_at desc);
create index on screenings (created_at);
-- Starting the same job twice must create one screening.
create unique index one_open_screening on screenings (vendor_id) where status in ('queued', 'running');

create table check_results (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  vendor_id uuid not null references vendors on delete cascade,
  screening_id uuid not null references screenings on delete cascade,
  check_name text not null check (check_name in ('registry', 'directors', 'ownership', 'sanctions', 'news')),
  status text not null default 'waiting' check (status in ('waiting', 'running', 'done', 'not_available', 'failed')),
  source text,
  source_url text,
  error text,
  raw jsonb,
  fetched_at timestamptz,
  cost_usd numeric not null default 0,
  unique (screening_id, check_name)
);
create index on check_results (vendor_id);

create table findings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  vendor_id uuid not null references vendors on delete cascade,
  screening_id uuid not null references screenings on delete cascade,
  ref text not null,
  check_name text not null,
  kind text not null,
  key text not null,
  title text not null,
  data jsonb not null,
  source text not null,
  source_url text not null,
  fetched_at timestamptz not null,
  unique (screening_id, key)
);
create index on findings (vendor_id);

create table match_decisions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  vendor_id uuid not null references vendors on delete cascade,
  match_key text not null,
  source_hash text not null,
  decision text not null check (decision in ('confirmed', 'dismissed')),
  note text not null check (length(trim(note)) > 0),
  user_id uuid references auth.users on delete set null,
  user_email text not null,
  created_at timestamptz not null default now()
);
create index on match_decisions (vendor_id, match_key, created_at desc);

create table reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  vendor_id uuid not null references vendors on delete cascade,
  screening_id uuid not null references screenings on delete cascade,
  version int not null,
  risk_level text not null,
  risk_label text not null,
  rule text not null,
  summary jsonb not null,
  snapshot jsonb not null,
  model text not null,
  prompt_version text not null,
  file_path text not null,
  created_at timestamptz not null default now(),
  unique (vendor_id, version)
);

create function forbid_update() returns trigger language plpgsql as
$$ begin raise exception 'reports never change after they are created'; end $$;
create trigger reports_immutable before update on reports for each row execute function forbid_update();

create table changes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  vendor_id uuid not null references vendors on delete cascade,
  report_id uuid references reports on delete cascade,
  kind text not null,
  level text not null check (level in ('critical', 'high', 'medium', 'low')),
  title text not null,
  before text,
  after text,
  source_url text,
  created_at timestamptz not null default now()
);
create index on changes (vendor_id, created_at desc);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  vendor_id uuid not null references vendors on delete cascade,
  change_id uuid not null unique references changes on delete cascade,
  read_by uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index on notifications (org_id, created_at desc);

create table audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references organizations on delete cascade,
  user_id uuid,
  action text not null,
  target text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index on audit_log (org_id, created_at desc);

-- Members read their own organization's rows. There are no write policies:
-- every write goes through the server, which checks the role first.
alter table organizations enable row level security;
create policy read_own on organizations for select to authenticated using (id in (select my_orgs()));
do $$
declare t text;
begin
  foreach t in array array['members', 'candidate_searches', 'vendors', 'screenings', 'check_results',
    'findings', 'match_decisions', 'reports', 'changes', 'notifications', 'audit_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy read_own on %I for select to authenticated using (org_id in (select my_orgs()))', t);
  end loop;
end $$;

grant select on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage on all sequences in schema public to service_role;
revoke insert, update, delete, truncate on all tables in schema public from authenticated, anon;
revoke select on all tables in schema public from anon;

-- Raw provider responses can hold birth dates and home addresses, so only the server reads them.
revoke select on check_results from authenticated;
grant select (id, org_id, vendor_id, screening_id, check_name, status, source, source_url, error, fetched_at, cost_usd)
  on check_results to authenticated;

insert into storage.buckets (id, name, public, allowed_mime_types)
values ('reports', 'reports', false, array['application/pdf']);
create policy read_own_reports on storage.objects for select to authenticated
  using (bucket_id = 'reports' and (storage.foldername(name))[1] in (select my_orgs()::text));

-- Each new account gets its own organization and is its admin.
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare new_org uuid;
begin
  insert into public.organizations (name)
  values (coalesce(nullif(trim(new.raw_user_meta_data ->> 'organization'), ''), split_part(new.email, '@', 1)))
  returning id into new_org;
  insert into public.members (org_id, user_id, role) values (new_org, new.id, 'admin');
  return new;
end $$;
revoke execute on function handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

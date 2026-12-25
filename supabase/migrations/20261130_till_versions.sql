-- Which version each till runs (2026-12-25). The code's repository can only be
-- made private once every till updates from the new one, and nobody could say
-- which had: GitHub counts downloads, not restaurants.
--
-- One row per machine, written by /api/seller-token when an exe or APK opens
-- and checks its link. Read with `npm run till-versions`. Only the server
-- touches it, so no login gets anything either.
create table if not exists public.till_versions (
  company_id uuid not null references public.companies(id) on delete cascade,
  device_id uuid not null,
  till_number smallint not null,
  platform text not null check (platform in ('windows', 'android')),
  version text not null,
  seen_at timestamptz not null default now(),
  primary key (company_id, device_id)
);

alter table public.till_versions enable row level security;
revoke all on table public.till_versions from public, anon, authenticated;
grant select, insert, update, delete on table public.till_versions to service_role;

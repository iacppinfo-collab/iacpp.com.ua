-- Run once in the owner's Supabase SQL editor. No real member data is seeded.
begin;

create table public.registry_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.registry_admins enable row level security;
revoke all on public.registry_admins from anon, authenticated;
grant select on public.registry_admins to authenticated;
create policy "Administrators can read their own role"
  on public.registry_admins for select to authenticated
  using (user_id = (select auth.uid()));

create table public.registry_profiles (
  id uuid primary key default gen_random_uuid(),
  member_number text not null unique check (length(trim(member_number)) between 1 and 80),
  display_name jsonb not null,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  country_name jsonb not null,
  city_name jsonb not null,
  latitude numeric(6,2) not null check (latitude between -85 and 85),
  longitude numeric(6,2) not null check (longitude between -180 and 180),
  specialties jsonb not null default '{"ua":[],"en":[]}',
  languages jsonb not null default '{"ua":[],"en":[]}',
  modes text[] not null default '{}'
    check (modes <@ array['online', 'in_person']::text[]),
  bio jsonb not null default '{"ua":"","en":""}',
  public_email text not null default '',
  website_url text not null default '' check (website_url = '' or website_url ~ '^https://'),
  photo_url text not null default '' check (photo_url = '' or photo_url ~ '^https://'),
  status text not null default 'draft' check (status in ('draft', 'published', 'hidden')),
  consent_confirmed boolean not null default false,
  verified boolean not null default false,
  updated_at timestamptz not null default now(),
  check (status <> 'published' or (consent_confirmed and verified)),
  check (jsonb_typeof(display_name) = 'object' and length(trim(display_name->>'ua')) > 0 and length(trim(display_name->>'en')) > 0
    and display_name ?& array['ua', 'en']),
  check (jsonb_typeof(country_name) = 'object' and country_name ?& array['ua', 'en']
    and length(trim(country_name->>'ua')) > 0 and length(trim(country_name->>'en')) > 0),
  check (jsonb_typeof(city_name) = 'object' and city_name ?& array['ua', 'en']
    and length(trim(city_name->>'ua')) > 0 and length(trim(city_name->>'en')) > 0),
  check (jsonb_typeof(bio) = 'object'),
  check (specialties ?& array['ua', 'en'] and jsonb_typeof(specialties->'ua') = 'array' and jsonb_typeof(specialties->'en') = 'array'),
  check (languages ?& array['ua', 'en'] and jsonb_typeof(languages->'ua') = 'array' and jsonb_typeof(languages->'en') = 'array')
);

create function public.registry_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger registry_profiles_updated_at
  before update on public.registry_profiles
  for each row execute function public.registry_touch_updated_at();

alter table public.registry_profiles enable row level security;
revoke all on public.registry_profiles from anon, authenticated;
grant select on public.registry_profiles to anon, authenticated;
grant insert, update on public.registry_profiles to authenticated;

create policy "Only approved public profiles are readable"
  on public.registry_profiles for select to anon, authenticated
  using (status = 'published' and consent_confirmed and verified);
create policy "Administrators can read drafts and hidden profiles"
  on public.registry_profiles for select to authenticated
  using (exists (select 1 from public.registry_admins where user_id = (select auth.uid())));
create policy "Administrators can create profiles"
  on public.registry_profiles for insert to authenticated
  with check (exists (select 1 from public.registry_admins where user_id = (select auth.uid())));
create policy "Administrators can update profiles"
  on public.registry_profiles for update to authenticated
  using (exists (select 1 from public.registry_admins where user_id = (select auth.uid())))
  with check (exists (select 1 from public.registry_admins where user_id = (select auth.uid())));

create index registry_profiles_public on public.registry_profiles (id)
  where status = 'published' and consent_confirmed and verified;
commit;

-- After creating the owner's Auth user, an owner must run this separately:
-- insert into public.registry_admins (user_id) values ('AUTH-USER-UUID');
-- Never grant administrator privileges through user-editable metadata.

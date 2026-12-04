-- Existing projects only. Run once before deploying the updated registry client.
-- Existing profiles, legacy metadata and administrator permissions are preserved.
begin;

do $$
declare
  publication_constraint record;
begin
  for publication_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.registry_profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%consent_confirmed%'
      and pg_get_constraintdef(oid) like '%verified%'
      and pg_get_constraintdef(oid) like '%status%'
  loop
    execute format('alter table public.registry_profiles drop constraint %I', publication_constraint.conname);
  end loop;
end;
$$;

alter policy "Only approved public profiles are readable"
  on public.registry_profiles
  using (status = 'published');

drop index if exists public.registry_profiles_public;
create index registry_profiles_public on public.registry_profiles (id)
  where status = 'published';

commit;

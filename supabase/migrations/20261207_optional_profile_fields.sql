-- Run before deploying the optional-profile-fields editor.
-- Existing profile data, unique member numbers, RLS and administrator access stay unchanged.
begin;

alter table public.registry_profiles
  alter column member_number drop not null,
  alter column country_code drop not null,
  alter column latitude drop not null,
  alter column longitude drop not null,
  alter column display_name set default '{"ua":"","en":""}'::jsonb,
  alter column country_name set default '{"ua":"","en":""}'::jsonb,
  alter column city_name set default '{"ua":"","en":""}'::jsonb;

-- Original unnamed constraints may have different generated names in existing projects.
do $$
declare
  name_constraint record;
begin
  for name_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.registry_profiles'::regclass
      and contype = 'c'
      and conkey && array(
        select attnum from pg_attribute
        where attrelid = 'public.registry_profiles'::regclass
          and attname in ('display_name', 'country_name', 'city_name')
      )
  loop
    execute format('alter table public.registry_profiles drop constraint %I', name_constraint.conname);
  end loop;
end;
$$;

alter table public.registry_profiles
  add constraint registry_profiles_display_name_shape
    check (jsonb_typeof(display_name) = 'object' and display_name ?& array['ua', 'en']),
  add constraint registry_profiles_country_name_shape
    check (jsonb_typeof(country_name) = 'object' and country_name ?& array['ua', 'en']),
  add constraint registry_profiles_city_name_shape
    check (jsonb_typeof(city_name) = 'object' and city_name ?& array['ua', 'en']);

commit;

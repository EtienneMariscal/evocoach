-- T1.3 · Migración 002: identidad (profiles, professional_profiles, client_profiles), triggers y RLS.
--
-- Solo hay accesos a la fila propia. Las políticas entre profesional y cliente vinculados (el profesional ve
-- los clientes vinculados y el cliente ve a su profesional) dependen de `client_links` y entran con la
-- migración 003 (T1.4).
--
-- Quién escribe qué (los GRANT por columna lo hacen cumplir; RLS decide qué filas):
--   * profiles: el alta la hace el trigger `handle_new_user`. El usuario solo edita nombre, idioma y zona
--     horaria. El rol, el fin del onboarding y el borrado los fija una RPC (T1.11) o un trabajo del servidor.
--   * professional_profiles: la crea la RPC `complete_onboarding` (T1.11); el profesional edita sus campos.
--   * client_profiles: el cliente la crea y la edita (datos opcionales tras el onboarding).
-- Ninguna de las tres admite DELETE desde la API: el borrado llega en cascada desde auth.users.
--
-- `service_role` no recibe nada por defecto (migración 001): cuando un trabajo del servidor deba leer o escribir
-- estas tablas, la migración que lo necesite lo concederá de forma explícita.

-- Funciones auxiliares (schema private) ---------------------------------------------------------------------

-- Mantiene `updated_at`. Reutilizable por otras tablas.
create function private.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

-- ¿Es un nombre de zona horaria IANA que Postgres conoce? Una zona rara rompería los trabajos programados que la
-- usan (check-ins, recordatorios): Postgres acepta 'EST', 'UTC+3' (con el signo invertido) o 'posix/…', que
-- Intl de JavaScript no lee igual. Consulta pg_timezone_names (unos 40 ms), por eso solo la usa el trigger de
-- abajo, que corre al crear el perfil o al cambiar la zona, y no un CHECK que se evaluaría en cada UPDATE.
create function private.is_valid_timezone(tz text) returns boolean
language sql
stable
set search_path = ''
as $$
  select tz is not null
    and (tz = 'UTC' or tz ~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+){1,2}$')
    and tz !~ '^(posix|right)/'
    and exists (select 1 from pg_catalog.pg_timezone_names n where n.name = tz);
$$;
revoke all on function private.is_valid_timezone(text) from public, anon, authenticated;

-- 1. profiles -------------------------------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- Nulo hasta completar el onboarding; después no cambia (trigger profiles_protect_role).
  role public.user_role,
  full_name text,
  locale text not null default 'es-ES',
  timezone text not null default 'Europe/Madrid',
  avatar_path text,
  onboarding_completed_at timestamptz,
  -- La RLS todavía no mira `deleted_at`: se añade con el flujo de borrado de cuenta (T9.4).
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Destino de las claves foráneas compuestas de professional_profiles y client_profiles.
  constraint profiles_id_role_key unique (id, role),
  -- Entre 1 y 120 caracteres y al menos uno visible (no solo espacios, tabuladores o espacios de ancho cero).
  constraint profiles_full_name_valid check (
    full_name is null
    or (char_length(full_name) between 1 and 120 and full_name ~ '[^[:space:]​-‍⁠﻿]')
  ),
  constraint profiles_locale_format check (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
  constraint profiles_avatar_path_length check (avatar_path is null or char_length(avatar_path) <= 255),
  constraint profiles_onboarding_needs_role check (onboarding_completed_at is null or role is not null)
);
comment on table public.profiles is 'Un perfil por usuario de auth. El rol se fija una vez en el onboarding.';

-- Alta: cada usuario nuevo de auth recibe su perfil, sin rol. Debe ser trivial: si falla, falla el registro.
create function private.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_user();

-- El rol se fija una sola vez: pasa de nulo a un valor y ya no cambia, ni para quien tenga permiso de escritura.
create function private.protect_profile_role() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role is not null and new.role is distinct from old.role then
    raise exception 'role is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_profile_role() from public, anon, authenticated;

create trigger profiles_protect_role
before update of role on public.profiles
for each row execute function private.protect_profile_role();

-- La zona horaria se valida en un trigger SECURITY DEFINER: así ningún rol necesita EXECUTE sobre el validador
-- (un CHECK que llamase a la función exigiría ese permiso a cada rol que escriba en la tabla).
create function private.validate_profile_timezone() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_valid_timezone(new.timezone) then
    raise exception 'invalid time zone' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.validate_profile_timezone() from public, anon, authenticated;

create trigger profiles_validate_timezone
before insert or update of timezone on public.profiles
for each row execute function private.validate_profile_timezone();

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function private.set_updated_at();

alter table public.profiles enable row level security;

-- `avatar_path` no es editable todavía: no hay bucket de avatares en el MVP.
grant select on public.profiles to authenticated;
grant update (full_name, locale, timezone) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- 2. Función auxiliar para las políticas ---------------------------------------------------------------------
-- Rol del usuario actual. SECURITY DEFINER para poder usarla en políticas de otras tablas sin depender de las
-- políticas de `profiles`; vive en `private` (no expuesto) y solo la ejecuta `authenticated`.
create function private.my_role() returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid());
$$;
revoke all on function private.my_role() from public, anon;
grant execute on function private.my_role() to authenticated;

-- 3. professional_profiles ------------------------------------------------------------------------------------
-- `role` fija en la propia fila y la clave foránea compuesta atan la fila a un perfil con rol 'professional':
-- las políticas de la migración 003 pueden fiarse de que existir aquí implica serlo, también cuando escriben
-- la RPC de onboarding o `service_role`.
create table public.professional_profiles (
  user_id uuid primary key,
  role public.user_role not null default 'professional' check (role = 'professional'),
  specialties public.specialty[] not null,
  business_name text,
  bio text,
  -- Número de colegiado: autodeclarado y opcional; no se verifica.
  registration_number text,
  inactivity_threshold_days smallint not null default 3,
  constraint professional_profiles_profile_fkey foreign key (user_id, role)
    references public.profiles (id, role) on delete cascade,
  constraint professional_profiles_specialties_valid check (
    cardinality(specialties) between 1 and 2 and array_position(specialties, null) is null
  ),
  constraint professional_profiles_business_name_length check (business_name is null or char_length(business_name) <= 120),
  constraint professional_profiles_bio_length check (bio is null or char_length(bio) <= 1000),
  constraint professional_profiles_registration_number_length check (
    registration_number is null or char_length(registration_number) <= 40
  ),
  constraint professional_profiles_inactivity_threshold_range check (inactivity_threshold_days between 1 and 30)
);
comment on table public.professional_profiles is 'Datos profesionales. La fila la crea la RPC complete_onboarding.';

alter table public.professional_profiles enable row level security;

grant select on public.professional_profiles to authenticated;
grant update (specialties, business_name, bio, registration_number, inactivity_threshold_days)
  on public.professional_profiles to authenticated;

create policy professional_profiles_select_own on public.professional_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy professional_profiles_update_own on public.professional_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 4. client_profiles ------------------------------------------------------------------------------------------
create table public.client_profiles (
  user_id uuid primary key,
  role public.user_role not null default 'client' check (role = 'client'),
  -- Mínimo 18 años: la condición solo se cumple más con el tiempo, así que una fila válida no deja de serlo.
  birth_date date,
  sex public.sex,
  height_cm numeric(4, 1),
  goal_text text,
  constraint client_profiles_profile_fkey foreign key (user_id, role)
    references public.profiles (id, role) on delete cascade,
  constraint client_profiles_birth_date_range check (
    birth_date is null
    or (birth_date >= date '1900-01-01' and birth_date <= (current_date - interval '18 years')::date)
  ),
  constraint client_profiles_height_range check (height_cm is null or height_cm between 80 and 250),
  constraint client_profiles_goal_text_length check (goal_text is null or char_length(goal_text) <= 500)
);
comment on table public.client_profiles is 'Datos personales y de salud del cliente (RGPD art. 9). Solo con campos que tengan una finalidad.';

alter table public.client_profiles enable row level security;

-- INSERT por columna: una columna añadida más tarde no queda abierta a la API sin querer. `role` toma su valor.
grant select on public.client_profiles to authenticated;
grant insert (user_id, birth_date, sex, height_cm, goal_text) on public.client_profiles to authenticated;
grant update (birth_date, sex, height_cm, goal_text) on public.client_profiles to authenticated;

create policy client_profiles_select_own on public.client_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));

-- La clave foránea ya exige un perfil con rol 'client'; la política lo repite para dar un error de permisos
-- claro (42501) a quien escribe desde la API.
create policy client_profiles_insert_own on public.client_profiles
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.my_role()) = 'client');

create policy client_profiles_update_own on public.client_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

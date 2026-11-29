-- Migración 002 (T1.3): identidad (profiles, professional_profiles, client_profiles), triggers y RLS.
--
-- Usuarios semilla (supabase/seed.sql; el trigger handle_new_user les crea el perfil sin rol):
--   pro-a 1111…, pro-b 2222…, pro-sin-vinculo 3333…, cli-a 4444…, cli-b 5555…, cli-sin-rol 6666…
-- Aquí los roles y las filas de perfil se montan dentro de la transacción (se deshace al final).
-- Todavía no hay vínculos (T1.4): nadie ve datos de otro usuario. Los accesos entre profesional y cliente
-- vinculados se prueban en la migración 003.
begin;

select plan(85);

select is(
  (select count(*) from auth.users where id in (
    '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333',
    '44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555', '66666666-6666-4666-8666-666666666666'
  )),
  6::bigint,
  'existen los 6 usuarios semilla (se cargan con `supabase db reset`)'
);

-- Montaje (como postgres) -------------------------------------------------------------------------------------
update public.profiles set role = 'professional', full_name = 'Pro A' where id = '11111111-1111-4111-8111-111111111111';
update public.profiles set role = 'professional', full_name = 'Pro B' where id = '22222222-2222-4222-8222-222222222222';
update public.profiles set role = 'professional', full_name = 'Pro sin vínculo' where id = '33333333-3333-4333-8333-333333333333';
update public.profiles set role = 'client', full_name = 'Cli A' where id = '44444444-4444-4444-8444-444444444444';
update public.profiles set role = 'client', full_name = 'Cli B' where id = '55555555-5555-4555-8555-555555555555';

insert into public.professional_profiles (user_id, specialties, business_name, bio)
values
  ('11111111-1111-4111-8111-111111111111', array['nutrition']::public.specialty[], 'Consulta A', 'Bio A'),
  ('22222222-2222-4222-8222-222222222222', array['training']::public.specialty[], 'Consulta B', 'Bio B'),
  ('33333333-3333-4333-8333-333333333333', array['nutrition', 'training']::public.specialty[], null, null);

insert into public.client_profiles (user_id, birth_date, sex, height_cm, goal_text)
values
  ('44444444-4444-4444-8444-444444444444', date '1990-05-01', 'female', 165.5, 'Objetivo A'),
  ('55555555-5555-4555-8555-555555555555', date '1985-03-12', 'male', 180, 'Objetivo B');

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_table('public', 'profiles', 'existe profiles');
select has_table('public', 'professional_profiles', 'existe professional_profiles');
select has_table('public', 'client_profiles', 'existe client_profiles');

select ok((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass), 'RLS activado en profiles');
select ok((select relrowsecurity from pg_class where oid = 'public.professional_profiles'::regclass), 'RLS activado en professional_profiles');
select ok((select relrowsecurity from pg_class where oid = 'public.client_profiles'::regclass), 'RLS activado en client_profiles');

select table_privs_are('public', 'profiles', 'anon', array[]::text[], 'anon no tiene permisos en profiles');
select table_privs_are('public', 'professional_profiles', 'anon', array[]::text[], 'anon no tiene permisos en professional_profiles');
select table_privs_are('public', 'client_profiles', 'anon', array[]::text[], 'anon no tiene permisos en client_profiles');

-- Lista cerrada de permisos por columna de las tres tablas. Un GRANT nuevo (a cualquier rol, PUBLIC incluido)
-- hace fallar esta prueba y obliga a decidirlo a conciencia. Lee todo; escribe solo lo indicado.
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default",
           column_name::text collate "default", privilege_type::text collate "default"
    from information_schema.column_privileges
    where table_schema = 'public'
      and table_name in ('profiles', 'professional_profiles', 'client_profiles')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3, 4
  $$,
  $$
    select * from (
      select 'authenticated'::text, c.table_name::text collate "default", c.column_name::text collate "default", 'SELECT'::text
      from information_schema.columns c
      where c.table_schema = 'public' and c.table_name in ('profiles', 'professional_profiles', 'client_profiles')
      union all
      select * from (values
        ('authenticated', 'profiles', 'full_name', 'UPDATE'),
        ('authenticated', 'profiles', 'locale', 'UPDATE'),
        ('authenticated', 'profiles', 'timezone', 'UPDATE'),
        ('authenticated', 'professional_profiles', 'specialties', 'UPDATE'),
        ('authenticated', 'professional_profiles', 'business_name', 'UPDATE'),
        ('authenticated', 'professional_profiles', 'bio', 'UPDATE'),
        ('authenticated', 'professional_profiles', 'registration_number', 'UPDATE'),
        ('authenticated', 'professional_profiles', 'inactivity_threshold_days', 'UPDATE'),
        ('authenticated', 'client_profiles', 'user_id', 'INSERT'),
        ('authenticated', 'client_profiles', 'birth_date', 'INSERT'),
        ('authenticated', 'client_profiles', 'sex', 'INSERT'),
        ('authenticated', 'client_profiles', 'height_cm', 'INSERT'),
        ('authenticated', 'client_profiles', 'goal_text', 'INSERT'),
        ('authenticated', 'client_profiles', 'birth_date', 'UPDATE'),
        ('authenticated', 'client_profiles', 'sex', 'UPDATE'),
        ('authenticated', 'client_profiles', 'height_cm', 'UPDATE'),
        ('authenticated', 'client_profiles', 'goal_text', 'UPDATE')
      ) as v (grantee, table_name, column_name, privilege_type)
    ) e
    order by 1, 2, 3, 4
  $$,
  'permisos por columna: authenticated lee todo y solo escribe lo previsto; nadie más tiene permisos'
);

-- EXECUTE de las funciones auxiliares: solo `my_role` y solo para authenticated. (anon, authenticated, service_role)
select results_eq(
  $$
    select p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname in ('handle_new_user', 'is_valid_timezone', 'my_role', 'protect_profile_role', 'set_updated_at', 'validate_profile_timezone')
    order by 1
  $$,
  $$
    values
      ('handle_new_user', false, false, false),
      ('is_valid_timezone', false, false, false),
      ('my_role', false, true, false),
      ('protect_profile_role', false, false, false),
      ('set_updated_at', false, false, false),
      ('validate_profile_timezone', false, false, false)
  $$,
  'EXECUTE de las funciones de private: solo my_role, y solo para authenticated'
);

-- Restricciones de datos (como postgres) ----------------------------------------------------------------------
select throws_ok(
  $$ insert into public.professional_profiles (user_id, specialties) values ('66666666-6666-4666-8666-666666666666', '{}') $$,
  '23514', 'new row for relation "professional_profiles" violates check constraint "professional_profiles_specialties_valid"',
  'una profesional necesita al menos una especialidad'
);
select throws_ok(
  $$ insert into public.professional_profiles (user_id, specialties) values ('66666666-6666-4666-8666-666666666666', array[null]::public.specialty[]) $$,
  '23514', null, 'las especialidades no admiten valores nulos'
);
select throws_ok(
  $$ insert into public.professional_profiles (user_id, specialties) values ('66666666-6666-4666-8666-666666666666', array['nutrition', 'training', 'nutrition']::public.specialty[]) $$,
  '23514', null, 'las especialidades tienen un máximo de dos'
);

-- Cada tabla de perfil solo admite filas de usuarios con su rol (clave foránea compuesta)
select throws_ok(
  $$ insert into public.professional_profiles (user_id, specialties) values ('44444444-4444-4444-8444-444444444444', array['nutrition']::public.specialty[]) $$,
  '23503', null, 'un cliente no puede tener perfil profesional'
);
select throws_ok(
  $$ insert into public.professional_profiles (user_id, specialties) values ('66666666-6666-4666-8666-666666666666', array['nutrition']::public.specialty[]) $$,
  '23503', null, 'un usuario sin rol no puede tener perfil profesional'
);
select throws_ok(
  $$ insert into public.client_profiles (user_id) values ('11111111-1111-4111-8111-111111111111') $$,
  '23503', null, 'una profesional no puede tener perfil de cliente (ni siquiera sin pasar por la API)'
);
select throws_ok(
  $$ insert into public.client_profiles (user_id) values ('66666666-6666-4666-8666-666666666666') $$,
  '23503', null, 'un usuario sin rol no puede tener perfil de cliente'
);
select throws_ok(
  $$ update public.profiles set onboarding_completed_at = now() where id = '66666666-6666-4666-8666-666666666666' $$,
  '23514', null, 'no se completa el onboarding sin rol'
);

-- Nombre: al menos un carácter visible
select throws_ok(
  $$ update public.profiles set full_name = E'​' where id = '44444444-4444-4444-8444-444444444444' $$,
  '23514', null, 'un nombre de solo espacios de ancho cero se rechaza'
);
select throws_ok(
  $$ update public.profiles set full_name = E' \t ' where id = '44444444-4444-4444-8444-444444444444' $$,
  '23514', null, 'un nombre de solo espacios y tabuladores se rechaza'
);

-- Zona horaria: solo nombres IANA que Postgres y JavaScript entienden igual
select throws_ok($$ update public.profiles set timezone = 'UTC+3' where id = '44444444-4444-4444-8444-444444444444' $$, '23514', 'invalid time zone', 'UTC+3 se rechaza (Postgres lo lee con el signo invertido)');
select throws_ok($$ update public.profiles set timezone = 'EST' where id = '44444444-4444-4444-8444-444444444444' $$, '23514', 'invalid time zone', 'una abreviatura como EST se rechaza');
select throws_ok($$ update public.profiles set timezone = 'posix/Europe/Madrid' where id = '44444444-4444-4444-8444-444444444444' $$, '23514', 'invalid time zone', 'posix/… se rechaza');
select throws_ok($$ update public.profiles set timezone = 'Europe' where id = '44444444-4444-4444-8444-444444444444' $$, '23514', 'invalid time zone', 'un nombre sin región se rechaza');
select lives_ok($$ update public.profiles set timezone = 'UTC' where id = '44444444-4444-4444-8444-444444444444' $$, 'UTC se acepta');

-- Trigger de alta: un usuario nuevo de auth recibe su perfil sin rol --------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
values (
  '00000000-0000-0000-0000-000000000000', '77777777-7777-4777-8777-777777777777', 'authenticated', 'authenticated',
  'nuevo@evocoach.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
);

select results_eq(
  $$ select role::text, locale, timezone, onboarding_completed_at is null from public.profiles where id = '77777777-7777-4777-8777-777777777777' $$,
  $$ values (null::text, 'es-ES', 'Europe/Madrid', true) $$,
  'alta: perfil sin rol, con es-ES, Europe/Madrid y sin onboarding'
);

-- El rol se fija una sola vez ---------------------------------------------------------------------------------
select lives_ok(
  $$ update public.profiles set role = 'client' where id = '77777777-7777-4777-8777-777777777777' $$,
  'el rol pasa de nulo a un valor una vez'
);
select throws_ok(
  $$ update public.profiles set role = 'professional' where id = '77777777-7777-4777-8777-777777777777' $$,
  '42501', 'role is immutable', 'el rol no cambia una vez fijado'
);
select throws_ok(
  $$ update public.profiles set role = null where id = '44444444-4444-4444-8444-444444444444' $$,
  '42501', 'role is immutable', 'el rol no se puede borrar una vez fijado'
);

-- updated_at lo mantiene un trigger (se desactiva un momento para poder fijar una fecha antigua)
alter table public.profiles disable trigger profiles_set_updated_at;
update public.profiles set updated_at = timestamptz '2020-01-01' where id = '44444444-4444-4444-8444-444444444444';
alter table public.profiles enable trigger profiles_set_updated_at;
update public.profiles set full_name = 'Cli A (editado)' where id = '44444444-4444-4444-8444-444444444444';
select ok(
  (select updated_at > timestamptz '2020-01-02' from public.profiles where id = '44444444-4444-4444-8444-444444444444'),
  'updated_at se actualiza en cada UPDATE'
);

-- anon no ve nada ---------------------------------------------------------------------------------------------
set local role anon;
select throws_ok($$ select 1 from public.profiles $$, '42501', 'permission denied for table profiles', 'anon no puede leer profiles');
select throws_ok($$ select 1 from public.professional_profiles $$, '42501', 'permission denied for table professional_profiles', 'anon no puede leer professional_profiles');
select throws_ok($$ select 1 from public.client_profiles $$, '42501', 'permission denied for table client_profiles', 'anon no puede leer client_profiles');
reset role;

-- Una sesión sin `sub` en el JWT no ve filas ------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.profiles), 0::bigint, 'sin sub: no se ve ningún perfil');
select is((select count(*) from public.professional_profiles), 0::bigint, 'sin sub: no se ve ningún perfil profesional');
select is((select count(*) from public.client_profiles), 0::bigint, 'sin sub: no se ve ningún perfil de cliente');
reset role;

-- cli-a: solo ve y edita lo suyo ------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
set local role authenticated;

select is((select count(*) from public.profiles), 1::bigint, 'cli-a ve un solo perfil');
select is_empty($$ select 1 from public.profiles where id = '11111111-1111-4111-8111-111111111111' $$, 'cli-a no ve el perfil de pro-a');
select is_empty($$ select 1 from public.profiles where id = '55555555-5555-4555-8555-555555555555' $$, 'cli-a no ve el perfil de cli-b');
select lives_ok($$ update public.profiles set full_name = 'Cli A (yo)' where id = '44444444-4444-4444-8444-444444444444' $$, 'cli-a edita su nombre');
select lives_ok($$ update public.profiles set full_name = 'Hackeado' where id = '55555555-5555-4555-8555-555555555555' $$, 'cli-a intenta editar a cli-b: RLS filtra la fila sin error');
select throws_ok($$ update public.profiles set role = 'professional' where id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'permission denied for table profiles', 'cli-a no cambia su rol');
select throws_ok($$ update public.profiles set onboarding_completed_at = now() where id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'permission denied for table profiles', 'cli-a no marca su onboarding');
select throws_ok($$ update public.profiles set deleted_at = now() where id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'permission denied for table profiles', 'cli-a no marca su perfil como borrado');
select throws_ok($$ insert into public.profiles (id) values ('88888888-8888-4888-8888-888888888888') $$, '42501', 'permission denied for table profiles', 'cli-a no inserta perfiles');
select throws_ok($$ delete from public.profiles where id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'permission denied for table profiles', 'cli-a no borra su perfil');
select throws_ok($$ update public.profiles set timezone = 'Mars/Phobos' where id = '44444444-4444-4444-8444-444444444444' $$, '23514', 'invalid time zone', 'una zona horaria inventada se rechaza');
select throws_ok($$ update public.profiles set locale = 'xx_YY' where id = '44444444-4444-4444-8444-444444444444' $$, '23514', null, 'un locale mal formado se rechaza');
select lives_ok($$ update public.profiles set timezone = 'Atlantic/Canary', locale = 'es-ES' where id = '44444444-4444-4444-8444-444444444444' $$, 'una zona horaria válida se acepta');

select is((select count(*) from public.client_profiles), 1::bigint, 'cli-a ve un solo perfil de cliente');
select is_empty($$ select 1 from public.client_profiles where user_id = '55555555-5555-4555-8555-555555555555' $$, 'cli-a no ve el perfil de cliente de cli-b');
select lives_ok($$ update public.client_profiles set goal_text = 'Nuevo objetivo' where user_id = '44444444-4444-4444-8444-444444444444' $$, 'cli-a edita su objetivo');
select lives_ok($$ update public.client_profiles set goal_text = 'Hackeado' where user_id = '55555555-5555-4555-8555-555555555555' $$, 'cli-a intenta editar el perfil de cliente de cli-b: RLS filtra la fila sin error');
select throws_ok($$ update public.client_profiles set height_cm = 79 where user_id = '44444444-4444-4444-8444-444444444444' $$, '23514', 'new row for relation "client_profiles" violates check constraint "client_profiles_height_range"', 'altura por debajo de 80 cm se rechaza');
select throws_ok($$ update public.client_profiles set height_cm = 251 where user_id = '44444444-4444-4444-8444-444444444444' $$, '23514', 'new row for relation "client_profiles" violates check constraint "client_profiles_height_range"', 'altura por encima de 250 cm se rechaza');
select throws_ok($$ update public.client_profiles set user_id = '55555555-5555-4555-8555-555555555555' where user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'permission denied for table client_profiles', 'cli-a no reasigna su perfil de cliente');
select throws_ok($$ update public.client_profiles set role = 'professional' where user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'permission denied for table client_profiles', 'cli-a no toca la columna role de su perfil de cliente');

select is_empty($$ select 1 from public.professional_profiles $$, 'cli-a no ve ningún perfil profesional');
reset role;

-- Lo que cli-a sí cambió y lo que no pudo cambiar (comprobado como postgres)
select is((select full_name from public.profiles where id = '44444444-4444-4444-8444-444444444444'), 'Cli A (yo)', 'cli-a cambió su nombre');
select is((select full_name from public.profiles where id = '55555555-5555-4555-8555-555555555555'), 'Cli B', 'el perfil de cli-b no cambió');
select is((select goal_text from public.client_profiles where user_id = '44444444-4444-4444-8444-444444444444'), 'Nuevo objetivo', 'cli-a cambió su objetivo');
select is((select goal_text from public.client_profiles where user_id = '55555555-5555-4555-8555-555555555555'), 'Objetivo B', 'el perfil de cliente de cli-b no cambió');

-- usuario 7777 (cliente sin perfil de cliente aún): altas ---------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
set local role authenticated;

select throws_ok(
  $$ insert into public.client_profiles (user_id, birth_date) values ('77777777-7777-4777-8777-777777777777', (current_date - interval '17 years')::date) $$,
  '23514', 'new row for relation "client_profiles" violates check constraint "client_profiles_birth_date_range"',
  'un menor de 18 años no puede tener perfil de cliente'
);
select throws_ok(
  $$ insert into public.client_profiles (user_id, birth_date) values ('77777777-7777-4777-8777-777777777777', date '1899-12-31') $$,
  '23514', 'new row for relation "client_profiles" violates check constraint "client_profiles_birth_date_range"',
  'una fecha de nacimiento anterior a 1900 se rechaza'
);
select throws_ok(
  $$ insert into public.client_profiles (user_id, birth_date) values ('44444444-4444-4444-8444-444444444444', date '1990-01-01') $$,
  '42501', 'new row violates row-level security policy for table "client_profiles"',
  'un cliente no crea el perfil de cliente de otro'
);
select throws_ok(
  $$ insert into public.client_profiles (user_id, role) values ('77777777-7777-4777-8777-777777777777', 'client') $$,
  '42501', 'permission denied for table client_profiles',
  'un cliente no fija la columna role al insertar'
);
select lives_ok(
  $$ insert into public.client_profiles (user_id, birth_date, sex) values ('77777777-7777-4777-8777-777777777777', (current_date - interval '18 years')::date, 'unspecified') $$,
  'un cliente adulto crea su perfil de cliente'
);
reset role;

-- cli-sin-rol (6666…) y pro-a no pueden crear un perfil de cliente --------------------------------------------
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ insert into public.client_profiles (user_id, birth_date) values ('66666666-6666-4666-8666-666666666666', date '1990-01-01') $$,
  '42501', 'new row violates row-level security policy for table "client_profiles"',
  'sin rol no se crea perfil de cliente'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ insert into public.client_profiles (user_id, birth_date) values ('11111111-1111-4111-8111-111111111111', date '1990-01-01') $$,
  '42501', 'new row violates row-level security policy for table "client_profiles"',
  'una profesional no crea perfil de cliente'
);

-- pro-a: solo ve y edita lo suyo ------------------------------------------------------------------------------
select is((select count(*) from public.professional_profiles), 1::bigint, 'pro-a ve un solo perfil profesional');
select is_empty($$ select 1 from public.professional_profiles where user_id = '22222222-2222-4222-8222-222222222222' $$, 'pro-a no ve el perfil profesional de pro-b');
select is((select count(*) from public.profiles), 1::bigint, 'pro-a ve un solo perfil');
select is_empty($$ select 1 from public.client_profiles $$, 'pro-a no ve perfiles de cliente (aún sin vínculos)');
select lives_ok($$ update public.professional_profiles set bio = 'Nueva bio' where user_id = '11111111-1111-4111-8111-111111111111' $$, 'pro-a edita su biografía');
select lives_ok($$ update public.professional_profiles set bio = 'Hackeado' where user_id = '22222222-2222-4222-8222-222222222222' $$, 'pro-a intenta editar a pro-b: RLS filtra la fila sin error');
select throws_ok($$ update public.professional_profiles set inactivity_threshold_days = 0 where user_id = '11111111-1111-4111-8111-111111111111' $$, '23514', 'new row for relation "professional_profiles" violates check constraint "professional_profiles_inactivity_threshold_range"', 'umbral de inactividad por debajo de 1 día se rechaza');
select throws_ok($$ update public.professional_profiles set inactivity_threshold_days = 31 where user_id = '11111111-1111-4111-8111-111111111111' $$, '23514', 'new row for relation "professional_profiles" violates check constraint "professional_profiles_inactivity_threshold_range"', 'umbral de inactividad por encima de 30 días se rechaza');
select throws_ok($$ insert into public.professional_profiles (user_id, specialties) values ('11111111-1111-4111-8111-111111111111', array['nutrition']::public.specialty[]) $$, '42501', 'permission denied for table professional_profiles', 'pro-a no inserta perfiles profesionales (lo hace el onboarding)');
select throws_ok($$ update public.professional_profiles set role = 'client' where user_id = '11111111-1111-4111-8111-111111111111' $$, '42501', 'permission denied for table professional_profiles', 'pro-a no toca la columna role de su perfil profesional');
reset role;

select is((select bio from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111'), 'Nueva bio', 'pro-a cambió su biografía');
select is((select bio from public.professional_profiles where user_id = '22222222-2222-4222-8222-222222222222'), 'Bio B', 'el perfil profesional de pro-b no cambió');

-- Borrar el usuario de auth borra en cascada su perfil y sus datos ------------------------------------------------
delete from auth.users where id = '77777777-7777-4777-8777-777777777777';
select is_empty($$ select 1 from public.profiles where id = '77777777-7777-4777-8777-777777777777' $$, 'borrar el usuario de auth borra su perfil');
select is_empty($$ select 1 from public.client_profiles where user_id = '77777777-7777-4777-8777-777777777777' $$, 'borrar el usuario de auth borra su perfil de cliente');

select * from finish();

rollback;

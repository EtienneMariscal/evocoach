-- Migración 030 (T8.4b, ADR 0073): el perfil profesional es solo de su dueño.
--
-- Antes de la 030, `professional_profiles_select_linked` (migración 003) dejaba a un cliente vinculado leer la fila ENTERA de su
-- profesional: `inactivity_threshold_days` (el criterio interno del Panel, ADR 0072), `registration_number` (colegiado), `bio` y
-- `business_name`. Aquí se fija lo contrario, con las dos caras:
--   * negativas (entre inquilinos y entre roles): el cliente vinculado, el de otro profesional, el sin alta y `anon` no leen ni
--     escriben nada de esa tabla, ni pidiendo las columnas una a una ni por un `join` desde su vínculo;
--   * positivas: el profesional sigue leyendo y editando SU fila, `get_dashboard` sigue aplicando su umbral y el cliente sigue
--     viendo a su profesional por `my_professional()` (nombre, negocio y especialidades, y nada más).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Los datos propios de esta
-- prueba (colegiado, biografía y umbral de cada profesional) se montan aquí, como postgres. Todo se deshace al final.
begin;

\ir support/harness.psql

select plan(29);

select pg_temp.setup_actors();

update public.professional_profiles
set registration_number = 'COL-1234', bio = 'Bio de A', inactivity_threshold_days = 5
where user_id = '11111111-1111-4111-8111-111111111111';
update public.professional_profiles
set registration_number = 'COL-9999', bio = 'Bio de B', inactivity_threshold_days = 9
where user_id = '22222222-2222-4222-8222-222222222222';

-- Políticas: un solo SELECT, el del dueño -----------------------------------------------------------------------------------------
select policies_are(
  'public', 'professional_profiles',
  array['professional_profiles_select_own', 'professional_profiles_update_own'],
  'políticas de professional_profiles: solo las del dueño'
);
select is(
  (select array_agg(policyname::text order by policyname) from pg_policies
   where schemaname = 'public' and tablename = 'professional_profiles' and cmd = 'SELECT'),
  array['professional_profiles_select_own'],
  'la única política de lectura es la del dueño'
);

-- cli-a: cliente VINCULADO con pro-a ----------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is((select count(*) from public.professional_profiles), 0::bigint, 'cli-a no ve ningún perfil profesional, ni el de su profesional');
select is_empty(
  $$ select inactivity_threshold_days from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111' $$,
  'cli-a no lee el umbral de inactividad de su profesional'
);
select is_empty(
  $$ select registration_number, bio, business_name from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111' $$,
  'ni su colegiado, ni su biografía, ni el nombre de su negocio'
);
select is_empty(
  $$ select pp.* from public.client_links l join public.professional_profiles pp on pp.user_id = l.professional_id where l.client_id = '44444444-4444-4444-8444-444444444444' $$,
  'ni uniendo desde su vínculo (lo que haría un embebido de PostgREST)'
);
select lives_ok(
  $$ update public.professional_profiles set inactivity_threshold_days = 30 where user_id = '11111111-1111-4111-8111-111111111111' $$,
  'cli-a intenta cambiar el umbral de pro-a: RLS filtra la fila sin error'
);
select lives_ok(
  $$ update public.professional_profiles set registration_number = 'HACKEADO' where user_id = '11111111-1111-4111-8111-111111111111' $$,
  'cli-a intenta cambiar el colegiado de pro-a: RLS filtra la fila sin error'
);
-- Lo que el cliente necesita de su profesional le llega por la RPC, con columnas explícitas
select is((select public.my_professional() -> 'professional' ->> 'full_name'), 'Pro A', 'my_professional sigue dando a cli-a el nombre de su profesional');
select is((select public.my_professional() -> 'professional' ->> 'business_name'), 'Consulta A', 'y el nombre de su negocio');
select is(
  (select array_agg(k order by k) from jsonb_object_keys((select public.my_professional() -> 'professional')) as k),
  array['business_name', 'full_name', 'specialties'],
  'y nada más: ni el umbral, ni el colegiado, ni la biografía'
);
select pg_temp.act_reset();

select is(
  (select inactivity_threshold_days from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111'),
  5::smallint,
  'el umbral de pro-a no cambió'
);
select is(
  (select registration_number from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111'),
  'COL-1234',
  'el colegiado de pro-a no cambió'
);

-- cli-b (cliente de pro-b), cli-sin-rol --------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select is((select count(*) from public.professional_profiles), 0::bigint, 'cli-b no ve ningún perfil profesional, ni el de su profesional');
select is_empty(
  $$ select 1 from public.professional_profiles where user_id in ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222') $$,
  'cli-b no ve el de pro-a ni pidiendo el de pro-b'
);
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.professional_profiles), 0::bigint, 'cli-sin-rol no ve perfiles profesionales');

-- pro-a: lo suyo sigue como antes --------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is((select count(*) from public.professional_profiles), 1::bigint, 'pro-a sigue viendo un solo perfil profesional: el suyo');
select is((select inactivity_threshold_days from public.professional_profiles), 5::smallint, 'pro-a lee su umbral de inactividad');
select is((select registration_number from public.professional_profiles), 'COL-1234', 'y su colegiado');
select is_empty(
  $$ select 1 from public.professional_profiles where user_id = '22222222-2222-4222-8222-222222222222' $$,
  'pro-a no ve el perfil profesional de pro-b'
);
select lives_ok(
  $$ update public.professional_profiles set inactivity_threshold_days = 7 where user_id = '11111111-1111-4111-8111-111111111111' $$,
  'pro-a cambia su umbral'
);
select is((select inactivity_threshold_days from public.professional_profiles), 7::smallint, 'y lo lee cambiado');
select lives_ok(
  $$ update public.professional_profiles set inactivity_threshold_days = 1 where user_id = '22222222-2222-4222-8222-222222222222' $$,
  'pro-a intenta cambiar el umbral de pro-b: RLS filtra la fila sin error'
);
select is((select count(*) from public.get_dashboard()), 1::bigint, 'get_dashboard sigue funcionando para pro-a (una fila: cli-a)');
select pg_temp.act_reset();

select is(
  (select inactivity_threshold_days from public.professional_profiles where user_id = '22222222-2222-4222-8222-222222222222'),
  9::smallint,
  'el umbral de pro-b no cambió'
);

-- pro-b y pro-sin-vinculo: cada uno, lo suyo ----------------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select is_empty(
  $$ select 1 from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111' $$,
  'pro-b no ve el perfil profesional de pro-a'
);
select is((select inactivity_threshold_days from public.professional_profiles), 9::smallint, 'pro-b lee su umbral');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.professional_profiles), 1::bigint, 'pro-sin-vinculo solo ve el suyo');

-- anon ---------------------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok(
  $$ select 1 from public.professional_profiles $$,
  '42501', 'permission denied for table professional_profiles', 'anon no puede leer professional_profiles'
);
select pg_temp.act_reset();

select * from finish();
rollback;

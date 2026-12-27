-- Arnés pgTAP (T1.14): prueba los actores y el fixture común de support/harness.psql.
-- Se ejecuta el primero (orden alfabético): si el arnés falla, fallan antes todas las demás pruebas que lo usan.
begin;

\ir support/harness.psql

select plan(37);

-- Las funciones del arnés ---------------------------------------------------------------------------------------
select results_eq(
  $$
    select n, pg_temp.actor(n)
    from unnest(array['pro_a', 'pro_b', 'pro_sin_vinculo', 'cli_a', 'cli_b', 'cli_sin_rol']) as n
    order by 1
  $$,
  $$
    values
      ('cli_a', '44444444-4444-4444-8444-444444444444'::uuid),
      ('cli_b', '55555555-5555-4555-8555-555555555555'::uuid),
      ('cli_sin_rol', '66666666-6666-4666-8666-666666666666'::uuid),
      ('pro_a', '11111111-1111-4111-8111-111111111111'::uuid),
      ('pro_b', '22222222-2222-4222-8222-222222222222'::uuid),
      ('pro_sin_vinculo', '33333333-3333-4333-8333-333333333333'::uuid)
  $$,
  'actor(): los seis usuarios semilla'
);
select throws_ok($$ select pg_temp.actor('nadie') $$, '22023', 'unknown test actor: nadie', 'actor(): un nombre desconocido falla');

-- Solo existen estas funciones, en pg_temp. authenticated puede cambiar de actor, pero no montar el fixture.
select results_eq(
  $$
    select p.proname::text collate "default", has_function_privilege('authenticated', p.oid, 'execute')
    from pg_proc p
    where p.pronamespace = pg_my_temp_schema()
    order by 1
  $$,
  $$ values ('act_as', true), ('act_reset', true), ('actor', true), ('give_health_consent', false), ('new_user', false), ('setup_actors', false) $$,
  'las funciones del arnés: actor, act_as y act_reset las puede ejecutar authenticated; las que montan datos, no'
);
select is(
  (select count(*) from pg_proc where pronamespace = pg_my_temp_schema() and prosecdef),
  0::bigint,
  'ninguna función del arnés es SECURITY DEFINER'
);
select is(
  (
    select count(*)
    from pg_proc p
    where p.proname in ('actor', 'act_as', 'act_reset', 'setup_actors', 'new_user', 'give_health_consent') and p.pronamespace <> pg_my_temp_schema()
  ),
  0::bigint,
  'el arnés no deja ninguna función fuera de pg_temp'
);

-- act_as / act_reset --------------------------------------------------------------------------------------------
select is(current_user::text, session_user::text, 'antes de actuar se está como el rol de la sesión');

select pg_temp.act_as('pro_a');
select is(current_user::text, 'authenticated', 'act_as(pro_a): rol authenticated');
select is((select auth.uid()), '11111111-1111-4111-8111-111111111111'::uuid, 'act_as(pro_a): auth.uid() es pro-a');
select is((select auth.jwt() ->> 'role'), 'authenticated', 'act_as(pro_a): el JWT lleva el rol authenticated');

-- Se llama estando ya como authenticated
select pg_temp.act_as('cli_b');
select is(current_user::text, 'authenticated', 'act_as(cli_b) desde otro actor: sigue siendo authenticated');
select is((select auth.uid()), '55555555-5555-4555-8555-555555555555'::uuid, 'act_as(cli_b) desde otro actor: auth.uid() cambia a cli-b');

select pg_temp.act_as('service_role');
select is(current_user::text, 'service_role', 'act_as(service_role): rol service_role');
select is((select auth.uid()), null::uuid, 'act_as(service_role): sin usuario');
select is((select auth.jwt() ->> 'role'), 'service_role', 'act_as(service_role): el JWT lleva el rol service_role');

select pg_temp.act_as('anon');
select is(current_user::text, 'anon', 'act_as(anon): rol anon');
select is((select auth.uid()), null::uuid, 'act_as(anon): sin usuario');

-- Un nombre desconocido falla antes de tocar el rol: no se queda a medias
select throws_ok($$ select pg_temp.act_as('nadie') $$, '22023', 'unknown test actor: nadie', 'act_as(): un actor desconocido falla');
select is(current_user::text, 'anon', 'act_as(): un actor desconocido no cambia el rol');

-- Desde un actor con JWT (no desde anon, que ya lo tiene vacío)
select pg_temp.act_as('pro_a');
select pg_temp.act_reset();
select is(current_user::text, session_user::text, 'act_reset(): vuelve al rol de la sesión');
select is((select auth.uid()), null::uuid, 'act_reset(): borra el JWT simulado');

-- setup_actors ----------------------------------------------------------------------------------------------------
-- Menos el par `pro-e` / `cli-e`: la semilla (T7.11, flujo E2E del check-in) los deja con el alta hecha y no son actores del arnés.
select is_empty(
  $$ select 1 from public.client_links where client_id <> '41414141-4141-4141-8141-414141414141' $$,
  'antes del fixture no hay vínculos'
);
select is_empty(
  $$ select 1 from public.professional_profiles where user_id <> '14141414-1414-4414-8414-141414141414' $$,
  'antes del fixture no hay perfiles profesionales'
);

-- Sin los usuarios semilla falla antes de escribir nada
savepoint sin_semilla;
delete from auth.users where id = '66666666-6666-4666-8666-666666666666';
select throws_ok($$ select pg_temp.setup_actors() $$, 'P0002', 'seed users missing: run `npx supabase db reset`', 'setup_actors(): sin los usuarios semilla falla');
rollback to savepoint sin_semilla;

select pg_temp.setup_actors();

select results_eq(
  $$
    select n, p.role::text collate "default"
    from unnest(array['pro_a', 'pro_b', 'pro_sin_vinculo', 'cli_a', 'cli_b', 'cli_sin_rol']) as n
    join public.profiles p on p.id = pg_temp.actor(n)
    order by 1
  $$,
  $$
    values
      ('cli_a', 'client'),
      ('cli_b', 'client'),
      ('cli_sin_rol', null::text),
      ('pro_a', 'professional'),
      ('pro_b', 'professional'),
      ('pro_sin_vinculo', 'professional')
  $$,
  'setup_actors(): roles de los seis actores (cli_sin_rol sin rol)'
);
select results_eq(
  $$ select user_id from public.professional_profiles where user_id <> '14141414-1414-4414-8414-141414141414' order by 1 $$,
  $$ values ('11111111-1111-4111-8111-111111111111'::uuid), ('22222222-2222-4222-8222-222222222222'::uuid), ('33333333-3333-4333-8333-333333333333'::uuid) $$,
  'setup_actors(): perfil profesional de pro-a, pro-b y pro-sin-vínculo'
);
select results_eq(
  $$ select user_id from public.client_profiles order by 1 $$,
  $$ values ('44444444-4444-4444-8444-444444444444'::uuid), ('55555555-5555-4555-8555-555555555555'::uuid) $$,
  'setup_actors(): perfil de cliente de cli-a y cli-b'
);
select results_eq(
  $$ select professional_id, client_id, status::text collate "default" from public.client_links where client_id <> '41414141-4141-4141-8141-414141414141' order by 1 $$,
  $$
    values
      ('11111111-1111-4111-8111-111111111111'::uuid, '44444444-4444-4444-8444-444444444444'::uuid, 'active'),
      ('22222222-2222-4222-8222-222222222222'::uuid, '55555555-5555-4555-8555-555555555555'::uuid, 'active')
  $$,
  'setup_actors(): vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b, ninguno más'
);
select throws_ok($$ select pg_temp.setup_actors() $$, '23505', null, 'setup_actors(): una segunda llamada en la misma transacción falla');

-- El fixture se ve a través de la RLS con cada actor ------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is((select count(*) from public.client_links), 1::bigint, 'pro_a ve su vínculo y ninguno más');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.client_links), 1::bigint, 'cli_a ve su vínculo y ninguno más');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.client_links), 0::bigint, 'pro_sin_vinculo no ve ningún vínculo');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.client_links), 0::bigint, 'cli_sin_rol no ve ningún vínculo');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.client_links $$, '42501', 'permission denied for table client_links', 'anon no lee client_links');
select pg_temp.act_reset();

-- Usuarios creados en la prueba
select is(pg_temp.actor('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'actor(): acepta el uuid de un usuario creado en la prueba');
select pg_temp.new_user('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select results_eq(
  $$ select count(*), count(role) from public.profiles where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' $$,
  $$ values (1::bigint, 0::bigint) $$,
  'new_user(): crea el usuario y el trigger de alta le da un perfil sin rol'
);
select pg_temp.act_as('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select is((select auth.uid()), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'act_as(<uuid>): auth.uid() es ese usuario');
select is(current_user::text, 'authenticated', 'act_as(<uuid>): rol authenticated');
select pg_temp.act_reset();

select * from finish();
rollback;

-- Migración 014 (T3.3): el profesional del cliente (`my_professional`).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   usuarios clientes nuevos: 7aaa…1 (sin ningún vínculo) y 7aaa…2 (con un vínculo solo pendiente con pro-a)
begin;

\ir support/harness.psql

select plan(26);

select pg_temp.setup_actors();

select pg_temp.new_user('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
select pg_temp.new_user('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
select pg_temp.new_user('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3');
select pg_temp.new_user('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4');
update public.profiles set role = 'client', full_name = 'Cliente sin vínculo' where id = '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
update public.profiles set role = 'client', full_name = 'Cliente pendiente' where id = '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
update public.profiles set role = 'client', full_name = 'Cliente que cambió de profesional' where id = '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
update public.profiles set role = 'client', full_name = 'Cliente de un negocio sin nombre' where id = '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
select pg_temp.give_health_consent(
  '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'
);
insert into public.client_links (professional_id, client_id, status)
values ('11111111-1111-4111-8111-111111111111', '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'pending');
-- 7aaa…3: un vínculo ya terminado con pro-a y otro activo con pro-b
insert into public.client_links (professional_id, client_id, status, started_at, ended_at)
values ('11111111-1111-4111-8111-111111111111', '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'ended', now() - interval '10 days', now() - interval '5 days');
insert into public.client_links (professional_id, client_id, status, started_at)
values ('22222222-2222-4222-8222-222222222222', '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'active', now());
-- 7aaa…4: vinculado con un profesional que no tiene nombre de negocio (el alta de profesional lo deja así)
update public.professional_profiles set business_name = null where user_id = '33333333-3333-4333-8333-333333333333';
insert into public.client_links (professional_id, client_id, status, started_at)
values ('33333333-3333-4333-8333-333333333333', '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'active', now());

-- Estructura -----------------------------------------------------------------------------------------------------------------
select has_function('public', 'my_professional', array[]::text[], 'existe public.my_professional');
select has_function('private', 'my_professional', array[]::text[], 'existe private.my_professional');

-- EXECUTE: la RPC pública y su lógica, solo para authenticated
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname = 'my_professional'
    order by 1, 2
  $$,
  $$
    values
      ('private', 'my_professional', false, true, false),
      ('public', 'my_professional', false, true, false)
  $$,
  'EXECUTE de my_professional: solo authenticated'
);
-- La capa pública no eleva privilegios; la lógica sí, con search_path vacío
select results_eq(
  $$
    select n.nspname::text collate "default", p.prosecdef, array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname = 'my_professional'
    order by 1
  $$,
  $$
    values
      ('private', true, 'search_path=""'),
      ('public', false, 'search_path=""')
  $$,
  'public.my_professional es SECURITY INVOKER y private.my_professional, SECURITY DEFINER; ambas con search_path vacío'
);

-- Solo lee: el planificador puede tratarlas como estables (sin el contador del limitador, que exige VOLATILE)
select results_eq(
  $$
    select n.nspname::text collate "default", p.provolatile::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname = 'my_professional'
    order by 1
  $$,
  $$ values ('private', 's'), ('public', 's') $$,
  'my_professional es STABLE en las dos capas'
);

-- El cliente con vínculo activo ve a su profesional ---------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is((select public.my_professional() ->> 'link_id'), 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'cli-a: el id de su vínculo');
select is(
  (select public.my_professional() ->> 'started_at'),
  (select to_jsonb(started_at) #>> '{}' from public.client_links where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'),
  'cli-a: cuándo empezó el vínculo, tal cual está en la fila'
);
select is((select public.my_professional() -> 'professional' ->> 'full_name'), 'Pro A', 'cli-a: el nombre de pro-a');
select is((select public.my_professional() -> 'professional' ->> 'business_name'), 'Consulta A', 'cli-a: el negocio de pro-a');
select is((select public.my_professional() -> 'professional' -> 'specialties'), '["nutrition"]'::jsonb, 'cli-a: las especialidades de pro-a');
-- Solo eso: ni la zona horaria, ni el idioma, ni el avatar, ni ningún id del profesional
select results_eq(
  $$ select k::text collate "default" from jsonb_object_keys(public.my_professional()) k order by 1 $$,
  $$ values ('link_id'), ('professional'), ('started_at') $$,
  'cli-a: la respuesta solo lleva el vínculo y el profesional'
);
select results_eq(
  $$ select k::text collate "default" from jsonb_object_keys(public.my_professional() -> 'professional') k order by 1 $$,
  $$ values ('business_name'), ('full_name'), ('specialties') $$,
  'cli-a: del profesional solo salen nombre, negocio y especialidades'
);
-- Y la tabla `profiles` sigue cerrada: el nombre llega solo por la RPC
select is((select count(*) from public.profiles where id = '11111111-1111-4111-8111-111111111111'), 0::bigint, 'cli-a sigue sin leer el perfil de pro-a');

-- Cada cliente ve solo al suyo
select pg_temp.act_as('cli_b');
select is((select public.my_professional() -> 'professional' ->> 'full_name'), 'Pro B', 'cli-b: el nombre de pro-b, no el de pro-a');
select is((select public.my_professional() ->> 'link_id'), 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1', 'cli-b: el id de su vínculo, no el de cli-a');

-- Quien no tiene profesional recibe null -------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is((select public.my_professional()), null::jsonb, 'un profesional no tiene profesional: null');
select pg_temp.act_as('cli_sin_rol');
select is((select public.my_professional()), null::jsonb, 'quien no ha completado el alta: null');
select pg_temp.act_as('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
select is((select public.my_professional()), null::jsonb, 'un cliente sin ningún vínculo: null');
select pg_temp.act_as('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
select is((select public.my_professional()), null::jsonb, 'un cliente con un vínculo solo pendiente: null (todavía no es su profesional)');

-- Un cliente con un vínculo terminado y otro activo: solo cuenta el activo
select pg_temp.act_as('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3');
select is((select public.my_professional() -> 'professional' ->> 'full_name'), 'Pro B', 'con un vínculo terminado con pro-a y otro activo con pro-b: pro-b');

-- Un profesional sin nombre de negocio sale con `null`, no sin la clave (el cliente lo valida con Zod)
select pg_temp.act_as('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4');
select is((select public.my_professional() -> 'professional' -> 'business_name'), 'null'::jsonb, 'sin nombre de negocio: la clave sale con null');

-- Sin sesión no se ejecuta ----------------------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.my_professional() $$, '42501', null, 'anon no ejecuta my_professional');
-- Con el rol de la API pero sin usuario (un JWT sin `sub`): auth.uid() es nulo y no hay vínculo que mirar
select pg_temp.act_reset();
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select is((select public.my_professional()), null::jsonb, 'authenticated sin usuario (auth.uid() nulo): null');

-- Terminado el vínculo, el nombre deja de verse al instante -------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, 'cli-a termina su vínculo');
select is((select public.my_professional()), null::jsonb, 'cli-a, con el vínculo terminado: null');
select pg_temp.act_as('cli_b');
select is((select public.my_professional() -> 'professional' ->> 'full_name'), 'Pro B', 'terminar el vínculo de cli-a no toca el de cli-b');

select * from finish();
rollback;

-- Migración 025 (T7.7): asignar un cuestionario de check-in a un cliente con su día (assign_checkin_template,
-- clear_checkin_assignment) y soltar la asignación al archivar la plantilla (trigger).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a (`cccccccc-…-ccc1`) y pro-b ↔ cli-b
-- (`dddddddd-…-ddd1`). Lo propio de esta prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   plantillas: c3…01 'Semanal' de pro-a · c3…02 'Quincenal' de pro-a · c3…03 de pro-a ARCHIVADA · c3…04 de pro-b ·
--               c3…05 de pro-a (sin asignar nunca) · c3…06 de pro-b
begin;

\ir support/harness.psql

select plan(61);

select pg_temp.setup_actors();

-- Lo asignado en un vínculo
create function pg_temp.assigned(p_link uuid) returns text
language sql stable as $f$
  select coalesce(checkin_template_id::text, 'null') || '/' || coalesce(checkin_weekday::text, 'null')
  from public.client_links where id = p_link
$f$;

insert into public.checkin_templates (id, professional_id, name, archived_at)
values
  ('c3000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Semanal', null),
  ('c3000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Quincenal', null),
  ('c3000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'Antiguo', now()),
  ('c3000000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', 'De pro-b', null),
  ('c3000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'Sin asignar', null),
  ('c3000000-0000-4000-8000-000000000006', '22222222-2222-4222-8222-222222222222', 'Otro de pro-b', null);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'assign_checkin_template', array['uuid', 'uuid', 'smallint'], 'existe public.assign_checkin_template');
select has_function('public', 'clear_checkin_assignment', array['uuid'], 'existe public.clear_checkin_assignment');
select has_function('private', 'assign_checkin_template', array['uuid', 'uuid', 'smallint'], 'existe private.assign_checkin_template');
select has_function('private', 'clear_checkin_assignment', array['uuid'], 'existe private.clear_checkin_assignment');
select has_function('private', 'release_archived_checkin_template', array[]::text[], 'existe private.release_archived_checkin_template');
select has_trigger('public', 'checkin_templates', 'checkin_templates_release_assignments', 'checkin_templates suelta las asignaciones al archivarse');

-- EXECUTE: las RPC públicas y su lógica, solo para authenticated; la función del trigger, para nadie
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('assign_checkin_template', 'clear_checkin_assignment', 'release_archived_checkin_template')
      and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'assign_checkin_template', false, true, false),
      ('private', 'clear_checkin_assignment', false, true, false),
      ('private', 'release_archived_checkin_template', false, false, false),
      ('public', 'assign_checkin_template', false, true, false),
      ('public', 'clear_checkin_assignment', false, true, false)
  $$,
  'EXECUTE de las RPC de la asignación del cuestionario'
);
-- La capa pública no eleva privilegios; la lógica de permiso y el trigger, sí, con search_path vacío
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default", p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('assign_checkin_template', 'clear_checkin_assignment', 'release_archived_checkin_template')
      and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'assign_checkin_template', true, 'search_path=""'),
      ('private', 'clear_checkin_assignment', true, 'search_path=""'),
      ('private', 'release_archived_checkin_template', true, 'search_path=""'),
      ('public', 'assign_checkin_template', false, 'search_path=""'),
      ('public', 'clear_checkin_assignment', false, 'search_path=""')
  $$,
  'las funciones públicas son SECURITY INVOKER y la lógica, SECURITY DEFINER; todas con search_path vacío'
);

-- anon no ejecuta ninguna -------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000001', 1::smallint) $$, '42501', 'permission denied for function assign_checkin_template', 'anon no asigna');
select throws_ok($$ select public.clear_checkin_assignment('44444444-4444-4444-8444-444444444444') $$, '42501', 'permission denied for function clear_checkin_assignment', 'anon no quita la asignación');
select pg_temp.act_reset();

-- Quien no es profesional no puede ------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000001', 1::smallint) $$, '42501', 'forbidden', 'un cliente no asigna');
select throws_ok($$ select public.clear_checkin_assignment('44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'un cliente no quita la asignación');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000001', 1::smallint) $$, '42501', 'forbidden', 'quien no ha completado el alta no asigna');
select throws_ok($$ select public.clear_checkin_assignment('44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'quien no ha completado el alta no quita la asignación');
select pg_temp.act_reset();

-- Argumentos que no valen ---------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000001', 0::smallint) $$, '22023', 'validation', 'el día 0 no vale');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000001', 8::smallint) $$, '22023', 'validation', 'el día 8 no vale');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000001', null) $$, '22023', 'validation', 'sin día no se asigna');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', null, 1::smallint) $$, '22023', 'validation', 'sin plantilla no se asigna');
select throws_ok($$ select public.assign_checkin_template(null, 'c3000000-0000-4000-8000-000000000001', 1::smallint) $$, '22023', 'validation', 'sin cliente no se asigna');
select throws_ok($$ select public.clear_checkin_assignment(null) $$, '22023', 'validation', 'sin cliente no se quita nada');

-- La plantilla ----------------------------------------------------------------------------------------------------
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000004', 1::smallint) $$, '42501', 'forbidden', 'la plantilla de otro profesional da forbidden');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-0000000000ff', 1::smallint) $$, '42501', 'forbidden', 'una plantilla que no existe da el MISMO forbidden');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000003', 1::smallint) $$, 'P0001', 'conflict', 'una plantilla archivada da conflict');

-- El cliente --------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.assign_checkin_template('55555555-5555-4555-8555-555555555555', 'c3000000-0000-4000-8000-000000000001', 1::smallint) $$, '42501', 'not_linked', 'el cliente de otro profesional da not_linked');
select throws_ok($$ select public.assign_checkin_template('99999999-9999-4999-8999-999999999999', 'c3000000-0000-4000-8000-000000000001', 1::smallint) $$, '42501', 'not_linked', 'un cliente que no existe da not_linked');
select throws_ok($$ select public.assign_checkin_template('66666666-6666-4666-8666-666666666666', 'c3000000-0000-4000-8000-000000000001', 1::smallint) $$, '42501', 'not_linked', 'una cuenta sin rol da not_linked');
select pg_temp.act_reset();
select is(pg_temp.assigned('cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'null/null', 'ningún intento fallido asignó nada');

-- Asignar ------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000001', 1::smallint) $$, 'pro-a asigna «Semanal» a cli-a los lunes');
select pg_temp.act_reset();
select is(pg_temp.assigned('cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'c3000000-0000-4000-8000-000000000001/1', 'queda en el vínculo');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000002', 7::smallint) $$, 'se puede cambiar de plantilla y de día');
select pg_temp.act_reset();
select is(pg_temp.assigned('cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'c3000000-0000-4000-8000-000000000002/7', 'la nueva sustituye a la anterior');
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000001', 9::smallint) $$, '22023', 'validation', 'un intento fallido…');
select pg_temp.act_reset();
select is(pg_temp.assigned('cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'c3000000-0000-4000-8000-000000000002/7', '…no cambia lo asignado');
select is(pg_temp.assigned('dddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 'null/null', 'el vínculo de otro profesional no se toca');

-- Lo asignado lo lee el cliente (políticas de la 009), y solo eso
select pg_temp.act_as('cli_a');
select is((select count(*) from public.checkin_templates where id = 'c3000000-0000-4000-8000-000000000002'), 1::bigint, 'el cliente lee la plantilla que le han asignado');
select is((select count(*) from public.checkin_templates where id = 'c3000000-0000-4000-8000-000000000001'), 0::bigint, 'y no una que ya no tiene asignada');
select pg_temp.act_as('pro_a');
select throws_ok($$ update public.client_links set checkin_weekday = 3 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, '42501', 'permission denied for table client_links', 'la API no escribe client_links: la RPC es el único camino');
select pg_temp.act_reset();

-- Otro profesional, sus clientes -------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select lives_ok($$ select public.assign_checkin_template('55555555-5555-4555-8555-555555555555', 'c3000000-0000-4000-8000-000000000004', 3::smallint) $$, 'pro-b asigna a cli-b');
select pg_temp.act_reset();
select is(pg_temp.assigned('dddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 'c3000000-0000-4000-8000-000000000004/3', 'queda en su vínculo');

-- Quitar la asignación -----------------------------------------------------------------------------------------
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok($$ select public.clear_checkin_assignment('44444444-4444-4444-8444-444444444444') $$, '42501', 'not_linked', 'un profesional sin vínculo con el cliente no quita su asignación');
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.clear_checkin_assignment('44444444-4444-4444-8444-444444444444') $$, '42501', 'not_linked', 'ni el de otro cliente');
select pg_temp.act_reset();
select is(pg_temp.assigned('cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'c3000000-0000-4000-8000-000000000002/7', 'la asignación de cli-a sigue');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.clear_checkin_assignment('44444444-4444-4444-8444-444444444444') $$, 'pro-a quita la asignación de cli-a');
select pg_temp.act_reset();
select is(pg_temp.assigned('cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'null/null', 'la plantilla y el día se quitan juntos');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.clear_checkin_assignment('44444444-4444-4444-8444-444444444444') $$, 'quitar lo que no hay no falla');
select pg_temp.act_reset();
select is(pg_temp.assigned('dddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 'c3000000-0000-4000-8000-000000000004/3', 'la de cli-b sigue');

-- Archivar una plantilla suelta sus asignaciones -------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.assign_checkin_template('44444444-4444-4444-8444-444444444444', 'c3000000-0000-4000-8000-000000000001', 2::smallint) $$, 'pro-a vuelve a asignar «Semanal» (martes)');
update public.checkin_templates set name = 'Semanal v2' where id = 'c3000000-0000-4000-8000-000000000001';
update public.checkin_templates set archived_at = now() where id = 'c3000000-0000-4000-8000-000000000005';
select pg_temp.act_reset();
select is(
  pg_temp.assigned('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') || ' ' || pg_temp.assigned('dddddddd-dddd-4ddd-8ddd-ddddddddddd1'),
  'c3000000-0000-4000-8000-000000000001/2 c3000000-0000-4000-8000-000000000004/3',
  'renombrar una plantilla asignada y archivar otra sin asignar no sueltan nada'
);
select pg_temp.act_as('pro_a');
select lives_ok($$ update public.checkin_templates set archived_at = now() where id = 'c3000000-0000-4000-8000-000000000001' $$, 'archivar con el update de la API funciona aunque el profesional no pueda escribir client_links');
select pg_temp.act_reset();
select is(pg_temp.assigned('cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'null/null', 'la plantilla archivada se suelta del cliente (y su día)');
select is(pg_temp.assigned('dddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 'c3000000-0000-4000-8000-000000000004/3', 'la de otro profesional no se toca');
select pg_temp.act_as('pro_a');
select lives_ok($$ update public.checkin_templates set archived_at = null where id = 'c3000000-0000-4000-8000-000000000001' $$, 'restaurar la plantilla…');
select pg_temp.act_reset();
select is(pg_temp.assigned('cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'null/null', '…no la vuelve a asignar');
select pg_temp.act_as('pro_b');
select lives_ok($$ update public.checkin_templates set archived_at = now() where id = 'c3000000-0000-4000-8000-000000000004' $$, 'pro-b archiva su plantilla asignada');
select pg_temp.act_reset();
select is(pg_temp.assigned('dddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 'null/null', 'se suelta de cli-b');

-- Vínculo terminado ------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select lives_ok($$ select public.assign_checkin_template('55555555-5555-4555-8555-555555555555', 'c3000000-0000-4000-8000-000000000006', 5::smallint) $$, 'pro-b asigna otra a cli-b');
select pg_temp.act_as('cli_b');
select lives_ok($$ select public.end_link('dddddddd-dddd-4ddd-8ddd-ddddddddddd1') $$, 'cli-b termina el vínculo');
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.assign_checkin_template('55555555-5555-4555-8555-555555555555', 'c3000000-0000-4000-8000-000000000006', 1::smallint) $$, '42501', 'not_linked', 'con el vínculo terminado ya no se asigna');
select throws_ok($$ select public.clear_checkin_assignment('55555555-5555-4555-8555-555555555555') $$, '42501', 'not_linked', 'ni se quita');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.checkin_templates where id = 'c3000000-0000-4000-8000-000000000006'), 0::bigint, 'el cliente deja de leer la plantilla al terminar el vínculo');
select pg_temp.act_reset();
select is(pg_temp.assigned('dddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 'c3000000-0000-4000-8000-000000000006/5', 'la asignación se queda en el vínculo terminado (nadie la lee con efecto)');

select * from finish();
rollback;

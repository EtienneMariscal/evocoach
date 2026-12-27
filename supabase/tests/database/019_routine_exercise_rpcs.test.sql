-- Migración 018 (T4.13): RPC de los ejercicios de una rutina (reorder_routine_exercises, duplicate_routine_exercise).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   ejercicios del catálogo: e…01 global «Sentadilla»
--   planes:     1…02 plantilla de rutina de pro-a · 1…03 rutina en borrador de cli-a · 1…04 rutina archivada de cli-a ·
--               1…05 rutina de un cliente con vínculo solo pendiente · 1…06 rutina ACTIVA de cli-a · 1…10 rutina de cli-b (de pro-b)
--   plan 1…03:  día A (301): x1 (pos 0, con todos los detalles), x2 (pos 1), x3 (pos 5: el hueco se compacta al reordenar)
--               día B (302): sin ejercicios · día C (303): un ejercicio sin ejercicio de catálogo (exercise_id nulo)
begin;

\ir support/harness.psql

select plan(61);

select pg_temp.setup_actors();

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Lo que se prueba al reordenar es el orden: los ids de los ejercicios de un día, por posición
create function pg_temp.ex_order(p_day uuid) returns uuid[]
language sql stable as $f$ select array_agg(id order by position) from public.routine_exercises where plan_day_id = p_day $f$;
create function pg_temp.ex_positions(p_day uuid) returns integer[]
language sql stable as $f$ select array_agg(position order by position) from public.routine_exercises where plan_day_id = p_day $f$;
-- Los detalles de un ejercicio sin ids ni nombre, para comparar un original con su copia
create function pg_temp.ex_details(p_id uuid)
returns table (exercise_id uuid, sets integer, reps_min integer, reps_max integer, rest_seconds integer, target_rpe numeric, notes text)
language sql stable as $f$
  select r.exercise_id, r.sets, r.reps_min, r.reps_max, r.rest_seconds, r.target_rpe, r.notes from public.routine_exercises r where r.id = p_id
$f$;

insert into public.exercises (id, owner_id, name, source, source_ref)
values ('e0000000-0000-4000-8000-000000000001', null, 'Sentadilla', 'seed', 'S001');

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at, starts_on)
values
  ('10000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', null, 'routine', 'Plantilla de rutina', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina en borrador', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina archivada', 'archived', now() - interval '60 days', null),
  ('10000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina activa', 'active', now() - interval '10 days', current_date - 10),
  ('10000000-0000-4000-8000-000000000010', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'routine', 'Rutina de cli-b', 'draft', null, null);

-- Un cliente con un vínculo solo pendiente con pro-a (9999…) y una rutina suya
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
values (
  '00000000-0000-0000-0000-000000000000', '99999999-9999-4999-8999-999999999999', 'authenticated', 'authenticated',
  'pendiente@evocoach.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
);
update public.profiles set role = 'client', full_name = 'Cli pendiente' where id = '99999999-9999-4999-8999-999999999999';
select pg_temp.give_health_consent('99999999-9999-4999-8999-999999999999');
insert into public.client_links (professional_id, client_id, status) values ('11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999', 'pending');
insert into public.plans (id, professional_id, client_id, kind, name, status)
values ('10000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999', 'routine', 'Rutina de un vínculo pendiente', 'draft');

insert into public.plan_days (id, plan_id, position, name)
values
  ('20000000-0000-4000-8000-000000000201', '10000000-0000-4000-8000-000000000002', 0, 'Base'),
  ('20000000-0000-4000-8000-000000000301', '10000000-0000-4000-8000-000000000003', 0, 'A'),
  ('20000000-0000-4000-8000-000000000302', '10000000-0000-4000-8000-000000000003', 1, 'B'),
  ('20000000-0000-4000-8000-000000000303', '10000000-0000-4000-8000-000000000003', 2, 'C'),
  ('20000000-0000-4000-8000-000000000401', '10000000-0000-4000-8000-000000000004', 0, 'Día'),
  ('20000000-0000-4000-8000-000000000501', '10000000-0000-4000-8000-000000000005', 0, 'Día'),
  ('20000000-0000-4000-8000-000000000601', '10000000-0000-4000-8000-000000000006', 0, 'Día'),
  ('20000000-0000-4000-8000-000000001001', '10000000-0000-4000-8000-000000000010', 0, 'Día');

insert into public.routine_exercises (id, plan_day_id, position, exercise_id, exercise_name, sets, reps_min, reps_max, rest_seconds, target_rpe, notes)
values
  ('50000000-0000-4000-8000-000000000301', '20000000-0000-4000-8000-000000000301', 0, 'e0000000-0000-4000-8000-000000000001', 'x', 4, 8, 10, 90, 8.5, 'Profundidad'),
  ('50000000-0000-4000-8000-000000000302', '20000000-0000-4000-8000-000000000301', 1, 'e0000000-0000-4000-8000-000000000001', 'x', 3, 10, 12, null, null, null),
  ('50000000-0000-4000-8000-000000000303', '20000000-0000-4000-8000-000000000301', 5, 'e0000000-0000-4000-8000-000000000001', 'x', 2, 15, 15, 0, 6, null),
  ('50000000-0000-4000-8000-000000000304', '20000000-0000-4000-8000-000000000303', 0, null, 'Ejercicio retirado', 5, 5, 5, 120, null, 'Ya no está en el catálogo'),
  ('50000000-0000-4000-8000-000000000201', '20000000-0000-4000-8000-000000000201', 0, 'e0000000-0000-4000-8000-000000000001', 'x', 3, 8, 12, null, null, null),
  ('50000000-0000-4000-8000-000000000202', '20000000-0000-4000-8000-000000000201', 1, 'e0000000-0000-4000-8000-000000000001', 'x', 3, 8, 12, null, null, null),
  ('50000000-0000-4000-8000-000000000401', '20000000-0000-4000-8000-000000000401', 0, 'e0000000-0000-4000-8000-000000000001', 'x', 3, 8, 12, null, null, null),
  ('50000000-0000-4000-8000-000000000501', '20000000-0000-4000-8000-000000000501', 0, 'e0000000-0000-4000-8000-000000000001', 'x', 3, 8, 12, null, null, null),
  ('50000000-0000-4000-8000-000000000601', '20000000-0000-4000-8000-000000000601', 0, 'e0000000-0000-4000-8000-000000000001', 'x', 3, 8, 12, null, null, null),
  ('50000000-0000-4000-8000-000000001001', '20000000-0000-4000-8000-000000001001', 0, 'e0000000-0000-4000-8000-000000000001', 'x', 3, 8, 12, null, null, null);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'reorder_routine_exercises', array['uuid', 'uuid[]'], 'existe public.reorder_routine_exercises');
select has_function('public', 'duplicate_routine_exercise', array['uuid'], 'existe public.duplicate_routine_exercise');
select has_function('private', 'reorder_routine_exercises', array['uuid', 'uuid[]'], 'existe private.reorder_routine_exercises');
select has_function('private', 'duplicate_routine_exercise', array['uuid'], 'existe private.duplicate_routine_exercise');

-- EXECUTE: las RPC públicas y su lógica, solo para authenticated
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('reorder_routine_exercises', 'duplicate_routine_exercise') and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'duplicate_routine_exercise', false, true, false),
      ('private', 'reorder_routine_exercises', false, true, false),
      ('public', 'duplicate_routine_exercise', false, true, false),
      ('public', 'reorder_routine_exercises', false, true, false)
  $$,
  'EXECUTE de las RPC de los ejercicios de una rutina'
);
-- La capa pública no eleva privilegios; la lógica de permiso, sí, con search_path vacío
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default", p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('reorder_routine_exercises', 'duplicate_routine_exercise') and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'duplicate_routine_exercise', true, 'search_path=""'),
      ('private', 'reorder_routine_exercises', true, 'search_path=""'),
      ('public', 'duplicate_routine_exercise', false, 'search_path=""'),
      ('public', 'reorder_routine_exercises', false, 'search_path=""')
  $$,
  'las funciones públicas son SECURITY INVOKER y la lógica de permiso, SECURITY DEFINER; todas con search_path vacío'
);

-- anon no ejecuta ninguna -------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000301']::uuid[]) $$, '42501', 'permission denied for function reorder_routine_exercises', 'anon no reordena ejercicios');
select throws_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000301') $$, '42501', 'permission denied for function duplicate_routine_exercise', 'anon no duplica ejercicios');
select pg_temp.act_reset();

-- Quien no es profesional no puede -------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000301']::uuid[]) $$, '42501', 'forbidden', 'un cliente no reordena los ejercicios ni de su propia rutina');
select throws_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000601') $$, '42501', 'forbidden', 'un cliente no duplica ejercicios');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000301') $$, '42501', 'forbidden', 'quien no ha completado el alta no duplica ejercicios');
select pg_temp.act_reset();
-- Una sesión sin usuario en el JWT tampoco puede
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000301']::uuid[]) $$, '42501', 'forbidden', 'sin usuario en el JWT no se reordenan ejercicios');
select throws_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000301') $$, '42501', 'forbidden', 'ni se duplican');
reset role;

-- Lo ajeno o inexistente da el mismo error ------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000301', '50000000-0000-4000-8000-000000000302', '50000000-0000-4000-8000-000000000303']::uuid[]) $$, '42501', 'forbidden', 'pro-b no reordena los ejercicios de un día de pro-a');
select throws_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000301') $$, '42501', 'forbidden', 'ni duplica sus ejercicios');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-0000000000ff', '{}'::uuid[]) $$, '42501', 'forbidden', 'un día que no existe da lo mismo que uno ajeno');
select throws_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-0000000000ff') $$, '42501', 'forbidden', 'un ejercicio que no existe, también');
-- Con su propio día no se cuelan ejercicios de otro: la lista no es la de su día
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000001001', array['50000000-0000-4000-8000-000000000301']::uuid[]) $$, 'P0001', 'conflict', 'con su día y un ejercicio ajeno, conflicto');
select pg_temp.act_reset();
select is(pg_temp.ex_order('20000000-0000-4000-8000-000000000301'), array['50000000-0000-4000-8000-000000000301', '50000000-0000-4000-8000-000000000302', '50000000-0000-4000-8000-000000000303']::uuid[], 'nada de eso movió los ejercicios de pro-a');

-- reorder_routine_exercises ------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000301', '50000000-0000-4000-8000-000000000302']::uuid[]) $$,
  'pro-a reordena los ejercicios de un día de su rutina en borrador (x3, x1, x2)'
);
select pg_temp.act_reset();
select is(pg_temp.ex_order('20000000-0000-4000-8000-000000000301'), array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000301', '50000000-0000-4000-8000-000000000302']::uuid[], 'los ejercicios quedan en el orden pedido');
select is(pg_temp.ex_positions('20000000-0000-4000-8000-000000000301'), array[0, 1, 2], 'las posiciones quedan en 0…n-1: el hueco (5) se compacta');
select is((select count(*) from public.routine_exercises where plan_day_id = '20000000-0000-4000-8000-000000000301'), 3::bigint, 'no se pierde ni se crea ningún ejercicio');

-- La lista tiene que ser exactamente la de los ejercicios del día: si no, no se mueve nada
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000301']::uuid[]) $$, 'P0001', 'conflict', 'una lista a la que le falta un ejercicio es un conflicto');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000301', '50000000-0000-4000-8000-000000000302', '50000000-0000-4000-8000-000000000304']::uuid[]) $$, 'P0001', 'conflict', 'una lista con un ejercicio de más (de otro día) es un conflicto');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000301', '50000000-0000-4000-8000-000000000304']::uuid[]) $$, 'P0001', 'conflict', 'una lista con el mismo número de ejercicios pero uno de otro día es un conflicto');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000301']::uuid[]) $$, 'P0001', 'conflict', 'una lista con un ejercicio repetido es un conflicto');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', '{}'::uuid[]) $$, 'P0001', 'conflict', 'una lista vacía en un día con ejercicios es un conflicto');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', null) $$, 'P0001', 'conflict', 'una lista nula es un conflicto');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000301', null]::uuid[]) $$, 'P0001', 'conflict', 'una lista con un elemento nulo es un conflicto');
select pg_temp.act_reset();
select is(pg_temp.ex_order('20000000-0000-4000-8000-000000000301'), array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000301', '50000000-0000-4000-8000-000000000302']::uuid[], 'ningún conflicto cambió el orden');

-- Un día sin ejercicios admite la lista vacía; una plantilla, una rutina activa y un día de un solo ejercicio también se reordenan
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000302', '{}'::uuid[]) $$, 'un día sin ejercicios admite la lista vacía');
select lives_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000303', array['50000000-0000-4000-8000-000000000304']::uuid[]) $$, 'un día con un solo ejercicio admite su lista');
select lives_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000201', array['50000000-0000-4000-8000-000000000202', '50000000-0000-4000-8000-000000000201']::uuid[]) $$, 'pro-a reordena los ejercicios de una plantilla');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000401', array['50000000-0000-4000-8000-000000000401']::uuid[]) $$, 'P0001', 'plan_archived', 'los ejercicios de un plan archivado no se reordenan');
select throws_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000501', array['50000000-0000-4000-8000-000000000501']::uuid[]) $$, '42501', 'not_linked', 'ni los de un cliente sin vínculo activo');
select pg_temp.act_reset();
select is(pg_temp.ex_order('20000000-0000-4000-8000-000000000201'), array['50000000-0000-4000-8000-000000000202', '50000000-0000-4000-8000-000000000201']::uuid[], 'la plantilla quedó en el orden pedido');

-- duplicate_routine_exercise -----------------------------------------------------------------------------------------------
-- El catálogo cambia después de añadir el ejercicio: la copia lleva el nombre de ahora (lo copia el trigger del catálogo)
update public.exercises set name = 'Sentadilla renombrada' where id = 'e0000000-0000-4000-8000-000000000001';
-- El ejercicio del día C (reordenado antes, así que en la posición 0) pasa a la 7: mayor que la de lo que se duplica en el día A,
-- para ver que duplicar no desplaza lo de otro día
update public.routine_exercises set position = 7 where id = '50000000-0000-4000-8000-000000000304';

select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'copy', public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000301') $$, 'pro-a duplica x1 (con todos los detalles)');
select pg_temp.act_reset();
select is(
  pg_temp.ex_order('20000000-0000-4000-8000-000000000301'),
  array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000301', pg_temp.id_of('copy'), '50000000-0000-4000-8000-000000000302']::uuid[],
  'la copia queda justo después del original y lo que venía detrás se desplaza'
);
select is(pg_temp.ex_positions('20000000-0000-4000-8000-000000000301'), array[0, 1, 2, 3], 'con posiciones consecutivas');
select is(pg_temp.ex_positions('20000000-0000-4000-8000-000000000303'), array[7], 'los ejercicios de otro día no se desplazan, aunque su posición sea mayor');
select results_eq(
  $$ select * from pg_temp.ex_details(pg_temp.id_of('copy')) $$,
  $$ select * from pg_temp.ex_details('50000000-0000-4000-8000-000000000301') $$,
  'la copia tiene el mismo ejercicio, series, repeticiones, descanso, RPE y nota'
);
select results_eq(
  $$ select plan_day_id, plan_id from public.routine_exercises where id = pg_temp.id_of('copy') $$,
  $$ select plan_day_id, plan_id from public.routine_exercises where id = '50000000-0000-4000-8000-000000000301' $$,
  'es del mismo día y del mismo plan'
);
select isnt(pg_temp.id_of('copy'), '50000000-0000-4000-8000-000000000301'::uuid, 'la copia tiene id nuevo');
select is((select exercise_name from public.routine_exercises where id = pg_temp.id_of('copy')), 'Sentadilla renombrada', 'la copia lleva el nombre actual del catálogo');
select is((select exercise_name from public.routine_exercises where id = '50000000-0000-4000-8000-000000000301'), 'Sentadilla', 'el original conserva el suyo');
-- Editar la copia no cambia el original
select pg_temp.act_as('pro_a');
select lives_ok($$ update public.routine_exercises set sets = 9 where id = pg_temp.id_of('copy') $$, 'pro-a cambia las series de la copia');
select pg_temp.act_reset();
select is((select sets from public.routine_exercises where id = '50000000-0000-4000-8000-000000000301'), 4, 'el original no cambia');
-- Duplicar el último ejercicio lo pone al final
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'copy_last', public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000302') $$, 'pro-a duplica el último ejercicio del día (x2)');
select pg_temp.act_reset();
select is((pg_temp.ex_order('20000000-0000-4000-8000-000000000301'))[5], pg_temp.id_of('copy_last'), 'la copia del último queda al final');
select is(pg_temp.ex_positions('20000000-0000-4000-8000-000000000301'), array[0, 1, 2, 3, 4], 'con posiciones consecutivas');
-- Un ejercicio sin ejercicio de catálogo (borrado) conserva su nombre en la copia
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'copy_gone', public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000304') $$, 'pro-a duplica un ejercicio que ya no está en el catálogo');
select pg_temp.act_reset();
select results_eq(
  $$ select exercise_id, exercise_name::text collate "default", notes::text collate "default" from public.routine_exercises where id = pg_temp.id_of('copy_gone') $$,
  $$ values (null::uuid, 'Ejercicio retirado'::text, 'Ya no está en el catálogo'::text) $$,
  'la copia conserva su nombre y su nota, sin ejercicio de catálogo'
);
-- Planes que no se tocan, y los que sí
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000401') $$, 'P0001', 'plan_archived', 'un ejercicio de un plan archivado no se duplica');
select throws_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000501') $$, '42501', 'not_linked', 'ni el de un cliente sin vínculo activo');
select lives_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000601') $$, 'un ejercicio de una rutina activa sí se duplica');
select lives_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000202') $$, 'y uno de una plantilla');
select pg_temp.act_reset();
select is((select count(*) from public.routine_exercises where plan_day_id = '20000000-0000-4000-8000-000000000401'), 1::bigint, 'el plan archivado sigue con su único ejercicio');
select is((select count(*) from public.routine_exercises where plan_day_id = '20000000-0000-4000-8000-000000001001'), 1::bigint, 'el plan de pro-b no recibió ningún ejercicio');
select is(pg_temp.ex_order('20000000-0000-4000-8000-000000001001'), array['50000000-0000-4000-8000-000000001001']::uuid[], 'ni cambió el suyo');
select is((select count(*) from public.routine_exercises where plan_day_id = '20000000-0000-4000-8000-000000000302'), 0::bigint, 'el día vacío sigue vacío');

select * from finish();
rollback;

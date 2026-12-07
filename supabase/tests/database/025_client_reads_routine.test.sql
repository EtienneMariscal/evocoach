-- T5.3: lo que el cliente lee de su rutina vigente, con la consulta que hace la app (ADR 0049).
--
-- `routineRepository.activeRoutine` pide a PostgREST la rutina ACTIVA del cliente con sus días y ejercicios y, embebida, la ficha del
-- ejercicio del catálogo (`exercises(muscle_group, equipment, instructions, video_url)`). Esa ficha es lo ÚNICO que el cliente lee de
-- `exercises`, y la RLS solo se la deja ver si el ejercicio es del catálogo global o está en un plan suyo que no es borrador
-- (`exercises_select_plan_client`, migración 005). Aquí se ejecuta el mismo recorrido como SQL (los mismos joins, bajo RLS) mirando
-- qué ve cada actor: el borrador no enseña nada, la publicación enseña la ficha del ejercicio PROPIO del profesional, ni el
-- cliente de otro profesional ni otro profesional la ven, un ejercicio borrado del catálogo deja la copia del nombre y la ficha
-- vacía, y archivada la rutina el histórico sigue legible pero la consulta de la app (solo la activa) ya no la trae.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Usa el ejercicio
-- «Dominadas» del catálogo de la migración 016. Todo se deshace al final de la transacción.
begin;

\ir support/harness.psql

select plan(19);

select pg_temp.setup_actors();

-- Ejercicios propios con la ficha completa: uno de pro-a (el que irá en la rutina) y otro de pro-b (que ningún cliente de pro-a ve).
insert into public.exercises (id, owner_id, name, muscle_group, equipment, instructions, video_url, source)
values
  ('e5000000-0000-4000-8000-0000000000a1', '11111111-1111-4111-8111-111111111111', 'Press banca con pausa', 'Pecho', 'Barra', 'Baja la barra al pecho y empuja.', 'https://example.com/press-banca', 'custom'),
  ('e5000000-0000-4000-8000-0000000000b1', '22222222-2222-4222-8222-222222222222', 'Secreto de pro B', 'Espalda', 'Mancuerna', 'Solo para los clientes de pro B.', 'https://example.com/secreto', 'custom');

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- La consulta de la app como SQL: rutina activa de cli-a con sus días, ejercicios y la ficha del catálogo (a la izquierda: el
-- ejercicio puede haberse borrado del catálogo, o no ser legible, y la fila de la rutina sigue ahí). Con los permisos de quien llama.
create function pg_temp.app_routine()
returns table (exercise_name text, exercise_id uuid, muscle_group text, equipment text, instructions text, video_url text)
language sql
stable
as $f$
  select r.exercise_name::text, e.id, e.muscle_group::text, e.equipment::text, e.instructions::text, e.video_url::text
  from public.plans p
  join public.plan_days d on d.plan_id = p.id
  join public.routine_exercises r on r.plan_day_id = d.id
  left join public.exercises e on e.id = r.exercise_id
  where p.client_id = '44444444-4444-4444-8444-444444444444'
    and p.kind = 'routine'
    and p.status = 'active'
  order by d.position, r.position
$f$;
grant execute on function pg_temp.app_routine() to public;

-- 1. pro-a monta la rutina (borrador) con su ejercicio propio y uno del catálogo --------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$
    insert into public.plans (professional_id, client_id, kind, name)
    values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina de fuerza')
  $$,
  'pro-a crea la rutina de cli-a'
);
insert into pg_temp.ids select 'routine', id from public.plans where name = 'Rutina de fuerza';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('routine'), 0, 'Empuje');
insert into pg_temp.ids select 'day', id from public.plan_days where plan_id = pg_temp.id_of('routine');
select lives_ok(
  $$
    insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max, rest_seconds, target_rpe, notes)
    values
      (pg_temp.id_of('day'), 0, 'e5000000-0000-4000-8000-0000000000a1', 4, 6, 8, 120, 8.5, 'Pausa de un segundo en el pecho.'),
      (pg_temp.id_of('day'), 1, (select id from public.exercises where source = 'seed' and name = 'Dominadas'), 3, 8, 10, null, null, null)
  $$,
  'añade un ejercicio propio y uno del catálogo'
);

-- 2. Mientras es borrador, cli-a no lee nada: ni la rutina ni la ficha del ejercicio propio -------------------------------------------
select pg_temp.act_as('cli_a');
select is((select count(*) from pg_temp.app_routine()), 0::bigint, 'borrador: la consulta de la app no trae nada');
select is((select count(*) from public.routine_exercises), 0::bigint, 'borrador: cli-a no lee los ejercicios de la rutina');
select is(
  (select count(*) from public.exercises where id = 'e5000000-0000-4000-8000-0000000000a1'),
  0::bigint,
  'borrador: cli-a no lee la ficha del ejercicio propio de su profesional'
);

-- 3. Publicada: cli-a lee la rutina con la ficha de cada ejercicio, y nada más ---------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.publish_plan(pg_temp.id_of('routine')) $$, 'pro-a publica la rutina');

select pg_temp.act_as('cli_a');
select results_eq(
  $$ select exercise_name, muscle_group, equipment, instructions, video_url from pg_temp.app_routine() limit 1 $$,
  $$ values ('Press banca con pausa'::text, 'Pecho'::text, 'Barra'::text, 'Baja la barra al pecho y empuja.'::text, 'https://example.com/press-banca'::text) $$,
  'publicada: cli-a lee la ficha completa del ejercicio propio de su profesional'
);
select results_eq(
  $$ select exercise_name, exercise_id is not null from pg_temp.app_routine() offset 1 $$,
  $$ values ('Dominadas'::text, true) $$,
  'publicada: y la del ejercicio del catálogo'
);
select is((select count(*) from pg_temp.app_routine()), 2::bigint, 'publicada: la consulta de la app trae los dos ejercicios');
select results_eq(
  $$ select sets, reps_min, reps_max, rest_seconds, target_rpe::numeric, notes from public.routine_exercises order by position limit 1 $$,
  $$ values (4, 6, 8, 120, 8.5::numeric, 'Pausa de un segundo en el pecho.'::text) $$,
  'publicada: lee series, repeticiones, descanso, RPE y nota de la rutina'
);
select is(
  (select count(*) from public.exercises where id = 'e5000000-0000-4000-8000-0000000000b1'),
  0::bigint,
  'publicada: no lee el ejercicio propio de otro profesional que no está en su plan'
);

-- 4. Quien no es su cliente no lee la rutina ni la ficha de su ejercicio propio -------------------------------------------------------
select pg_temp.act_as('cli_b');
select is((select count(*) from public.routine_exercises), 0::bigint, 'cli-b no lee los ejercicios de la rutina de cli-a');
select is(
  (select count(*) from public.exercises where id = 'e5000000-0000-4000-8000-0000000000a1'),
  0::bigint,
  'cli-b no lee el ejercicio propio de pro-a, aunque esté en una rutina publicada'
);
select pg_temp.act_as('pro_b');
select is(
  (select count(*) from public.exercises where id = 'e5000000-0000-4000-8000-0000000000a1'),
  0::bigint,
  'pro-b no lee el ejercicio propio de pro-a'
);

-- 5. Si pro-a borra su ejercicio del catálogo, la rutina conserva el nombre y la ficha sale vacía -------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ delete from public.exercises where id = 'e5000000-0000-4000-8000-0000000000a1' $$,
  'pro-a borra su ejercicio propio del catálogo'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select exercise_name, exercise_id, muscle_group, video_url from pg_temp.app_routine() limit 1 $$,
  $$ values ('Press banca con pausa'::text, null::uuid, null::text, null::text) $$,
  'borrado del catálogo: la rutina conserva el nombre y no hay ficha (la app lo enseña sin ficha)'
);

-- 6. Archivada la rutina, la consulta de la app (solo la activa) ya no la trae; el histórico sigue legible -----------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.archive_plan(pg_temp.id_of('routine')) $$, 'pro-a archiva la rutina');
select pg_temp.act_as('cli_a');
select is((select count(*) from pg_temp.app_routine()), 0::bigint, 'archivada: la consulta de la app (solo la activa) no trae nada');
select is((select count(*) from public.routine_exercises), 2::bigint, 'archivada: el histórico sigue legible para cli-a');

select * from finish();
rollback;

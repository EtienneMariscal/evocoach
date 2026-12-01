-- Migración 010: un `client_updated_at` NULL explícito falla (23502) en vez de convertirse en 2000-01-01.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculo activo pro-a ↔ cli-a. Lo propio de esta prueba se monta
-- aquí (como postgres) con los mismos ids que 008_client_logs.test.sql. Todo se deshace al final de la transacción.
--   planes (e1…): 01 dieta activa y 02 rutina activa de cli-a (pro-a); un día por plan (d1…01 y d1…02)
--   comidas (b1…): 01 y 11 del día de la dieta; ejercicios (c1…): 21 y 22 del día de la rutina
--   registros base de cli-a (con client_updated_at 3 días atrás): comida a3…01, entreno f3…01, serie 53…01 y medida 63…01
-- Para cada una de las cuatro tablas (meal_completions, workout_logs, workout_set_logs, body_measurements):
--   · NULL explícito en un INSERT, en un UPDATE y en un upsert (el de PostgREST) → 23502, la fila conserva su hora y los
--     intentos rechazados no anotan actividad en client_activity (se vacía antes de cada tabla: con la función antigua, el
--     NULL pasaba a 2000-01-01 y creaba la fila de actividad)
--   · el resto no cambia: sin hora, la del servidor; una hora de infinity o adelantada se acota a now(); una de -infinity o
--     anterior al año 2000 (1970), a 2000-01-01
begin;

\ir support/harness.psql

select plan(77);

select pg_temp.setup_actors();

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values
  ('e1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta activa', 'active', now() - interval '5 days'),
  ('e1000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina activa', 'active', now() - interval '5 days');
insert into public.plan_days (id, plan_id, position)
values
  ('d1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 1),
  ('d1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000002', 1);
insert into public.diet_meals (id, plan_day_id, position, meal_type)
values
  ('b1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 1, 'breakfast'),
  ('b1000000-0000-4000-8000-000000000011', 'd1000000-0000-4000-8000-000000000001', 2, 'lunch');
insert into public.routine_exercises (id, plan_day_id, position, exercise_name, sets, reps_min, reps_max)
values
  ('c1000000-0000-4000-8000-000000000021', 'd1000000-0000-4000-8000-000000000002', 1, 'Sentadilla', 4, 8, 10),
  ('c1000000-0000-4000-8000-000000000022', 'd1000000-0000-4000-8000-000000000002', 2, 'Press banca', 3, 8, 10);

-- Registros base (hora del cliente 3 días atrás: dentro del rango, así que el servidor la deja como está)
insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at)
values ('a3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', date '2020-06-01', now() - interval '3 days');
insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, client_updated_at)
values ('f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', date '2020-06-01', now() - interval '1 hour', now() - interval '3 days');
insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at)
values ('53000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 1, 8, now() - interval '3 days');
insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
values ('63000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', date '2020-06-01', 'weight', 75, now() - interval '3 days');

-- (el fixture anotó actividad: se parte de cero)
delete from public.client_activity;

-- Las funciones de trigger siguen igual de cerradas: SECURITY DEFINER, search_path vacío y EXECUTE para nadie ---------
select results_eq(
  $$
    select p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute'),
           p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname in ('prepare_meal_completion', 'prepare_workout_log', 'prepare_workout_set_log', 'prepare_body_measurement')
    order by 1
  $$,
  $$
    values
      ('prepare_body_measurement', false, false, false, true, 'search_path=""'),
      ('prepare_meal_completion', false, false, false, true, 'search_path=""'),
      ('prepare_workout_log', false, false, false, true, 'search_path=""'),
      ('prepare_workout_set_log', false, false, false, true, 'search_path=""')
  $$,
  'las cuatro funciones prepare_*: sin EXECUTE para anon, authenticated ni service_role, SECURITY DEFINER y search_path vacío'
);

select pg_temp.act_as('cli_a');

-- meal_completions ---------------------------------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at) values ('a3000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', date '2020-06-02', null) $$,
  '23502', 'null value in column "client_updated_at" of relation "meal_completions" violates not-null constraint',
  'una comida con la hora de cliente NULL falla (no se disfraza de 2000-01-01)'
);
select throws_ok(
  $$ update public.meal_completions set client_updated_at = null where id = 'a3000000-0000-4000-8000-000000000001' $$,
  '23502', 'null value in column "client_updated_at" of relation "meal_completions" violates not-null constraint',
  'tampoco al editarla'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at)
     values ('a3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', date '2020-06-01', null)
     on conflict (client_id, meal_id, local_date) do update set client_updated_at = excluded.client_updated_at $$,
  '23502', 'null value in column "client_updated_at" of relation "meal_completions" violates not-null constraint',
  'ni en un upsert por la clave natural'
);
select is(
  (select client_updated_at from public.meal_completions where id = 'a3000000-0000-4000-8000-000000000001'),
  now() - interval '3 days',
  'la comida conserva su hora tras los tres intentos'
);
select pg_temp.act_reset();
select is((select count(*) from public.client_activity), 0::bigint, 'los intentos con NULL en meal_completions no anotan actividad');
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a3000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', date '2020-06-03') $$,
  'una comida sin hora de cliente (la columna no va en el insert)'
);
select is((select client_updated_at from public.meal_completions where id = 'a3000000-0000-4000-8000-000000000003'), now(), 'toma la hora del servidor');
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at) values ('a3000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', date '2020-06-04', '-infinity') $$,
  'una comida con una hora de cliente de -infinity'
);
select is((select client_updated_at from public.meal_completions where id = 'a3000000-0000-4000-8000-000000000004'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at) values ('a3000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', date '2020-06-05', now() + interval '2 days') $$,
  'una comida con una hora de cliente adelantada'
);
select is((select client_updated_at from public.meal_completions where id = 'a3000000-0000-4000-8000-000000000005'), now(), 'se acota por arriba a la hora del servidor');
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at) values ('a3000000-0000-4000-8000-000000000006', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', date '2020-06-06', 'infinity') $$,
  'una comida con una hora de cliente de infinity'
);
select is((select client_updated_at from public.meal_completions where id = 'a3000000-0000-4000-8000-000000000006'), now(), 'también se acota a la hora del servidor');
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at) values ('a3000000-0000-4000-8000-000000000007', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', date '2020-06-07', timestamptz '1970-01-01 00:00+00') $$,
  'una comida con una hora de cliente anterior al año 2000 (1970)'
);
select is((select client_updated_at from public.meal_completions where id = 'a3000000-0000-4000-8000-000000000007'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok($$ update public.meal_completions set client_updated_at = '-infinity' where id = 'a3000000-0000-4000-8000-000000000001' $$, 'editar la hora a -infinity');
select is((select client_updated_at from public.meal_completions where id = 'a3000000-0000-4000-8000-000000000001'), timestamptz '2000-01-01 00:00+00', 'también se acota por abajo');
select lives_ok($$ update public.meal_completions set client_updated_at = now() + interval '2 days' where id = 'a3000000-0000-4000-8000-000000000001' $$, 'editar la hora a una adelantada');
select is((select client_updated_at from public.meal_completions where id = 'a3000000-0000-4000-8000-000000000001'), now(), 'también se acota por arriba');

-- workout_logs -------------------------------------------------------------------------------------------------------
select pg_temp.act_reset();
delete from public.client_activity;
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, client_updated_at) values ('f3000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', date '2020-06-02', now() - interval '1 hour', null) $$,
  '23502', 'null value in column "client_updated_at" of relation "workout_logs" violates not-null constraint',
  'un entreno con la hora de cliente NULL falla (no se disfraza de 2000-01-01)'
);
select throws_ok(
  $$ update public.workout_logs set client_updated_at = null where id = 'f3000000-0000-4000-8000-000000000001' $$,
  '23502', 'null value in column "client_updated_at" of relation "workout_logs" violates not-null constraint',
  'tampoco al editarlo'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, client_updated_at)
     values ('f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', date '2020-06-01', now() - interval '1 hour', null)
     on conflict (id) do update set client_updated_at = excluded.client_updated_at $$,
  '23502', 'null value in column "client_updated_at" of relation "workout_logs" violates not-null constraint',
  'ni en un upsert por id'
);
select is(
  (select client_updated_at from public.workout_logs where id = 'f3000000-0000-4000-8000-000000000001'),
  now() - interval '3 days',
  'el entreno conserva su hora tras los tres intentos'
);
select pg_temp.act_reset();
select is((select count(*) from public.client_activity), 0::bigint, 'los intentos con NULL en workout_logs no anotan actividad');
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f3000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', date '2020-06-03', now() - interval '1 hour') $$,
  'un entreno sin hora de cliente (la columna no va en el insert)'
);
select is((select client_updated_at from public.workout_logs where id = 'f3000000-0000-4000-8000-000000000003'), now(), 'toma la hora del servidor');
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, client_updated_at) values ('f3000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', date '2020-06-04', now() - interval '1 hour', '-infinity') $$,
  'un entreno con una hora de cliente de -infinity'
);
select is((select client_updated_at from public.workout_logs where id = 'f3000000-0000-4000-8000-000000000004'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, client_updated_at) values ('f3000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', date '2020-06-05', now() - interval '1 hour', now() + interval '2 days') $$,
  'un entreno con una hora de cliente adelantada'
);
select is((select client_updated_at from public.workout_logs where id = 'f3000000-0000-4000-8000-000000000005'), now(), 'se acota por arriba a la hora del servidor');
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, client_updated_at) values ('f3000000-0000-4000-8000-000000000006', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', date '2020-06-06', now() - interval '1 hour', 'infinity') $$,
  'un entreno con una hora de cliente de infinity'
);
select is((select client_updated_at from public.workout_logs where id = 'f3000000-0000-4000-8000-000000000006'), now(), 'también se acota a la hora del servidor');
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, client_updated_at) values ('f3000000-0000-4000-8000-000000000007', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', date '2020-06-07', now() - interval '1 hour', timestamptz '1970-01-01 00:00+00') $$,
  'un entreno con una hora de cliente anterior al año 2000 (1970)'
);
select is((select client_updated_at from public.workout_logs where id = 'f3000000-0000-4000-8000-000000000007'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok($$ update public.workout_logs set client_updated_at = '-infinity' where id = 'f3000000-0000-4000-8000-000000000001' $$, 'editar la hora a -infinity');
select is((select client_updated_at from public.workout_logs where id = 'f3000000-0000-4000-8000-000000000001'), timestamptz '2000-01-01 00:00+00', 'también se acota por abajo');
select lives_ok($$ update public.workout_logs set client_updated_at = now() + interval '2 days' where id = 'f3000000-0000-4000-8000-000000000001' $$, 'editar la hora a una adelantada');
select is((select client_updated_at from public.workout_logs where id = 'f3000000-0000-4000-8000-000000000001'), now(), 'también se acota por arriba');

-- workout_set_logs ---------------------------------------------------------------------------------------------------
select pg_temp.act_reset();
delete from public.client_activity;
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at) values ('53000000-0000-4000-8000-000000000002', 'f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 2, 8, null) $$,
  '23502', 'null value in column "client_updated_at" of relation "workout_set_logs" violates not-null constraint',
  'una serie con la hora de cliente NULL falla (no se disfraza de 2000-01-01)'
);
select throws_ok(
  $$ update public.workout_set_logs set client_updated_at = null where id = '53000000-0000-4000-8000-000000000001' $$,
  '23502', 'null value in column "client_updated_at" of relation "workout_set_logs" violates not-null constraint',
  'tampoco al editarla'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at)
     values ('53000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 1, 8, null)
     on conflict (workout_log_id, routine_exercise_id, set_index) do update set client_updated_at = excluded.client_updated_at $$,
  '23502', 'null value in column "client_updated_at" of relation "workout_set_logs" violates not-null constraint',
  'ni en un upsert por la clave natural'
);
select is(
  (select client_updated_at from public.workout_set_logs where id = '53000000-0000-4000-8000-000000000001'),
  now() - interval '3 days',
  'la serie conserva su hora tras los tres intentos'
);
select pg_temp.act_reset();
select is((select count(*) from public.client_activity), 0::bigint, 'los intentos con NULL en workout_set_logs no anotan actividad');
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('53000000-0000-4000-8000-000000000003', 'f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 3, 8) $$,
  'una serie sin hora de cliente (la columna no va en el insert)'
);
select is((select client_updated_at from public.workout_set_logs where id = '53000000-0000-4000-8000-000000000003'), now(), 'toma la hora del servidor');
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at) values ('53000000-0000-4000-8000-000000000004', 'f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 4, 8, '-infinity') $$,
  'una serie con una hora de cliente de -infinity'
);
select is((select client_updated_at from public.workout_set_logs where id = '53000000-0000-4000-8000-000000000004'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at) values ('53000000-0000-4000-8000-000000000005', 'f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 5, 8, now() + interval '2 days') $$,
  'una serie con una hora de cliente adelantada'
);
select is((select client_updated_at from public.workout_set_logs where id = '53000000-0000-4000-8000-000000000005'), now(), 'se acota por arriba a la hora del servidor');
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at) values ('53000000-0000-4000-8000-000000000006', 'f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 6, 8, 'infinity') $$,
  'una serie con una hora de cliente de infinity'
);
select is((select client_updated_at from public.workout_set_logs where id = '53000000-0000-4000-8000-000000000006'), now(), 'también se acota a la hora del servidor');
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at) values ('53000000-0000-4000-8000-000000000007', 'f3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 7, 8, timestamptz '1970-01-01 00:00+00') $$,
  'una serie con una hora de cliente anterior al año 2000 (1970)'
);
select is((select client_updated_at from public.workout_set_logs where id = '53000000-0000-4000-8000-000000000007'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok($$ update public.workout_set_logs set client_updated_at = '-infinity' where id = '53000000-0000-4000-8000-000000000001' $$, 'editar la hora a -infinity');
select is((select client_updated_at from public.workout_set_logs where id = '53000000-0000-4000-8000-000000000001'), timestamptz '2000-01-01 00:00+00', 'también se acota por abajo');
select lives_ok($$ update public.workout_set_logs set client_updated_at = now() + interval '2 days' where id = '53000000-0000-4000-8000-000000000001' $$, 'editar la hora a una adelantada');
select is((select client_updated_at from public.workout_set_logs where id = '53000000-0000-4000-8000-000000000001'), now(), 'también se acota por arriba');

-- body_measurements --------------------------------------------------------------------------------------------------
select pg_temp.act_reset();
delete from public.client_activity;
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at) values ('63000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', date '2020-06-02', 'weight', 75, null) $$,
  '23502', 'null value in column "client_updated_at" of relation "body_measurements" violates not-null constraint',
  'una medida con la hora de cliente NULL falla (no se disfraza de 2000-01-01)'
);
select throws_ok(
  $$ update public.body_measurements set client_updated_at = null where id = '63000000-0000-4000-8000-000000000001' $$,
  '23502', 'null value in column "client_updated_at" of relation "body_measurements" violates not-null constraint',
  'tampoco al editarla'
);
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
     values ('63000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', date '2020-06-01', 'weight', 75, null)
     on conflict (client_id, local_date, type) do update set client_updated_at = excluded.client_updated_at $$,
  '23502', 'null value in column "client_updated_at" of relation "body_measurements" violates not-null constraint',
  'ni en un upsert por la clave natural'
);
select is(
  (select client_updated_at from public.body_measurements where id = '63000000-0000-4000-8000-000000000001'),
  now() - interval '3 days',
  'la medida conserva su hora tras los tres intentos'
);
select pg_temp.act_reset();
select is((select count(*) from public.client_activity), 0::bigint, 'los intentos con NULL en body_measurements no anotan actividad');
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('63000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', date '2020-06-03', 'weight', 75) $$,
  'una medida sin hora de cliente (la columna no va en el insert)'
);
select is((select client_updated_at from public.body_measurements where id = '63000000-0000-4000-8000-000000000003'), now(), 'toma la hora del servidor');
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at) values ('63000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', date '2020-06-04', 'weight', 75, '-infinity') $$,
  'una medida con una hora de cliente de -infinity'
);
select is((select client_updated_at from public.body_measurements where id = '63000000-0000-4000-8000-000000000004'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at) values ('63000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', date '2020-06-05', 'weight', 75, now() + interval '2 days') $$,
  'una medida con una hora de cliente adelantada'
);
select is((select client_updated_at from public.body_measurements where id = '63000000-0000-4000-8000-000000000005'), now(), 'se acota por arriba a la hora del servidor');
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at) values ('63000000-0000-4000-8000-000000000006', '44444444-4444-4444-8444-444444444444', date '2020-06-06', 'weight', 75, 'infinity') $$,
  'una medida con una hora de cliente de infinity'
);
select is((select client_updated_at from public.body_measurements where id = '63000000-0000-4000-8000-000000000006'), now(), 'también se acota a la hora del servidor');
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at) values ('63000000-0000-4000-8000-000000000007', '44444444-4444-4444-8444-444444444444', date '2020-06-07', 'weight', 75, timestamptz '1970-01-01 00:00+00') $$,
  'una medida con una hora de cliente anterior al año 2000 (1970)'
);
select is((select client_updated_at from public.body_measurements where id = '63000000-0000-4000-8000-000000000007'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok($$ update public.body_measurements set client_updated_at = '-infinity' where id = '63000000-0000-4000-8000-000000000001' $$, 'editar la hora a -infinity');
select is((select client_updated_at from public.body_measurements where id = '63000000-0000-4000-8000-000000000001'), timestamptz '2000-01-01 00:00+00', 'también se acota por abajo');
select lives_ok($$ update public.body_measurements set client_updated_at = now() + interval '2 days' where id = '63000000-0000-4000-8000-000000000001' $$, 'editar la hora a una adelantada');
select is((select client_updated_at from public.body_measurements where id = '63000000-0000-4000-8000-000000000001'), now(), 'también se acota por arriba');

select pg_temp.act_reset();

select * from finish();
rollback;

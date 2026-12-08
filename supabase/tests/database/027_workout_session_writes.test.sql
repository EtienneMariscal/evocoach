-- T5.4: empezar un entreno y registrar sus series, con las MISMAS escrituras que hace la app (`workoutSessionsRepository`).
--
-- La 008 y la matriz de RLS (081) comprueban cada política y cada trigger de `workout_logs` y `workout_set_logs` por separado.
-- Esta prueba comprueba el uso que hace la sesión de entreno del cliente (ADR 0052): `start` es un upsert POR ID de `workout_logs`
-- (`on conflict (id) do update set` con TODAS las columnas escritas, que es lo que genera PostgREST con `onConflict: 'id'`),
-- `saveSet` es un upsert por id de `workout_set_logs` SIN `plan_id` ni `exercise_name` (no están en el GRANT de insert: los copia
-- el trigger) y `removeSet` es un borrado por id. Y los rechazos que la pantalla traduce: otro dispositivo con otro id para la
-- misma serie (clave natural, 23505 → `conflict`), un ejercicio de otro día o de otro cliente y un entreno inexistente (triggers,
-- 42501), valores fuera de rango (checks, 23514) y un plan ya archivado (RLS).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo lo demás lo crea la
-- prueba y se deshace al final de la transacción.
begin;

\ir support/harness.psql

select plan(36);

select pg_temp.setup_actors();

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- El día UTC de hoy (la base rechaza un `local_date` más de un día por delante del día UTC).
create function pg_temp.day(p_offset int) returns date language sql stable as $f$ select (now() at time zone 'utc')::date + p_offset $f$;
grant execute on function pg_temp.day(int) to public;

-- Lo que hace `start`: un upsert por id con las columnas que el cliente escribe, igual que PostgREST (`on conflict (id) do update set`
-- de todas las enviadas). Corre con los permisos de quien llama, así que se aplican la RLS y los triggers de verdad.
create function pg_temp.start_log(p_id uuid, p_plan uuid, p_day uuid, p_date date) returns void
language sql
as $f$
  insert into public.workout_logs as wl (id, client_id, plan_id, plan_day_id, local_date, status, started_at, client_updated_at)
  values (p_id, (select auth.uid()), p_plan, p_day, p_date, 'in_progress', now(), now())
  on conflict (id) do update set
    id = excluded.id,
    client_id = excluded.client_id,
    plan_id = excluded.plan_id,
    plan_day_id = excluded.plan_day_id,
    local_date = excluded.local_date,
    status = excluded.status,
    started_at = excluded.started_at,
    client_updated_at = excluded.client_updated_at
$f$;
grant execute on function pg_temp.start_log(uuid, uuid, uuid, date) to public;

-- Lo que hace `saveSet`: un upsert por id SIN `plan_id` ni `exercise_name` (los rellena el trigger antes de comprobar los NOT NULL).
create function pg_temp.save_set(p_id uuid, p_log uuid, p_exercise uuid, p_index int, p_reps int, p_weight numeric, p_rpe numeric)
returns void
language sql
as $f$
  insert into public.workout_set_logs as ws (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, rpe, client_updated_at)
  values (p_id, p_log, (select auth.uid()), p_exercise, p_index, p_reps, p_weight, p_rpe, now())
  on conflict (id) do update set
    id = excluded.id,
    workout_log_id = excluded.workout_log_id,
    client_id = excluded.client_id,
    routine_exercise_id = excluded.routine_exercise_id,
    set_index = excluded.set_index,
    reps = excluded.reps,
    weight_kg = excluded.weight_kg,
    rpe = excluded.rpe,
    client_updated_at = excluded.client_updated_at
$f$;
grant execute on function pg_temp.save_set(uuid, uuid, uuid, int, int, numeric, numeric) to public;

-- 0. Los profesionales montan y publican una rutina de dos ejercicios para cli-a y otra para cli-b ----------------------------
select pg_temp.act_as('pro_a');
insert into public.plans (professional_id, client_id, kind, name)
values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina de cli-a');
insert into pg_temp.ids select 'plan', id from public.plans where name = 'Rutina de cli-a';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('plan'), 0, 'Empuje');
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('plan'), 1, 'Tirón');
insert into pg_temp.ids select 'day', id from public.plan_days where plan_id = pg_temp.id_of('plan') and position = 0;
insert into pg_temp.ids select 'day2', id from public.plan_days where plan_id = pg_temp.id_of('plan') and position = 1;
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max, rest_seconds)
select pg_temp.id_of('day'), 0, (select id from public.exercises where source = 'seed' and name = 'Sentadilla con barra'), 4, 6, 8, 120;
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max)
select pg_temp.id_of('day'), 1, (select id from public.exercises where source = 'seed' and name = 'Dominadas'), 3, 8, 10;
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max)
select pg_temp.id_of('day2'), 0, (select id from public.exercises where source = 'seed' and name = 'Dominadas'), 3, 8, 10;
insert into pg_temp.ids select 'ex1', id from public.routine_exercises where plan_day_id = pg_temp.id_of('day') and position = 0;
insert into pg_temp.ids select 'ex2', id from public.routine_exercises where plan_day_id = pg_temp.id_of('day') and position = 1;
insert into pg_temp.ids select 'ex_day2', id from public.routine_exercises where plan_day_id = pg_temp.id_of('day2');
select lives_ok(
  $$ select public.publish_plan(pg_temp.id_of('plan')) $$,
  'pro-a publica la rutina de cli-a'
);

select pg_temp.act_as('pro_b');
insert into public.plans (professional_id, client_id, kind, name)
values ('22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'routine', 'Rutina de cli-b');
insert into pg_temp.ids select 'plan_b', id from public.plans where name = 'Rutina de cli-b';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('plan_b'), 0, 'Piernas');
insert into pg_temp.ids select 'day_b', id from public.plan_days where plan_id = pg_temp.id_of('plan_b');
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max)
select pg_temp.id_of('day_b'), 0, (select id from public.exercises where source = 'seed' and name = 'Sentadilla con barra'), 4, 6, 8;
insert into pg_temp.ids select 'ex_b', id from public.routine_exercises where plan_day_id = pg_temp.id_of('day_b');
select lives_ok(
  $$ select public.publish_plan(pg_temp.id_of('plan_b')) $$,
  'pro-b publica la rutina de cli-b'
);

-- 1. Empezar el entreno: el primer toque y el reintento -------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(0)) $$,
  'cli-a empieza el entreno de «Empuje» (upsert por id)'
);
select results_eq(
  $$ select id::text, status::text, started_at is not null, finished_at is null from public.workout_logs where plan_day_id = pg_temp.id_of('day') $$,
  $$ values ('0193c3a4-0000-7000-8000-0000000000a1'::text, 'in_progress'::text, true, true) $$,
  'queda UN entreno en curso, empezado y sin terminar, con el id que generó el dispositivo'
);
select lives_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(0)) $$,
  'repetir la misma escritura (un reintento tras perder la respuesta) no falla'
);
select results_eq(
  $$ select count(*)::int from public.workout_logs where plan_day_id = pg_temp.id_of('day') $$,
  $$ values (1) $$,
  'y no crea un segundo entreno'
);

-- La consulta que ofrece «Continuar entreno»: el entreno en curso de ese día de la rutina y ese día del calendario.
select results_eq(
  $$
    select id::text from public.workout_logs
    where client_id = '44444444-4444-4444-8444-444444444444' and plan_day_id = pg_temp.id_of('day')
      and local_date = pg_temp.day(0) and status = 'in_progress'
    order by created_at desc limit 1
  $$,
  $$ values ('0193c3a4-0000-7000-8000-0000000000a1'::text) $$,
  'la consulta de «continuar» encuentra el entreno en curso'
);

-- 2. Registrar series: sin plan ni nombre, que copia el trigger -------------------------------------------------------------------
select lives_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000b1', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 1, 8, 72.5, 7.5) $$,
  'cli-a registra la serie 1 de la sentadilla sin mandar plan ni nombre del ejercicio'
);
select results_eq(
  $$ select plan_id = pg_temp.id_of('plan'), exercise_name, set_index, reps, weight_kg::numeric, rpe::numeric from public.workout_set_logs where id = '0193c3a4-0000-7000-8000-0000000000b1' $$,
  $$ values (true, 'Sentadilla con barra'::text, 1, 8, 72.5::numeric, 7.5::numeric) $$,
  'el trigger copió el plan y el nombre del ejercicio, y lo escrito es lo que llegó'
);
select lives_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000b1', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 1, 8, 72.5, 7.5) $$,
  'repetir la misma serie (un reintento) no falla'
);
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = '0193c3a4-0000-7000-8000-0000000000a1' $$,
  $$ values (1) $$,
  'y no la duplica'
);
select lives_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000b1', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 1, 10, 70, null) $$,
  'corregir la serie con SU id (reps, carga y sin RPE) la actualiza'
);
select results_eq(
  $$ select id::text, reps, weight_kg::numeric, rpe from public.workout_set_logs where workout_log_id = '0193c3a4-0000-7000-8000-0000000000a1' $$,
  $$ values ('0193c3a4-0000-7000-8000-0000000000b1'::text, 10, 70::numeric, null::numeric) $$,
  'la fila es la misma, con los valores nuevos y el RPE vacío'
);
select lives_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000b2', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex2'), 1, 12, null, null) $$,
  'una serie sin carga ni RPE (peso corporal) se acepta'
);
select results_eq(
  $$ select reps, weight_kg is null, rpe is null from public.workout_set_logs where id = '0193c3a4-0000-7000-8000-0000000000b2' $$,
  $$ values (12, true, true) $$,
  'y queda con la carga y el RPE vacíos'
);

-- 3. La lectura de la sesión: el entreno con sus series (lo que pide `read`) -------------------------------------------------------
select results_eq(
  $$
    select wl.id::text, wl.status::text, count(ws.id)::int
    from public.workout_logs wl
    left join public.workout_set_logs ws on ws.workout_log_id = wl.id
    where wl.id = '0193c3a4-0000-7000-8000-0000000000a1' and wl.client_id = '44444444-4444-4444-8444-444444444444'
    group by wl.id, wl.status
  $$,
  $$ values ('0193c3a4-0000-7000-8000-0000000000a1'::text, 'in_progress'::text, 2) $$,
  'el entreno sale con sus dos series'
);

-- 4. Otro dispositivo, otro ejercicio y entrenos que no son suyos ------------------------------------------------------------------
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000ff', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 1, 8, 60, null) $$,
  '23505',
  null,
  'otro id para la misma serie (mismo entreno, ejercicio y número) choca con la clave natural (la app lo traduce a «conflict»)'
);
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000c1', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex_day2'), 1, 8, null, null) $$,
  '42501',
  'exercise not available',
  'un ejercicio de OTRO día de la rutina no se puede registrar en este entreno'
);
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000c2', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex_b'), 1, 8, null, null) $$,
  '42501',
  'exercise not available',
  'ni un ejercicio de la rutina de otro cliente'
);
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000c3', '0193c3a4-0000-7000-8000-0000000000e9', pg_temp.id_of('ex1'), 1, 8, null, null) $$,
  '42501',
  'workout not available',
  'un entreno que no existe no admite series'
);
select throws_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000000a2', pg_temp.id_of('plan_b'), pg_temp.id_of('day_b'), pg_temp.day(0)) $$,
  '42501',
  'plan day not available',
  'cli-a no puede empezar un entreno de la rutina de otro cliente'
);
select throws_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000000a3', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(2)) $$,
  '23514',
  'log date is in the future',
  'un día más de uno por delante del día UTC se rechaza'
);

-- 5. Valores fuera de rango ---------------------------------------------------------------------------------------------------------
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000d1', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 2, 501, null, null) $$,
  '23514',
  null,
  'más de 500 repeticiones se rechaza'
);
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000d2', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 2, 8, 1000.01, null) $$,
  '23514',
  null,
  'más de 1000 kg se rechaza'
);
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000d3', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 2, 8, null, 0.9) $$,
  '23514',
  null,
  'un RPE por debajo de 1 se rechaza'
);
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000d4', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 51, 8, null, null) $$,
  '23514',
  null,
  'una serie por encima de la 50 se rechaza'
);

-- 6. Borrar una serie ---------------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ delete from public.workout_set_logs where id = '0193c3a4-0000-7000-8000-0000000000b2' $$,
  'borrar una serie es borrar la fila por su id'
);
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = '0193c3a4-0000-7000-8000-0000000000a1' $$,
  $$ values (1) $$,
  'queda solo la otra serie'
);
select lives_ok(
  $$ delete from public.workout_set_logs where id = '0193c3a4-0000-7000-8000-0000000000b2' $$,
  'borrar otra vez una serie que ya no está no es un error (borra cero filas)'
);

-- 7. El profesional lee el entreno, pero no escribe en él --------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = '0193c3a4-0000-7000-8000-0000000000a1' $$,
  $$ values (1) $$,
  'pro-a, con vínculo activo, lee las series de cli-a'
);
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000e1', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 3, 8, null, null) $$,
  '42501',
  'workout not available',
  'pero no puede registrar series en el entreno de su cliente'
);
select pg_temp.act_as('pro_b');
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = '0193c3a4-0000-7000-8000-0000000000a1' $$,
  $$ values (0) $$,
  'pro-b no ve nada del entreno de cli-a'
);

-- 8. El profesional archiva la rutina: se puede borrar, pero no registrar ni empezar -------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.archive_plan(pg_temp.id_of('plan')) $$, 'pro-a archiva la rutina');
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000000b3', '0193c3a4-0000-7000-8000-0000000000a1', pg_temp.id_of('ex1'), 2, 8, null, null) $$,
  '42501',
  'new row violates row-level security policy for table "workout_set_logs"',
  'con la rutina archivada ya no se registran series (la app lo traduce a «forbidden»)'
);
select throws_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000000a4', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(0)) $$,
  '42501',
  'new row violates row-level security policy for table "workout_logs"',
  'ni se empieza un entreno nuevo'
);
select lives_ok(
  $$ delete from public.workout_set_logs where id = '0193c3a4-0000-7000-8000-0000000000b1' $$,
  'pero sí se puede borrar una serie suya: el borrado no depende del plan'
);

select * from finish();
rollback;

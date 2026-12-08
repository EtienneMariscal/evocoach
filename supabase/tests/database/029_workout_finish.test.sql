-- T5.5: terminar y descartar un entreno, con las MISMAS escrituras que hace la app (`workoutSessionsRepository`).
--
-- La 008 y la matriz de RLS (081) comprueban cada política, cada restricción y cada trigger de `workout_logs` por separado; la 027
-- (T5.4) comprueba empezar el entreno y registrar series. Esta prueba comprueba lo que añade T5.5 (ADR 0054), sin migración:
--   - `finish` es un `UPDATE` de ese entreno (`status = 'completed'`, `finished_at`, `client_updated_at`) con `where id and
--     client_id ... returning id`, que es lo que genera PostgREST con `.update(...).eq().eq().select('id')`. No filtra por estado:
--     repetirlo (un reintento tras perder la respuesta) es inocuo. Sin filas devueltas la app dice «not_found».
--   - La hora de fin que manda la app es «ahora» acotada a [inicio, inicio + 24 h]: un entreno abandonado se cierra con la duración
--     máxima y la base la acepta; más de 24 h, antes del inicio o más de un día en el futuro, no (23514).
--   - `discard` es un `DELETE` por id y SOLO si sigue en curso (`status = 'in_progress'`): borra el entreno y, en cascada, sus series.
--   - `recentCompleted` (la «última vez» de cada ejercicio): los entrenos TERMINADOS de ese día de la rutina, por día y hora de
--     fin de más a menos reciente, sin los que siguen en curso ni los de otro día de la rutina, y con sus series.
--   - Quién no puede: otro cliente (no ve la fila), el profesional vinculado (la ve, pero no la edita ni la borra) y, con la rutina
--     ya archivada, el propio cliente no puede terminar (RLS) aunque sí descartar (el borrado no depende del plan).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo lo demás lo crea la
-- prueba y se deshace al final de la transacción.
begin;

\ir support/harness.psql

select plan(43);

select pg_temp.setup_actors();

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- El día UTC de hoy (la base rechaza un `local_date` más de un día por delante del día UTC).
create function pg_temp.day(p_offset int) returns date language sql stable as $f$ select (now() at time zone 'utc')::date + p_offset $f$;
grant execute on function pg_temp.day(int) to public;

-- Lo que hace `start`: un upsert por id con las columnas que el cliente escribe, igual que PostgREST (`on conflict (id) do update set`
-- de todas las enviadas), con la hora de inicio que se le diga.
create function pg_temp.start_log(p_id uuid, p_plan uuid, p_day uuid, p_date date, p_started timestamptz) returns void
language sql
as $f$
  insert into public.workout_logs as wl (id, client_id, plan_id, plan_day_id, local_date, status, started_at, client_updated_at)
  values (p_id, (select auth.uid()), p_plan, p_day, p_date, 'in_progress', p_started, now())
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
grant execute on function pg_temp.start_log(uuid, uuid, uuid, date, timestamptz) to public;

-- Lo que hace `saveSet` (T5.4): un upsert por id SIN `plan_id` ni `exercise_name`.
create function pg_temp.save_set(p_id uuid, p_log uuid, p_exercise uuid, p_index int, p_reps int)
returns void
language sql
as $f$
  insert into public.workout_set_logs as ws (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at)
  values (p_id, p_log, (select auth.uid()), p_exercise, p_index, p_reps, now())
  on conflict (id) do update set
    id = excluded.id,
    workout_log_id = excluded.workout_log_id,
    client_id = excluded.client_id,
    routine_exercise_id = excluded.routine_exercise_id,
    set_index = excluded.set_index,
    reps = excluded.reps,
    client_updated_at = excluded.client_updated_at
$f$;
grant execute on function pg_temp.save_set(uuid, uuid, uuid, int, int) to public;

-- Lo que hace `finish`: un UPDATE con las tres columnas que cambian, de ESE entreno y ese cliente, que devuelve el id de cada fila
-- tocada. Devuelve cuántas filas tocó (cero = la app dice «not_found»).
create function pg_temp.finish_log(p_id uuid, p_finished timestamptz) returns int
language sql
as $f$
  with updated as (
    update public.workout_logs
    set status = 'completed', finished_at = p_finished, client_updated_at = now()
    where id = p_id and client_id = (select auth.uid())
    returning id
  )
  select count(*)::int from updated
$f$;
grant execute on function pg_temp.finish_log(uuid, timestamptz) to public;

-- El mismo UPDATE SIN el filtro de cliente: lo que deja pasar la RLS por sí sola (la política de edición, no el `where` de la app).
create function pg_temp.finish_by_id(p_id uuid) returns int
language sql
as $f$
  with updated as (
    update public.workout_logs
    set status = 'completed', finished_at = now(), client_updated_at = now()
    where id = p_id
    returning id
  )
  select count(*)::int from updated
$f$;
grant execute on function pg_temp.finish_by_id(uuid) to public;

-- Lo que hace `discard`: un DELETE por id y SOLO si sigue en curso. Devuelve cuántas filas borró.
create function pg_temp.discard_log(p_id uuid) returns int
language sql
as $f$
  with deleted as (
    delete from public.workout_logs where id = p_id and status = 'in_progress' returning id
  )
  select count(*)::int from deleted
$f$;
grant execute on function pg_temp.discard_log(uuid) to public;

-- El mismo DELETE sin filtro de estado ni de cliente: lo que deja pasar la RLS por sí sola.
create function pg_temp.delete_by_id(p_id uuid) returns int
language sql
as $f$
  with deleted as (
    delete from public.workout_logs where id = p_id returning id
  )
  select count(*)::int from deleted
$f$;
grant execute on function pg_temp.delete_by_id(uuid) to public;

-- 0. El profesional monta y publica una rutina de dos días para cli-a (con dos ejercicios el primero) -----------------------------
select pg_temp.act_as('pro_a');
insert into public.plans (professional_id, client_id, kind, name)
values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina de cli-a');
insert into pg_temp.ids select 'plan', id from public.plans where name = 'Rutina de cli-a';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('plan'), 0, 'Empuje');
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('plan'), 1, 'Tirón');
insert into pg_temp.ids select 'day', id from public.plan_days where plan_id = pg_temp.id_of('plan') and position = 0;
insert into pg_temp.ids select 'day2', id from public.plan_days where plan_id = pg_temp.id_of('plan') and position = 1;
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max)
select pg_temp.id_of('day'), 0, (select id from public.exercises where source = 'seed' and name = 'Sentadilla con barra'), 4, 6, 8;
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

-- Para que cli-b exista con su propio vínculo y su propia rutina (se comprueba que no ve nada de cli-a).
select pg_temp.act_as('pro_b');
insert into public.plans (professional_id, client_id, kind, name)
values ('22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'routine', 'Rutina de cli-b');
insert into pg_temp.ids select 'plan_b', id from public.plans where name = 'Rutina de cli-b';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('plan_b'), 0, 'Piernas');
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max)
select (select id from public.plan_days where plan_id = pg_temp.id_of('plan_b')), 0, (select id from public.exercises where source = 'seed' and name = 'Sentadilla con barra'), 4, 6, 8;
select lives_ok(
  $$ select public.publish_plan(pg_temp.id_of('plan_b')) $$,
  'pro-b publica la rutina de cli-b'
);

-- 1. cli-a empieza un entreno de «Empuje» (hace 45 min) y registra dos series ------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000001a1', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(0), now() - interval '45 minutes') $$,
  'cli-a empieza el entreno (A1)'
);
select lives_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000002b1', '0193c3a4-0000-7000-8000-0000000001a1', pg_temp.id_of('ex1'), 1, 8) $$,
  'registra la serie 1 de la sentadilla'
);
select lives_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000002b2', '0193c3a4-0000-7000-8000-0000000001a1', pg_temp.id_of('ex2'), 1, 10) $$,
  'y la serie 1 de las dominadas'
);

-- 2. Terminar el entreno ------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001a1', now()) $$,
  $$ values (1) $$,
  'terminar el entreno toca UNA fila (la app dice «not_found» si no toca ninguna)'
);
select results_eq(
  $$ select status::text, started_at = now() - interval '45 minutes', finished_at = now(), client_updated_at <= now() from public.workout_logs where id = '0193c3a4-0000-7000-8000-0000000001a1' $$,
  $$ values ('completed'::text, true, true, true) $$,
  'queda completado, con su inicio intacto y la hora de fin que mandó la app'
);

-- 3. Repetir la escritura (un reintento tras perder la respuesta) es inocuo ----------------------------------------------------------
select results_eq(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001a1', now() + interval '1 minute') $$,
  $$ values (1) $$,
  'terminar un entreno ya terminado (no se filtra por estado) no falla: toca la misma fila'
);
select results_eq(
  $$ select status::text, finished_at = now() + interval '1 minute' from public.workout_logs where id = '0193c3a4-0000-7000-8000-0000000001a1' $$,
  $$ values ('completed'::text, true) $$,
  'sigue completado, con la hora del último intento'
);

-- 4. Terminar no toca las series ----------------------------------------------------------------------------------------------------
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = '0193c3a4-0000-7000-8000-0000000001a1' $$,
  $$ values (2) $$,
  'las dos series siguen en el entreno terminado'
);

-- 5. La hora de fin: lo que acepta la base y lo que rechaza --------------------------------------------------------------------------
-- Un entreno que se abandonó: empezó hace 30 h (el día de ayer).
select lives_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000001a2', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(-1), now() - interval '30 hours') $$,
  'cli-a tiene otro entreno, empezado hace 30 horas y sin terminar (A2)'
);
select throws_ok(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001a2', now()) $$,
  '23514',
  'new row for relation "workout_logs" violates check constraint "workout_logs_duration"',
  'terminarlo con la hora de ahora (30 h de duración) se rechaza: la base admite 24 h como máximo'
);
select throws_ok(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001a2', now() - interval '31 hours') $$,
  '23514',
  'new row for relation "workout_logs" violates check constraint "workout_logs_duration"',
  'una hora de fin anterior al inicio se rechaza'
);
select throws_ok(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001a2', now() + interval '2 days') $$,
  '23514',
  'workout time is in the future',
  'una hora de fin más de un día en el futuro se rechaza (el trigger va antes que la duración)'
);
select results_eq(
  $$ select status::text, finished_at is null from public.workout_logs where id = '0193c3a4-0000-7000-8000-0000000001a2' $$,
  $$ values ('in_progress'::text, true) $$,
  'los rechazos no dejan el entreno a medias: sigue en curso y sin fin'
);
select results_eq(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001a2', now() - interval '6 hours') $$,
  $$ values (1) $$,
  'la hora que manda la app (inicio + 24 h, la duración máxima) sí se acepta'
);
select results_eq(
  $$ select status::text, finished_at - started_at = interval '24 hours' from public.workout_logs where id = '0193c3a4-0000-7000-8000-0000000001a2' $$,
  $$ values ('completed'::text, true) $$,
  'y el entreno abandonado queda completado con 24 h de duración'
);

-- 6. Quién no puede terminar un entreno que no es suyo --------------------------------------------------------------------------------
select lives_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000001a6', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(0), now() - interval '10 minutes') $$,
  'cli-a empieza otro entreno de hoy, que se queda en curso (A6)'
);
select pg_temp.act_as('cli_b');
select results_eq(
  $$ select pg_temp.finish_by_id('0193c3a4-0000-7000-8000-0000000001a6') $$,
  $$ values (0) $$,
  'cli-b no ve el entreno de cli-a: terminarlo no toca ninguna fila'
);
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select pg_temp.finish_by_id('0193c3a4-0000-7000-8000-0000000001a6') $$,
  $$ values (0) $$,
  'pro-a, con vínculo activo, lo ve pero la política de edición no le deja terminarlo: ninguna fila'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select status::text, finished_at is null from public.workout_logs where id = '0193c3a4-0000-7000-8000-0000000001a6' $$,
  $$ values ('in_progress'::text, true) $$,
  'el entreno sigue en curso'
);

-- 7. Más entrenos terminados para la «última vez»: otro del mismo día, uno de hace dos días y uno de otro día de la rutina ----------
select lives_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000001a7', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(0), now() - interval '3 hours') $$,
  'cli-a empieza un entreno de «Empuje» de hoy hace 3 horas (A7)'
);
select results_eq(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001a7', now() - interval '2 hours') $$,
  $$ values (1) $$,
  'y lo termina con una hora de fin anterior a la del primero'
);
select lives_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000001a5', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(-2), now() - interval '50 hours') $$,
  'cli-a empieza un entreno de «Empuje» de hace dos días (A5)'
);
select results_eq(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001a5', now() - interval '49 hours') $$,
  $$ values (1) $$,
  'y lo termina'
);
select lives_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000001d2', pg_temp.id_of('plan'), pg_temp.id_of('day2'), pg_temp.day(0), now() - interval '20 minutes') $$,
  'cli-a empieza un entreno de «Tirón» (otro día de la rutina, D2)'
);
select results_eq(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001d2', now()) $$,
  $$ values (1) $$,
  'y lo termina'
);

-- La consulta de `recentCompleted`: los entrenos TERMINADOS de «Empuje», por día y hora de fin de más a menos reciente, con sus series.
select results_eq(
  $$
    select wl.id::text, count(ws.id)::int
    from public.workout_logs wl
    left join public.workout_set_logs ws on ws.workout_log_id = wl.id and ws.client_id = wl.client_id
    where wl.client_id = '44444444-4444-4444-8444-444444444444'
      and wl.plan_day_id = pg_temp.id_of('day')
      and wl.status = 'completed'
    group by wl.id, wl.local_date, wl.finished_at
    order by wl.local_date desc, wl.finished_at desc
    limit 5
  $$,
  $$ values
    ('0193c3a4-0000-7000-8000-0000000001a1'::text, 2),
    ('0193c3a4-0000-7000-8000-0000000001a7'::text, 0),
    ('0193c3a4-0000-7000-8000-0000000001a2'::text, 0),
    ('0193c3a4-0000-7000-8000-0000000001a5'::text, 0)
  $$,
  'salen A1, A7 (mismo día, fin anterior), A2 (ayer) y A5 (hace dos días): sin A6 (en curso) ni D2 (otro día de la rutina), y A1 con sus dos series'
);
select pg_temp.act_as('cli_b');
select results_eq(
  $$ select count(*)::int from public.workout_logs where plan_day_id = pg_temp.id_of('day') $$,
  $$ values (0) $$,
  'cli-b no ve ninguno de esos entrenos'
);
select pg_temp.act_as('cli_a');

-- 8. Descartar un entreno en curso ------------------------------------------------------------------------------------------------
select lives_ok(
  $$ select pg_temp.start_log('0193c3a4-0000-7000-8000-0000000001a9', pg_temp.id_of('plan'), pg_temp.id_of('day'), pg_temp.day(0), now() - interval '5 minutes') $$,
  'cli-a empieza un entreno y registra dos series que va a descartar (A9)'
);
select lives_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000002c1', '0193c3a4-0000-7000-8000-0000000001a9', pg_temp.id_of('ex1'), 1, 5) $$,
  'serie 1 de la sentadilla'
);
select lives_ok(
  $$ select pg_temp.save_set('0193c3a4-0000-7000-8000-0000000002c2', '0193c3a4-0000-7000-8000-0000000001a9', pg_temp.id_of('ex2'), 1, 5) $$,
  'serie 1 de las dominadas'
);
select results_eq(
  $$ select pg_temp.discard_log('0193c3a4-0000-7000-8000-0000000001a9') $$,
  $$ values (1) $$,
  'descartar el entreno en curso borra UNA fila'
);
select results_eq(
  $$ select count(*)::int from public.workout_logs where id = '0193c3a4-0000-7000-8000-0000000001a9' $$,
  $$ values (0) $$,
  'el entreno ya no existe'
);
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = '0193c3a4-0000-7000-8000-0000000001a9' $$,
  $$ values (0) $$,
  'y sus series se borraron en cascada'
);
select results_eq(
  $$ select pg_temp.discard_log('0193c3a4-0000-7000-8000-0000000001a1') $$,
  $$ values (0) $$,
  'descartar un entreno ya TERMINADO no borra nada (solo se descarta uno en curso)'
);
select results_eq(
  $$ select status::text, (select count(*)::int from public.workout_set_logs where workout_log_id = '0193c3a4-0000-7000-8000-0000000001a1') from public.workout_logs where id = '0193c3a4-0000-7000-8000-0000000001a1' $$,
  $$ values ('completed'::text, 2) $$,
  'el entreno terminado sigue ahí con sus series'
);
select results_eq(
  $$ select pg_temp.discard_log('0193c3a4-0000-7000-8000-0000000001a9') $$,
  $$ values (0) $$,
  'descartar otra vez uno que ya no está no es un error (borra cero filas)'
);
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select pg_temp.delete_by_id('0193c3a4-0000-7000-8000-0000000001a6') $$,
  $$ values (0) $$,
  'pro-a, que ve el entreno de su cliente, no puede borrarlo'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select status::text from public.workout_logs where id = '0193c3a4-0000-7000-8000-0000000001a6' $$,
  $$ values ('in_progress'::text) $$,
  'el entreno de cli-a sigue en curso'
);

-- 9. Con la rutina archivada: no se termina, pero sí se descarta ----------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.archive_plan(pg_temp.id_of('plan')) $$, 'pro-a archiva la rutina');
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ select pg_temp.finish_log('0193c3a4-0000-7000-8000-0000000001a6', now()) $$,
  '42501',
  'new row violates row-level security policy for table "workout_logs"',
  'con la rutina archivada ya no se termina el entreno en curso (la app lo traduce a «forbidden»)'
);
select results_eq(
  $$ select pg_temp.discard_log('0193c3a4-0000-7000-8000-0000000001a6') $$,
  $$ values (1) $$,
  'pero sí se descarta: el borrado no depende del plan'
);

select * from finish();
rollback;

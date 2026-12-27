-- Migración 008 (T1.7): registro del cliente (comidas, entrenos, series, medidas, fotos) y client_activity.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   planes (e1…N): 1 dieta activa, 2 rutina activa, 3 dieta archivada, 4 dieta en borrador, 5 plantilla de dieta, 8 rutina
--     archivada, todos de cli-a (pro-a), salvo la plantilla; 6 dieta activa y 7 rutina activa de cli-b (pro-b)
--   días (d1…N, uno por plan; el 12 es un segundo día del plan 2), comidas (b1…: 01 y 11 del plan 1, 03, 04, 05 y 06 de sus
--     planes) y ejercicios (c1…: 21 y 22 del día del plan 2, 23 del día 12, 71 del plan 7 y 81 del plan 8)
--   históricos de cli-a (como postgres): comida a1…03 del plan archivado 3, entreno f1…03 y serie 51…03 del plan archivado 8;
--     entreno f1…02 de cli-b
begin;

\ir support/harness.psql

select plan(272);

select pg_temp.setup_actors();
-- También pro-a, para que su propio peso se rechace por no ser cliente y no por el permiso
select pg_temp.give_health_consent(pg_temp.actor('pro_a'));

-- Día UTC de hoy (el que usa la base de datos para rechazar días «de día» futuros)
create function pg_temp.today() returns date language sql stable as $f$ select (now() at time zone 'utc')::date $f$;
grant execute on function pg_temp.today() to public;
-- Filas que afecta una sentencia (un update o un delete no caben en un subselect), con los permisos de quien llama
create function pg_temp.affected(p_sql text) returns bigint language plpgsql as $f$
declare
  n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end;
$f$;
grant execute on function pg_temp.affected(text) to public;

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values
  ('e1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta activa', 'active', now() - interval '5 days'),
  ('e1000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina activa', 'active', now() - interval '5 days'),
  ('e1000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta archivada', 'archived', now() - interval '30 days'),
  ('e1000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta en borrador', 'draft', null),
  ('e1000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', null, 'diet', 'Plantilla de dieta', 'draft', null),
  ('e1000000-0000-4000-8000-000000000006', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta de cli-b', 'active', now() - interval '5 days'),
  ('e1000000-0000-4000-8000-000000000007', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'routine', 'Rutina de cli-b', 'active', now() - interval '5 days'),
  ('e1000000-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina archivada', 'archived', now() - interval '30 days');
insert into public.plan_days (id, plan_id, position)
select ('d1000000-0000-4000-8000-00000000000' || n)::uuid, ('e1000000-0000-4000-8000-00000000000' || n)::uuid, 1
from generate_series(1, 8) as n;
insert into public.diet_meals (id, plan_day_id, position, meal_type)
values
  ('b1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 1, 'breakfast'),
  ('b1000000-0000-4000-8000-000000000011', 'd1000000-0000-4000-8000-000000000001', 2, 'lunch'),
  ('b1000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000003', 1, 'breakfast'),
  ('b1000000-0000-4000-8000-000000000004', 'd1000000-0000-4000-8000-000000000004', 1, 'breakfast'),
  ('b1000000-0000-4000-8000-000000000005', 'd1000000-0000-4000-8000-000000000005', 1, 'breakfast'),
  ('b1000000-0000-4000-8000-000000000006', 'd1000000-0000-4000-8000-000000000006', 1, 'breakfast');
insert into public.routine_exercises (id, plan_day_id, position, exercise_name, sets, reps_min, reps_max)
values
  ('c1000000-0000-4000-8000-000000000021', 'd1000000-0000-4000-8000-000000000002', 1, 'Sentadilla', 4, 8, 10),
  ('c1000000-0000-4000-8000-000000000022', 'd1000000-0000-4000-8000-000000000002', 2, 'Press banca', 3, 8, 10),
  ('c1000000-0000-4000-8000-000000000071', 'd1000000-0000-4000-8000-000000000007', 1, 'Remo', 3, 8, 10),
  ('c1000000-0000-4000-8000-000000000081', 'd1000000-0000-4000-8000-000000000008', 1, 'Dominadas', 3, 5, 8);
insert into public.plan_days (id, plan_id, position) values ('d1000000-0000-4000-8000-000000000012', 'e1000000-0000-4000-8000-000000000002', 2);
insert into public.routine_exercises (id, plan_day_id, position, exercise_name, sets, reps_min, reps_max)
values ('c1000000-0000-4000-8000-000000000023', 'd1000000-0000-4000-8000-000000000012', 1, 'Peso muerto', 3, 5, 5);

-- Históricos de planes archivados y un entreno de cli-b
insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date)
values ('a1000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000003', date '2020-01-01');
insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status)
values
  ('f1000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000008', 'd1000000-0000-4000-8000-000000000008', date '2020-01-01', timestamptz '2020-01-01 10:00+00', timestamptz '2020-01-01 11:00+00', 'completed'),
  ('f1000000-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', 'e1000000-0000-4000-8000-000000000007', 'd1000000-0000-4000-8000-000000000007', pg_temp.today(), now() - interval '1 hour', null, 'in_progress');
insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg)
values ('51000000-0000-4000-8000-000000000003', 'f1000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000081', 1, 5, 0);
-- (los inserts anteriores anotaron actividad: se parte de cero)
delete from public.client_activity;

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_table('public', 'meal_completions', 'existe meal_completions');
select has_table('public', 'workout_logs', 'existe workout_logs');
select has_table('public', 'workout_set_logs', 'existe workout_set_logs');
select has_table('public', 'body_measurements', 'existe body_measurements');
select has_table('public', 'progress_photos', 'existe progress_photos');
select has_table('public', 'client_activity', 'existe client_activity');
select is(
  (select count(*) from pg_class where oid in (
    'public.meal_completions'::regclass, 'public.workout_logs'::regclass, 'public.workout_set_logs'::regclass,
    'public.body_measurements'::regclass, 'public.progress_photos'::regclass, 'public.client_activity'::regclass
  ) and relrowsecurity),
  6::bigint,
  'RLS activado en las seis tablas'
);

-- Permisos de tabla: anon y service_role, ninguno; authenticated lee y borra (menos client_activity: solo lee)
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default", privilege_type::text collate "default"
    from information_schema.table_privileges
    where table_schema = 'public'
      and table_name in ('meal_completions', 'workout_logs', 'workout_set_logs', 'body_measurements', 'progress_photos', 'client_activity')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3
  $$,
  $$
    values
      ('authenticated', 'body_measurements', 'DELETE'), ('authenticated', 'body_measurements', 'SELECT'),
      ('authenticated', 'client_activity', 'SELECT'),
      ('authenticated', 'meal_completions', 'DELETE'), ('authenticated', 'meal_completions', 'SELECT'),
      ('authenticated', 'progress_photos', 'DELETE'), ('authenticated', 'progress_photos', 'SELECT'),
      ('authenticated', 'workout_logs', 'DELETE'), ('authenticated', 'workout_logs', 'SELECT'),
      ('authenticated', 'workout_set_logs', 'DELETE'), ('authenticated', 'workout_set_logs', 'SELECT')
  $$,
  'permisos de tabla: lista cerrada (nada para anon ni service_role)'
);

-- Lista cerrada de permisos por columna: el plan y el nombre del ejercicio de las series, el rol del cliente y las fechas de
-- alta no los escribe la API; las fotos no se editan; client_activity no se escribe
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default",
           column_name::text collate "default", privilege_type::text collate "default"
    from information_schema.column_privileges
    where table_schema = 'public'
      and table_name in ('meal_completions', 'workout_logs', 'workout_set_logs', 'body_measurements', 'progress_photos', 'client_activity')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3, 4
  $$,
  $$
    select g::text collate "default", t::text collate "default", c::text collate "default", p::text collate "default"
    from (
      select 'authenticated' as g, col.table_name::text as t, col.column_name::text as c, 'SELECT' as p
      from information_schema.columns col
      where col.table_schema = 'public'
        and col.table_name in ('meal_completions', 'workout_logs', 'workout_set_logs', 'body_measurements', 'progress_photos', 'client_activity')
      union all
      select 'authenticated', v.t, c, 'INSERT'
      from (values
        ('meal_completions', array['id', 'client_id', 'plan_id', 'meal_id', 'local_date', 'status', 'client_updated_at']),
        ('workout_logs', array['id', 'client_id', 'plan_id', 'plan_day_id', 'local_date', 'started_at', 'finished_at', 'status', 'notes', 'client_updated_at']),
        ('workout_set_logs', array['id', 'workout_log_id', 'client_id', 'routine_exercise_id', 'set_index', 'reps', 'weight_kg', 'rpe', 'client_updated_at']),
        ('body_measurements', array['id', 'client_id', 'local_date', 'type', 'value', 'note', 'client_updated_at']),
        ('progress_photos', array['id', 'client_id', 'local_date', 'pose', 'storage_path', 'width', 'height', 'size_bytes'])
      ) as v(t, cols), unnest(v.cols) as c
      union all
      select 'authenticated', v.t, c, 'UPDATE'
      from (values
        ('meal_completions', array['id', 'client_id', 'plan_id', 'meal_id', 'local_date', 'status', 'client_updated_at']),
        ('workout_logs', array['id', 'client_id', 'plan_id', 'plan_day_id', 'local_date', 'started_at', 'finished_at', 'status', 'notes', 'client_updated_at']),
        ('workout_set_logs', array['id', 'workout_log_id', 'client_id', 'routine_exercise_id', 'set_index', 'reps', 'weight_kg', 'rpe', 'client_updated_at']),
        ('body_measurements', array['id', 'client_id', 'local_date', 'type', 'value', 'note', 'client_updated_at'])
      ) as v(t, cols), unnest(v.cols) as c
    ) as x
    order by 1, 2, 3, 4
  $$,
  'permisos por columna del registro del cliente: lista cerrada'
);

select policies_are('public', 'meal_completions', array['meal_completions_select', 'meal_completions_insert_own', 'meal_completions_update_own', 'meal_completions_delete_own'], 'políticas de meal_completions');
select policies_are('public', 'workout_logs', array['workout_logs_select', 'workout_logs_insert_own', 'workout_logs_update_own', 'workout_logs_delete_own'], 'políticas de workout_logs');
select policies_are('public', 'workout_set_logs', array['workout_set_logs_select', 'workout_set_logs_insert_own', 'workout_set_logs_update_own', 'workout_set_logs_delete_own'], 'políticas de workout_set_logs');
select policies_are('public', 'body_measurements', array['body_measurements_select', 'body_measurements_insert_own', 'body_measurements_update_own', 'body_measurements_delete_own'], 'políticas de body_measurements');
select policies_are('public', 'progress_photos', array['progress_photos_select', 'progress_photos_insert_own', 'progress_photos_delete_own'], 'políticas de progress_photos (la de lectura incluye al profesional con consentimiento: ver la prueba 011)');
select policies_are('public', 'client_activity', array['client_activity_select_linked'], 'política de client_activity');

-- EXECUTE: solo el helper de las políticas es para authenticated; los triggers y sus auxiliares, para nadie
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
    where n.nspname = 'private' and p.proname in (
      'my_active_plan_ids', 'check_log_date', 'touch_client_activity', 'prepare_meal_completion', 'touch_activity_from_log',
      'prepare_workout_log', 'prepare_workout_set_log', 'prepare_body_measurement', 'touch_activity_from_measurement',
      'prepare_progress_photo', 'touch_activity_from_photo'
    )
    order by 1
  $$,
  $$
    values
      ('check_log_date', false, false, false, false, 'search_path=""'),
      ('my_active_plan_ids', false, true, false, true, 'search_path=""'),
      ('prepare_body_measurement', false, false, false, true, 'search_path=""'),
      ('prepare_meal_completion', false, false, false, true, 'search_path=""'),
      ('prepare_progress_photo', false, false, false, true, 'search_path=""'),
      ('prepare_workout_log', false, false, false, true, 'search_path=""'),
      ('prepare_workout_set_log', false, false, false, true, 'search_path=""'),
      ('touch_activity_from_log', false, false, false, true, 'search_path=""'),
      ('touch_activity_from_measurement', false, false, false, true, 'search_path=""'),
      ('touch_activity_from_photo', false, false, false, true, 'search_path=""'),
      ('touch_client_activity', false, false, false, true, 'search_path=""')
  $$,
  'EXECUTE y SECURITY DEFINER de las funciones del registro: lista cerrada, todas con search_path vacío'
);
select results_eq(
  $$
    select c.relname::text collate "default", t.tgname::text collate "default",
           (t.tgtype & 2) <> 0 as before_row, (t.tgtype & 4) <> 0 as on_insert, (t.tgtype & 16) <> 0 as on_update
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
      and c.relname in ('meal_completions', 'workout_logs', 'workout_set_logs', 'body_measurements', 'progress_photos', 'client_activity')
    order by 1, 2
  $$,
  $$
    values
      ('body_measurements', 'body_measurements_health_consent', true, true, true),
      ('body_measurements', 'body_measurements_prepare', true, true, true),
      ('body_measurements', 'body_measurements_touch_activity', false, true, true),
      ('meal_completions', 'meal_completions_prepare', true, true, true),
      ('meal_completions', 'meal_completions_touch_activity', false, true, true),
      ('progress_photos', 'progress_photos_day_limit', false, true, false),
      ('progress_photos', 'progress_photos_health_consent', true, true, false),
      ('progress_photos', 'progress_photos_limit', false, true, false),
      ('progress_photos', 'progress_photos_photo_consent', true, true, false),
      ('progress_photos', 'progress_photos_prepare', true, true, false),
      ('progress_photos', 'progress_photos_touch_activity', false, true, false),
      ('workout_logs', 'workout_logs_day_limit', false, true, false),
      ('workout_logs', 'workout_logs_prepare', true, true, true),
      ('workout_logs', 'workout_logs_touch_activity', false, true, true),
      ('workout_set_logs', 'workout_set_logs_prepare', true, true, true),
      ('workout_set_logs', 'workout_set_logs_touch_activity', false, true, true)
  $$,
  'triggers del registro: lista cerrada (BEFORE de validación, AFTER de actividad y topes por orden)'
);

-- meal_completions ---------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today()) $$,
  'cli-a marca una comida de su plan activo'
);
select results_eq(
  $$ select status::text collate "default", client_role::text collate "default", client_updated_at = now() from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000001' $$,
  $$ values ('done'::text, 'client'::text, true) $$,
  'queda hecha, con rol de cliente y la hora del servidor por defecto'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today()) $$,
  '23505', 'duplicate key value violates unique constraint "meal_completions_natural_key"',
  'la misma comida el mismo día con otro id: clave natural repetida'
);
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, status, client_updated_at)
     values ('a1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today(), 'skipped', now())
     on conflict (client_id, meal_id, local_date) do update
     set id = excluded.id, client_id = excluded.client_id, plan_id = excluded.plan_id, meal_id = excluded.meal_id,
         local_date = excluded.local_date, status = excluded.status, client_updated_at = excluded.client_updated_at $$,
  'un upsert por la clave natural (el de PostgREST) cambia el estado'
);
select is((select status::text from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000001'), 'skipped', 'y la comida queda omitida');
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, status)
     values ('a1000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today(), 'done')
     on conflict (client_id, meal_id, local_date) do update
     set id = excluded.id, status = excluded.status $$,
  '42501', 'meal completion key is immutable',
  'el upsert no cambia el id de la fila'
);
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at) values ('a1000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', pg_temp.today(), now() + interval '2 days') $$,
  'otra comida del plan, con una hora de cliente adelantada'
);
select is(
  (select client_updated_at from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000004'),
  now(),
  'el servidor acota client_updated_at a la hora actual'
);
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', pg_temp.today() + 1) $$,
  'mañana (UTC) se admite: el día del dispositivo puede ir un día por delante'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000006', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', pg_temp.today() + 2) $$,
  '23514', 'log date is in the future',
  'pasado mañana, no'
);
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000007', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', date '2020-06-01') $$,
  'un día pasado se admite (se sincroniza con retraso)'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000008', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', date '1999-12-31') $$,
  '23514', 'new row for relation "meal_completions" violates check constraint "meal_completions_date_range"',
  'antes del año 2000, no'
);
-- Lo que no es suyo
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000006', 'b1000000-0000-4000-8000-000000000006', pg_temp.today()) $$,
  '42501', 'meal not available',
  'cli-a no marca una comida del plan de cli-b'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000006', pg_temp.today()) $$,
  '42501', 'meal not available',
  'ni una comida ajena bajo su propio plan'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000001', pg_temp.today()) $$,
  '42501', 'meal not available',
  'ni una comida de su plan 1 bajo otro de sus planes'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000005', 'b1000000-0000-4000-8000-000000000005', pg_temp.today()) $$,
  '42501', 'meal not available',
  'ni una comida de una plantilla (sin cliente)'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-0000000000ff', pg_temp.today()) $$,
  '42501', 'meal not available',
  'ni una comida que no existe: el mismo error'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000009', '55555555-5555-4555-8555-555555555555', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today()) $$,
  '42501', 'meal not available',
  'cli-a no registra con el id de cli-b sobre su propio plan'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000009', '55555555-5555-4555-8555-555555555555', 'e1000000-0000-4000-8000-000000000006', 'b1000000-0000-4000-8000-000000000006', pg_temp.today()) $$,
  '42501', 'new row violates row-level security policy for table "meal_completions"',
  'ni con el id de cli-b sobre el plan de cli-b: la RLS lo frena'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000003', pg_temp.today()) $$,
  '42501', 'new row violates row-level security policy for table "meal_completions"',
  'un plan archivado es histórico: no se registra contra él'
);
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000004', 'b1000000-0000-4000-8000-000000000004', pg_temp.today()) $$,
  '42501', 'new row violates row-level security policy for table "meal_completions"',
  'tampoco contra un borrador (no es el plan vigente)'
);
-- Inmutables
select throws_ok($$ update public.meal_completions set meal_id = 'b1000000-0000-4000-8000-000000000011' where id = 'a1000000-0000-4000-8000-000000000001' $$, '42501', 'meal completion key is immutable', 'la comida de un registro no cambia');
select throws_ok($$ update public.meal_completions set plan_id = 'e1000000-0000-4000-8000-000000000003' where id = 'a1000000-0000-4000-8000-000000000001' $$, '42501', 'meal completion key is immutable', 'ni su plan');
select throws_ok($$ update public.meal_completions set local_date = pg_temp.today() - 1 where id = 'a1000000-0000-4000-8000-000000000001' $$, '42501', 'meal completion key is immutable', 'ni su día');
select throws_ok($$ update public.meal_completions set id = 'a1000000-0000-4000-8000-0000000000aa' where id = 'a1000000-0000-4000-8000-000000000001' $$, '42501', 'meal completion key is immutable', 'ni su id');
select throws_ok($$ update public.meal_completions set client_id = '55555555-5555-4555-8555-555555555555' where id = 'a1000000-0000-4000-8000-000000000001' $$, '42501', 'meal completion key is immutable', 'ni su cliente');
select lives_ok($$ update public.meal_completions set status = 'done', client_updated_at = now() where id = 'a1000000-0000-4000-8000-000000000001' $$, 'el estado sí cambia');
select is((select status::text from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000001'), 'done', 'y queda hecha');
-- Un registro de un plan archivado se lee, se borra, pero no se edita
select is((select count(*) from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000003'), 1::bigint, 'cli-a lee su histórico de un plan archivado');
select throws_ok(
  $$ update public.meal_completions set status = 'skipped' where id = 'a1000000-0000-4000-8000-000000000003' $$,
  '42501', 'new row violates row-level security policy for table "meal_completions"',
  'pero no lo edita'
);
-- Visibilidad
select is((select count(*) from public.meal_completions where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'cli-a no ve los registros de cli-b');
select pg_temp.act_reset();
insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date)
values ('a1000000-0000-4000-8000-0000000000b1', '55555555-5555-4555-8555-555555555555', 'e1000000-0000-4000-8000-000000000006', 'b1000000-0000-4000-8000-000000000006', pg_temp.today());
select pg_temp.act_as('cli_b');
select is((select count(*) from public.meal_completions), 1::bigint, 'cli-b solo ve el suyo');
select is((select count(*) from public.meal_completions where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'y ninguno de cli-a');
select is((select count(*) from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000001'), 0::bigint, 'ni por id');
select is(pg_temp.affected($$ update public.meal_completions set status = 'skipped' where id = 'a1000000-0000-4000-8000-000000000001' $$), 0::bigint, 'cli-b no edita registros de cli-a');
select is(pg_temp.affected($$ delete from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000001' $$), 0::bigint, 'ni los borra');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.meal_completions where client_id = '44444444-4444-4444-8444-444444444444'), 5::bigint, 'pro-a ve los registros de su cliente cli-a');
select is((select count(*) from public.meal_completions where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y ninguno de cli-b');
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-0000000000c1', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', pg_temp.today() - 5) $$,
  '42501', 'new row violates row-level security policy for table "meal_completions"',
  'pro-a no escribe registros de su cliente'
);
select is(pg_temp.affected($$ update public.meal_completions set status = 'skipped' where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni los edita');
select is(pg_temp.affected($$ delete from public.meal_completions where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni los borra');
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-0000000000c2', '11111111-1111-4111-8111-111111111111', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today()) $$,
  '42501', 'meal not available',
  'un profesional no registra comidas como si fuera cliente'
);
select pg_temp.act_as('pro_b');
select is((select count(*) from public.meal_completions where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'pro-b no ve nada de cli-a');
select is((select count(*) from public.meal_completions), 1::bigint, 'y sí lo de su cliente cli-b');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.meal_completions), 0::bigint, 'un profesional sin clientes no ve nada');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.meal_completions), 0::bigint, 'quien no ha completado el alta, tampoco');
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-0000000000c3', '66666666-6666-4666-8666-666666666666', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today()) $$,
  '42501', 'meal not available',
  'ni registra'
);
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.meal_completions $$, '42501', 'permission denied for table meal_completions', 'anon no lee meal_completions');
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-0000000000c4', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today()) $$,
  '42501', 'permission denied for table meal_completions',
  'ni escribe'
);
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.meal_completions $$, '42501', 'permission denied for table meal_completions', 'service_role no lee meal_completions');
select pg_temp.act_as('cli_a');
select is(pg_temp.affected($$ delete from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000007' $$), 1::bigint, 'cli-a borra un registro suyo');
select is(pg_temp.affected($$ delete from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000003' $$), 1::bigint, 'también uno de un plan archivado');
select pg_temp.act_reset();

-- workout_logs ---------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now() - interval '1 hour') $$,
  'cli-a empieza un entreno de su rutina activa'
);
select results_eq(
  $$ select status::text collate "default", finished_at is null, client_role::text collate "default" from public.workout_logs where id = 'f1000000-0000-4000-8000-000000000001' $$,
  $$ values ('in_progress'::text, true, 'client'::text) $$,
  'queda en curso, sin terminar y con rol de cliente'
);
select lives_ok(
  $$ update public.workout_logs set status = 'completed', finished_at = now(), notes = 'Buena sesión' where id = 'f1000000-0000-4000-8000-000000000001' $$,
  'lo completa'
);
select is((select status::text from public.workout_logs where id = 'f1000000-0000-4000-8000-000000000001'), 'completed', 'y queda completado');
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, status) values ('f1000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() - 1, 'skipped') $$,
  'un entreno omitido no lleva horas'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now() - interval '2 hours', now() - interval '1 hour', 'in_progress') $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_status_times"',
  'uno en curso no tiene hora de fin'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, status) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now() - interval '2 hours', 'completed') $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_status_times"',
  'uno completado necesita hora de fin'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, status) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now() - interval '2 hours', 'skipped') $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_status_times"',
  'uno omitido no lleva hora de inicio'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), null) $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_status_times"',
  'uno en curso necesita hora de inicio'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now() - interval '1 hour', now() - interval '2 hours', 'completed') $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_duration"',
  'no termina antes de empezar'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now() - interval '25 hours', now(), 'completed') $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_duration"',
  'ni dura más de 24 horas'
);
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status) values ('f1000000-0000-4000-8000-000000000006', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() - 3, now() - interval '24 hours', now(), 'completed') $$,
  'exactamente 24 horas sí vale'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, notes) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now(), repeat('x', 501)) $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_notes_length"',
  'las notas tienen un máximo de 500 caracteres'
);
select lives_ok($$ update public.workout_logs set notes = repeat('x', 500) where id = 'f1000000-0000-4000-8000-000000000006' $$, 'y 500 caracteres exactos sí valen');
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() + 2, now()) $$,
  '23514', 'log date is in the future',
  'un entreno de pasado mañana, no'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', date '1999-12-31', now()) $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_date_range"',
  'ni uno de antes del año 2000'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now() + interval '2 days') $$,
  '23514', 'workout time is in the future',
  'ni empezado dentro de dos días'
);
select throws_ok(
  $$ update public.workout_logs set started_at = now() - interval '1 hour', finished_at = now() + interval '2 days', status = 'completed' where id = 'f1000000-0000-4000-8000-000000000001' $$,
  '23514', 'workout time is in the future',
  'ni terminado dentro de dos días (al editar)'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', pg_temp.today(), now()) $$,
  '42501', 'plan day not available',
  'un día de una dieta no es de una rutina'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000008', pg_temp.today(), now()) $$,
  '42501', 'plan day not available',
  'ni un día de otro plan bajo el suyo'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000007', 'd1000000-0000-4000-8000-000000000007', pg_temp.today(), now()) $$,
  '42501', 'plan day not available',
  'ni un día de la rutina de cli-b'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-0000000000ff', pg_temp.today(), now()) $$,
  '42501', 'plan day not available',
  'ni un día que no existe: el mismo error'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '55555555-5555-4555-8555-555555555555', 'e1000000-0000-4000-8000-000000000007', 'd1000000-0000-4000-8000-000000000007', pg_temp.today(), now()) $$,
  '42501', 'new row violates row-level security policy for table "workout_logs"',
  'cli-a no registra un entreno a nombre de cli-b: la RLS lo frena'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000008', 'd1000000-0000-4000-8000-000000000008', pg_temp.today(), now()) $$,
  '42501', 'new row violates row-level security policy for table "workout_logs"',
  'una rutina archivada es histórico: no se registra contra ella'
);
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, client_updated_at) values ('f1000000-0000-4000-8000-000000000007', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() - 5, now() - interval '3 hours', now() + interval '2 days') $$,
  'un entreno con una hora de cliente adelantada'
);
select is((select client_updated_at from public.workout_logs where id = 'f1000000-0000-4000-8000-000000000007'), now(), 'el servidor acota client_updated_at');
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, status, notes, client_updated_at)
     values ('f1000000-0000-4000-8000-000000000007', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() - 5, now() - interval '3 hours', 'in_progress', 'Reenviado', now())
     on conflict (id) do update
     set id = excluded.id, client_id = excluded.client_id, plan_id = excluded.plan_id, plan_day_id = excluded.plan_day_id, local_date = excluded.local_date,
         started_at = excluded.started_at, status = excluded.status, notes = excluded.notes, client_updated_at = excluded.client_updated_at $$,
  'reenviar el mismo entreno (upsert por id) no duplica ni cambia la clave'
);
select is((select notes from public.workout_logs where id = 'f1000000-0000-4000-8000-000000000007'), 'Reenviado', 'y actualiza las notas');
select throws_ok($$ update public.workout_logs set plan_day_id = 'd1000000-0000-4000-8000-000000000002' where id = 'f1000000-0000-4000-8000-000000000003' $$, '42501', 'workout key is immutable', 'el día de un entreno no cambia');
select throws_ok($$ update public.workout_logs set plan_id = 'e1000000-0000-4000-8000-000000000008' where id = 'f1000000-0000-4000-8000-000000000006' $$, '42501', 'workout key is immutable', 'ni su plan');
select throws_ok($$ update public.workout_logs set local_date = pg_temp.today() - 9 where id = 'f1000000-0000-4000-8000-000000000006' $$, '42501', 'workout key is immutable', 'ni su día');
select throws_ok($$ update public.workout_logs set id = 'f1000000-0000-4000-8000-0000000000aa' where id = 'f1000000-0000-4000-8000-000000000006' $$, '42501', 'workout key is immutable', 'ni su id');
select throws_ok($$ update public.workout_logs set client_id = '55555555-5555-4555-8555-555555555555' where id = 'f1000000-0000-4000-8000-000000000006' $$, '42501', 'workout key is immutable', 'ni su cliente');
select throws_ok(
  $$ update public.workout_logs set notes = 'tarde' where id = 'f1000000-0000-4000-8000-000000000003' $$,
  '42501', 'new row violates row-level security policy for table "workout_logs"',
  'un entreno de un plan archivado se lee pero no se edita'
);
select is((select count(*) from public.workout_logs where client_id = '44444444-4444-4444-8444-444444444444'), 5::bigint, 'cli-a ve todos sus entrenos, también el histórico');
select is((select count(*) from public.workout_logs where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y ninguno de cli-b');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.workout_logs), 1::bigint, 'cli-b solo ve el suyo');
select is(pg_temp.affected($$ update public.workout_logs set notes = 'x' where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'cli-b no edita entrenos de cli-a');
select is(pg_temp.affected($$ delete from public.workout_logs where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni los borra');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.workout_logs where client_id = '44444444-4444-4444-8444-444444444444'), 5::bigint, 'pro-a ve los entrenos de su cliente');
select is((select count(*) from public.workout_logs where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y ninguno de cli-b');
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-0000000000c1', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now()) $$,
  '42501', 'new row violates row-level security policy for table "workout_logs"',
  'pro-a no escribe entrenos de su cliente'
);
select is(pg_temp.affected($$ update public.workout_logs set notes = 'x' where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni los edita');
select is(pg_temp.affected($$ delete from public.workout_logs where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni los borra');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.workout_logs), 1::bigint, 'pro-b solo ve los de su cliente cli-b');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.workout_logs), 0::bigint, 'un profesional sin clientes no ve nada');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.workout_logs $$, '42501', 'permission denied for table workout_logs', 'anon no lee workout_logs');
select pg_temp.act_as('cli_a');
select is(pg_temp.affected($$ delete from public.workout_logs where id = 'f1000000-0000-4000-8000-000000000004' $$), 1::bigint, 'cli-a borra un entreno suyo');
select pg_temp.act_reset();

-- workout_set_logs -------------------------------------------------------------------------------------------------
create function pg_temp.set_accepts(p_set_index integer, p_reps integer, p_weight numeric, p_rpe numeric) returns boolean
language plpgsql
as $f$
begin
  insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, rpe)
  values (gen_random_uuid(), 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000022', p_set_index, p_reps, p_weight, p_rpe);
  delete from public.workout_set_logs
  where workout_log_id = 'f1000000-0000-4000-8000-000000000001' and routine_exercise_id = 'c1000000-0000-4000-8000-000000000022' and set_index = p_set_index;
  return true;
exception when check_violation then
  return false;
end;
$f$;
grant execute on function pg_temp.set_accepts(integer, integer, numeric, numeric) to public;

select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, rpe) values ('51000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 1, 8, 80, 8) $$,
  'cli-a registra una serie de un ejercicio del plan de su entreno'
);
select results_eq(
  $$ select plan_id, exercise_name::text collate "default" from public.workout_set_logs where id = '51000000-0000-4000-8000-000000000001' $$,
  $$ values ('e1000000-0000-4000-8000-000000000002'::uuid, 'Sentadilla'::text) $$,
  'el plan y el nombre del ejercicio los pone el servidor'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, plan_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000021', 9, 8) $$,
  '42501', 'permission denied for table workout_set_logs',
  'la API no escribe el plan de la serie'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, exercise_name, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 'Otro nombre', 9, 8) $$,
  '42501', 'permission denied for table workout_set_logs',
  'ni el nombre del ejercicio'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 1, 6) $$,
  '23505', 'duplicate key value violates unique constraint "workout_set_logs_natural_key"',
  'la misma serie del mismo ejercicio con otro id: clave natural repetida'
);
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, client_updated_at)
     values ('51000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 1, 10, 82.5, now())
     on conflict (workout_log_id, routine_exercise_id, set_index) do update
     set id = excluded.id, workout_log_id = excluded.workout_log_id, client_id = excluded.client_id, routine_exercise_id = excluded.routine_exercise_id,
         set_index = excluded.set_index, reps = excluded.reps, weight_kg = excluded.weight_kg, client_updated_at = excluded.client_updated_at $$,
  'un upsert por la clave natural corrige la serie'
);
select results_eq(
  $$ select reps, weight_kg from public.workout_set_logs where id = '51000000-0000-4000-8000-000000000001' $$,
  $$ values (10, 82.5::numeric) $$,
  'con las repeticiones y la carga nuevas'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps)
     values ('51000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 1, 6)
     on conflict (workout_log_id, routine_exercise_id, set_index) do update set id = excluded.id, reps = excluded.reps $$,
  '42501', 'set log key is immutable',
  'el upsert no cambia el id de la serie'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000071', 1, 8) $$,
  '42501', 'exercise not available',
  'un ejercicio del plan de cli-b no se puede registrar'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000081', 1, 8) $$,
  '42501', 'exercise not available',
  'ni uno de otro plan suyo (la rutina archivada)'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-0000000000ff', 1, 8) $$,
  '42501', 'exercise not available',
  'ni uno que no existe: el mismo error'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000023', 1, 8) $$,
  '42501', 'exercise not available',
  'ni uno de otro día del mismo plan'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000071', 1, 8) $$,
  '42501', 'workout not available',
  'cli-a no añade series al entreno de cli-b'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-0000000000ff', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 1, 8) $$,
  '42501', 'workout not available',
  'ni a un entreno que no existe'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', 'c1000000-0000-4000-8000-000000000071', 1, 8) $$,
  '42501', 'new row violates row-level security policy for table "workout_set_logs"',
  'ni a nombre de cli-b: la RLS lo frena'
);
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000081', 2, 8) $$,
  '42501', 'new row violates row-level security policy for table "workout_set_logs"',
  'un entreno de un plan archivado no admite series nuevas'
);
select results_eq(
  $$ select a, b, c, d, pg_temp.set_accepts(a, b, c, d) from (values
       (1, 1, 8, null::numeric, null::numeric), (2, 0, 8, null::numeric, null::numeric), (3, 50, 8, null::numeric, null::numeric), (4, 51, 8, null::numeric, null::numeric),
       (5, 2, -1, null::numeric, null::numeric), (6, 2, 0, null::numeric, null::numeric), (7, 2, 500, null::numeric, null::numeric), (8, 2, 501, null::numeric, null::numeric),
       (9, 2, 8, -0.01, null::numeric), (10, 2, 8, 0, null::numeric), (11, 2, 8, 1000, null::numeric), (12, 2, 8, 1000.01, null::numeric), (13, 2, 8, null::numeric, null::numeric),
       (14, 2, 8, null::numeric, 0.9), (15, 2, 8, null::numeric, 1), (16, 2, 8, null::numeric, 10), (17, 2, 8, null::numeric, 10.1), (18, 2, 8, 20, 7.5)
     ) as v(n, a, b, c, d) order by n $$,
  $$ values
       (1, 8, null::numeric, null::numeric, true), (0, 8, null::numeric, null::numeric, false), (50, 8, null::numeric, null::numeric, true), (51, 8, null::numeric, null::numeric, false),
       (2, -1, null::numeric, null::numeric, false), (2, 0, null::numeric, null::numeric, true), (2, 500, null::numeric, null::numeric, true), (2, 501, null::numeric, null::numeric, false),
       (2, 8, -0.01, null::numeric, false), (2, 8, 0::numeric, null::numeric, true), (2, 8, 1000::numeric, null::numeric, true), (2, 8, 1000.01, null::numeric, false), (2, 8, null::numeric, null::numeric, true),
       (2, 8, null::numeric, 0.9, false), (2, 8, null::numeric, 1::numeric, true), (2, 8, null::numeric, 10::numeric, true), (2, 8, null::numeric, 10.1, false), (2, 8, 20::numeric, 7.5, true)
  $$,
  'rangos de la serie: número de serie 1–50, repeticiones 0–500, carga 0–1000 kg o ninguna, RPE 1–10 o ninguno'
);
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at) values ('51000000-0000-4000-8000-000000000004', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000022', 1, 8, now() + interval '2 days') $$,
  'una serie con una hora de cliente adelantada'
);
select is((select client_updated_at from public.workout_set_logs where id = '51000000-0000-4000-8000-000000000004'), now(), 'el servidor acota client_updated_at');
select throws_ok($$ update public.workout_set_logs set set_index = 3 where id = '51000000-0000-4000-8000-000000000004' $$, '42501', 'set log key is immutable', 'el número de serie no cambia');
select throws_ok($$ update public.workout_set_logs set routine_exercise_id = 'c1000000-0000-4000-8000-000000000021' where id = '51000000-0000-4000-8000-000000000004' $$, '42501', 'set log key is immutable', 'ni el ejercicio');
select throws_ok($$ update public.workout_set_logs set workout_log_id = 'f1000000-0000-4000-8000-000000000006' where id = '51000000-0000-4000-8000-000000000004' $$, '42501', 'set log key is immutable', 'ni el entreno');
select throws_ok($$ update public.workout_set_logs set id = '51000000-0000-4000-8000-0000000000aa' where id = '51000000-0000-4000-8000-000000000004' $$, '42501', 'set log key is immutable', 'ni el id');
select throws_ok($$ update public.workout_set_logs set client_id = '55555555-5555-4555-8555-555555555555' where id = '51000000-0000-4000-8000-000000000004' $$, '42501', 'set log key is immutable', 'ni el cliente');
select throws_ok(
  $$ update public.workout_set_logs set reps = 9 where id = '51000000-0000-4000-8000-000000000003' $$,
  '42501', 'new row violates row-level security policy for table "workout_set_logs"',
  'una serie de un plan archivado se lee pero no se edita'
);
select lives_ok($$ update public.workout_set_logs set reps = 9, rpe = 9 where id = '51000000-0000-4000-8000-000000000004' $$, 'las repeticiones y el RPE sí cambian');
select is((select count(*) from public.workout_set_logs where client_id = '44444444-4444-4444-8444-444444444444'), 3::bigint, 'cli-a ve sus tres series (con la histórica)');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.workout_set_logs where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'cli-b no ve series de cli-a');
select is(pg_temp.affected($$ update public.workout_set_logs set reps = 1 where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las edita');
select is(pg_temp.affected($$ delete from public.workout_set_logs where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las borra');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.workout_set_logs where client_id = '44444444-4444-4444-8444-444444444444'), 3::bigint, 'pro-a ve las series de su cliente');
select throws_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-0000000000c1', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 2, 8) $$,
  '42501', 'new row violates row-level security policy for table "workout_set_logs"',
  'pro-a no escribe series de su cliente'
);
select is(pg_temp.affected($$ update public.workout_set_logs set reps = 1 where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las edita');
select is(pg_temp.affected($$ delete from public.workout_set_logs where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las borra');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.workout_set_logs where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'pro-b no ve series de cli-a');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.workout_set_logs $$, '42501', 'permission denied for table workout_set_logs', 'anon no lee workout_set_logs');
select pg_temp.act_reset();
select throws_ok($$ update public.workout_set_logs set plan_id = 'e1000000-0000-4000-8000-000000000007' where id = '51000000-0000-4000-8000-000000000004' $$, '42501', 'set log key is immutable', 'ni quien escribe con privilegios cambia el plan de una serie');
select throws_ok($$ update public.workout_set_logs set exercise_name = 'Otro nombre' where id = '51000000-0000-4000-8000-000000000004' $$, '42501', 'set log key is immutable', 'ni su nombre de ejercicio');
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, plan_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000012', 'f1000000-0000-4000-8000-000000000006', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000007', 'c1000000-0000-4000-8000-000000000021', 9, 8) $$,
  'quien escribe con privilegios manda un plan de otro cliente en una serie'
);
select is((select plan_id from public.workout_set_logs where id = '51000000-0000-4000-8000-000000000012'), 'e1000000-0000-4000-8000-000000000002'::uuid, 'pero el plan de la serie sale siempre del entreno');
select pg_temp.act_as('cli_a');
select is(pg_temp.affected($$ delete from public.workout_set_logs where id = '51000000-0000-4000-8000-000000000003' $$), 1::bigint, 'cli-a borra una serie de un plan archivado');
select is(pg_temp.affected($$ delete from public.workout_logs where id = 'f1000000-0000-4000-8000-000000000003' $$), 1::bigint, 'y un entreno de un plan archivado');
-- Borrar el entreno borra sus series
select is(pg_temp.affected($$ delete from public.workout_logs where id = 'f1000000-0000-4000-8000-000000000001' $$), 1::bigint, 'cli-a borra un entreno');
select is((select count(*) from public.workout_set_logs where workout_log_id = 'f1000000-0000-4000-8000-000000000001'), 0::bigint, 'y se borran sus series');
select pg_temp.act_reset();

-- body_measurements ----------------------------------------------------------------------------------------------------
create function pg_temp.measure_accepts(p_type public.measure_type, p_value numeric, p_day integer) returns boolean
language plpgsql
as $f$
begin
  insert into public.body_measurements (id, client_id, local_date, type, value)
  values (gen_random_uuid(), '44444444-4444-4444-8444-444444444444', date '2001-01-01' + p_day, p_type, p_value);
  delete from public.body_measurements
  where client_id = '44444444-4444-4444-8444-444444444444' and local_date = date '2001-01-01' + p_day and type = p_type;
  return true;
exception when check_violation then
  return false;
end;
$f$;
grant execute on function pg_temp.measure_accepts(public.measure_type, numeric, integer) to public;

select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'weight', 72.5) $$,
  'cli-a registra su peso'
);
select results_eq(
  $$ select value, client_role::text collate "default" from public.body_measurements where id = '61000000-0000-4000-8000-000000000001' $$,
  $$ values (72.5::numeric, 'client'::text) $$,
  'queda el valor y el rol de cliente'
);
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'weight', 73) $$,
  '23505', 'duplicate key value violates unique constraint "body_measurements_natural_key"',
  'un peso por día con otro id: clave natural repetida'
);
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, note, client_updated_at)
     values ('61000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'weight', 72.9, 'Tras el desayuno', now())
     on conflict (client_id, local_date, type) do update
     set id = excluded.id, client_id = excluded.client_id, local_date = excluded.local_date, type = excluded.type,
         value = excluded.value, note = excluded.note, client_updated_at = excluded.client_updated_at $$,
  'un upsert por la clave natural corrige el peso'
);
select results_eq(
  $$ select value, note::text collate "default" from public.body_measurements where id = '61000000-0000-4000-8000-000000000001' $$,
  $$ values (72.9::numeric, 'Tras el desayuno'::text) $$,
  'con el valor y la nota nuevos'
);
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'weight', 73)
     on conflict (client_id, local_date, type) do update set id = excluded.id, value = excluded.value $$,
  '42501', 'measurement key is immutable',
  'el upsert no cambia el id de la medida'
);
select results_eq(
  $$ select t, v, pg_temp.measure_accepts(t, v, n) from (values
       (1, 'weight'::public.measure_type, 19.99), (2, 'weight', 20), (3, 'weight', 500), (4, 'weight', 500.01),
       (5, 'waist', 19.99), (6, 'waist', 20), (7, 'waist', 300), (8, 'waist', 300.01),
       (9, 'hip', 19.99), (10, 'hip', 20), (11, 'hip', 300), (12, 'hip', 300.01),
       (13, 'chest', 19.99), (14, 'chest', 20), (15, 'chest', 300), (16, 'chest', 300.01),
       (17, 'arm', 4.99), (18, 'arm', 5), (19, 'arm', 100), (20, 'arm', 100.01),
       (21, 'thigh', 9.99), (22, 'thigh', 10), (23, 'thigh', 150), (24, 'thigh', 150.01),
       (25, 'body_fat_pct', 0.99), (26, 'body_fat_pct', 1), (27, 'body_fat_pct', 75), (28, 'body_fat_pct', 75.01)
     ) as x(n, t, v) order by n $$,
  $$ values
       ('weight'::public.measure_type, 19.99, false), ('weight', 20, true), ('weight', 500, true), ('weight', 500.01, false),
       ('waist', 19.99, false), ('waist', 20, true), ('waist', 300, true), ('waist', 300.01, false),
       ('hip', 19.99, false), ('hip', 20, true), ('hip', 300, true), ('hip', 300.01, false),
       ('chest', 19.99, false), ('chest', 20, true), ('chest', 300, true), ('chest', 300.01, false),
       ('arm', 4.99, false), ('arm', 5, true), ('arm', 100, true), ('arm', 100.01, false),
       ('thigh', 9.99, false), ('thigh', 10, true), ('thigh', 150, true), ('thigh', 150.01, false),
       ('body_fat_pct', 0.99, false), ('body_fat_pct', 1, true), ('body_fat_pct', 75, true), ('body_fat_pct', 75.01, false)
  $$,
  'rangos por tipo de medida (kg, cm, %): cada límite vale y el siguiente valor no'
);
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, note) values ('61000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 1, 'waist', 80, repeat('x', 201)) $$,
  '23514', 'new row for relation "body_measurements" violates check constraint "body_measurements_note_length"',
  'la nota tiene un máximo de 200 caracteres'
);
select lives_ok($$ update public.body_measurements set note = repeat('x', 200) where id = '61000000-0000-4000-8000-000000000001' $$, 'y 200 caracteres exactos sí valen');
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', pg_temp.today() + 1, 'waist', 80) $$,
  'una medida de mañana (UTC) se admite'
);
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', pg_temp.today() + 2, 'waist', 80) $$,
  '23514', 'log date is in the future',
  'la de pasado mañana, no'
);
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', date '1999-12-31', 'waist', 80) $$,
  '23514', 'new row for relation "body_measurements" violates check constraint "body_measurements_date_range"',
  'ni antes del año 2000'
);
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at) values ('61000000-0000-4000-8000-000000000006', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 2, 'hip', 95, now() + interval '2 days') $$,
  'una medida con una hora de cliente adelantada'
);
select is((select client_updated_at from public.body_measurements where id = '61000000-0000-4000-8000-000000000006'), now(), 'el servidor acota client_updated_at');
select throws_ok($$ update public.body_measurements set type = 'waist' where id = '61000000-0000-4000-8000-000000000006' $$, '42501', 'measurement key is immutable', 'el tipo no cambia');
select throws_ok($$ update public.body_measurements set local_date = pg_temp.today() - 9 where id = '61000000-0000-4000-8000-000000000006' $$, '42501', 'measurement key is immutable', 'ni el día');
select throws_ok($$ update public.body_measurements set id = '61000000-0000-4000-8000-0000000000aa' where id = '61000000-0000-4000-8000-000000000006' $$, '42501', 'measurement key is immutable', 'ni el id');
select throws_ok($$ update public.body_measurements set client_id = '55555555-5555-4555-8555-555555555555' where id = '61000000-0000-4000-8000-000000000006' $$, '42501', 'measurement key is immutable', 'ni el cliente');
select lives_ok($$ update public.body_measurements set value = 96 where id = '61000000-0000-4000-8000-000000000006' $$, 'el valor sí cambia');
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000007', '55555555-5555-4555-8555-555555555555', pg_temp.today(), 'weight', 70) $$,
  '42501', 'new row violates row-level security policy for table "body_measurements"',
  'cli-a no registra medidas a nombre de cli-b'
);
select pg_temp.act_as('cli_b');
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-0000000000b1', '55555555-5555-4555-8555-555555555555', pg_temp.today(), 'waist', 90) $$,
  'cli-b registra una medida suya'
);
select is((select count(*) from public.body_measurements), 1::bigint, 'cli-b solo ve la suya');
select is(pg_temp.affected($$ update public.body_measurements set value = 60 where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'no edita las de cli-a');
select is(pg_temp.affected($$ delete from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las borra');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444'), 3::bigint, 'pro-a ve las medidas de su cliente');
select is((select count(*) from public.body_measurements where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y ninguna de cli-b');
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-0000000000c1', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 4, 'weight', 70) $$,
  '42501', 'new row violates row-level security policy for table "body_measurements"',
  'pro-a no escribe medidas de su cliente'
);
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-0000000000c2', '11111111-1111-4111-8111-111111111111', pg_temp.today(), 'weight', 80) $$,
  '23503', 'insert or update on table "body_measurements" violates foreign key constraint "body_measurements_client_fkey"',
  'ni se las apunta él: solo un perfil con rol de cliente tiene medidas'
);
select is(pg_temp.affected($$ update public.body_measurements set value = 60 where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'pro-a no edita medidas');
select is(pg_temp.affected($$ delete from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las borra');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.body_measurements), 1::bigint, 'pro-b solo ve las de su cliente cli-b');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.body_measurements), 0::bigint, 'un profesional sin clientes no ve nada');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.body_measurements $$, '42501', 'permission denied for table body_measurements', 'anon no lee body_measurements');
select pg_temp.act_as('cli_a');
select is(pg_temp.affected($$ delete from public.body_measurements where id = '61000000-0000-4000-8000-000000000004' $$), 1::bigint, 'cli-a borra una medida suya');
select pg_temp.act_reset();

-- progress_photos --------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'front', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000001.jpg', 1200, 1600, 450000) $$,
  'cli-a registra una foto de progreso'
);
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'side', '55555555-5555-4555-8555-555555555555/81000000-0000-4000-8000-000000000002.jpg', 1200, 1600, 450000) $$,
  '23514', 'new row for relation "progress_photos" violates check constraint "progress_photos_storage_path_format"',
  'la ruta del archivo no puede apuntar a la carpeta de otro cliente'
);
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'side', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000001.jpg', 1200, 1600, 450000) $$,
  '23514', 'new row for relation "progress_photos" violates check constraint "progress_photos_storage_path_format"',
  'ni a la foto de otra fila'
);
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'side', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000002.png', 1200, 1600, 450000) $$,
  '23514', 'new row for relation "progress_photos" violates check constraint "progress_photos_storage_path_format"',
  'ni con otra extensión'
);
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'side', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000002.jpg', 1200, 1600, 3145729) $$,
  '23514', 'new row for relation "progress_photos" violates check constraint "progress_photos_size_range"',
  'una foto de más de 3 MB, no'
);
select lives_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'side', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000003.jpg', 10000, 10000, 3145728) $$,
  'los límites exactos (3 MB, 10 000 px) valen'
);
select lives_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'back', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000005.jpg', 1, 1, 1) $$,
  'los mínimos (1 px, 1 byte) también valen'
);
select is(pg_temp.affected($$ delete from public.progress_photos where id = '81000000-0000-4000-8000-000000000005' $$), 1::bigint, 'esa foto de prueba se borra');
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'back', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000004.jpg', 0, 1600, 1000) $$,
  '23514', 'new row for relation "progress_photos" violates check constraint "progress_photos_size_range"',
  'una anchura de 0, no'
);
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'back', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000004.jpg', 1200, 10001, 1000) $$,
  '23514', 'new row for relation "progress_photos" violates check constraint "progress_photos_size_range"',
  'ni una altura de más de 10 000'
);
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', pg_temp.today() + 2, 'back', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000004.jpg', 1200, 1600, 1000) $$,
  '23514', 'log date is in the future',
  'ni con un día futuro'
);
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', date '1999-12-31', 'back', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000004.jpg', 1200, 1600, 1000) $$,
  '23514', 'new row for relation "progress_photos" violates check constraint "progress_photos_date_range"',
  'ni antes del año 2000'
);
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000004', '55555555-5555-4555-8555-555555555555', pg_temp.today(), 'back', '55555555-5555-4555-8555-555555555555/81000000-0000-4000-8000-000000000004.jpg', 1200, 1600, 1000) $$,
  '42501', 'new row violates row-level security policy for table "progress_photos"',
  'cli-a no sube una foto a nombre de cli-b'
);
select throws_ok($$ update public.progress_photos set pose = 'back' where id = '81000000-0000-4000-8000-000000000001' $$, '42501', 'permission denied for table progress_photos', 'las fotos no se editan');
select is((select count(*) from public.progress_photos), 2::bigint, 'cli-a ve sus dos fotos');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.progress_photos), 0::bigint, 'cli-b no ve las de cli-a');
select is(pg_temp.affected($$ delete from public.progress_photos where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las borra');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.progress_photos), 0::bigint, 'pro-a no ve las fotos de su cliente sin su consentimiento (la lectura con consentimiento se prueba en la 011)');
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-0000000000c1', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'front', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-0000000000c1.jpg', 1200, 1600, 1000) $$,
  '42501', 'new row violates row-level security policy for table "progress_photos"',
  'ni sube fotos a nombre de su cliente'
);
select is(pg_temp.affected($$ delete from public.progress_photos where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las borra');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.progress_photos $$, '42501', 'permission denied for table progress_photos', 'anon no lee progress_photos');
select pg_temp.act_as('cli_a');
select is(pg_temp.affected($$ delete from public.progress_photos where id = '81000000-0000-4000-8000-000000000003' $$), 1::bigint, 'cli-a borra una foto suya');
select pg_temp.act_reset();

-- Horas imposibles --------------------------------------------------------------------------------------------------------
-- `-infinity` y los años absurdos no pasan: el profesional leería una hora que no sabe interpretar (client_activity la copia)
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at) values ('a1000000-0000-4000-8000-000000000013', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', pg_temp.today() - 4, '-infinity') $$,
  'una comida con una hora de cliente de -infinity'
);
select is((select client_updated_at from public.meal_completions where id = 'a1000000-0000-4000-8000-000000000013'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, client_updated_at) values ('f1000000-0000-4000-8000-000000000008', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() - 10, timestamptz '2000-01-01 00:00+00', '-infinity') $$,
  'un entreno empezado el 1 de enero de 2000, con una hora de cliente de -infinity'
);
select is((select client_updated_at from public.workout_logs where id = 'f1000000-0000-4000-8000-000000000008'), timestamptz '2000-01-01 00:00+00', 'también se acota por abajo');
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() - 11, '-infinity') $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_started_at_range"',
  'un entreno empezado en -infinity, no'
);
select throws_ok(
  $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() - 11, timestamptz '1999-12-31 23:59:59+00') $$,
  '23514', 'new row for relation "workout_logs" violates check constraint "workout_logs_started_at_range"',
  'ni antes del año 2000'
);
select lives_ok(
  $$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, client_updated_at) values ('51000000-0000-4000-8000-000000000011', 'f1000000-0000-4000-8000-000000000006', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 7, 8, '-infinity') $$,
  'una serie con una hora de cliente de -infinity'
);
select is((select client_updated_at from public.workout_set_logs where id = '51000000-0000-4000-8000-000000000011'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo');
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at) values ('61000000-0000-4000-8000-000000000025', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 15, 'waist', 84, '-infinity') $$,
  'una medida con una hora de cliente de -infinity'
);
select is((select client_updated_at from public.body_measurements where id = '61000000-0000-4000-8000-000000000025'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo');
select pg_temp.act_reset();

-- client_activity ------------------------------------------------------------------------------------------------------
-- Cada tipo de registro anota actividad al crearse y al editarse (se parte de una tabla vacía en cada paso)
delete from public.client_activity;
select pg_temp.act_as('cli_a');
insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-000000000010', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', pg_temp.today() - 3);
select pg_temp.act_reset();
select results_eq(
  $$ select last_activity_at = now(), last_weight_on is null, last_checkin_at is null, adherence_7d is null from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true, true, true) $$,
  'marcar una comida anota la actividad del cliente (y nada más)'
);
delete from public.client_activity;
select pg_temp.act_as('cli_a');
update public.meal_completions set status = 'skipped', client_updated_at = now() where id = 'a1000000-0000-4000-8000-000000000010';
select pg_temp.act_reset();
select is((select count(*) from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'editar una comida también anota actividad');
delete from public.client_activity;
select pg_temp.act_as('cli_a');
insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values ('f1000000-0000-4000-8000-000000000010', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() - 8, now() - interval '1 hour');
select pg_temp.act_reset();
select is((select count(*) from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'empezar un entreno anota actividad');
delete from public.client_activity;
select pg_temp.act_as('cli_a');
update public.workout_logs set notes = 'ok', client_updated_at = now() where id = 'f1000000-0000-4000-8000-000000000010';
select pg_temp.act_reset();
select is((select count(*) from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'editar un entreno también');
delete from public.client_activity;
select pg_temp.act_as('cli_a');
insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps) values ('51000000-0000-4000-8000-000000000010', 'f1000000-0000-4000-8000-000000000010', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 1, 8);
select pg_temp.act_reset();
select is((select count(*) from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'registrar una serie anota actividad');
delete from public.client_activity;
select pg_temp.act_as('cli_a');
update public.workout_set_logs set reps = 9, client_updated_at = now() where id = '51000000-0000-4000-8000-000000000010';
select pg_temp.act_reset();
select is((select count(*) from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'editar una serie también');
delete from public.client_activity;
select pg_temp.act_as('cli_a');
insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000020', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 7, 'waist', 80);
select pg_temp.act_reset();
select results_eq(
  $$ select last_activity_at = now(), last_weight_on is null from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true) $$,
  'una medida que no es el peso anota actividad pero no el día del último peso'
);
delete from public.client_activity;
select pg_temp.act_as('cli_a');
update public.body_measurements set value = 81, client_updated_at = now() where id = '61000000-0000-4000-8000-000000000020';
select pg_temp.act_reset();
select is((select count(*) from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'editar una medida también anota actividad');
delete from public.client_activity;
select pg_temp.act_as('cli_a');
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-000000000010', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'back', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000010.jpg', 1200, 1600, 400000);
select pg_temp.act_reset();
select results_eq(
  $$ select last_activity_at = now() from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true) $$,
  'subir una foto anota actividad'
);
delete from public.client_activity;
-- El peso fija el día del último peso, que solo crece; la actividad, también
select pg_temp.act_as('cli_a');
insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000021', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 8, 'weight', 71);
select pg_temp.act_reset();
select is((select last_weight_on from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), pg_temp.today() - 8, 'registrar un peso fija el día del último peso');
select pg_temp.act_as('cli_a');
insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at) values ('61000000-0000-4000-8000-000000000022', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 30, 'weight', 75, now() - interval '10 days');
insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at) values ('a1000000-0000-4000-8000-000000000011', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', pg_temp.today() - 20, now() - interval '10 days');
select pg_temp.act_reset();
select results_eq(
  $$ select last_weight_on, last_activity_at = now() from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (pg_temp.today() - 8, true) $$,
  'un peso más antiguo y un registro que llega tarde no hacen retroceder ni el último peso ni la actividad'
);
select pg_temp.act_as('cli_a');
insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000023', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 2, 'weight', 70.5);
select pg_temp.act_reset();
select is((select last_weight_on from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), pg_temp.today() - 2, 'un peso más reciente sí lo adelanta');
select pg_temp.act_as('cli_a');
delete from public.body_measurements where id = '61000000-0000-4000-8000-000000000023';
select pg_temp.act_reset();
select is((select last_weight_on from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), pg_temp.today() - 2, 'borrar un peso no baja el día del último peso (lo recalculará T8.1)');
-- La hora de la actividad es la del cliente (acotada a la del servidor), no la de llegada: un registro viejo no es actividad de hoy
delete from public.client_activity;
select pg_temp.act_as('cli_a');
insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, client_updated_at) values ('a1000000-0000-4000-8000-000000000012', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000011', pg_temp.today() - 25, now() - interval '10 days');
select pg_temp.act_reset();
select is((select last_activity_at from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), now() - interval '10 days', 'una comida vieja que llega tarde anota la hora del cliente, no la de llegada');
delete from public.client_activity;
select pg_temp.act_as('cli_a');
insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at) values ('61000000-0000-4000-8000-000000000024', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 40, 'waist', 85, now() - interval '12 days');
select pg_temp.act_reset();
select is((select last_activity_at from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), now() - interval '12 days', 'y lo mismo con una medida');
select pg_temp.act_as('cli_a');
insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-000000000026', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 45, 'waist', 86);
select pg_temp.act_reset();
select is((select last_activity_at from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), now(), 'una actividad más reciente adelanta la última vez');
select throws_ok($$ update public.client_activity set adherence_7d = 100.01 where client_id = '44444444-4444-4444-8444-444444444444' $$, '23514', 'new row for relation "client_activity" violates check constraint "client_activity_adherence_range"', 'la adherencia no pasa de 100');
select throws_ok($$ update public.client_activity set adherence_7d = -0.01 where client_id = '44444444-4444-4444-8444-444444444444' $$, '23514', 'new row for relation "client_activity" violates check constraint "client_activity_adherence_range"', 'ni baja de 0');
select lives_ok($$ update public.client_activity set adherence_7d = 100 where client_id = '44444444-4444-4444-8444-444444444444' $$, 'el 100 vale');
select lives_ok($$ update public.client_activity set adherence_7d = 0 where client_id = '44444444-4444-4444-8444-444444444444' $$, 'y el 0');
-- Quién lo lee
select pg_temp.act_as('cli_b');
insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-0000000000b2', '55555555-5555-4555-8555-555555555555', pg_temp.today() - 1, 'waist', 91);
select is((select count(*) from public.client_activity), 0::bigint, 'cli-b no lee su propia actividad: es del profesional');
select throws_ok($$ insert into public.client_activity (client_id, last_activity_at) values ('55555555-5555-4555-8555-555555555555', now()) $$, '42501', 'permission denied for table client_activity', 'la API no escribe client_activity');
select throws_ok($$ update public.client_activity set adherence_7d = 100 where client_id = '55555555-5555-4555-8555-555555555555' $$, '42501', 'permission denied for table client_activity', 'ni la edita');
select throws_ok($$ delete from public.client_activity where client_id = '55555555-5555-4555-8555-555555555555' $$, '42501', 'permission denied for table client_activity', 'ni la borra');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'pro-a lee la actividad de su cliente');
select is((select count(*) from public.client_activity where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y no la de cli-b');
select throws_ok($$ update public.client_activity set adherence_7d = 100 where client_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'permission denied for table client_activity', 'pro-a no la edita');
select pg_temp.act_as('pro_b');
select results_eq(
  $$ select client_id, last_weight_on is null from public.client_activity $$,
  $$ values ('55555555-5555-4555-8555-555555555555'::uuid, true) $$,
  'pro-b solo lee la de su cliente (sin peso: solo una medida de cintura)'
);
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.client_activity), 0::bigint, 'un profesional sin clientes no ve nada');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.client_activity), 0::bigint, 'quien no ha completado el alta, tampoco');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.client_activity $$, '42501', 'permission denied for table client_activity', 'anon no lee client_activity');
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.client_activity $$, '42501', 'permission denied for table client_activity', 'service_role tampoco');
select pg_temp.act_reset();

-- Fin del vínculo, borrado de la estructura del plan y de las cuentas -----------------------------------------------------
create function pg_temp.log_rows(p_client uuid) returns bigint language sql stable as $f$
  select (select count(*) from public.meal_completions where client_id = p_client)
       + (select count(*) from public.workout_logs where client_id = p_client)
       + (select count(*) from public.workout_set_logs where client_id = p_client)
       + (select count(*) from public.body_measurements where client_id = p_client)
       + (select count(*) from public.progress_photos where client_id = p_client)
       + (select count(*) from public.client_activity where client_id = p_client)
$f$;
grant execute on function pg_temp.log_rows(uuid) to public;
create temp table snap (k text primary key, n bigint);
grant select on table pg_temp.snap to public;
insert into snap values ('cli_a', pg_temp.log_rows('44444444-4444-4444-8444-444444444444')), ('cli_b', pg_temp.log_rows('55555555-5555-4555-8555-555555555555'));
select cmp_ok((select n from snap where k = 'cli_a'), '>', 10::bigint, 'cli-a tiene registros de todos los tipos');
select pg_temp.act_as('pro_a');
select cmp_ok(pg_temp.log_rows('44444444-4444-4444-8444-444444444444'), '=', (select n - 2 from snap where k = 'cli_a'), 'pro-a los ve todos (menos las dos fotos, que no lee) mientras el vínculo está activo');
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, 'cli-a termina su vínculo con pro-a');
select is(pg_temp.log_rows('44444444-4444-4444-8444-444444444444'), (select n from snap where k = 'cli_a') - 1, 'cli-a conserva todo su historial (la actividad ya no la lee nadie) tras terminar el vínculo');
select throws_ok(
  $$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-0000000000d1', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today() - 2) $$,
  '42501', 'new row violates row-level security policy for table "meal_completions"',
  'su plan ya está archivado: no registra más comidas'
);
select lives_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-0000000000d2', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 11, 'weight', 70) $$,
  'pero el peso no depende de ningún plan'
);
select pg_temp.act_as('pro_a');
select is(pg_temp.log_rows('44444444-4444-4444-8444-444444444444'), 0::bigint, 'pro-a ya no ve ningún registro de cli-a, de ningún tipo');
select pg_temp.act_reset();
-- Borrar la estructura del plan no borra el historial
update public.client_activity set last_activity_at = last_activity_at where client_id = '44444444-4444-4444-8444-444444444444';
insert into snap values ('cli_a_after', pg_temp.log_rows('44444444-4444-4444-8444-444444444444'));
delete from public.diet_meals where id = 'b1000000-0000-4000-8000-000000000011';
delete from public.plans where id = 'e1000000-0000-4000-8000-000000000002';
select is(pg_temp.log_rows('44444444-4444-4444-8444-444444444444'), (select n from snap where k = 'cli_a_after'), 'borrar una comida y un plan entero no borra el historial del cliente');
select is((select count(*) from public.workout_logs where plan_id = 'e1000000-0000-4000-8000-000000000002'), 4::bigint, 'los entrenos conservan la referencia al plan borrado, sin resolver');
-- Borrar al profesional (los planes que recibió el cliente quedan archivados y sin dueño, T9.4) tampoco
delete from auth.users where id = '11111111-1111-4111-8111-111111111111';
select is((select count(*) from public.plans where client_id = '44444444-4444-4444-8444-444444444444' and (professional_id is not null or status <> 'archived')), 0::bigint, 'al borrar a pro-a no queda ningún plan suyo: los de cli-a pasan a ser historial sin dueño');
select is(pg_temp.log_rows('44444444-4444-4444-8444-444444444444'), (select n from snap where k = 'cli_a_after'), 'pero el historial de cli-a sigue entero');
-- Borrar al cliente borra todo lo suyo
delete from auth.users where id = '55555555-5555-4555-8555-555555555555';
select is(pg_temp.log_rows('55555555-5555-4555-8555-555555555555'), 0::bigint, 'al borrar a cli-b se borran sus registros de todos los tipos');
delete from auth.users where id = '44444444-4444-4444-8444-444444444444';
select is(pg_temp.log_rows('44444444-4444-4444-8444-444444444444'), 0::bigint, 'y al borrar a cli-a, los suyos');

select * from finish();
rollback;

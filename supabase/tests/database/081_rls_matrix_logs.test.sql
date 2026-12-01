-- Matriz de RLS (T1.16): tabla × operación × actor para el registro del cliente, los check-ins, las notificaciones, el
-- cumplimiento y Storage. Es la segunda mitad de la matriz de T1.15 (080_rls_matrix_core, identidad, vínculo, catálogo y planes) y
-- se lee igual: mismas siete celdas por fila, en este orden de actores: pro_a (profesional con un cliente), pro_b (otro profesional
-- con otro cliente), pro_sin_vinculo, cli_a (cliente de pro-a), cli_b (cliente de pro-b), cli_sin_rol (sin alta) y anon.
--
-- Cada celda es el resultado de ejecutar UNA sentencia como ese actor, deshecha después (ver `outcome`):
--   ok:N        la sentencia funcionó; N = lo que devuelve un `select count(*)` o las filas que toca un insert/update/delete
--   err:denied  permission denied (sin permiso de tabla ni de columna: el GRANT)
--   err:rls     la política de RLS rechaza la fila nueva
--   err:XXXXX   otro error de Postgres
-- Un `update` o un `delete` que RLS no deja tocar no da error: da `ok:0`.
--
-- Los select, update y delete NO llevan condición, a propósito: con un WHERE (o leyendo columnas en el SET) Postgres aplica además
-- la política de SELECT y se vería lo mismo si la política de UPDATE o DELETE estuviera abierta. Por eso el N es TODO lo que ese
-- actor puede ver o tocar en el montaje, de los dos inquilinos (A: pro-a y cli-a; B: pro-b y cli-b). Los insert escriben una fila a
-- nombre de A (el cliente o el profesional, según la tabla): solo debe poder su dueño.
--
-- Montaje: cada inquilino tiene un plan de dieta y otro de rutina activos y un registro de cada cosa; cli-a ha concedido el consentimiento
-- de fotos y cli-b no.
begin;

\ir support/harness.psql

select plan(89);

select pg_temp.setup_actors();
-- Storage solo deja borrar con SQL si la API activa este ajuste (storage.protect_delete): se activa para probar la política de DELETE
select set_config('storage.allow_delete_query', 'true', true);

create function pg_temp.today() returns date language sql stable as $f$ select (now() at time zone 'utc')::date $f$;
grant execute on function pg_temp.today() to public;

-- Montaje (como postgres) -------------------------------------------------------------------------------------
insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values
  ('e1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta activa de A', 'active', now() - interval '5 days'),
  ('e1000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina activa de A', 'active', now() - interval '5 days'),
  ('e1000000-0000-4000-8000-000000000006', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta activa de B', 'active', now() - interval '5 days'),
  ('e1000000-0000-4000-8000-000000000007', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'routine', 'Rutina activa de B', 'active', now() - interval '5 days');
insert into public.plan_days (id, plan_id, position)
select ('d1000000-0000-4000-8000-00000000000' || n)::uuid, ('e1000000-0000-4000-8000-00000000000' || n)::uuid, 1
from unnest(array[1, 2, 6, 7]) as n;
insert into public.diet_meals (id, plan_day_id, position, meal_type)
values
  ('b1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 1, 'breakfast'),
  ('b1000000-0000-4000-8000-000000000006', 'd1000000-0000-4000-8000-000000000006', 1, 'breakfast');
insert into public.routine_exercises (id, plan_day_id, position, exercise_name, sets, reps_min, reps_max)
values
  ('c1000000-0000-4000-8000-000000000021', 'd1000000-0000-4000-8000-000000000002', 1, 'Sentadilla', 4, 8, 10),
  ('c1000000-0000-4000-8000-000000000071', 'd1000000-0000-4000-8000-000000000007', 1, 'Remo', 3, 8, 10);

-- Registro del cliente
insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date)
values
  ('a1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today()),
  ('a1000000-0000-4000-8000-000000000006', '55555555-5555-4555-8555-555555555555', 'e1000000-0000-4000-8000-000000000006', 'b1000000-0000-4000-8000-000000000006', pg_temp.today());
insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status)
values
  ('f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today(), now() - interval '1 hour', null, 'in_progress'),
  ('f1000000-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', 'e1000000-0000-4000-8000-000000000007', 'd1000000-0000-4000-8000-000000000007', pg_temp.today(), now() - interval '1 hour', null, 'in_progress');
insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg)
values
  ('51000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 1, 5, 0),
  ('51000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', 'c1000000-0000-4000-8000-000000000071', 1, 5, 0);
insert into public.body_measurements (id, client_id, local_date, type, value)
values
  ('61000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'weight', 70),
  ('61000000-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', pg_temp.today(), 'weight', 80);
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
select p.id, p.client_id, pg_temp.today(), 'front', p.client_id::text || '/' || p.id::text || '.jpg', 1200, 1600, 400000
from (values
  ('81000000-0000-4000-8000-000000000001'::uuid, '44444444-4444-4444-8444-444444444444'::uuid),
  ('81000000-0000-4000-8000-000000000002'::uuid, '55555555-5555-4555-8555-555555555555'::uuid)
) as p(id, client_id);

-- Check-ins
insert into public.checkin_templates (id, professional_id, name, is_default)
values
  ('a2000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Check-in de A', true),
  ('a2000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'Check-in de B', true);
insert into public.checkin_questions (id, template_id, position, type, label, required, config)
values
  ('b2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 1, 'scale', 'Ánimo', true, '{}'),
  ('b2000000-0000-4000-8000-000000000008', 'a2000000-0000-4000-8000-000000000003', 1, 'scale', 'Ánimo de B', true, '{}');
update public.client_links set checkin_template_id = 'a2000000-0000-4000-8000-000000000001', checkin_weekday = 1 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
update public.client_links set checkin_template_id = 'a2000000-0000-4000-8000-000000000003', checkin_weekday = 3 where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values
  ('c2000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today()),
  ('c2000000-0000-4000-8000-000000000004', '55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', 'a2000000-0000-4000-8000-000000000003', pg_temp.today());
insert into public.checkin_answers (id, checkin_id, question_id, value_number)
values
  ('d2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001', 7),
  ('d2000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000004', 'b2000000-0000-4000-8000-000000000008', 5);

-- Notificaciones y dispositivos: pro-a, cli-a y cli-b tienen de cada cosa (pro-b y el resto, nada)
insert into public.push_tokens (user_id, expo_token, platform)
values
  ('11111111-1111-4111-8111-111111111111', 'ExponentPushToken[pppppppppppppppp]', 'android'),
  ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[aaaaaaaaaaaaaaaa]', 'android'),
  ('55555555-5555-4555-8555-555555555555', 'ExponentPushToken[bbbbbbbbbbbbbbbb]', 'android');
insert into public.notification_preferences (user_id, kind)
values
  ('11111111-1111-4111-8111-111111111111', 'client_inactive'),
  ('44444444-4444-4444-8444-444444444444', 'checkin_due'),
  ('55555555-5555-4555-8555-555555555555', 'checkin_due');
insert into public.reminders (user_id, kind, local_time)
values
  ('11111111-1111-4111-8111-111111111111', 'checkin', '09:00'),
  ('44444444-4444-4444-8444-444444444444', 'weight', '07:00'),
  ('55555555-5555-4555-8555-555555555555', 'weight', '07:00');
insert into public.notifications (user_id, kind)
values
  ('11111111-1111-4111-8111-111111111111', 'client_inactive'),
  ('44444444-4444-4444-8444-444444444444', 'plan_published'),
  ('44444444-4444-4444-8444-444444444444', 'checkin_due'),
  ('55555555-5555-4555-8555-555555555555', 'plan_published');

-- Cumplimiento: cli-a concede salud y fotos; cli-b, solo salud
insert into public.consents (user_id, purpose, granted, policy_version)
values
  ('44444444-4444-4444-8444-444444444444', 'health_data', true, '1.0'),
  ('44444444-4444-4444-8444-444444444444', 'progress_photos', true, '1.0'),
  ('55555555-5555-4555-8555-555555555555', 'health_data', true, '1.0');
insert into public.access_logs (actor_id, subject_id, action, resource_type)
values
  ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'view_client', 'client'),
  ('22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'view_client', 'client');
insert into public.deletion_requests (user_id) values ('44444444-4444-4444-8444-444444444444');
insert into public.data_exports (user_id) values ('44444444-4444-4444-8444-444444444444');
insert into public.app_config (key, value) values ('min_app_version', '"1.0.0"');

-- Storage: la foto de cada cliente y una exportación de cli-a
insert into storage.objects (bucket_id, name)
values
  ('progress-photos', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-000000000001.jpg'),
  ('progress-photos', '55555555-5555-4555-8555-555555555555/81000000-0000-4000-8000-000000000002.jpg'),
  ('exports', '44444444-4444-4444-8444-444444444444/e0000000-0000-4000-8000-000000000001.zip');

-- Utilidades ------------------------------------------------------------------------------------------------------
-- Resultado de una sentencia como un actor (ver la cabecera). La sentencia se deshace siempre (subtransacción con una excepción
-- propia), así que las celdas no se influyen entre sí.
create function pg_temp.outcome(p_actor text, p_sql text) returns text
language plpgsql
as $f$
declare
  v_n bigint;
  v_detail text;
begin
  perform pg_temp.act_as(p_actor);
  begin
    if p_sql ~* '^\s*select' then
      execute p_sql into v_n;
    else
      execute p_sql;
      get diagnostics v_n = row_count;
    end if;
    raise exception 'rollback' using errcode = 'P0100', detail = v_n::text;
  exception
    when sqlstate 'P0100' then
      get stacked diagnostics v_detail = pg_exception_detail;
      return 'ok:' || v_detail;
    when others then
      return 'err:' || case
        when sqlerrm like 'permission denied%' then 'denied'
        when sqlerrm like '%row-level security%' then 'rls'
        else sqlstate
      end;
  end;
end;
$f$;
-- Las siete celdas de una fila de la matriz, en el orden de los actores de la cabecera.
create function pg_temp.cells(p_sql text) returns text[]
language plpgsql
as $f$
declare
  v_cells text[] := '{}';
  v_actor text;
begin
  foreach v_actor in array array['pro_a', 'pro_b', 'pro_sin_vinculo', 'cli_a', 'cli_b', 'cli_sin_rol', 'anon'] loop
    v_cells := v_cells || pg_temp.outcome(v_actor, p_sql);
  end loop;
  perform pg_temp.act_reset();
  return v_cells;
end;
$f$;
grant execute on function pg_temp.outcome(text, text), pg_temp.cells(text) to public;

-- meal_completions: registro del cliente: lo escribe el cliente dueño sobre su plan activo y lo lee el profesional con vínculo activo (no lo escribe)
select is(pg_temp.cells($$ select count(*) from public.meal_completions $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'meal_completions · select');
select is(pg_temp.cells($$ insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date) values ('a1000000-0000-4000-8000-0000000000f1', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', pg_temp.today() - 1) $$),
  array['err:rls', 'err:rls', 'err:rls', 'ok:1', 'err:rls', 'err:rls', 'err:denied'],
  'meal_completions · insert');
select is(pg_temp.cells($$ update public.meal_completions set status = 'skipped' $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'meal_completions · update');
select is(pg_temp.cells($$ delete from public.meal_completions $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'meal_completions · delete');

-- workout_logs
select is(pg_temp.cells($$ select count(*) from public.workout_logs $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'workout_logs · select');
select is(pg_temp.cells($$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, status) values ('f1000000-0000-4000-8000-0000000000f1', '44444444-4444-4444-8444-444444444444', 'e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', pg_temp.today() - 1, 'skipped') $$),
  array['err:rls', 'err:rls', 'err:rls', 'ok:1', 'err:rls', 'err:rls', 'err:denied'],
  'workout_logs · insert');
select is(pg_temp.cells($$ update public.workout_logs set notes = 'Probe' $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'workout_logs · update');
select is(pg_temp.cells($$ delete from public.workout_logs $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'workout_logs · delete');

-- workout_set_logs
select is(pg_temp.cells($$ select count(*) from public.workout_set_logs $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'workout_set_logs · select');
select is(pg_temp.cells($$ insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg) values ('51000000-0000-4000-8000-0000000000f1', 'f1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'c1000000-0000-4000-8000-000000000021', 2, 5, 0) $$),
  array['err:rls', 'err:rls', 'err:rls', 'ok:1', 'err:rls', 'err:rls', 'err:denied'],
  'workout_set_logs · insert');
select is(pg_temp.cells($$ update public.workout_set_logs set reps = 6 $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'workout_set_logs · update');
select is(pg_temp.cells($$ delete from public.workout_set_logs $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'workout_set_logs · delete');

-- body_measurements
select is(pg_temp.cells($$ select count(*) from public.body_measurements $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'body_measurements · select');
select is(pg_temp.cells($$ insert into public.body_measurements (id, client_id, local_date, type, value) values ('61000000-0000-4000-8000-0000000000f1', '44444444-4444-4444-8444-444444444444', pg_temp.today() - 1, 'weight', 71) $$),
  array['err:rls', 'err:rls', 'err:rls', 'ok:1', 'err:rls', 'err:rls', 'err:denied'],
  'body_measurements · insert');
select is(pg_temp.cells($$ update public.body_measurements set value = 71 $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'body_measurements · update');
select is(pg_temp.cells($$ delete from public.body_measurements $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'body_measurements · delete');

-- progress_photos: fotos: el profesional lee los metadatos solo con vínculo activo y el consentimiento de fotos del cliente (cli-a lo concedió, cli-b no); no se editan
select is(pg_temp.cells($$ select count(*) from public.progress_photos $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'progress_photos · select');
select is(pg_temp.cells($$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) values ('81000000-0000-4000-8000-0000000000f1', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'side', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-0000000000f1.jpg', 1200, 1600, 400000) $$),
  array['err:rls', 'err:rls', 'err:rls', 'ok:1', 'err:rls', 'err:rls', 'err:denied'],
  'progress_photos · insert');
select is(pg_temp.cells($$ update public.progress_photos set width = 1300 $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'progress_photos · update');
select is(pg_temp.cells($$ delete from public.progress_photos $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'progress_photos · delete');

-- client_activity: actividad: la mantienen triggers; la lee el profesional con vínculo activo y el cliente no
select is(pg_temp.cells($$ select count(*) from public.client_activity $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'client_activity · select');
select is(pg_temp.cells($$ insert into public.client_activity (client_id) values ('44444444-4444-4444-8444-444444444444') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'client_activity · insert');
select is(pg_temp.cells($$ update public.client_activity set adherence_7d = 50 $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'client_activity · update');
select is(pg_temp.cells($$ delete from public.client_activity $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'client_activity · delete');

-- checkin_templates: check-ins: el profesional gestiona sus plantillas y preguntas; el cliente lee las de su plantilla asignada; la API solo lee los check-ins y las respuestas
select is(pg_temp.cells($$ select count(*) from public.checkin_templates $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'checkin_templates · select');
select is(pg_temp.cells($$ insert into public.checkin_templates (professional_id, name) values ('11111111-1111-4111-8111-111111111111', 'Probe') $$),
  array['ok:1', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:denied'],
  'checkin_templates · insert');
select is(pg_temp.cells($$ update public.checkin_templates set name = 'Probe' $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'checkin_templates · update');
select is(pg_temp.cells($$ delete from public.checkin_templates $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'checkin_templates · delete');

-- checkin_questions
select is(pg_temp.cells($$ select count(*) from public.checkin_questions $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'checkin_questions · select');
select is(pg_temp.cells($$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-000000000001', 2, 'scale', 'Probe') $$),
  array['ok:1', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:denied'],
  'checkin_questions · insert');
select is(pg_temp.cells($$ update public.checkin_questions set archived_at = now() $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'checkin_questions · update');
select is(pg_temp.cells($$ delete from public.checkin_questions $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'checkin_questions · delete');

-- checkins
select is(pg_temp.cells($$ select count(*) from public.checkins $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'checkins · select');
select is(pg_temp.cells($$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() - 7) $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'checkins · insert');
select is(pg_temp.cells($$ update public.checkins set professional_feedback = 'Probe' $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'checkins · update');
select is(pg_temp.cells($$ delete from public.checkins $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'checkins · delete');

-- checkin_answers
select is(pg_temp.cells($$ select count(*) from public.checkin_answers $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'checkin_answers · select');
select is(pg_temp.cells($$ insert into public.checkin_answers (checkin_id, question_id, value_number) values ('c2000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001', 5) $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'checkin_answers · insert');
select is(pg_temp.cells($$ update public.checkin_answers set value_number = 6 $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'checkin_answers · update');
select is(pg_temp.cells($$ delete from public.checkin_answers $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'checkin_answers · delete');

-- push_tokens: dispositivos, avisos y recordatorios: cada usuario (cliente o profesional) gestiona solo lo suyo; las notificaciones las encola service_role y el usuario solo las lee y marca leídas
select is(pg_temp.cells($$ select count(*) from public.push_tokens $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'push_tokens · select');
select is(pg_temp.cells($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[zzzzzzzzzzzzzzzz]', 'android') $$),
  array['err:rls', 'err:rls', 'err:rls', 'ok:1', 'err:rls', 'err:rls', 'err:denied'],
  'push_tokens · insert');
select is(pg_temp.cells($$ update public.push_tokens set device_label = 'Probe' $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'push_tokens · update');
select is(pg_temp.cells($$ delete from public.push_tokens $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'push_tokens · delete');

-- notification_preferences
select is(pg_temp.cells($$ select count(*) from public.notification_preferences $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'notification_preferences · select');
select is(pg_temp.cells($$ insert into public.notification_preferences (user_id, kind) values ('44444444-4444-4444-8444-444444444444', 'reminder') $$),
  array['err:rls', 'err:rls', 'err:rls', 'ok:1', 'err:rls', 'err:rls', 'err:denied'],
  'notification_preferences · insert');
select is(pg_temp.cells($$ update public.notification_preferences set enabled = false $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'notification_preferences · update');
select is(pg_temp.cells($$ delete from public.notification_preferences $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'notification_preferences · delete');

-- reminders
select is(pg_temp.cells($$ select count(*) from public.reminders $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'reminders · select');
select is(pg_temp.cells($$ insert into public.reminders (user_id, kind, local_time) values ('44444444-4444-4444-8444-444444444444', 'meal', '08:00') $$),
  array['err:rls', 'err:rls', 'err:rls', 'ok:1', 'err:rls', 'err:rls', 'err:denied'],
  'reminders · insert');
select is(pg_temp.cells($$ update public.reminders set enabled = false $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'reminders · update');
select is(pg_temp.cells($$ delete from public.reminders $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'reminders · delete');

-- notifications
select is(pg_temp.cells($$ select count(*) from public.notifications $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:2', 'ok:1', 'ok:0', 'err:denied'],
  'notifications · select');
select is(pg_temp.cells($$ insert into public.notifications (user_id, kind) values ('44444444-4444-4444-8444-444444444444', 'reminder') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'notifications · insert');
select is(pg_temp.cells($$ update public.notifications set read_at = now() $$),
  array['ok:1', 'ok:0', 'ok:0', 'ok:2', 'ok:1', 'ok:0', 'err:denied'],
  'notifications · update');
select is(pg_temp.cells($$ delete from public.notifications $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'notifications · delete');

-- consents: cumplimiento: la API solo lee lo propio (el consentimiento se escribe por la RPC record_consent; los accesos, los borrados y las exportaciones los escriben funciones del servidor)
select is(pg_temp.cells($$ select count(*) from public.consents $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:2', 'ok:1', 'ok:0', 'err:denied'],
  'consents · select');
select is(pg_temp.cells($$ insert into public.consents (user_id, purpose, granted, policy_version) values ('44444444-4444-4444-8444-444444444444', 'analytics', true, '1.0') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'consents · insert');
select is(pg_temp.cells($$ update public.consents set granted = false $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'consents · update');
select is(pg_temp.cells($$ delete from public.consents $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'consents · delete');

-- current_consents: vista security_invoker: cada usuario ve lo vigente de lo suyo; no se escribe (DISTINCT ON la hace no actualizable)
select is(pg_temp.cells($$ select count(*) from public.current_consents $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:2', 'ok:1', 'ok:0', 'err:denied'],
  'current_consents · select');
select is(pg_temp.cells($$ insert into public.current_consents (user_id, purpose, granted) values ('44444444-4444-4444-8444-444444444444', 'analytics', true) $$),
  array['err:55000', 'err:55000', 'err:55000', 'err:55000', 'err:55000', 'err:55000', 'err:55000'],
  'current_consents · insert');
select is(pg_temp.cells($$ update public.current_consents set granted = false $$),
  array['err:55000', 'err:55000', 'err:55000', 'err:55000', 'err:55000', 'err:55000', 'err:55000'],
  'current_consents · update');
select is(pg_temp.cells($$ delete from public.current_consents $$),
  array['err:55000', 'err:55000', 'err:55000', 'err:55000', 'err:55000', 'err:55000', 'err:55000'],
  'current_consents · delete');

-- access_logs: el sujeto (el cliente) ve quién accedió a sus datos; el profesional que accedió no lee el registro
select is(pg_temp.cells($$ select count(*) from public.access_logs $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'access_logs · select');
select is(pg_temp.cells($$ insert into public.access_logs (actor_id, subject_id, action, resource_type) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'view_client', 'client') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'access_logs · insert');
select is(pg_temp.cells($$ update public.access_logs set via = 'app' $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'access_logs · update');
select is(pg_temp.cells($$ delete from public.access_logs $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'access_logs · delete');

-- deletion_requests
select is(pg_temp.cells($$ select count(*) from public.deletion_requests $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:0', 'ok:0', 'err:denied'],
  'deletion_requests · select');
select is(pg_temp.cells($$ insert into public.deletion_requests (user_id) values ('44444444-4444-4444-8444-444444444444') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'deletion_requests · insert');
select is(pg_temp.cells($$ update public.deletion_requests set cancelled_at = now() $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'deletion_requests · update');
select is(pg_temp.cells($$ delete from public.deletion_requests $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'deletion_requests · delete');

-- data_exports
select is(pg_temp.cells($$ select count(*) from public.data_exports $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:0', 'ok:0', 'err:denied'],
  'data_exports · select');
select is(pg_temp.cells($$ insert into public.data_exports (user_id) values ('44444444-4444-4444-8444-444444444444') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'data_exports · insert');
select is(pg_temp.cells($$ update public.data_exports set ready_at = now() $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'data_exports · update');
select is(pg_temp.cells($$ delete from public.data_exports $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'data_exports · delete');

-- app_config: configuración de la app: la leen todos los usuarios con sesión, nadie la escribe por la API
select is(pg_temp.cells($$ select count(*) from public.app_config $$),
  array['ok:1', 'ok:1', 'ok:1', 'ok:1', 'ok:1', 'ok:1', 'err:denied'],
  'app_config · select');
select is(pg_temp.cells($$ insert into public.app_config (key, value) values ('probe', '1') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'app_config · insert');
select is(pg_temp.cells($$ update public.app_config set value = '2' $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'app_config · update');
select is(pg_temp.cells($$ delete from public.app_config $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'app_config · delete');

-- storage.objects: Storage: cada cliente ve y borra solo sus fotos y sube a su carpeta; el profesional (con vínculo y consentimiento) no lee nada; nadie edita ni toca exports. anon conserva los permisos por defecto de la tabla: la RLS sin política lo deja en 0 filas (no da permission denied)
select is(pg_temp.cells($$ select count(*) from storage.objects $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'ok:0'],
  'storage.objects · select');
select is(pg_temp.cells($$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-0000000000f1.jpg') $$),
  array['err:rls', 'err:rls', 'err:rls', 'ok:1', 'err:rls', 'err:rls', 'err:rls'],
  'storage.objects · insert');
select is(pg_temp.cells($$ update storage.objects set metadata = '{"x": 1}'::jsonb $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0'],
  'storage.objects · update');
select is(pg_temp.cells($$ delete from storage.objects $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'ok:0'],
  'storage.objects · delete');

-- storage.buckets: los buckets no los ve ni los toca nadie de la API
select is(pg_temp.cells($$ select count(*) from storage.buckets $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0'],
  'storage.buckets · select');
select is(pg_temp.cells($$ insert into storage.buckets (id, name, public) values ('mio', 'mio', true) $$),
  array['err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls'],
  'storage.buckets · insert');
select is(pg_temp.cells($$ update storage.buckets set public = true $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0'],
  'storage.buckets · update');
select is(pg_temp.cells($$ delete from storage.buckets $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0'],
  'storage.buckets · delete');

-- Cada tabla de public está en una de las dos matrices: esta, o la de identidad, vínculo, catálogo y planes (080).
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
   from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and c.relname <> all (array[
       'meal_completions', 'workout_logs', 'workout_set_logs', 'body_measurements', 'progress_photos', 'client_activity',
       'checkin_templates', 'checkin_questions', 'checkins', 'checkin_answers',
       'push_tokens', 'notification_preferences', 'reminders', 'notifications',
       'consents', 'access_logs', 'deletion_requests', 'data_exports', 'app_config'
     ])
     and c.relname <> all (array[
       -- las cubre 080
       'profiles', 'professional_profiles', 'client_profiles', 'invitations', 'client_links',
       'foods', 'food_portions', 'exercises',
       'plans', 'plan_days', 'diet_meals', 'diet_meal_items', 'routine_exercises'
     ])),
  '',
  'toda tabla de public está en una de las dos matrices (si falla, hay una tabla nueva sin matriz)'
);

select * from finish();
rollback;

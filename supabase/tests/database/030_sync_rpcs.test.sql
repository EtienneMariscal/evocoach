-- T6.5: las RPC de sincronización (migración 022), con las MISMAS llamadas que hará la outbox (T6.6).
--
-- La 008 y la matriz de RLS (081) comprueban cada política y cada trigger de las tablas del registro por separado; la 009, los
-- check-ins. Esta prueba comprueba lo que añade la 022:
--   * Idempotencia: la misma llamada dos veces deja EXACTAMENTE el mismo estado (hash de la tabla entera antes y después).
--   * Último escritor gana (LWW) por `client_updated_at`: una hora más antigua o igual no cambia nada y la RPC devuelve la fila
--     que ganó; una más nueva sí. Con borrados también (`delete_*` no borra una fila más nueva que la hora del borrado).
--   * Clave natural: otro dispositivo con OTRO id para la misma comida y día, tipo y día o serie termina en UNA fila que conserva
--     el id primero (el upsert directo por id fallaba con «key is immutable»); un lote con la misma serie repetida deja la más nueva.
--   * Errores estables y SIN DETAIL (`forbidden`, `validation`, `conflict`, `plan_archived`, `already_submitted`, `not_linked`): el
--     DETAIL de un CHECK trae la fila entera con sus notas cuando corre el dueño de la tabla (`submit_checkin`, DEFINER); la RPC lo
--     quita. Se compara con la misma escritura como `postgres`.
--   * Todo o nada: un lote con una serie mala no guarda ninguna; un check-in con una respuesta mala sigue pendiente y sin respuestas.
--   * Nadie escribe por otro: otro cliente, el profesional y quien no tiene rol reciben `forbidden` y no cambian nada; `anon`, sin
--     permiso de ejecución.
--   * `submit_checkin`: tipos de respuesta por tipo de pregunta, obligatorias, `already_submitted` sin tocar nada y `not_linked`
--     tras desvincular.
--   * `get_client_snapshot`: la forma del JSON, la ventana de días, las 30 de medidas, los 5 últimos entrenos por día de la rutina,
--     solo lo del cliente que llama, y los límites de la ventana.
--   * Un plan archivado da `plan_archived` al escribir, pero quitar marcas y series sigue funcionando.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo lo demás lo crea la
-- prueba y se deshace al final de la transacción. Una sola transacción: `now()` es siempre el mismo instante, así que las horas
-- «hace 4 horas» son exactas y los acotados a `now()` de los triggers se comparan sin holguras.
begin;

\ir support/harness.psql

select plan(160);

select pg_temp.setup_actors();

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Un id de la prueba: UUIDv7-ish estable por número (el id que genera el dispositivo).
create function pg_temp.uid(p_n int) returns uuid language sql immutable as $f$
  select ('0193c3a4-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid
$f$;
grant execute on function pg_temp.uid(int) to public;

-- El día UTC de hoy (la base rechaza un `local_date` más de un día por delante del día UTC) y los de otros días.
create function pg_temp.day(p_offset int) returns date language sql stable as $f$ select (now() at time zone 'utc')::date + p_offset $f$;
grant execute on function pg_temp.day(int) to public;

-- Huella de una tabla entera tal como la ve quien llama (la RLS aplica): si no cambia, no cambió ninguna fila.
create function pg_temp.state(p_table text) returns text language plpgsql as $f$
declare
  v_hash text;
begin
  execute format('select md5(coalesce(string_agg(t::text, ''|'' order by t.id), '''')) from %s t', p_table) into v_hash;
  return v_hash;
end
$f$;
grant execute on function pg_temp.state(text) to public;

create temp table kept (k text primary key, v text);
grant select, insert, update on table pg_temp.kept to public;
create function pg_temp.keep(p_k text, p_v text) returns void language sql as $f$
  insert into pg_temp.kept values (p_k, p_v) on conflict (k) do update set v = excluded.v
$f$;
grant execute on function pg_temp.keep(text, text) to public;
create function pg_temp.kept_of(p_k text) returns text language sql stable as $f$ select v from pg_temp.kept where k = p_k $f$;
grant execute on function pg_temp.kept_of(text) to public;

-- El DETAIL del error que da una sentencia (o '<sin detalle>' si no lo trae, o '<sin error>' si no falló).
create function pg_temp.error_detail(p_sql text) returns text language plpgsql as $f$
declare
  v_detail text;
begin
  execute p_sql;
  return '<sin error>';
exception
  when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    return coalesce(nullif(v_detail, ''), '<sin detalle>');
end
$f$;
grant execute on function pg_temp.error_detail(text) to public;

-- Una serie del lote que manda la cola.
create function pg_temp.setj(p_id int, p_log uuid, p_exercise uuid, p_index int, p_reps int, p_weight numeric, p_rpe numeric, p_at timestamptz)
returns jsonb
language sql
as $f$
  select jsonb_build_object(
    'id', pg_temp.uid(p_id), 'workout_log_id', p_log, 'routine_exercise_id', p_exercise, 'set_index', p_index,
    'reps', p_reps, 'weight_kg', p_weight, 'rpe', p_rpe, 'client_updated_at', p_at
  )
$f$;
grant execute on function pg_temp.setj(int, uuid, uuid, int, int, numeric, numeric, timestamptz) to public;

-- Una respuesta de un check-in.
create function pg_temp.ans(p_question text, p_value jsonb) returns jsonb
language sql
as $f$
  select jsonb_build_object('question_id', pg_temp.id_of(p_question), 'value', p_value)
$f$;
grant execute on function pg_temp.ans(text, jsonb) to public;

create temp table snap (k text primary key, j jsonb);
grant select, insert on table pg_temp.snap to public;

-- 0. Fixture: pro-a publica una dieta y una rutina para cli-a; pro-b, una rutina para cli-b -----------------------------------------
select pg_temp.act_as('pro_a');
insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g)
values ('11111111-1111-4111-8111-111111111111', 'Avena integral', 380, 13, 60, 7);
insert into public.plans (professional_id, client_id, kind, name)
values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta de cli-a');
insert into pg_temp.ids select 'diet', id from public.plans where name = 'Dieta de cli-a';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('diet'), 0, 'Lunes');
insert into pg_temp.ids select 'diet_day', id from public.plan_days where plan_id = pg_temp.id_of('diet');
insert into public.diet_meals (plan_day_id, position, meal_type) values (pg_temp.id_of('diet_day'), 0, 'breakfast');
insert into public.diet_meals (plan_day_id, position, meal_type) values (pg_temp.id_of('diet_day'), 1, 'lunch');
insert into pg_temp.ids select 'meal1', id from public.diet_meals where plan_day_id = pg_temp.id_of('diet_day') and position = 0;
insert into pg_temp.ids select 'meal2', id from public.diet_meals where plan_day_id = pg_temp.id_of('diet_day') and position = 1;
insert into public.diet_meal_items (meal_id, position, food_id, quantity_g)
select m.id, 0, (select id from public.foods where name = 'Avena integral'), 50 from public.diet_meals m where m.plan_day_id = pg_temp.id_of('diet_day');
select lives_ok($$ select public.publish_plan(pg_temp.id_of('diet')) $$, 'pro-a publica la dieta de cli-a');

insert into public.plans (professional_id, client_id, kind, name)
values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina de cli-a');
insert into pg_temp.ids select 'routine', id from public.plans where name = 'Rutina de cli-a';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('routine'), 0, 'Empuje');
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('routine'), 1, 'Tirón');
insert into pg_temp.ids select 'day1', id from public.plan_days where plan_id = pg_temp.id_of('routine') and position = 0;
insert into pg_temp.ids select 'day2', id from public.plan_days where plan_id = pg_temp.id_of('routine') and position = 1;
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max)
select pg_temp.id_of('day1'), 0, (select id from public.exercises where source = 'seed' and name = 'Sentadilla con barra'), 4, 6, 8;
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max)
select pg_temp.id_of('day1'), 1, (select id from public.exercises where source = 'seed' and name = 'Dominadas'), 3, 8, 10;
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max)
select pg_temp.id_of('day2'), 0, (select id from public.exercises where source = 'seed' and name = 'Dominadas'), 3, 8, 10;
insert into pg_temp.ids select 'ex1', id from public.routine_exercises where plan_day_id = pg_temp.id_of('day1') and position = 0;
insert into pg_temp.ids select 'ex2', id from public.routine_exercises where plan_day_id = pg_temp.id_of('day1') and position = 1;
insert into pg_temp.ids select 'ex_d2', id from public.routine_exercises where plan_day_id = pg_temp.id_of('day2');
select lives_ok($$ select public.publish_plan(pg_temp.id_of('routine')) $$, 'pro-a publica la rutina de cli-a');

-- Plantilla de check-in con una pregunta de cada tipo (solo la escala es obligatoria) y otra plantilla aparte.
insert into public.checkin_templates (professional_id, name) values ('11111111-1111-4111-8111-111111111111', 'Semanal');
insert into public.checkin_templates (professional_id, name) values ('11111111-1111-4111-8111-111111111111', 'Otra');
insert into pg_temp.ids select 'tpl', id from public.checkin_templates where name = 'Semanal';
insert into pg_temp.ids select 'tpl2', id from public.checkin_templates where name = 'Otra';
insert into public.checkin_questions (template_id, position, type, label, required, config) values
  (pg_temp.id_of('tpl'), 0, 'scale', 'Energía', true, '{}'),
  (pg_temp.id_of('tpl'), 1, 'number', 'Peso de hoy', false, '{"min": 30, "max": 200, "unit": "kg"}'),
  (pg_temp.id_of('tpl'), 2, 'yes_no', '¿Dormiste bien?', false, '{}'),
  (pg_temp.id_of('tpl'), 3, 'single_choice', 'Ánimo', false, '{"options": ["Mal", "Bien"]}'),
  (pg_temp.id_of('tpl'), 4, 'multi_choice', 'Molestias', false, '{"options": ["A", "B", "C"]}'),
  (pg_temp.id_of('tpl'), 5, 'text', 'Comentarios', false, '{"max_length": 50}'),
  (pg_temp.id_of('tpl2'), 0, 'scale', 'Otra pregunta', false, '{}');
insert into pg_temp.ids select 'q_scale', id from public.checkin_questions where label = 'Energía';
insert into pg_temp.ids select 'q_num', id from public.checkin_questions where label = 'Peso de hoy';
insert into pg_temp.ids select 'q_yes', id from public.checkin_questions where label = '¿Dormiste bien?';
insert into pg_temp.ids select 'q_one', id from public.checkin_questions where label = 'Ánimo';
insert into pg_temp.ids select 'q_multi', id from public.checkin_questions where label = 'Molestias';
insert into pg_temp.ids select 'q_text', id from public.checkin_questions where label = 'Comentarios';
insert into pg_temp.ids select 'q_other', id from public.checkin_questions where label = 'Otra pregunta';

select pg_temp.act_as('pro_b');
insert into public.plans (professional_id, client_id, kind, name)
values ('22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'routine', 'Rutina de cli-b');
insert into pg_temp.ids select 'routine_b', id from public.plans where name = 'Rutina de cli-b';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('routine_b'), 0, 'Piernas');
insert into pg_temp.ids select 'day_b', id from public.plan_days where plan_id = pg_temp.id_of('routine_b');
insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max)
select pg_temp.id_of('day_b'), 0, (select id from public.exercises where source = 'seed' and name = 'Sentadilla con barra'), 4, 6, 8;
select lives_ok($$ select public.publish_plan(pg_temp.id_of('routine_b')) $$, 'pro-b publica la rutina de cli-b');
insert into public.checkin_templates (professional_id, name) values ('22222222-2222-4222-8222-222222222222', 'Semanal de pro-b');
insert into pg_temp.ids select 'tpl_b', id from public.checkin_templates where name = 'Semanal de pro-b';
insert into public.checkin_questions (template_id, position, type, label, required, config)
values (pg_temp.id_of('tpl_b'), 0, 'text', 'Cómo va', false, '{}');
insert into pg_temp.ids select 'q_b', id from public.checkin_questions where label = 'Cómo va';

-- El job crea los check-ins (como `postgres`, sin usuario): K1 se responde, K2 se queda pendiente hasta desvincular, K3 es el más
-- reciente pendiente, y K_b es de cli-b.
select pg_temp.act_reset();
insert into public.checkins (client_id, professional_id, template_id, due_on) values
  ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', pg_temp.id_of('tpl'), pg_temp.day(-1)),
  ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', pg_temp.id_of('tpl'), pg_temp.day(-8)),
  ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', pg_temp.id_of('tpl'), pg_temp.day(0)),
  ('55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', pg_temp.id_of('tpl_b'), pg_temp.day(0));
insert into pg_temp.ids select 'k1', id from public.checkins where client_id = '44444444-4444-4444-8444-444444444444' and due_on = pg_temp.day(-1);
insert into pg_temp.ids select 'k2', id from public.checkins where client_id = '44444444-4444-4444-8444-444444444444' and due_on = pg_temp.day(-8);
insert into pg_temp.ids select 'k3', id from public.checkins where client_id = '44444444-4444-4444-8444-444444444444' and due_on = pg_temp.day(0);
insert into pg_temp.ids select 'k_b', id from public.checkins where client_id = '55555555-5555-4555-8555-555555555555';

-- 1. Quién puede llamar ----------------------------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(101), pg_temp.id_of('meal1'), pg_temp.day(0), 'done', now()) $$,
  '42501',
  'permission denied for function upsert_meal_completion',
  'anon no puede ejecutar la RPC de comidas'
);
select throws_ok(
  $$ select public.get_client_snapshot(pg_temp.day(-7), pg_temp.day(7)) $$,
  '42501',
  'permission denied for function get_client_snapshot',
  'ni la instantánea'
);
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(101), pg_temp.id_of('meal1'), pg_temp.day(0), 'done', now()) $$,
  '42501',
  'forbidden',
  'un profesional no escribe registros del cliente (forbidden)'
);
select throws_ok(
  $$ select public.get_client_snapshot(pg_temp.day(-7), pg_temp.day(7)) $$,
  '42501',
  'forbidden',
  'ni pide la instantánea de un cliente'
);
select pg_temp.act_as('cli_sin_rol');
select throws_ok(
  $$ select public.upsert_measurement(pg_temp.uid(401), 'weight', pg_temp.day(0), 70, now()) $$,
  '42501',
  'forbidden',
  'quien no ha completado el alta (sin rol) no escribe nada'
);

-- 2. Comidas ----------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select id::text, status::text, client_updated_at = now() - interval '4 hours'
     from public.upsert_meal_completion(pg_temp.uid(101), pg_temp.id_of('meal1'), pg_temp.day(0), 'done', now() - interval '4 hours') $$,
  $$ values (pg_temp.uid(101)::text, 'done'::text, true) $$,
  'marcar la comida crea la fila con el id y la hora del dispositivo'
);
select ok(
  exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted),
  'una RPC de escritura toma el bloqueo de transacción del cliente (sin interbloqueos entre sus propias llamadas)'
);
select pg_temp.keep('meals', pg_temp.state('public.meal_completions'));
select lives_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(101), pg_temp.id_of('meal1'), pg_temp.day(0), 'done', now() - interval '4 hours') $$,
  'reenviar la misma llamada no falla'
);
select is(
  pg_temp.state('public.meal_completions'),
  pg_temp.kept_of('meals'),
  'y deja EXACTAMENTE el mismo estado (idempotente)'
);
select results_eq(
  $$ select id::text, status::text, client_updated_at = now() - interval '4 hours'
     from public.upsert_meal_completion(pg_temp.uid(101), pg_temp.id_of('meal1'), pg_temp.day(0), 'skipped', now() - interval '5 hours') $$,
  $$ values (pg_temp.uid(101)::text, 'done'::text, true) $$,
  'una escritura más ANTIGUA no cambia nada y devuelve la fila que ganó (LWW)'
);
select results_eq(
  $$ select id::text, status::text, client_updated_at = now() - interval '3 hours'
     from public.upsert_meal_completion(pg_temp.uid(101), pg_temp.id_of('meal1'), pg_temp.day(0), 'skipped', now() - interval '3 hours') $$,
  $$ values (pg_temp.uid(101)::text, 'skipped'::text, true) $$,
  'una más NUEVA sí la cambia (de hecha a omitida)'
);
select results_eq(
  $$ select status::text from public.upsert_meal_completion(pg_temp.uid(101), pg_temp.id_of('meal1'), pg_temp.day(0), 'done', now() - interval '3 hours') $$,
  $$ values ('skipped'::text) $$,
  'con la MISMA hora no cambia nada: gana la que llegó primero'
);
select results_eq(
  $$ select id::text, status::text from public.upsert_meal_completion(pg_temp.uid(102), pg_temp.id_of('meal1'), pg_temp.day(0), 'done', now() - interval '2 hours') $$,
  $$ values (pg_temp.uid(101)::text, 'done'::text) $$,
  'otro dispositivo con OTRO id para la misma comida y día, más nuevo: una sola fila, con el id de siempre y el valor nuevo'
);
select results_eq(
  $$ select count(*)::int from public.meal_completions where meal_id = pg_temp.id_of('meal1') and local_date = pg_temp.day(0) $$,
  $$ values (1) $$,
  'no quedó una segunda fila para esa comida y día'
);
select results_eq(
  $$ select id::text, status::text from public.upsert_meal_completion(pg_temp.uid(102), pg_temp.id_of('meal1'), pg_temp.day(0), 'skipped', now() - interval '6 hours') $$,
  $$ values (pg_temp.uid(101)::text, 'done'::text) $$,
  'y con otro id y una hora más antigua, no cambia nada'
);
select throws_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(101), pg_temp.id_of('meal2'), pg_temp.day(0), 'done', now()) $$,
  'P0001',
  'conflict',
  'un id que ya es de otra marca (otra comida) es un conflicto'
);
select lives_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(103), pg_temp.id_of('meal1'), pg_temp.day(-1), 'done', now() - interval '1 hour') $$,
  'la misma comida de OTRO día es otra marca'
);
select results_eq(
  $$ select count(*)::int from public.meal_completions $$,
  $$ values (2) $$,
  'cli-a tiene dos marcas'
);
select throws_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(104), pg_temp.id_of('meal2'), pg_temp.day(3), 'done', now()) $$,
  'P0001',
  'validation',
  'un día más de un día por delante del día UTC no vale (validation)'
);
select throws_ok(
  $$ select public.upsert_meal_completion(null, pg_temp.id_of('meal2'), pg_temp.day(0), 'done', now()) $$,
  'P0001',
  'validation',
  'sin id no vale (validation)'
);
select throws_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(104), pg_temp.id_of('meal2'), pg_temp.day(0), 'done', null) $$,
  'P0001',
  'validation',
  'sin hora no vale (validation): no se disfraza de 2000-01-01'
);
select throws_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(104), gen_random_uuid(), pg_temp.day(0), 'done', now()) $$,
  '42501',
  'forbidden',
  'una comida que no existe es forbidden'
);
select pg_temp.keep('meals', pg_temp.state('public.meal_completions'));
select pg_temp.act_as('cli_b');
select throws_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(105), pg_temp.id_of('meal1'), pg_temp.day(0), 'done', now()) $$,
  '42501',
  'forbidden',
  'cli-b no marca una comida del plan de cli-a (forbidden)'
);
select pg_temp.act_as('cli_a');
select is(
  pg_temp.state('public.meal_completions'),
  pg_temp.kept_of('meals'),
  'y las marcas de cli-a siguen igual tras todos los rechazos'
);
-- Quitar la marca: LWW e idempotente.
select lives_ok(
  $$ select public.delete_meal_completion(pg_temp.id_of('meal1'), pg_temp.day(0), now() - interval '5 hours') $$,
  'quitar la marca con una hora más ANTIGUA que la de la fila no falla'
);
select results_eq(
  $$ select count(*)::int from public.meal_completions where meal_id = pg_temp.id_of('meal1') and local_date = pg_temp.day(0) $$,
  $$ values (1) $$,
  'pero no la borra (otro dispositivo la puso después)'
);
select lives_ok(
  $$ select public.delete_meal_completion(pg_temp.id_of('meal1'), pg_temp.day(0), now()) $$,
  'con una hora más nueva sí'
);
select results_eq(
  $$ select count(*)::int from public.meal_completions where meal_id = pg_temp.id_of('meal1') and local_date = pg_temp.day(0) $$,
  $$ values (0) $$,
  'la marca ya no está'
);
select lives_ok(
  $$ select public.delete_meal_completion(pg_temp.id_of('meal1'), pg_temp.day(0), now()) $$,
  'quitarla otra vez no es un error (idempotente)'
);
select throws_ok(
  $$ select public.delete_meal_completion(pg_temp.id_of('meal1'), pg_temp.day(0), null) $$,
  'P0001',
  'validation',
  'sin hora no vale'
);
select pg_temp.act_as('cli_b');
select lives_ok(
  $$ select public.delete_meal_completion(pg_temp.id_of('meal1'), pg_temp.day(-1), now()) $$,
  'cli-b «quita» la marca de cli-a: no le da error pero no es suya'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select count(*)::int from public.meal_completions where meal_id = pg_temp.id_of('meal1') and local_date = pg_temp.day(-1) $$,
  $$ values (1) $$,
  'y la marca de cli-a sigue ahí'
);

-- 3. Entrenos -----------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select id::text, status::text, finished_at is null
     from public.upsert_workout_log(pg_temp.uid(201), pg_temp.id_of('day1'), pg_temp.day(0), 'in_progress',
       now() - interval '45 minutes', null, now() - interval '44 minutes') $$,
  $$ values (pg_temp.uid(201)::text, 'in_progress'::text, true) $$,
  'empezar el entreno crea la fila en curso (el plan sale del día)'
);
select pg_temp.keep('logs', pg_temp.state('public.workout_logs'));
select lives_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(201), pg_temp.id_of('day1'), pg_temp.day(0), 'in_progress',
       now() - interval '45 minutes', null, now() - interval '44 minutes') $$,
  'reenviar el inicio no falla'
);
select is(
  pg_temp.state('public.workout_logs'),
  pg_temp.kept_of('logs'),
  'y no cambia nada (idempotente)'
);
select results_eq(
  $$ select status::text, finished_at = now() - interval '5 minutes'
     from public.upsert_workout_log(pg_temp.uid(201), pg_temp.id_of('day1'), pg_temp.day(0), 'completed',
       now() - interval '45 minutes', now() - interval '5 minutes', now() - interval '4 minutes') $$,
  $$ values ('completed'::text, true) $$,
  'terminarlo (hora más nueva) pasa el entreno a completado con su hora de fin'
);
select results_eq(
  $$ select status::text, finished_at is not null
     from public.upsert_workout_log(pg_temp.uid(201), pg_temp.id_of('day1'), pg_temp.day(0), 'in_progress',
       now() - interval '45 minutes', null, now() - interval '44 minutes') $$,
  $$ values ('completed'::text, true) $$,
  'un «inicio» que llega tarde (hora anterior al fin) no lo reabre (LWW)'
);
select throws_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(201), pg_temp.id_of('day2'), pg_temp.day(0), 'completed',
       now() - interval '45 minutes', now() - interval '5 minutes', now()) $$,
  'P0001',
  'conflict',
  'el mismo id con OTRO día del plan es un conflicto: la clave no cambia'
);
select throws_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(201), pg_temp.id_of('day1'), pg_temp.day(-1), 'completed',
       now() - interval '45 minutes', now() - interval '5 minutes', now()) $$,
  'P0001',
  'conflict',
  'y con otro día del calendario también'
);
select throws_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(202), pg_temp.id_of('diet_day'), pg_temp.day(0), 'in_progress', now(), null, now()) $$,
  '42501',
  'forbidden',
  'un día de una DIETA no es un día de rutina (forbidden)'
);
select throws_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(202), pg_temp.id_of('day_b'), pg_temp.day(0), 'in_progress', now(), null, now()) $$,
  '42501',
  'forbidden',
  'ni un día de la rutina de otro cliente'
);
select throws_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(202), pg_temp.id_of('day1'), pg_temp.day(0), 'in_progress', now(), null, now(), repeat('x', 501)) $$,
  'P0001',
  'validation',
  'una nota de más de 500 caracteres no vale (validation)'
);
select throws_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(202), pg_temp.id_of('day1'), pg_temp.day(0), 'completed', now() - interval '1 hour', null, now()) $$,
  'P0001',
  'validation',
  'completado sin hora de fin no vale (validation)'
);
select throws_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(202), pg_temp.id_of('day1'), pg_temp.day(0), 'in_progress', now() + interval '3 days', null, now()) $$,
  'P0001',
  'validation',
  'empezar dentro de tres días no vale (validation)'
);
select results_eq(
  $$ select status::text, started_at is null, notes
     from public.upsert_workout_log(pg_temp.uid(203), pg_temp.id_of('day1'), pg_temp.day(-1), 'skipped', null, null, now() - interval '3 hours', 'sin tiempo') $$,
  $$ values ('skipped'::text, true, 'sin tiempo'::text) $$,
  'omitir un entreno: sin inicio ni fin y con su nota'
);
select pg_temp.keep('logs', pg_temp.state('public.workout_logs'));
select pg_temp.act_as('cli_b');
select throws_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(201), pg_temp.id_of('day_b'), pg_temp.day(0), 'in_progress', now(), null, now()) $$,
  '42501',
  'forbidden',
  'cli-b NO pisa el entreno de cli-a reusando su id (la RLS rechaza el DO UPDATE)'
);
select pg_temp.act_as('cli_a');
select is(
  pg_temp.state('public.workout_logs'),
  pg_temp.kept_of('logs'),
  'y los entrenos de cli-a siguen igual'
);

-- 4. Series ----------------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select set_index, reps, weight_kg, rpe, exercise_name
     from public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(301, pg_temp.uid(201), pg_temp.id_of('ex1'), 1, 8, 80.5, 8, now() - interval '40 minutes'),
       pg_temp.setj(302, pg_temp.uid(201), pg_temp.id_of('ex1'), 2, 8, 80.5, 8.5, now() - interval '40 minutes'),
       pg_temp.setj(303, pg_temp.uid(201), pg_temp.id_of('ex2'), 1, 10, null, null, now() - interval '40 minutes')
     ))
     order by exercise_name, set_index $$,
  $$ values
    (1, 10, null::numeric, null::numeric, 'Dominadas'::text),
    (1, 8, 80.50::numeric, 8.0::numeric, 'Sentadilla con barra'::text),
    (2, 8, 80.50::numeric, 8.5::numeric, 'Sentadilla con barra'::text)
  $$,
  'un lote de tres series se guarda y devuelve las filas, con el nombre del ejercicio que copia el trigger'
);
select results_eq(
  $$ select count(*)::int from public.workout_set_logs $$,
  $$ values (3) $$,
  'son tres filas'
);
select pg_temp.keep('sets', pg_temp.state('public.workout_set_logs'));
select lives_ok(
  $$ select public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(301, pg_temp.uid(201), pg_temp.id_of('ex1'), 1, 8, 80.5, 8, now() - interval '40 minutes'),
       pg_temp.setj(302, pg_temp.uid(201), pg_temp.id_of('ex1'), 2, 8, 80.5, 8.5, now() - interval '40 minutes'),
       pg_temp.setj(303, pg_temp.uid(201), pg_temp.id_of('ex2'), 1, 10, null, null, now() - interval '40 minutes')
     )) $$,
  'reenviar el mismo lote no falla'
);
select is(
  pg_temp.state('public.workout_set_logs'),
  pg_temp.kept_of('sets'),
  'y no cambia nada (idempotente)'
);
select results_eq(
  $$ select reps from public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(301, pg_temp.uid(201), pg_temp.id_of('ex1'), 1, 5, 60, 6, now() - interval '50 minutes'))) $$,
  $$ values (8) $$,
  'una serie con hora más ANTIGUA no cambia nada (devuelve la que ganó)'
);
select results_eq(
  $$ select reps from public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(301, pg_temp.uid(201), pg_temp.id_of('ex1'), 1, 3, 40, 5, now() - interval '40 minutes'))) $$,
  $$ values (8) $$,
  'con la MISMA hora tampoco (gana la primera)'
);
select results_eq(
  $$ select reps, weight_kg from public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(301, pg_temp.uid(201), pg_temp.id_of('ex1'), 1, 9, 82.5, 9, now() - interval '30 minutes'))) $$,
  $$ values (9, 82.50::numeric) $$,
  'con hora más nueva se corrige'
);
select results_eq(
  $$ select id::text, reps from public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(304, pg_temp.uid(201), pg_temp.id_of('ex1'), 3, 5, 70, 7, now() - interval '20 minutes'),
       pg_temp.setj(305, pg_temp.uid(201), pg_temp.id_of('ex1'), 3, 6, 70, 7, now() - interval '10 minutes')
     )) $$,
  $$ values (pg_temp.uid(305)::text, 6) $$,
  'la misma serie repetida dentro del lote: se queda la de hora más nueva (y solo una fila)'
);
select results_eq(
  $$ select id::text, reps from public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(306, pg_temp.uid(201), pg_temp.id_of('ex1'), 1, 12, 85, 9.5, now() - interval '5 minutes'))) $$,
  $$ values (pg_temp.uid(301)::text, 12) $$,
  'otro dispositivo con OTRO id para la misma serie, más nuevo: sigue el id de siempre con los valores nuevos'
);
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = pg_temp.uid(201) $$,
  $$ values (4) $$,
  'el entreno tiene cuatro series, ninguna duplicada'
);
select pg_temp.keep('sets', pg_temp.state('public.workout_set_logs'));
select throws_ok(
  $$ select public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(307, pg_temp.uid(201), pg_temp.id_of('ex2'), 2, 10, null, null, now()),
       pg_temp.setj(308, pg_temp.uid(201), pg_temp.id_of('ex2'), 3, -1, null, null, now())
     )) $$,
  'P0001',
  'validation',
  'una serie mala (repeticiones negativas) rechaza el lote (validation)'
);
select is(
  pg_temp.state('public.workout_set_logs'),
  pg_temp.kept_of('sets'),
  'y la serie buena del mismo lote tampoco se guardó (todo o nada)'
);
select throws_ok($$ select public.upsert_set_logs('[]'::jsonb) $$, 'P0001', 'validation', 'un lote vacío no vale');
select throws_ok($$ select public.upsert_set_logs('{"id": 1}'::jsonb) $$, 'P0001', 'validation', 'un lote que no es una lista no vale');
select throws_ok(
  $$ select public.upsert_set_logs((select jsonb_agg(jsonb_build_object('id', pg_temp.uid(900 + g))) from generate_series(1, 201) g)) $$,
  'P0001',
  'validation',
  'un lote de más de 200 series no vale'
);
select throws_ok(
  $$ select public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(990, pg_temp.uid(201), pg_temp.id_of('ex1'), 1, 8, 80.5, 8, now()) || jsonb_build_object('pad', repeat('x', 300000)))) $$,
  'P0001',
  'validation',
  'ni un lote de más de 256 KB, aunque sea una sola serie'
);
select throws_ok(
  $$ select public.upsert_set_logs('[{"id": "no-es-un-uuid"}]'::jsonb) $$,
  'P0001',
  'validation',
  'un id mal formado no vale (22xxx → validation)'
);
select throws_ok(
  $$ select public.upsert_set_logs(jsonb_build_array(jsonb_build_object('id', pg_temp.uid(309)))) $$,
  '42501',
  'forbidden',
  'una serie sin entreno ni ejercicio es forbidden (no se ve el entreno)'
);
select throws_ok(
  $$ select public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(310, pg_temp.uid(201), pg_temp.id_of('ex_d2'), 1, 8, 50, 7, now()))) $$,
  '42501',
  'forbidden',
  'un ejercicio de OTRO día de la rutina es forbidden'
);
select pg_temp.act_as('cli_b');
select throws_ok(
  $$ select public.upsert_set_logs(jsonb_build_array(
       pg_temp.setj(311, pg_temp.uid(201), pg_temp.id_of('ex1'), 5, 8, 50, 7, now()))) $$,
  '42501',
  'forbidden',
  'cli-b no añade series al entreno de cli-a'
);
select lives_ok(
  $$ select public.delete_set_log(pg_temp.uid(201), pg_temp.id_of('ex1'), 1, now()) $$,
  'ni «quita» una serie suya: sin error, pero no es suya'
);
select pg_temp.act_as('cli_a');
select is(
  pg_temp.state('public.workout_set_logs'),
  pg_temp.kept_of('sets'),
  'y las series de cli-a siguen igual'
);
select lives_ok(
  $$ select public.delete_set_log(pg_temp.uid(201), pg_temp.id_of('ex1'), 3, now() - interval '30 minutes') $$,
  'quitar una serie con una hora más ANTIGUA que la suya no falla'
);
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = pg_temp.uid(201) and routine_exercise_id = pg_temp.id_of('ex1') and set_index = 3 $$,
  $$ values (1) $$,
  'pero no la borra'
);
select lives_ok(
  $$ select public.delete_set_log(pg_temp.uid(201), pg_temp.id_of('ex1'), 3, now()) $$,
  'con una hora más nueva sí'
);
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = pg_temp.uid(201) and routine_exercise_id = pg_temp.id_of('ex1') and set_index = 3 $$,
  $$ values (0) $$,
  'la serie ya no está'
);
select lives_ok(
  $$ select public.delete_set_log(pg_temp.uid(201), pg_temp.id_of('ex1'), 3, now()) $$,
  'quitarla otra vez no es un error (idempotente)'
);
select throws_ok(
  $$ select public.delete_set_log(pg_temp.uid(201), pg_temp.id_of('ex1'), null, now()) $$,
  'P0001',
  'validation',
  'sin número de serie no vale'
);

-- 5. Peso y medidas -----------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select id::text, type::text, value, client_updated_at = now() - interval '2 hours'
     from public.upsert_measurement(pg_temp.uid(401), 'weight', pg_temp.day(0), 72.5, now() - interval '2 hours') $$,
  $$ values (pg_temp.uid(401)::text, 'weight'::text, 72.50::numeric, true) $$,
  'guardar el peso del día crea la fila'
);
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select last_weight_on from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (pg_temp.day(0)) $$,
  'el peso anota el día del último peso en la actividad del cliente (lo ve su profesional)'
);
select pg_temp.act_as('cli_a');
select pg_temp.keep('meas', pg_temp.state('public.body_measurements'));
select lives_ok(
  $$ select public.upsert_measurement(pg_temp.uid(401), 'weight', pg_temp.day(0), 72.5, now() - interval '2 hours') $$,
  'reenviar el peso no falla'
);
select is(
  pg_temp.state('public.body_measurements'),
  pg_temp.kept_of('meas'),
  'y no cambia nada (idempotente)'
);
select results_eq(
  $$ select value from public.upsert_measurement(pg_temp.uid(401), 'weight', pg_temp.day(0), 71.8, now() - interval '1 hour') $$,
  $$ values (71.80::numeric) $$,
  'corregir el peso del día con una hora más nueva lo cambia'
);
select results_eq(
  $$ select value from public.upsert_measurement(pg_temp.uid(401), 'weight', pg_temp.day(0), 90, now() - interval '3 hours') $$,
  $$ values (71.80::numeric) $$,
  'con una hora más antigua, no'
);
select results_eq(
  $$ select value from public.upsert_measurement(pg_temp.uid(401), 'weight', pg_temp.day(0), 66, now() - interval '1 hour') $$,
  $$ values (71.80::numeric) $$,
  'ni con la misma hora (gana la primera)'
);
select results_eq(
  $$ select id::text, value from public.upsert_measurement(pg_temp.uid(402), 'weight', pg_temp.day(0), 71.2, now() - interval '30 minutes') $$,
  $$ values (pg_temp.uid(401)::text, 71.20::numeric) $$,
  'otro id para el mismo tipo y día, más nuevo: una sola fila, con el id de siempre y el valor nuevo'
);
select results_eq(
  $$ select note from public.upsert_measurement(pg_temp.uid(403), 'waist', pg_temp.day(0), 84, now() - interval '30 minutes', 'tras entrenar') $$,
  $$ values ('tras entrenar'::text) $$,
  'otro tipo el mismo día es otra fila, con su nota'
);
select results_eq(
  $$ select count(*)::int from public.body_measurements $$,
  $$ values (2) $$,
  'peso y cintura: dos filas'
);
select throws_ok(
  $$ select public.upsert_measurement(pg_temp.uid(404), 'weight', pg_temp.day(0), 5, now()) $$,
  'P0001',
  'validation',
  'un peso de 5 kg no vale (rango por tipo, validation)'
);
select throws_ok(
  $$ select public.upsert_measurement(pg_temp.uid(404), 'weight', pg_temp.day(0), 1000000000, now()) $$,
  'P0001',
  'validation',
  'un número que no cabe en la columna no vale (22003 → validation)'
);
select throws_ok(
  $$ select public.upsert_measurement(pg_temp.uid(404), 'weight', pg_temp.day(3), 70, now()) $$,
  'P0001',
  'validation',
  'un día en el futuro no vale'
);
select lives_ok(
  $$ select public.upsert_measurement(pg_temp.uid(405), 'weight', pg_temp.day(-40), 80, now() - interval '40 days') $$,
  'un peso de hace 40 días (antiguo, para la instantánea) se guarda'
);
select lives_ok(
  $$ select public.upsert_measurement(pg_temp.uid(407), 'chest', pg_temp.day(-23), 100, now() - interval '23 days') $$,
  'un pecho del día justo en el borde de la ventana de medidas de la instantánea (30 días antes del final) se guarda'
);
select lives_ok(
  $$ select public.upsert_measurement(pg_temp.uid(408), 'arm', pg_temp.day(-24), 35, now() - interval '24 days') $$,
  'y un brazo del día anterior (fuera) también'
);

-- 6. Los errores no llevan DETAIL --------------------------------------------------------------------------------------------------------
-- Con la RLS activada, Postgres ya omite la fila del DETAIL para quien no se la salta (un CHECK de una escritura directa de
-- cli-a no la trae), pero `submit_checkin` corre como el DUEÑO de las tablas, que sí ve la fila entera: lo que se comprueba es que la
-- RPC no la deja salir. El contraste es la misma escritura como `postgres`.
select pg_temp.act_reset();
select alike(
  pg_temp.error_detail($$ insert into public.checkin_answers (checkin_id, client_id, professional_id, question_id, question_label, question_type, value_number)
    values (pg_temp.id_of('k3'), '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', pg_temp.id_of('q_scale'), 'Energía', 'scale', 11) $$),
  'Failing row contains%',
  'la escritura de una respuesta rechazada por un CHECK, como el dueño de la tabla, lleva en el DETAIL la fila entera'
);
select pg_temp.act_as('cli_a');
select is(
  pg_temp.error_detail($$ select public.submit_checkin(pg_temp.id_of('k3'), jsonb_build_array(pg_temp.ans('q_scale', to_jsonb(11)))) $$),
  '<sin detalle>',
  'la misma por submit_checkin llega SIN DETAIL (solo el código estable)'
);
select is(
  pg_temp.error_detail($$ select public.upsert_measurement(pg_temp.uid(499), 'weight', pg_temp.day(0), 5, now(), 'nota privada') $$),
  '<sin detalle>',
  'y un peso fuera de rango con su nota, por la RPC de medidas, tampoco'
);
select is(
  pg_temp.error_detail($$ select public.upsert_meal_completion(pg_temp.uid(103), pg_temp.id_of('meal2'), pg_temp.day(0), 'done', now()) $$),
  '<sin detalle>',
  'ni un id duplicado (23505), que repite la clave'
);

-- 7. Enviar un check-in -----------------------------------------------------------------------------------------------------------------
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(pg_temp.ans('q_num', to_jsonb(72.5)))) $$,
  'P0001',
  'validation',
  'sin la respuesta obligatoria (la escala) no se envía (validation)'
);
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(pg_temp.ans('q_scale', to_jsonb(7)) || jsonb_build_object('pad', repeat('x', 300000)))) $$,
  'P0001',
  'validation',
  'unas respuestas de más de 256 KB no valen, aunque la respuesta en sí sea válida'
);
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(pg_temp.ans('q_scale', to_jsonb('7'::text)))) $$,
  'P0001',
  'validation',
  'un texto donde la pregunta pide un número no vale'
);
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(pg_temp.ans('q_scale', to_jsonb(7)), pg_temp.ans('q_other', to_jsonb(5)))) $$,
  'P0001',
  'validation',
  'una pregunta de OTRA plantilla no vale'
);
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(pg_temp.ans('q_scale', to_jsonb(7)), pg_temp.ans('q_scale', to_jsonb(8)))) $$,
  'P0001',
  'validation',
  'ni la misma pregunta dos veces'
);
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(pg_temp.ans('q_scale', to_jsonb(11)))) $$,
  'P0001',
  'validation',
  'una escala de 11 no vale (CHECK de la tabla)'
);
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(pg_temp.ans('q_scale', to_jsonb(7)), pg_temp.ans('q_num', to_jsonb(500)))) $$,
  'P0001',
  'validation',
  'un número fuera del máximo de la pregunta no vale (trigger de respuestas)'
);
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(pg_temp.ans('q_scale', to_jsonb(7)), pg_temp.ans('q_one', to_jsonb('Regular'::text)))) $$,
  'P0001',
  'validation',
  'una opción que no es de la pregunta no vale'
);
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), '{"a": 1}'::jsonb) $$,
  'P0001',
  'validation',
  'unas respuestas que no son una lista no valen'
);
select results_eq(
  $$ select status::text, (select count(*)::int from public.checkin_answers where checkin_id = pg_temp.id_of('k1')) from public.checkins where id = pg_temp.id_of('k1') $$,
  $$ values ('pending'::text, 0) $$,
  'tras todos los rechazos el check-in sigue pendiente y sin ninguna respuesta (todo o nada)'
);
select results_eq(
  $$ select status::text, submitted_at = now() - interval '2 hours'
     from public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(
       pg_temp.ans('q_scale', to_jsonb(7)),
       pg_temp.ans('q_num', to_jsonb(72.5)),
       pg_temp.ans('q_yes', to_jsonb(true)),
       pg_temp.ans('q_one', to_jsonb('Bien'::text)),
       pg_temp.ans('q_multi', '["A", "C"]'::jsonb),
       pg_temp.ans('q_text', to_jsonb('Dormí bien'::text))
     ), now() - interval '2 hours') $$,
  $$ values ('submitted'::text, true) $$,
  'responder todo y enviarlo deja el check-in enviado, con la hora a la que lo envió el dispositivo'
);
select results_eq(
  $$ select count(*)::int, count(value_number)::int, count(value_text)::int, count(value_json)::int
     from public.checkin_answers where checkin_id = pg_temp.id_of('k1') $$,
  $$ values (6, 2, 2, 2) $$,
  'se guardaron seis respuestas: dos números (escala y número), dos textos (opción única y texto) y dos JSON (sí/no y múltiple)'
);
select results_eq(
  $$ select value_number from public.checkin_answers where question_id = pg_temp.id_of('q_num') $$,
  $$ values (72.5000::numeric) $$,
  'el número queda como número'
);
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select last_checkin_at = now() - interval '2 hours' from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true) $$,
  'enviar anota el último check-in en la actividad del cliente (lo ve su profesional)'
);
select pg_temp.act_as('cli_a');
select pg_temp.keep('checkin', pg_temp.state('public.checkins') || pg_temp.state('public.checkin_answers'));
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k1'), jsonb_build_array(pg_temp.ans('q_scale', to_jsonb(7)))) $$,
  'P0001',
  'already_submitted',
  'reenviarlo (el reintento tras perder la respuesta) da already_submitted'
);
select is(
  pg_temp.state('public.checkins') || pg_temp.state('public.checkin_answers'),
  pg_temp.kept_of('checkin'),
  'y no toca nada: mismo check-in y mismas respuestas'
);
select throws_ok(
  $$ select public.submit_checkin(gen_random_uuid(), '[]'::jsonb) $$,
  '42501',
  'forbidden',
  'un check-in que no existe es forbidden'
);
select pg_temp.act_as('cli_b');
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k3'), '[]'::jsonb) $$,
  '42501',
  'forbidden',
  'cli-b no envía el check-in de cli-a (forbidden)'
);
select results_eq(
  $$ select status::text from public.submit_checkin(pg_temp.id_of('k_b'), jsonb_build_array(pg_temp.ans('q_b', to_jsonb('Todo bien'::text)))) $$,
  $$ values ('submitted'::text) $$,
  'pero sí envía el suyo (cli-b, con el cuestionario de pro-b, sin hora: ahora)'
);
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k3'), '[]'::jsonb) $$,
  '42501',
  'forbidden',
  'el profesional tampoco envía el check-in de su cliente'
);
select pg_temp.act_as('cli_a');

-- 8. La instantánea ----------------------------------------------------------------------------------------------------------------------
-- Más datos: la comida 2 de hoy, otra de hace 30 días (fuera de la ventana) y seis entrenos terminados de «Tirón» hace 10 a 15 días
-- (fuera de la ventana: solo los cinco últimos cuentan para la «última vez»).
select lives_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(106), pg_temp.id_of('meal2'), pg_temp.day(0), 'done', now() - interval '1 hour') $$,
  'cli-a marca la segunda comida de hoy'
);
select lives_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(107), pg_temp.id_of('meal1'), pg_temp.day(-30), 'done', now() - interval '30 days') $$,
  'y una de hace 30 días'
);
select lives_ok(
  $$ select count(public.upsert_workout_log(
       pg_temp.uid(410 + g), pg_temp.id_of('day2'), pg_temp.day(-9 - g), 'completed',
       now() - make_interval(days => 9 + g, hours => 2), now() - make_interval(days => 9 + g, hours => 1), now() - make_interval(days => 9 + g)
     ))
     from generate_series(1, 6) g $$,
  'y seis entrenos terminados de «Tirón» de hace 10 a 15 días'
);
select lives_ok(
  $$ insert into pg_temp.snap select 'a', public.get_client_snapshot(pg_temp.day(-7), pg_temp.day(7)) $$,
  'la instantánea de cli-a (hoy ± 7 días) se lee'
);
select results_eq(
  $$ select j->>'from', j->>'to', j ? 'generated_at' from pg_temp.snap where k = 'a' $$,
  $$ values (pg_temp.day(-7)::text, pg_temp.day(7)::text, true) $$,
  'lleva su ventana y cuándo se generó'
);
select results_eq(
  $$ select jsonb_array_length(j->'plans'), j#>>'{plans,0,kind}', j#>>'{plans,1,kind}', (j#>>'{plans,0,version}')::int >= 1
     from pg_temp.snap where k = 'a' $$,
  $$ values (2, 'diet'::text, 'routine'::text, true) $$,
  'trae la dieta y la rutina ACTIVAS (por ese orden), cada una con su versión para invalidar la caché'
);
select results_eq(
  $$ select jsonb_array_length(j#>'{plans,0,days}'), jsonb_array_length(j#>'{plans,0,days,0,meals}'),
            jsonb_array_length(j#>'{plans,0,days,0,meals,0,items}'), j#>>'{plans,0,days,0,meals,0,items,0,food_name}',
            (j#>>'{plans,0,days,0,meals,0,items,0,kcal}')::numeric
     from pg_temp.snap where k = 'a' $$,
  $$ values (1, 2, 1, 'Avena integral'::text, 190::numeric) $$,
  'la dieta trae día, comidas y alimentos con la copia de nombre y macros (50 g de avena = 190 kcal)'
);
select results_eq(
  $$ select jsonb_array_length(j#>'{plans,1,days}'), jsonb_array_length(j#>'{plans,1,days,0,exercises}'),
            jsonb_array_length(j#>'{plans,1,days,1,exercises}'), j#>>'{plans,1,days,0,exercises,0,exercise_name}'
     from pg_temp.snap where k = 'a' $$,
  $$ values (2, 2, 1, 'Sentadilla con barra'::text) $$,
  'la rutina trae sus dos días con sus ejercicios, por posición'
);
select results_eq(
  $$ select not (j#>'{plans,0,days,0,meals,0,items,0}' ? 'food_id'), not (j#>'{plans,1,days,0,exercises,0}' ? 'exercise_id')
     from pg_temp.snap where k = 'a' $$,
  $$ values (true, true) $$,
  'sin referencias al catálogo (el cliente no lo lee)'
);
select results_eq(
  $$ select jsonb_array_length(j->'meal_completions'),
            (select count(*)::int from jsonb_array_elements(j->'meal_completions') e
             where (e->>'local_date')::date between pg_temp.day(-7) and pg_temp.day(7))
     from pg_temp.snap where k = 'a' $$,
  $$ values (2, 2) $$,
  'las marcas son las de la ventana (la de hace 30 días no)'
);
select results_eq(
  $$ select jsonb_array_length(j->'workouts'),
            (select count(*)::int from jsonb_array_elements(j->'workouts') e where e->>'plan_day_id' = pg_temp.id_of('day2')::text),
            not exists (select 1 from jsonb_array_elements(j->'workouts') e where e->>'id' = pg_temp.uid(416)::text)
     from pg_temp.snap where k = 'a' $$,
  $$ values (7, 5, true) $$,
  'los entrenos son los de la ventana (2) más los CINCO últimos terminados de «Tirón» (el de hace 15 días no)'
);
select results_eq(
  $$ select (select jsonb_array_length(e->'sets') from jsonb_array_elements(j->'workouts') e where e->>'id' = pg_temp.uid(201)::text)
            = (select count(*)::int from public.workout_set_logs where workout_log_id = pg_temp.uid(201))
     from pg_temp.snap where k = 'a' $$,
  $$ values (true) $$,
  'cada entreno trae todas sus series'
);
select results_eq(
  $$ select jsonb_array_length(j->'measurements'),
            not exists (select 1 from jsonb_array_elements(j->'measurements') e where (e->>'local_date')::date < pg_temp.day(-23))
     from pg_temp.snap where k = 'a' $$,
  $$ values (3, true) $$,
  'las medidas son las de los 30 días hasta el final de la ventana, incluido el borde (ni el brazo de un día antes ni el peso de hace 40 días)'
);
select results_eq(
  $$ select j#>>'{checkin,id}' = pg_temp.id_of('k3')::text, j#>>'{checkin,status}', jsonb_array_length(j#>'{checkin,questions}')
     from pg_temp.snap where k = 'a' $$,
  $$ values (true, 'pending'::text, 6) $$,
  'el check-in es el pendiente MÁS RECIENTE (no el de hace 8 días), con las seis preguntas de su plantilla'
);
select throws_ok(
  $$ select public.get_client_snapshot(pg_temp.day(7), pg_temp.day(-7)) $$,
  'P0001',
  'validation',
  'una ventana al revés no vale'
);
select throws_ok(
  $$ select public.get_client_snapshot(pg_temp.day(-30), pg_temp.day(34)) $$,
  'P0001',
  'validation',
  'ni una de 65 días'
);
select throws_ok(
  $$ select public.get_client_snapshot(null, pg_temp.day(0)) $$,
  'P0001',
  'validation',
  'ni sin un extremo'
);
select throws_ok(
  $$ select public.get_client_snapshot('-infinity'::date, pg_temp.day(0)) $$,
  'P0001',
  'validation',
  'ni con una fecha infinita al principio (validation, no un error de fechas sin traducir)'
);
select throws_ok(
  $$ select public.get_client_snapshot(pg_temp.day(0), 'infinity'::date) $$,
  'P0001',
  'validation',
  'ni al final'
);
select lives_ok(
  $$ select public.get_client_snapshot(pg_temp.day(-31), pg_temp.day(31)) $$,
  'la ventana máxima (63 días, los dos extremos incluidos) sí'
);
select pg_temp.act_as('cli_b');
select lives_ok(
  $$ insert into pg_temp.snap select 'b', public.get_client_snapshot(pg_temp.day(-7), pg_temp.day(7)) $$,
  'la instantánea de cli-b se lee'
);
select results_eq(
  $$ select jsonb_array_length(j->'plans'), jsonb_array_length(j->'meal_completions'), jsonb_array_length(j->'workouts'),
            jsonb_array_length(j->'measurements'), jsonb_typeof(j->'checkin')
     from pg_temp.snap where k = 'b' $$,
  $$ values (1, 0, 0, 0, 'null'::text) $$,
  'trae SOLO lo de cli-b: su rutina y nada de lo de cli-a (y su check-in ya está enviado: ninguno pendiente)'
);
select pg_temp.act_as('cli_a');

-- 9. Con los planes archivados: no se escribe, pero sí se quita -------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.archive_plan(pg_temp.id_of('diet')) $$, 'pro-a archiva la dieta de cli-a');
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(106), pg_temp.id_of('meal2'), pg_temp.day(0), 'skipped', now()) $$,
  'P0001',
  'plan_archived',
  'con la dieta archivada, cambiar una marca da plan_archived (permanente)'
);
select throws_ok(
  $$ select public.upsert_meal_completion(pg_temp.uid(108), pg_temp.id_of('meal2'), pg_temp.day(-2), 'done', now()) $$,
  'P0001',
  'plan_archived',
  'y crear una marca nueva también'
);
select lives_ok(
  $$ select public.delete_meal_completion(pg_temp.id_of('meal2'), pg_temp.day(0), now()) $$,
  'pero quitar una marca sigue funcionando'
);
select results_eq(
  $$ select count(*)::int from public.meal_completions where meal_id = pg_temp.id_of('meal2') $$,
  $$ values (0) $$,
  'y la marca se quitó'
);
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.archive_plan(pg_temp.id_of('routine')) $$, 'pro-a archiva la rutina de cli-a');
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ select public.upsert_workout_log(pg_temp.uid(201), pg_temp.id_of('day1'), pg_temp.day(0), 'completed',
       now() - interval '45 minutes', now() - interval '5 minutes', now()) $$,
  'P0001',
  'plan_archived',
  'con la rutina archivada no se actualiza un entreno (plan_archived)'
);
select throws_ok(
  $$ select public.upsert_set_logs(jsonb_build_array(pg_temp.setj(301, pg_temp.uid(201), pg_temp.id_of('ex1'), 1, 9, 82.5, 9, now()))) $$,
  'P0001',
  'plan_archived',
  'ni se guardan series de un entreno de ese plan'
);
select lives_ok(
  $$ select public.delete_set_log(pg_temp.uid(201), pg_temp.id_of('ex2'), 1, now()) $$,
  'pero quitar una serie sigue funcionando'
);
select results_eq(
  $$ select count(*)::int from public.workout_set_logs where workout_log_id = pg_temp.uid(201) and routine_exercise_id = pg_temp.id_of('ex2') $$,
  $$ values (0) $$,
  'y la serie se quitó'
);
select results_eq(
  $$ select type::text from public.upsert_measurement(pg_temp.uid(406), 'hip', pg_temp.day(0), 95, now()) $$,
  $$ values ('hip'::text) $$,
  'las medidas no dependen de ningún plan: se siguen guardando'
);
select results_eq(
  $$ select jsonb_array_length(j->'plans'), j#>>'{checkin,id}' = pg_temp.id_of('k3')::text
     from (select public.get_client_snapshot(pg_temp.day(-7), pg_temp.day(7)) as j) s $$,
  $$ values (0, true) $$,
  'la instantánea ya no trae planes (no hay ninguno activo) y el check-in pendiente sigue'
);

-- 10. Sin vínculo activo no se envía un check-in -------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, 'pro-a desvincula a cli-a');
select pg_temp.act_as('cli_a');
select pg_temp.keep('checkin', pg_temp.state('public.checkins') || pg_temp.state('public.checkin_answers'));
select throws_ok(
  $$ select public.submit_checkin(pg_temp.id_of('k2'), '[]'::jsonb) $$,
  '42501',
  'not_linked',
  'tras desvincular, el check-in pendiente ya no se envía (not_linked)'
);
select is(
  pg_temp.state('public.checkins') || pg_temp.state('public.checkin_answers'),
  pg_temp.kept_of('checkin'),
  'y sigue pendiente, sin tocar'
);
select is(
  jsonb_typeof(public.get_client_snapshot(pg_temp.day(-7), pg_temp.day(7)) -> 'checkin'),
  'null',
  'y la instantánea ya no lo trae (no se puede enviar: no quedaría bloqueado en la cola)'
);

-- 11. Estructura: quién puede ejecutar qué --------------------------------------------------------------------------------------------------
select pg_temp.act_reset();
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('upsert_meal_completion', 'delete_meal_completion', 'upsert_workout_log', 'upsert_set_logs', 'delete_set_log',
       'upsert_measurement', 'submit_checkin', 'get_client_snapshot')
     and has_function_privilege('authenticated', p.oid, 'execute')),
  8,
  'authenticated ejecuta las ocho RPC de sincronización'
);
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('upsert_meal_completion', 'delete_meal_completion', 'upsert_workout_log', 'upsert_set_logs', 'delete_set_log',
       'upsert_measurement', 'submit_checkin', 'get_client_snapshot')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))),
  0,
  'anon y service_role no ejecutan ninguna'
);
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('upsert_meal_completion', 'delete_meal_completion', 'upsert_workout_log', 'upsert_set_logs', 'delete_set_log',
       'upsert_measurement', 'submit_checkin', 'get_client_snapshot')
     and (p.prosecdef or not ('search_path=""' = any (coalesce(p.proconfig, '{}'::text[]))))),
  0,
  'ninguna de las ocho es SECURITY DEFINER y todas tienen search_path vacío (la RLS del cliente manda)'
);
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'private'::regnamespace and p.proname = 'submit_checkin'
     and p.prosecdef and 'search_path=""' = any (coalesce(p.proconfig, '{}'::text[]))
     and not has_function_privilege('anon', p.oid, 'execute')),
  1,
  'la lógica de submit_checkin es SECURITY DEFINER en private, con search_path vacío y sin acceso para anon'
);

select * from finish();
rollback;

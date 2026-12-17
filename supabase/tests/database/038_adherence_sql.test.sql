-- Migración 028 (T8.1): la adherencia en SQL, el recálculo de `client_activity` y su job de pg_cron.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta prueba se monta aquí
-- (como postgres) y todo se deshace al final de la transacción. Cuatro bloques:
--   1. Estructura y permisos.
--   2. PARIDAD con el dominio: los casos de support/adherence_cases.psql son los MISMOS que lee `__tests__/adherence-sql-parity.test.ts` contra
--      `computeAdherence`. Cada caso monta los planes y los registros de cli-a (en UTC) y compara con lo que dice el caso.
--   3. Lo que solo es de SQL: qué plan es el vigente, la zona horaria de la publicación, el recálculo de la fila (también lo que baja al borrar) y
--      la marca de «pendiente» que deja cada escritura del cliente.
--   4. El job: qué filas toca recalcular (día local de cada cliente, pendientes, vínculos), un cliente roto, el límite y el latido.
-- Calendario de referencia: 2026-03-02 es lunes.
begin;

\ir support/harness.psql
\ir support/adherence_cases.psql

select plan(jsonb_array_length(pg_temp.adherence_cases()) + 66);

select pg_temp.setup_actors();

-- Todo el bloque de paridad se evalúa en UTC: la fecha de publicación es el día UTC del instante publicado.
update public.profiles set timezone = 'UTC' where id = pg_temp.actor('cli_a');

-- Ayudas de fixture ---------------------------------------------------------------------------------------------------------
-- Una memoria clave/valor para pasar ids entre sentencias sin variables de psql
create temp table fx (k text primary key, v text) on commit drop;
create function pg_temp.put(p_key text, p_value text) returns void
language sql as $f$ insert into fx values (p_key, p_value) on conflict (k) do update set v = excluded.v $f$;
create function pg_temp.get(p_key text) returns text
language sql as $f$ select v from fx where k = p_key $f$;

-- Quita planes y registros de cli-a (los registros no tienen clave foránea a los planes: se borran aparte).
create function pg_temp.reset_client() returns void
language plpgsql as $f$
begin
  delete from public.meal_completions where client_id = pg_temp.actor('cli_a');
  delete from public.workout_logs where client_id = pg_temp.actor('cli_a');
  delete from public.plans where client_id = pg_temp.actor('cli_a');
end;
$f$;

-- Un plan de pro-a para cli-a; devuelve su id. El estado y la publicación los pone quien llama.
create function pg_temp.mk_plan(p_kind public.plan_kind, p_status public.plan_status, p_published timestamptz, p_starts date default null)
returns uuid
language plpgsql as $f$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.plans (id, professional_id, client_id, kind, name, status, published_at, starts_on)
  values (v_id, pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), p_kind, 'Plan de prueba', p_status, p_published, p_starts);
  return v_id;
end;
$f$;

-- Un día de un plan (los días de la semana vacíos se guardan como nulos: la base no admite un array vacío).
create function pg_temp.mk_day(p_plan uuid, p_position integer, p_weekdays smallint[]) returns uuid
language plpgsql as $f$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.plan_days (id, plan_id, position, weekdays)
  values (v_id, p_plan, p_position, nullif(p_weekdays, '{}'::smallint[]));
  return v_id;
end;
$f$;

-- N días sin días de la semana fijados
create function pg_temp.mk_days(p_plan uuid, p_count integer) returns void
language plpgsql as $f$
begin
  for i in 1..p_count loop
    perform pg_temp.mk_day(p_plan, i, '{}');
  end loop;
end;
$f$;

create function pg_temp.mk_meal(p_day uuid, p_position integer) returns uuid
language plpgsql as $f$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.diet_meals (id, plan_day_id, position, meal_type) values (v_id, p_day, p_position, 'other');
  return v_id;
end;
$f$;

-- El mediodía UTC de un día: el instante en que «se publica» un plan ese día
create function pg_temp.noon(p_day date) returns timestamptz
language sql immutable as $f$ select (p_day::timestamp + interval '12 hours') at time zone 'UTC' $f$;

-- Una marca de comida de cli-a
create function pg_temp.mark_meal(p_plan uuid, p_meal uuid, p_day date, p_status public.completion_status default 'done',
                                  p_updated timestamptz default null) returns void
language plpgsql as $f$
begin
  insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, status, client_updated_at)
  values (gen_random_uuid(), pg_temp.actor('cli_a'), p_plan, p_meal, p_day, p_status, coalesce(p_updated, now()));
end;
$f$;

-- Una dieta de un día con una sola comida, que rota cada día, publicada hace tiempo: deja «dieta» y «comida» en la memoria
create function pg_temp.simple_diet(p_published date default date '2026-02-20') returns void
language plpgsql as $f$
declare
  v_plan uuid := pg_temp.mk_plan('diet', 'active', pg_temp.noon(p_published));
begin
  perform pg_temp.put('diet', v_plan::text);
  perform pg_temp.put('meal', pg_temp.mk_meal(pg_temp.mk_day(v_plan, 1, '{}'), 1)::text);
end;
$f$;

-- «comidas planificadas/hechas/entrenos planificados/hechos/porcentaje» de cli-a en un periodo
create function pg_temp.counts(p_from date, p_to date) returns text
language sql as $f$
  select c.meals_planned || '/' || c.meals_done || '/' || c.workouts_planned || '/' || c.workouts_done || '/'
         || coalesce(private.adherence_percent(pg_temp.actor('cli_a'), p_from, p_to)::text, 'null')
  from private.adherence_counts(pg_temp.actor('cli_a'), p_from, p_to) c
$f$;

-- Monta un caso de support/adherence_cases.psql en la base (planes y registros de cli-a) y devuelve su cuenta en SQL.
create function pg_temp.run_case(p_case jsonb) returns text
language plpgsql as $f$
declare
  v_client constant uuid := pg_temp.actor('cli_a');
  v_diet uuid;
  v_routine uuid;
  v_routine_day uuid;
  v_day uuid;
  v_day_json jsonb;
  v_label text;
  v_position integer;
  v_meal_position integer;
  v_meals jsonb := '{}';
  v_record jsonb;
  v_target_plan uuid;
  v_target_day uuid;
  v_date date;
begin
  perform pg_temp.reset_client();

  if jsonb_typeof(p_case->'diet') = 'object' then
    v_diet := pg_temp.mk_plan(
      'diet', 'active', pg_temp.noon((p_case->'diet'->>'publishedOn')::date), (p_case->'diet'->>'startsOn')::date
    );
    v_position := 0;
    for v_day_json in select jsonb_array_elements(p_case->'diet'->'days') loop
      v_position := v_position + 1;
      v_day := pg_temp.mk_day(v_diet, v_position, array(select jsonb_array_elements_text(v_day_json->'weekdays')::smallint));
      v_meal_position := 0;
      for v_label in select jsonb_array_elements_text(v_day_json->'meals') loop
        v_meal_position := v_meal_position + 1;
        v_meals := v_meals || jsonb_build_object(v_label, pg_temp.mk_meal(v_day, v_meal_position));
      end loop;
    end loop;
  end if;

  if jsonb_typeof(p_case->'routine') = 'object' then
    v_routine := pg_temp.mk_plan(
      'routine', 'active', pg_temp.noon((p_case->'routine'->>'publishedOn')::date), (p_case->'routine'->>'startsOn')::date
    );
    v_position := 0;
    for v_day_json in select jsonb_array_elements(p_case->'routine'->'days') loop
      v_position := v_position + 1;
      v_day := pg_temp.mk_day(v_routine, v_position, array(select jsonb_array_elements_text(v_day_json->'weekdays')::smallint));
      v_routine_day := coalesce(v_routine_day, v_day);
    end loop;
  end if;

  -- Los entrenos cuelgan de un día de rutina. Sin rutina vigente (o sin días), de una rutina ARCHIVADA que solo existe para sostenerlos.
  if jsonb_array_length(p_case->'workouts') > 0 then
    if v_routine_day is not null then
      v_target_plan := v_routine;
      v_target_day := v_routine_day;
    else
      v_target_plan := pg_temp.mk_plan('routine', 'archived', pg_temp.noon(date '2026-01-01'));
      v_target_day := pg_temp.mk_day(v_target_plan, 1, '{}');
    end if;
    for v_record in select jsonb_array_elements(p_case->'workouts') loop
      v_date := (v_record->>0)::date;
      insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status)
      values (
        gen_random_uuid(), v_client, v_target_plan, v_target_day, v_date,
        case when v_record->>1 in ('completed', 'in_progress') then (v_date::timestamp + interval '10 hours') at time zone 'UTC' end,
        case when v_record->>1 = 'completed' then (v_date::timestamp + interval '11 hours') at time zone 'UTC' end,
        (v_record->>1)::public.workout_status
      );
    end loop;
  end if;

  for v_record in select jsonb_array_elements(p_case->'meals') loop
    perform pg_temp.mark_meal(
      v_diet, (v_meals->>(v_record->>1))::uuid, (v_record->>0)::date, (v_record->>2)::public.completion_status
    );
  end loop;

  return pg_temp.counts((p_case->'period'->>0)::date, (p_case->'period'->>1)::date);
end;
$f$;

-- Lo que dice el caso, con el mismo formato que `pg_temp.counts`
create function pg_temp.expected_of(p_case jsonb) returns text
language sql immutable as $f$
  select (p_case->'expected'->'meals'->>0) || '/' || (p_case->'expected'->'meals'->>1) || '/'
         || (p_case->'expected'->'workouts'->>0) || '/' || (p_case->'expected'->'workouts'->>1) || '/'
         || coalesce(p_case->'expected'->>'percent', 'null')
$f$;

-- Recalcula la fila de cli-a a un instante dado
create function pg_temp.refresh(p_now timestamptz) returns void
language sql as $f$ select private.refresh_client_activity(pg_temp.actor('cli_a'), p_now) $f$;

-- La fila de client_activity de un cliente como una cadena (para comparar antes y después)
create function pg_temp.row_of(p_client text) returns text
language sql as $f$ select md5(a::text) from public.client_activity a where a.client_id = pg_temp.actor(p_client) $f$;

-- Cuándo se calculó la adherencia de un cliente
create function pg_temp.computed(p_client text) returns timestamptz
language sql as $f$ select adherence_computed_at from public.client_activity where client_id = pg_temp.actor(p_client) $f$;

-- Una pasada del job a una hora dada: «recalculadas/fallidas»
create function pg_temp.pass(p_now timestamptz, p_limit integer default 500) returns text
language sql as $f$ select r.refreshed || '/' || r.failed from private.refresh_stale_client_activity(p_now, p_limit) r $f$;

-- 1. Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('private', 'plan_schedule', array['uuid', 'date', 'date', 'date', 'date'], 'existe private.plan_schedule');
select has_function('private', 'adherence_counts', array['uuid', 'date', 'date'], 'existe private.adherence_counts');
select has_function('private', 'adherence_percent', array['uuid', 'date', 'date'], 'existe private.adherence_percent');
select has_function('private', 'refresh_client_activity', array['uuid', 'timestamp with time zone'], 'existe private.refresh_client_activity');
select has_function(
  'private', 'refresh_stale_client_activity', array['timestamp with time zone', 'integer'], 'existe private.refresh_stale_client_activity'
);
select has_function('private', 'run_client_activity_job', array[]::text[], 'existe private.run_client_activity_job');

-- EXECUTE: nadie de la API (el job lo ejecuta postgres, su dueño)
select results_eq(
  $$
    select p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname in (
        'plan_schedule', 'adherence_counts', 'adherence_percent', 'refresh_client_activity',
        'refresh_stale_client_activity', 'run_client_activity_job'
      )
    order by 1
  $$,
  $$
    values
      ('adherence_counts', false, false, false),
      ('adherence_percent', false, false, false),
      ('plan_schedule', false, false, false),
      ('refresh_client_activity', false, false, false),
      ('refresh_stale_client_activity', false, false, false),
      ('run_client_activity_job', false, false, false)
  $$,
  'ninguna función nueva la ejecuta un rol de la API'
);

-- Programado cada 15 minutos (minutos 7, 22, 37 y 52) con el nombre acordado, activo y a nombre de postgres
select results_eq(
  $$ select schedule::text collate "default", command::text collate "default", active, username::text collate "default"
     from cron.job where jobname = 'refresh-client-activity' $$,
  $$ values ('7,22,37,52 * * * *', 'select private.run_client_activity_job()', true, 'postgres') $$,
  'el job refresh-client-activity corre cada 15 minutos'
);

select pg_temp.act_as('cli_a');
select throws_ok(
  $$select * from private.adherence_counts('44444444-4444-4444-8444-444444444444', date '2026-03-02', date '2026-03-08')$$,
  '42501', null, 'un usuario autenticado no calcula la adherencia ni la suya'
);
select throws_ok($$select private.refresh_client_activity('44444444-4444-4444-8444-444444444444')$$, '42501', null, 'ni recalcula su fila');
select pg_temp.act_as('service_role');
select throws_ok($$select * from private.refresh_stale_client_activity()$$, '42501', null, 'service_role no recalcula filas');
select pg_temp.act_as('anon');
select throws_ok($$select private.run_client_activity_job()$$, '42501', null, 'anon no ejecuta el job');
select pg_temp.act_reset();

-- 2. Paridad con el dominio --------------------------------------------------------------------------------------------
select is(pg_temp.run_case(e.value), pg_temp.expected_of(e.value), 'SQL = dominio: ' || (e.value->>'name'))
from jsonb_array_elements(pg_temp.adherence_cases()) with ordinality as e(value, n)
order by e.n;

-- 3. Lo que solo es de SQL ------------------------------------------------------------------------------------------------
-- Solo cuenta el plan VIGENTE: uno archivado y uno en borrador no cambian la cuenta de la dieta
select pg_temp.reset_client();
select pg_temp.simple_diet();
select pg_temp.put('old_plan', pg_temp.mk_plan('diet', 'archived', pg_temp.noon(date '2026-01-10'))::text);
select pg_temp.put('old_meal', pg_temp.mk_meal(pg_temp.mk_day(pg_temp.get('old_plan')::uuid, 1, '{}'), 1)::text);
select pg_temp.put('draft_meal', pg_temp.mk_meal(pg_temp.mk_day(pg_temp.mk_plan('diet', 'draft', null), 1, '{}'), 1)::text);
select pg_temp.mark_meal(pg_temp.get('diet')::uuid, pg_temp.get('meal')::uuid, date '2026-03-02');
select is(pg_temp.counts(date '2026-03-02', date '2026-03-04'), '3/1/0/0/33', 'solo cuenta la dieta vigente: ni la archivada ni el borrador');

-- Un registro de una comida del plan archivado no cuenta aunque sea de un día del periodo
select pg_temp.mark_meal(pg_temp.get('old_plan')::uuid, pg_temp.get('old_meal')::uuid, date '2026-03-03');
select is(pg_temp.counts(date '2026-03-02', date '2026-03-04'), '3/1/0/0/33', 'la marca de una comida del plan archivado no suma');

select is(
  (select c.meals_planned || '/' || c.meals_done || '/' || c.workouts_planned || '/' || c.workouts_done
   from private.adherence_counts('99999999-9999-4999-8999-999999999999', date '2026-03-02', date '2026-03-04') c),
  '0/0/0/0', 'un cliente que no existe no tiene nada planificado'
);
select is(
  private.adherence_percent('99999999-9999-4999-8999-999999999999', date '2026-03-02', date '2026-03-04'),
  null::integer, 'ni adherencia'
);

-- Los entrenos de otro cliente no cuentan: cli-b entrena el lunes y cli-a, a quien le tocaba entrenar el lunes, no
select pg_temp.reset_client();
select pg_temp.put('iso_routine', pg_temp.mk_plan('routine', 'active', pg_temp.noon(date '2026-02-20'))::text);
select pg_temp.put('iso_day', pg_temp.mk_day(pg_temp.get('iso_routine')::uuid, 1, array[1]::smallint[])::text);
insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values (
  'd6000000-0000-4000-8000-000000000001', pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'routine', 'Rutina de cli-b', 'active',
  pg_temp.noon(date '2026-02-20')
);
insert into public.plan_days (id, plan_id, position)
values ('d6000000-0000-4000-8000-000000000002', 'd6000000-0000-4000-8000-000000000001', 1);
insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status)
values (
  'd6000000-0000-4000-8000-000000000003', pg_temp.actor('cli_b'), 'd6000000-0000-4000-8000-000000000001',
  'd6000000-0000-4000-8000-000000000002', date '2026-03-02', timestamptz '2026-03-02 10:00+00', timestamptz '2026-03-02 11:00+00', 'completed'
);
select is(pg_temp.counts(date '2026-03-02', date '2026-03-02'), '0/0/1/0/0', 'el entreno de otro cliente no cuenta');

-- Un periodo con una fecha infinita está vacío (no es un error ni un bucle)
select is(pg_temp.counts(date '2026-03-02', date 'infinity'), '0/0/0/0/null', 'un fin infinito da un periodo vacío');
select is(pg_temp.counts(date '-infinity', date '-infinity'), '0/0/0/0/null', 'y un periodo que acaba en menos infinito también');

-- El día de la publicación es LOCAL del cliente: las 23:30 UTC del 1 de marzo ya son el 2 en Madrid (UTC+1 antes del cambio de hora)
select pg_temp.reset_client();
select pg_temp.put(
  'tz_meal',
  pg_temp.mk_meal(pg_temp.mk_day(pg_temp.mk_plan('diet', 'active', timestamptz '2026-03-01 23:30+00'), 1, '{}'), 1)::text
);
update public.profiles set timezone = 'Europe/Madrid' where id = pg_temp.actor('cli_a');
select is(pg_temp.counts(date '2026-03-01', date '2026-03-03'), '2/0/0/0/0', 'Madrid: publicado el 2 (hora local), el 1 no cuenta');
update public.profiles set timezone = 'UTC' where id = pg_temp.actor('cli_a');
select is(pg_temp.counts(date '2026-03-01', date '2026-03-03'), '3/0/0/0/0', 'UTC: publicado el 1, los tres días cuentan');

-- Lo mismo con una rutina de siete sesiones sin día fijo (cuota semanal): publicada a las 23:30 UTC del 1, planifica dos sesiones en Madrid (días 2 y 3) y tres en UTC
select pg_temp.reset_client();
select pg_temp.put('tz_routine', pg_temp.mk_plan('routine', 'active', timestamptz '2026-03-01 23:30+00')::text);
select pg_temp.mk_days(pg_temp.get('tz_routine')::uuid, 7);
update public.profiles set timezone = 'Europe/Madrid' where id = pg_temp.actor('cli_a');
select is(pg_temp.counts(date '2026-03-01', date '2026-03-03'), '0/0/2/0/0', 'Madrid: la rutina cuenta dos días de siete sesiones por semana');
update public.profiles set timezone = 'UTC' where id = pg_temp.actor('cli_a');
select is(pg_temp.counts(date '2026-03-01', date '2026-03-03'), '0/0/3/0/0', 'UTC: la rutina cuenta tres días');

-- Qué día toca, en bruto: un descanso sale con día nulo y lo anterior a la publicación no sale
select pg_temp.reset_client();
select pg_temp.put('sched_plan', pg_temp.mk_plan('routine', 'active', pg_temp.noon(date '2026-02-20'))::text);
select pg_temp.put('sched_day', pg_temp.mk_day(pg_temp.get('sched_plan')::uuid, 1, array[1]::smallint[])::text);
select is(
  (select count(*) from private.plan_schedule(pg_temp.get('sched_plan')::uuid, date '2026-02-20', null, date '2026-03-02', date '2026-03-03') s
   where s.day_id = pg_temp.get('sched_day')::uuid and s.local_date = date '2026-03-02'),
  1::bigint, 'plan_schedule: el lunes toca el día del plan'
);
select is(
  (select count(*) from private.plan_schedule(pg_temp.get('sched_plan')::uuid, date '2026-02-20', null, date '2026-03-02', date '2026-03-03') s
   where s.day_id is null and s.local_date = date '2026-03-03'),
  1::bigint, 'plan_schedule: el martes es un descanso (fila con día nulo)'
);
select is(
  (select count(*) from private.plan_schedule(pg_temp.get('sched_plan')::uuid, date '2026-03-03', null, date '2026-03-02', date '2026-03-03')),
  1::bigint, 'plan_schedule: el día anterior a la publicación no es una fila'
);

select pg_temp.put('empty_plan', pg_temp.mk_plan('diet', 'active', pg_temp.noon(date '2026-02-20'))::text);
select is(
  (select count(*) from private.plan_schedule(pg_temp.get('empty_plan')::uuid, date '2026-02-20', null, date '2026-03-02', date '2026-03-03')),
  0::bigint, 'plan_schedule: un plan sin días no cuenta ningún día'
);

-- Recalcular la fila de un cliente ---------------------------------------------------------------------------------------
-- cli-a en Madrid; una dieta de una comida que rota con tres días hechos; dos pesos y una cintura; un check-in enviado.
select pg_temp.reset_client();
delete from public.client_activity where client_id = pg_temp.actor('cli_a');
select pg_temp.simple_diet();
select pg_temp.mark_meal(pg_temp.get('diet')::uuid, pg_temp.get('meal')::uuid, date '2026-03-02', 'done', timestamptz '2026-03-02 21:00+00');
select pg_temp.mark_meal(pg_temp.get('diet')::uuid, pg_temp.get('meal')::uuid, date '2026-03-03', 'done', timestamptz '2026-03-03 21:00+00');
select pg_temp.mark_meal(pg_temp.get('diet')::uuid, pg_temp.get('meal')::uuid, date '2026-03-04', 'done', timestamptz '2026-03-04 21:00+00');
insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
values
  ('b1000000-0000-4000-8000-0000000000a1', pg_temp.actor('cli_a'), date '2026-03-05', 'weight', 72.5, timestamptz '2026-03-05 08:00+00'),
  ('b1000000-0000-4000-8000-0000000000a2', pg_temp.actor('cli_a'), date '2026-03-06', 'weight', 72.1, timestamptz '2026-03-06 08:00+00'),
  ('b1000000-0000-4000-8000-0000000000a3', pg_temp.actor('cli_a'), date '2026-03-06', 'waist', 80, timestamptz '2026-03-06 08:30+00');
insert into public.checkin_templates (id, professional_id, name)
values ('d0000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'Semanal');
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values ('d1000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'd0000000-0000-4000-8000-000000000001', date '2026-03-02');
update public.checkins
set status = 'submitted', submitted_at = timestamptz '2026-03-07 09:00+00', client_updated_at = timestamptz '2026-03-07 09:00+00'
where id = 'd1000000-0000-4000-8000-000000000001';
-- Un check-in revisado sigue siendo un check-in enviado
update public.checkins
set status = 'reviewed', reviewed_at = timestamptz '2026-03-08 09:00+00'
where id = 'd1000000-0000-4000-8000-000000000001';
update public.profiles set timezone = 'Europe/Madrid' where id = pg_temp.actor('cli_a');

-- Antes de recalcular, los triggers de las migraciones 008 y 009 ya llevan lo que crece, y la adherencia nadie la ha calculado
select results_eq(
  $$ select last_activity_at = timestamptz '2026-03-07 09:00+00', last_weight_on = date '2026-03-06',
            last_checkin_at = timestamptz '2026-03-07 09:00+00', adherence_7d is null, adherence_computed_at is null
     from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true, true, true, true) $$,
  'antes de recalcular: los triggers anotan la actividad y nadie ha calculado la adherencia'
);

-- Lunes 9 de marzo a las 11:00 en Madrid: los siete días completos que acaban ayer son del 2 al 8 (7 planificadas, 3 hechas = 43 %)
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select results_eq(
  $$ select last_activity_at = timestamptz '2026-03-07 09:00+00', last_weight_on = date '2026-03-06',
            last_checkin_at = timestamptz '2026-03-07 09:00+00', adherence_7d = 43,
            adherence_computed_at = timestamptz '2026-03-09 10:00+00'
     from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true, true, true, true) $$,
  'recalcular: última actividad, último peso, último check-in y adherencia de los siete días que acaban ayer'
);

select pg_temp.put('before', pg_temp.row_of('cli_a'));
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select is(pg_temp.row_of('cli_a'), pg_temp.get('before'), 'recalcular dos veces deja la fila igual');

-- Borrar baja lo que solo crecía: sin el check-in, el último peso, la cintura y una comida hecha
delete from public.checkins where id = 'd1000000-0000-4000-8000-000000000001';
delete from public.body_measurements where id in ('b1000000-0000-4000-8000-0000000000a2', 'b1000000-0000-4000-8000-0000000000a3');
delete from public.meal_completions where client_id = pg_temp.actor('cli_a') and local_date = date '2026-03-04';
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select results_eq(
  $$ select last_activity_at = timestamptz '2026-03-05 08:00+00', last_weight_on = date '2026-03-05', last_checkin_at is null,
            adherence_7d = 29
     from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true, true, true) $$,
  'borrar baja la última actividad, el último peso y el último check-in, y la adherencia se recalcula (2 de 7 = 29 %)'
);

-- Una medida que no es el peso cuenta como actividad pero no mueve el último peso
insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
values ('b1000000-0000-4000-8000-0000000000a4', pg_temp.actor('cli_a'), date '2026-03-06', 'waist', 81, timestamptz '2026-03-06 09:00+00');
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select results_eq(
  $$ select last_activity_at = timestamptz '2026-03-06 09:00+00', last_weight_on = date '2026-03-05'
     from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true) $$,
  'una cintura cuenta como actividad pero no como último peso'
);
delete from public.body_measurements where id = 'b1000000-0000-4000-8000-0000000000a4';

-- Los entrenos y sus series cuentan como actividad (y al borrar el entreno, que se lleva sus series, la actividad baja)
select pg_temp.put('routine', pg_temp.mk_plan('routine', 'active', pg_temp.noon(date '2026-02-20'))::text);
select pg_temp.put('routine_day', pg_temp.mk_day(pg_temp.get('routine')::uuid, 1, '{}')::text);
insert into public.routine_exercises (id, plan_day_id, position, exercise_name, sets, reps_min, reps_max)
values ('d2000000-0000-4000-8000-000000000001', pg_temp.get('routine_day')::uuid, 1, 'Sentadilla', 3, 8, 10);
insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status, client_updated_at)
values (
  'd3000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), pg_temp.get('routine')::uuid, pg_temp.get('routine_day')::uuid,
  date '2026-03-08', timestamptz '2026-03-08 09:00+00', timestamptz '2026-03-08 10:00+00', 'completed', timestamptz '2026-03-08 10:00+00'
);
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select is(
  (select last_activity_at from public.client_activity where client_id = pg_temp.actor('cli_a')),
  timestamptz '2026-03-08 10:00+00', 'un entreno cuenta como actividad'
);
insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, client_updated_at)
values (
  'd4000000-0000-4000-8000-000000000001', 'd3000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'),
  'd2000000-0000-4000-8000-000000000001', 1, 8, 60, timestamptz '2026-03-08 10:30+00'
);
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select is(
  (select last_activity_at from public.client_activity where client_id = pg_temp.actor('cli_a')),
  timestamptz '2026-03-08 10:30+00', 'la última serie cuenta como actividad'
);
delete from public.workout_logs where id = 'd3000000-0000-4000-8000-000000000001';
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select is(
  (select last_activity_at from public.client_activity where client_id = pg_temp.actor('cli_a')),
  timestamptz '2026-03-05 08:00+00', 'al borrar el entreno y sus series, la actividad baja'
);

-- Las fotos cuentan como actividad por su fecha de creación
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes, created_at)
values (
  'd5000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), date '2026-03-08', 'front',
  '44444444-4444-4444-8444-444444444444/d5000000-0000-4000-8000-000000000001.jpg', 1200, 1600, 450000, timestamptz '2026-03-08 12:00+00'
);
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select is(
  (select last_activity_at from public.client_activity where client_id = pg_temp.actor('cli_a')),
  timestamptz '2026-03-08 12:00+00', 'una foto cuenta como actividad'
);
delete from public.progress_photos where id = 'd5000000-0000-4000-8000-000000000001';
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select is(
  (select last_activity_at from public.client_activity where client_id = pg_temp.actor('cli_a')),
  timestamptz '2026-03-05 08:00+00', 'al borrar la foto, la actividad baja'
);

-- Cada escritura del cliente deja la fila pendiente de recalcular, y sin bajar la última actividad
select isnt(pg_temp.computed('cli_a'), null::timestamptz, 'tras recalcular, la adherencia tiene su fecha de cálculo');
select pg_temp.mark_meal(pg_temp.get('diet')::uuid, pg_temp.get('meal')::uuid, date '2026-03-05');
select results_eq(
  $$ select adherence_computed_at is null, last_activity_at = now()
     from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true) $$,
  'escribir una comida deja la adherencia pendiente y anota la actividad'
);
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select is(
  (select last_activity_at from public.client_activity where client_id = pg_temp.actor('cli_a')),
  now(), 'una comida cuenta como actividad: al recalcular, la última es la suya'
);

-- La fecha de «hoy» del cliente es la de su zona: a las 23:30 UTC del 9 de marzo en Madrid ya es el 10 (periodo del 3 al 9) y en UTC sigue
-- siendo el 9 (periodo del 2 al 8). Solo hay una comida hecha, la del día 2.
select pg_temp.reset_client();
select pg_temp.simple_diet();
select pg_temp.mark_meal(pg_temp.get('diet')::uuid, pg_temp.get('meal')::uuid, date '2026-03-02');
update public.profiles set timezone = 'Europe/Madrid' where id = pg_temp.actor('cli_a');
select pg_temp.refresh(timestamptz '2026-03-09 23:30+00');
select is(
  (select adherence_7d from public.client_activity where client_id = pg_temp.actor('cli_a')),
  0::numeric, 'Madrid: a las 23:30 UTC ya es el 10, el periodo es del 3 al 9 y el día 2 no cuenta'
);
update public.profiles set timezone = 'UTC' where id = pg_temp.actor('cli_a');
select pg_temp.refresh(timestamptz '2026-03-09 23:30+00');
select is(
  (select adherence_7d from public.client_activity where client_id = pg_temp.actor('cli_a')),
  14::numeric, 'UTC: sigue siendo el 9, el periodo es del 2 al 8 y la comida del 2 cuenta (1 de 7 = 14 %)'
);

-- Sin fila se crea; un cliente que no existe no deja nada; sin planes no hay cifra
select pg_temp.reset_client();
delete from public.body_measurements where client_id = pg_temp.actor('cli_a');
delete from public.client_activity where client_id = pg_temp.actor('cli_a');
select pg_temp.refresh(timestamptz '2026-03-09 10:00+00');
select results_eq(
  $$ select adherence_7d is null, adherence_computed_at = timestamptz '2026-03-09 10:00+00', last_activity_at is null
     from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true, true) $$,
  'se crea la fila de un cliente sin nada: sin planes no hay cifra y sin registros no hay actividad'
);
select lives_ok($$select private.refresh_client_activity('99999999-9999-4999-8999-999999999999')$$, 'recalcular un cliente que no existe no falla');
select is(
  (select count(*) from public.client_activity where client_id = '99999999-9999-4999-8999-999999999999'),
  0::bigint, 'y no deja ninguna fila'
);

-- 4. El job ---------------------------------------------------------------------------------------------------------------------
-- Solo cli-a y cli-b tienen vínculo activo (los pares de la semilla se terminan: todo se deshace al final). cli-a en UTC y cli-b en Auckland (UTC+13 en marzo).
update public.client_links
set status = 'ended', ended_at = now(), ended_by = professional_id
where status = 'active' and client_id not in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'));
update public.profiles set timezone = 'Pacific/Auckland' where id = pg_temp.actor('cli_b');
select pg_temp.reset_client();
delete from public.client_activity;

select is(pg_temp.pass(timestamptz '2026-03-09 10:00+00'), '2/0', 'primera pasada: las dos filas que faltan se crean');
select is(pg_temp.pass(timestamptz '2026-03-09 10:00+00'), '0/0', 'segunda pasada al mismo instante: nada que recalcular');

-- cli-a escribe: su fila queda pendiente y solo ella se recalcula
select pg_temp.simple_diet();
select pg_temp.mark_meal(pg_temp.get('diet')::uuid, pg_temp.get('meal')::uuid, date '2026-03-08');
select is(pg_temp.pass(timestamptz '2026-03-09 10:00+00'), '1/0', 'una escritura deja pendiente solo la fila de ese cliente');

-- Cada cliente cambia de día en SU zona: a las 11:30 UTC ya es el 10 en Auckland pero sigue siendo el 9 en UTC
select is(pg_temp.pass(timestamptz '2026-03-09 11:30+00'), '1/0', 'a las 11:30 UTC solo cambia de día el cliente de Auckland');
select results_eq(
  $$ select adherence_computed_at = timestamptz '2026-03-09 11:30+00' from public.client_activity
     where client_id = '55555555-5555-4555-8555-555555555555' $$,
  $$ values (true) $$,
  'se recalculó cli-b'
);
select is(pg_temp.computed('cli_a'), timestamptz '2026-03-09 10:00+00', 'y cli-a conserva su cálculo anterior');

-- Ya es el 10 en UTC (cli-a cambia de día) y sigue siendo el 10 en Auckland (cli-b ya está al día)
select is(pg_temp.pass(timestamptz '2026-03-10 01:00+00'), '1/0', 'al cambiar el día en UTC solo se recalcula cli-a: cli-b ya estaba al día en su día 10');

-- Con el límite: primero las pendientes (nulas), luego las más antiguas
update public.client_activity set adherence_computed_at = timestamptz '2026-03-01 00:00+00' where client_id = pg_temp.actor('cli_a');
update public.client_activity set adherence_computed_at = null where client_id = pg_temp.actor('cli_b');
select is(pg_temp.pass(timestamptz '2026-03-10 01:00+00', 1), '1/0', 'con límite 1 se recalcula una sola fila');
select results_eq(
  $$ select
       (select adherence_computed_at from public.client_activity where client_id = '55555555-5555-4555-8555-555555555555') = timestamptz '2026-03-10 01:00+00',
       (select adherence_computed_at from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444') = timestamptz '2026-03-01 00:00+00' $$,
  $$ values (true, true) $$,
  'la pendiente (cli-b, nula) va antes que la más antigua (cli-a)'
);
select is(pg_temp.pass(timestamptz '2026-03-10 01:00+00', 1), '1/0', 'la siguiente pasada recalcula la que quedaba');
select is(pg_temp.pass(timestamptz '2026-03-10 01:00+00', 1), '0/0', 'y después no queda nada');

-- Un vínculo terminado no se recalcula
savepoint ended_link;
update public.client_links
set status = 'ended', ended_at = now(), ended_by = professional_id
where client_id = pg_temp.actor('cli_b') and status = 'active';
update public.client_activity set adherence_computed_at = null;
select is(pg_temp.pass(timestamptz '2026-03-10 01:00+00'), '1/0', 'con el vínculo terminado, cli-b no se recalcula');
select is(pg_temp.computed('cli_b'), null::timestamptz, 'y su fila sigue pendiente');
rollback to savepoint ended_link;

-- Una cuenta marcada como borrada tampoco
savepoint deleted_profile;
update public.profiles set deleted_at = now() where id = pg_temp.actor('cli_a');
update public.client_activity set adherence_computed_at = null;
select is(pg_temp.pass(timestamptz '2026-03-10 01:00+00'), '1/0', 'una cuenta marcada como borrada no se recalcula');
rollback to savepoint deleted_profile;

-- Una fila rota no bloquea a las demás: se cuenta y la siguiente pasada la reintenta
create function pg_temp.boom() returns trigger
language plpgsql as $f$
begin
  if new.client_id = '55555555-5555-4555-8555-555555555555' then
    raise exception 'boom' using errcode = 'XX000';
  end if;
  return new;
end;
$f$;
update public.client_activity set adherence_computed_at = null;
create trigger boom before insert or update on public.client_activity
for each row execute function pg_temp.boom();
select is(pg_temp.pass(timestamptz '2026-03-10 02:00+00'), '1/1', 'una fila que falla se cuenta y no impide recalcular la otra');
select is(pg_temp.computed('cli_a'), timestamptz '2026-03-10 02:00+00', 'cli-a se recalculó');
select is(pg_temp.computed('cli_b'), null::timestamptz, 'cli-b sigue pendiente');
drop trigger boom on public.client_activity;
select is(pg_temp.pass(timestamptz '2026-03-10 02:00+00'), '1/0', 'arreglado el fallo, la siguiente pasada la recalcula');

-- El latido: una fila de private.job_runs que cada pasada pone al día. La primera, con cli-b roto: una recalculada y una fallida.
delete from private.job_runs where job = 'refresh_client_activity';
delete from public.client_activity;
create trigger boom before insert or update on public.client_activity
for each row execute function pg_temp.boom();
select private.run_client_activity_job();
select results_eq(
  $$ select last_count, last_failed, runs, last_run_at = now() from private.job_runs where job = 'refresh_client_activity' $$,
  $$ values (1, 1, 1::bigint, true) $$,
  'la primera pasada del job recalcula una fila, cuenta la que falla y deja su latido'
);
-- La segunda, ya arreglado el fallo y con la hora del latido en el pasado: recalcula la que faltaba y pone al día los tres campos
drop trigger boom on public.client_activity;
update private.job_runs set last_run_at = timestamptz '2026-01-01 00:00+00' where job = 'refresh_client_activity';
select private.run_client_activity_job();
select results_eq(
  $$ select last_count, last_failed, runs, last_run_at = now() from private.job_runs where job = 'refresh_client_activity' $$,
  $$ values (1, 0, 2::bigint, true) $$,
  'la segunda recalcula la que faltaba, sin fallos, y actualiza la hora, las cuentas y el número de pasadas'
);
select private.run_client_activity_job();
select results_eq(
  $$ select last_count, last_failed, runs from private.job_runs where job = 'refresh_client_activity' $$,
  $$ values (0, 0, 3::bigint) $$,
  'la tercera no encuentra nada y suma una pasada'
);

select * from finish();
rollback;

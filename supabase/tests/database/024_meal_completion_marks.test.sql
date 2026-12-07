-- T5.2: marcar y desmarcar una comida como hecha, con las MISMAS escrituras que hace la app (`mealCompletionsRepository`).
--
-- La 006/008 comprueban cada política y cada trigger de `meal_completions` por separado (081, matriz de RLS). Esta prueba comprueba
-- el uso que hace «Hoy» del cliente (ADR 0048): `markDone` es un upsert POR ID (`on conflict (id) do update set` con TODAS las
-- columnas, que es lo que genera PostgREST con `onConflict: 'id'`), `unmark` es un borrado por id, y marcar de nuevo tras desmarcar
-- usa un id nuevo. Y los rechazos que la pantalla traduce: otro dispositivo con otro id para la misma comida y día (clave natural,
-- 23505 → `conflict`), una comida que el profesional ya borró o que es de otro cliente (trigger, `meal not available`), un plan ya
-- archivado (RLS) y un día imposible.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo lo demás lo crea la
-- prueba y se deshace al final de la transacción.
begin;

\ir support/harness.psql

select plan(26);

select pg_temp.setup_actors();

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- El día UTC de hoy (la base rechaza un `local_date` más de un día por delante del día UTC) y los de ayer y pasado mañana.
create function pg_temp.day(p_offset int) returns date language sql stable as $f$ select (now() at time zone 'utc')::date + p_offset $f$;
grant execute on function pg_temp.day(int) to public;

-- Lo que hace `markDone`: un upsert por id con las siete columnas, igual que PostgREST (`on conflict (id) do update set` de todas).
-- Corre con los permisos de quien llama, así que se aplican la RLS y los triggers de verdad.
create function pg_temp.mark(p_id uuid, p_plan uuid, p_meal uuid, p_date date, p_status public.completion_status default 'done')
returns void
language sql
as $f$
  insert into public.meal_completions as mc (id, client_id, plan_id, meal_id, local_date, status, client_updated_at)
  values (p_id, (select auth.uid()), p_plan, p_meal, p_date, p_status, now())
  on conflict (id) do update set
    id = excluded.id,
    client_id = excluded.client_id,
    plan_id = excluded.plan_id,
    meal_id = excluded.meal_id,
    local_date = excluded.local_date,
    status = excluded.status,
    client_updated_at = excluded.client_updated_at
$f$;
grant execute on function pg_temp.mark(uuid, uuid, uuid, date, public.completion_status) to public;

-- 0. El profesional monta y publica una dieta de dos comidas para cli-a (y cli-b tiene un plan con una comida) ----------------
select pg_temp.act_as('pro_a');
insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g)
values ('11111111-1111-4111-8111-111111111111', 'Avena integral', 380, 13, 60, 7);
insert into public.plans (professional_id, client_id, kind, name)
values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta de cli-a');
insert into pg_temp.ids select 'plan', id from public.plans where name = 'Dieta de cli-a';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('plan'), 0, 'Lunes');
insert into pg_temp.ids select 'day', id from public.plan_days where plan_id = pg_temp.id_of('plan');
insert into public.diet_meals (plan_day_id, position, meal_type) values (pg_temp.id_of('day'), 0, 'breakfast');
insert into public.diet_meals (plan_day_id, position, meal_type) values (pg_temp.id_of('day'), 1, 'lunch');
insert into pg_temp.ids select 'meal1', id from public.diet_meals where plan_day_id = pg_temp.id_of('day') and position = 0;
insert into pg_temp.ids select 'meal2', id from public.diet_meals where plan_day_id = pg_temp.id_of('day') and position = 1;
insert into public.diet_meal_items (meal_id, position, food_id, quantity_g)
select m.id, 0, (select id from public.foods where name = 'Avena integral'), 50 from public.diet_meals m where m.plan_day_id = pg_temp.id_of('day');
select lives_ok($$ select public.publish_plan(pg_temp.id_of('plan')) $$, 'pro-a publica la dieta de cli-a');

select pg_temp.act_as('pro_b');
insert into public.plans (professional_id, client_id, kind, name)
values ('22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta de cli-b');
insert into pg_temp.ids select 'plan_b', id from public.plans where name = 'Dieta de cli-b';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('plan_b'), 0, 'Lunes');
insert into public.diet_meals (plan_day_id, position, meal_type)
select id, 0, 'breakfast' from public.plan_days where plan_id = pg_temp.id_of('plan_b');
insert into pg_temp.ids select 'meal_b', m.id from public.diet_meals m join public.plan_days d on d.id = m.plan_day_id where d.plan_id = pg_temp.id_of('plan_b');

-- 1. Marcar: el primer toque y el reintento --------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000001', pg_temp.id_of('plan'), pg_temp.id_of('meal1'), pg_temp.day(0)) $$,
  'cli-a marca el desayuno como hecho (upsert por id)'
);
select results_eq(
  $$ select id::text, status::text from public.meal_completions where meal_id = pg_temp.id_of('meal1') and local_date = pg_temp.day(0) $$,
  $$ values ('0193c3a4-0000-7000-8000-000000000001'::text, 'done'::text) $$,
  'queda UNA marca hecha con el id que generó el dispositivo'
);
select lives_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000001', pg_temp.id_of('plan'), pg_temp.id_of('meal1'), pg_temp.day(0)) $$,
  'repetir la misma escritura (un reintento tras perder la respuesta) no falla'
);
select results_eq(
  $$ select count(*)::int from public.meal_completions where meal_id = pg_temp.id_of('meal1') and local_date = pg_temp.day(0) $$,
  $$ values (1) $$,
  'y no duplica la marca'
);

-- 2. Otro dispositivo con otro id para la misma comida y día -------------------------------------------------------------
select throws_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-0000000000ff', pg_temp.id_of('plan'), pg_temp.id_of('meal1'), pg_temp.day(0)) $$,
  '23505',
  null,
  'otro id para la misma comida y día choca con la clave natural (la app lo traduce a «conflict»)'
);
select results_eq(
  $$ select id::text from public.meal_completions where meal_id = pg_temp.id_of('meal1') and local_date = pg_temp.day(0) $$,
  $$ values ('0193c3a4-0000-7000-8000-000000000001'::text) $$,
  'y la marca original sigue intacta'
);

-- 3. Desmarcar y volver a marcar --------------------------------------------------------------------------------------------
select lives_ok(
  $$ delete from public.meal_completions where id = '0193c3a4-0000-7000-8000-000000000001' $$,
  'desmarcar es borrar la fila por su id'
);
select results_eq(
  $$ select count(*)::int from public.meal_completions where meal_id = pg_temp.id_of('meal1') and local_date = pg_temp.day(0) $$,
  $$ values (0) $$,
  'la comida queda sin marca'
);
select lives_ok(
  $$ delete from public.meal_completions where id = '0193c3a4-0000-7000-8000-000000000001' $$,
  'desmarcar otra vez una marca que ya no está no es un error (borra cero filas)'
);
select lives_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000002', pg_temp.id_of('plan'), pg_temp.id_of('meal1'), pg_temp.day(0)) $$,
  'volver a marcar tras desmarcar, con un id NUEVO, funciona'
);
select results_eq(
  $$ select id::text, status::text from public.meal_completions where meal_id = pg_temp.id_of('meal1') and local_date = pg_temp.day(0) $$,
  $$ values ('0193c3a4-0000-7000-8000-000000000002'::text, 'done'::text) $$,
  'y la marca es la nueva'
);

-- 4. Una omitida pasa a hecha reutilizando su id ---------------------------------------------------------------------------
select lives_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000003', pg_temp.id_of('plan'), pg_temp.id_of('meal2'), pg_temp.day(0), 'skipped') $$,
  'cli-a deja la comida como omitida'
);
select lives_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000003', pg_temp.id_of('plan'), pg_temp.id_of('meal2'), pg_temp.day(0), 'done') $$,
  'y la pasa a hecha con el mismo id (actualiza la fila, no crea otra)'
);
select results_eq(
  $$ select id::text, status::text from public.meal_completions where meal_id = pg_temp.id_of('meal2') and local_date = pg_temp.day(0) $$,
  $$ values ('0193c3a4-0000-7000-8000-000000000003'::text, 'done'::text) $$,
  'la fila es la misma y ahora está hecha'
);

-- 5. Lo que no se puede marcar -----------------------------------------------------------------------------------------------
select throws_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000010', pg_temp.id_of('plan_b'), pg_temp.id_of('meal_b'), pg_temp.day(0)) $$,
  '42501',
  'meal not available',
  'una comida del plan de otro cliente no se puede marcar'
);
select throws_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000011', pg_temp.id_of('plan'), pg_temp.id_of('meal_b'), pg_temp.day(0)) $$,
  '42501',
  'meal not available',
  'ni una comida ajena con el id de MI plan'
);
select throws_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000012', pg_temp.id_of('plan'), pg_temp.id_of('meal1'), pg_temp.day(2)) $$,
  '23514',
  'log date is in the future',
  'un día más de uno por delante del día UTC se rechaza'
);

select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000013', pg_temp.id_of('plan'), pg_temp.id_of('meal1'), pg_temp.day(-1)) $$,
  '42501',
  'meal not available',
  'el profesional no marca comidas: el plan no es suyo como cliente (el trigger lo rechaza antes que la política)'
);

-- 6. El profesional cambia el plan vigente mientras el cliente mira la lista ---------------------------------------------
select lives_ok(
  $$ delete from public.diet_meals where id = pg_temp.id_of('meal2') $$,
  'pro-a borra la comida del almuerzo del plan vigente'
);
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000014', pg_temp.id_of('plan'), pg_temp.id_of('meal2'), pg_temp.day(-1)) $$,
  '42501',
  'meal not available',
  'cli-a, con la lista vieja, ya no puede marcar esa comida'
);
select results_eq(
  $$ select count(*)::int from public.meal_completions where meal_id = pg_temp.id_of('meal2') $$,
  $$ values (1) $$,
  'pero su historial de esa comida se conserva'
);

-- 7. El profesional archiva el plan -------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.archive_plan(pg_temp.id_of('plan')) $$, 'pro-a archiva la dieta');
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000015', pg_temp.id_of('plan'), pg_temp.id_of('meal1'), pg_temp.day(-1)) $$,
  '42501',
  'new row violates row-level security policy for table "meal_completions"',
  'con el plan archivado ya no se puede marcar una comida nueva (la app lo traduce a «forbidden»)'
);
select throws_ok(
  $$ select pg_temp.mark('0193c3a4-0000-7000-8000-000000000002', pg_temp.id_of('plan'), pg_temp.id_of('meal1'), pg_temp.day(0)) $$,
  '42501',
  'new row violates row-level security policy for table "meal_completions"',
  'ni repetir una marca que ya existía'
);
select lives_ok(
  $$ delete from public.meal_completions where id = '0193c3a4-0000-7000-8000-000000000002' $$,
  'pero sí puede desmarcar la suya: el borrado no depende del plan'
);

select * from finish();
rollback;

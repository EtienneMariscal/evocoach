-- Migración 019 (T4.14): `updated_at` de lo que se edita en un plan (plan_days, diet_meals, diet_meal_items, routine_exercises).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   alimento: f…01 global · ejercicio: e…01 global
--   planes:   1…01 dieta en borrador de cli-a · 1…03 rutina en borrador de cli-a · 1…04 dieta ARCHIVADA de cli-a · 1…10 dieta de cli-b
--   plan 1…01: días A (101, pos 0) y B (102, pos 1) · comidas m1 (301, pos 0, «Desayuno») y m2 (302, pos 1) en A · ítems i1 (pos 0,
--              100 g) e i2 (pos 1, 50 g) en m1 · plan 1…03: día r (301) con tres ejercicios x1, x2, x3 (pos 0, 1, 2)
--   plan 1…04: día, comida e ítem (para ver que un plan archivado no se edita aunque la marca sea la buena)
-- Lo que se prueba: la marca cambia al cambiar el contenido de la fila y NO al cambiar solo su posición ni con una escritura
-- idéntica; el cliente no puede escribirla; y la edición «condicionada» que hace la app (`where id = x and updated_at = <leída>`)
-- no toca nada con una marca que no es la actual, ni con la buena en un plan ajeno o archivado.
begin;

\ir support/harness.psql

select plan(53);

select pg_temp.setup_actors();

-- La marca de una fila, para compararla antes y después
create function pg_temp.ts(p_table text, p_id uuid) returns timestamptz
language plpgsql stable as $f$
declare v timestamptz;
begin
  execute format('select updated_at from public.%I where id = %L', p_table, p_id) into v;
  return v;
end;
$f$;

-- La edición que hace la app: cambia UNA columna de una fila solo si la marca sigue siendo la leída. Devuelve las filas tocadas.
-- Corre con el rol de quien llama (SECURITY INVOKER): la RLS y los GRANT de columna aplican.
create function pg_temp.edit(p_table text, p_column text, p_value text, p_id uuid, p_expected timestamptz) returns bigint
language plpgsql as $f$
declare n bigint;
begin
  execute format('update public.%I set %I = %L where id = %L and updated_at = %L', p_table, p_column, p_value, p_id, p_expected);
  get diagnostics n = row_count;
  return n;
end;
$f$;
grant execute on function pg_temp.ts(text, uuid) to public;
grant execute on function pg_temp.edit(text, text, text, uuid, timestamptz) to public;

insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source, source_ref)
values ('f0000000-0000-4000-8000-000000000001', null, 'Pechuga de pollo', 110, 23, 0, 1.5, null, 'bedca', 'B001');
insert into public.exercises (id, owner_id, name, source, source_ref)
values ('e0000000-0000-4000-8000-000000000001', null, 'Sentadilla', 'seed', 'S001');

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at, starts_on)
values
  ('10000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta en borrador', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina en borrador', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta archivada', 'archived', now() - interval '60 days', null),
  ('10000000-0000-4000-8000-000000000010', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta de cli-b', 'draft', null, null);

insert into public.plan_days (id, plan_id, position, name)
values
  ('20000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000001', 0, 'A'),
  ('20000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000001', 1, 'B'),
  ('20000000-0000-4000-8000-000000000301', '10000000-0000-4000-8000-000000000003', 0, 'Pierna'),
  ('20000000-0000-4000-8000-000000000401', '10000000-0000-4000-8000-000000000004', 0, 'Día'),
  ('20000000-0000-4000-8000-000000001001', '10000000-0000-4000-8000-000000000010', 0, 'Día');

insert into public.diet_meals (id, plan_day_id, position, meal_type, label)
values
  ('30000000-0000-4000-8000-000000000301', '20000000-0000-4000-8000-000000000101', 0, 'breakfast', 'Desayuno'),
  ('30000000-0000-4000-8000-000000000302', '20000000-0000-4000-8000-000000000101', 1, 'lunch', null),
  ('30000000-0000-4000-8000-000000000401', '20000000-0000-4000-8000-000000000401', 0, 'lunch', null);

insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g)
values
  ('40000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000301', 0, 'f0000000-0000-4000-8000-000000000001', 100),
  ('40000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000301', 1, 'f0000000-0000-4000-8000-000000000001', 50),
  ('40000000-0000-4000-8000-000000000401', '30000000-0000-4000-8000-000000000401', 0, 'f0000000-0000-4000-8000-000000000001', 100);

insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max)
values
  ('50000000-0000-4000-8000-000000000301', '20000000-0000-4000-8000-000000000301', 0, 'e0000000-0000-4000-8000-000000000001', 4, 8, 10),
  ('50000000-0000-4000-8000-000000000302', '20000000-0000-4000-8000-000000000301', 1, 'e0000000-0000-4000-8000-000000000001', 3, 10, 12),
  ('50000000-0000-4000-8000-000000000303', '20000000-0000-4000-8000-000000000301', 2, 'e0000000-0000-4000-8000-000000000001', 2, 15, 15);

-- Estructura -------------------------------------------------------------------------------------------------------
select has_column('public', 'plan_days', 'updated_at', 'plan_days tiene updated_at');
select has_column('public', 'diet_meals', 'updated_at', 'diet_meals tiene updated_at');
select has_column('public', 'diet_meal_items', 'updated_at', 'diet_meal_items tiene updated_at');
select has_column('public', 'routine_exercises', 'updated_at', 'routine_exercises tiene updated_at');
select col_not_null('public', 'plan_days', 'updated_at', 'plan_days.updated_at no admite nulos');
select col_not_null('public', 'diet_meals', 'updated_at', 'diet_meals.updated_at no admite nulos');
select col_not_null('public', 'diet_meal_items', 'updated_at', 'diet_meal_items.updated_at no admite nulos');
select col_not_null('public', 'routine_exercises', 'updated_at', 'routine_exercises.updated_at no admite nulos');
select has_trigger('public', 'plan_days', 'plan_days_set_updated_at', 'plan_days mueve su marca con un trigger');
select has_trigger('public', 'diet_meals', 'diet_meals_set_updated_at', 'diet_meals mueve su marca con un trigger');
select has_trigger('public', 'diet_meal_items', 'diet_meal_items_3_set_updated_at', 'diet_meal_items mueve su marca con un trigger');
select has_trigger('public', 'routine_exercises', 'routine_exercises_3_set_updated_at', 'routine_exercises mueve su marca con un trigger');
select is(
  (select has_function_privilege('authenticated', 'private.set_content_updated_at()', 'execute')
      or has_function_privilege('anon', 'private.set_content_updated_at()', 'execute')),
  false,
  'la función del trigger no la ejecuta nadie de la API'
);

-- La marca cambia con el contenido -------------------------------------------------------------------------------------
create temp table stamps (k text primary key, ts timestamptz);
insert into stamps
select 'day', pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000101')
union all select 'meal', pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000301')
union all select 'item', pg_temp.ts('diet_meal_items', '40000000-0000-4000-8000-000000000101')
union all select 'ex', pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000301');

update public.plan_days set name = 'A renombrado' where id = '20000000-0000-4000-8000-000000000101';
update public.diet_meals set label = 'Desayuno 2' where id = '30000000-0000-4000-8000-000000000301';
update public.diet_meal_items set quantity_g = 120 where id = '40000000-0000-4000-8000-000000000101';
update public.routine_exercises set sets = 5 where id = '50000000-0000-4000-8000-000000000301';
select cmp_ok(pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000101'), '>', (select ts from stamps where k = 'day'), 'renombrar un día mueve su marca');
select cmp_ok(pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000301'), '>', (select ts from stamps where k = 'meal'), 'cambiar la etiqueta de una comida mueve su marca');
select cmp_ok(pg_temp.ts('diet_meal_items', '40000000-0000-4000-8000-000000000101'), '>', (select ts from stamps where k = 'item'), 'cambiar la cantidad de un alimento mueve su marca');
select cmp_ok(pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000301'), '>', (select ts from stamps where k = 'ex'), 'cambiar las series de un ejercicio mueve su marca');

-- ... y no con una escritura idéntica
update stamps set ts = pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000101') where k = 'day';
update stamps set ts = pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000301') where k = 'meal';
update stamps set ts = pg_temp.ts('diet_meal_items', '40000000-0000-4000-8000-000000000101') where k = 'item';
update stamps set ts = pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000301') where k = 'ex';
update public.plan_days set name = 'A renombrado' where id = '20000000-0000-4000-8000-000000000101';
update public.diet_meals set label = 'Desayuno 2' where id = '30000000-0000-4000-8000-000000000301';
update public.diet_meal_items set quantity_g = 120 where id = '40000000-0000-4000-8000-000000000101';
update public.routine_exercises set sets = 5 where id = '50000000-0000-4000-8000-000000000301';
select is(pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000101'), (select ts from stamps where k = 'day'), 'guardar lo mismo no mueve la marca de un día');
select is(pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000301'), (select ts from stamps where k = 'meal'), 'ni la de una comida');
select is(pg_temp.ts('diet_meal_items', '40000000-0000-4000-8000-000000000101'), (select ts from stamps where k = 'item'), 'ni la de un alimento');
select is(pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000301'), (select ts from stamps where k = 'ex'), 'ni la de un ejercicio');

-- ... ni con un cambio solo de posición (reordenar no invalida la edición de otro)
update public.plan_days set position = 9 where id = '20000000-0000-4000-8000-000000000101';
update public.diet_meals set position = 9 where id = '30000000-0000-4000-8000-000000000301';
update public.diet_meal_items set position = 9 where id = '40000000-0000-4000-8000-000000000101';
update public.routine_exercises set position = 9 where id = '50000000-0000-4000-8000-000000000301';
select is(pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000101'), (select ts from stamps where k = 'day'), 'cambiar solo la posición de un día no mueve su marca');
select is(pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000301'), (select ts from stamps where k = 'meal'), 'ni la de una comida');
select is(pg_temp.ts('diet_meal_items', '40000000-0000-4000-8000-000000000101'), (select ts from stamps where k = 'item'), 'ni la de un alimento');
select is(pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000301'), (select ts from stamps where k = 'ex'), 'ni la de un ejercicio');

-- Posición Y contenido a la vez: sí cambia
update public.routine_exercises set position = 0, sets = 6 where id = '50000000-0000-4000-8000-000000000301';
select cmp_ok(pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000301'), '>', (select ts from stamps where k = 'ex'), 'cambiar posición y series a la vez sí mueve la marca');

-- El cliente no escribe la marca ------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ update public.plan_days set updated_at = now() - interval '1 day' where id = '20000000-0000-4000-8000-000000000101' $$, '42501', null, 'un profesional no escribe updated_at de un día');
select throws_ok($$ update public.diet_meals set updated_at = now() - interval '1 day' where id = '30000000-0000-4000-8000-000000000301' $$, '42501', null, 'ni el de una comida');
select throws_ok($$ update public.diet_meal_items set updated_at = now() - interval '1 day' where id = '40000000-0000-4000-8000-000000000101' $$, '42501', null, 'ni el de un alimento');
select throws_ok($$ update public.routine_exercises set updated_at = now() - interval '1 day' where id = '50000000-0000-4000-8000-000000000301' $$, '42501', null, 'ni el de un ejercicio');
select pg_temp.act_reset();

-- La edición condicionada de la app --------------------------------------------------------------------------------------
-- Con la marca actual toca la fila; con otra, ninguna (y el valor no cambia)
select pg_temp.act_as('pro_a');
select is(pg_temp.edit('plan_days', 'name', 'A v2', '20000000-0000-4000-8000-000000000101', pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000101')), 1::bigint, 'con la marca actual se edita el día');
select is(pg_temp.edit('diet_meals', 'label', 'Desayuno v2', '30000000-0000-4000-8000-000000000301', pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000301')), 1::bigint, 'con la marca actual se edita la comida');
select is(pg_temp.edit('diet_meal_items', 'quantity_g', '130', '40000000-0000-4000-8000-000000000101', pg_temp.ts('diet_meal_items', '40000000-0000-4000-8000-000000000101')), 1::bigint, 'con la marca actual se edita el alimento');
select is(pg_temp.edit('routine_exercises', 'sets', '7', '50000000-0000-4000-8000-000000000301', pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000301')), 1::bigint, 'con la marca actual se edita el ejercicio');
select is(pg_temp.edit('plans', 'kcal_target', '2000', '10000000-0000-4000-8000-000000000001', pg_temp.ts('plans', '10000000-0000-4000-8000-000000000001')), 1::bigint, 'con la marca actual se editan los objetivos del plan');

select is(pg_temp.edit('plan_days', 'name', 'A v3', '20000000-0000-4000-8000-000000000101', pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000101') - interval '1 microsecond'), 0::bigint, 'con una marca vieja no se edita el día');
select is(pg_temp.edit('diet_meals', 'label', 'Desayuno v3', '30000000-0000-4000-8000-000000000301', pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000301') - interval '1 microsecond'), 0::bigint, 'ni la comida');
select is(pg_temp.edit('diet_meal_items', 'quantity_g', '140', '40000000-0000-4000-8000-000000000101', pg_temp.ts('diet_meal_items', '40000000-0000-4000-8000-000000000101') - interval '1 microsecond'), 0::bigint, 'ni el alimento');
select is(pg_temp.edit('routine_exercises', 'sets', '8', '50000000-0000-4000-8000-000000000301', pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000301') - interval '1 microsecond'), 0::bigint, 'ni el ejercicio');
select is(pg_temp.edit('plans', 'kcal_target', '2500', '10000000-0000-4000-8000-000000000001', pg_temp.ts('plans', '10000000-0000-4000-8000-000000000001') - interval '1 microsecond'), 0::bigint, 'ni los objetivos del plan');
select pg_temp.act_reset();
select is((select sets from public.routine_exercises where id = '50000000-0000-4000-8000-000000000301'), 7, 'el valor del ejercicio es el de la edición buena, no el de la rechazada');
select is((select quantity_g from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000101'), 130::numeric, 'y el del alimento');

-- Con la marca buena, un plan ajeno o archivado tampoco se toca (la RLS manda)
select pg_temp.act_as('pro_b');
select is(pg_temp.edit('diet_meal_items', 'quantity_g', '999', '40000000-0000-4000-8000-000000000101', pg_temp.ts('diet_meal_items', '40000000-0000-4000-8000-000000000101')), 0::bigint, 'pro-b no edita el alimento de un plan de pro-a, ni con su marca actual');
select pg_temp.act_reset();
select is((select quantity_g from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000101'), 130::numeric, 'y la cantidad sigue como estaba');
select pg_temp.act_as('pro_a');
select is(pg_temp.edit('diet_meal_items', 'quantity_g', '999', '40000000-0000-4000-8000-000000000401', pg_temp.ts('diet_meal_items', '40000000-0000-4000-8000-000000000401')), 0::bigint, 'pro-a no edita un alimento de un plan archivado, ni con su marca actual');
select pg_temp.act_reset();

-- Reordenar y duplicar no mueven la marca de lo que solo cambia de sitio --------------------------------------------------
create temp table stamps2 (k text primary key, ts timestamptz);
insert into stamps2
select 'x2', pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000302')
union all select 'x3', pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000303')
union all select 'm1', pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000301')
union all select 'm2', pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000302')
union all select 'dA', pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000101')
union all select 'dB', pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000102');

select pg_temp.act_as('pro_a');
select lives_ok($$ select public.reorder_routine_exercises('20000000-0000-4000-8000-000000000301', array['50000000-0000-4000-8000-000000000303', '50000000-0000-4000-8000-000000000302', '50000000-0000-4000-8000-000000000301']::uuid[]) $$, 'pro-a reordena los ejercicios');
select lives_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', array['30000000-0000-4000-8000-000000000302', '30000000-0000-4000-8000-000000000301']::uuid[]) $$, 'pro-a reordena las comidas');
select lives_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000101']::uuid[]) $$, 'pro-a reordena los días');
select pg_temp.act_reset();
select is(
  array[pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000302'), pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000303')],
  array[(select ts from stamps2 where k = 'x2'), (select ts from stamps2 where k = 'x3')],
  'reordenar ejercicios no mueve su marca'
);
select is(
  array[pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000301'), pg_temp.ts('diet_meals', '30000000-0000-4000-8000-000000000302')],
  array[(select ts from stamps2 where k = 'm1'), (select ts from stamps2 where k = 'm2')],
  'ni reordenar comidas'
);
select is(
  array[pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000101'), pg_temp.ts('plan_days', '20000000-0000-4000-8000-000000000102')],
  array[(select ts from stamps2 where k = 'dA'), (select ts from stamps2 where k = 'dB')],
  'ni reordenar días'
);

select pg_temp.act_as('pro_a');
select lives_ok($$ select public.duplicate_routine_exercise('50000000-0000-4000-8000-000000000303') $$, 'pro-a duplica el primero de la fila reordenada (desplaza a los otros dos)');
select pg_temp.act_reset();
select is(
  array[pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000302'), pg_temp.ts('routine_exercises', '50000000-0000-4000-8000-000000000303')],
  array[(select ts from stamps2 where k = 'x2'), (select ts from stamps2 where k = 'x3')],
  'duplicar, que desplaza posiciones, tampoco mueve la marca de lo desplazado'
);

select * from finish();
rollback;

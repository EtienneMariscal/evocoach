-- Migración 017 (T4.11): RPC de la estructura de un plan (reorder_plan_days, reorder_diet_meals, duplicate_plan_day,
-- duplicate_diet_meal).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   alimentos:  f…01 global · f…11 de pro-a        ración: 9…01 de f…11        ejercicio: e…01 global
--   planes:     1…01 dieta en borrador de cli-a · 1…02 plantilla de dieta de pro-a · 1…03 rutina en borrador de cli-a ·
--               1…04 dieta archivada de cli-a · 1…05 dieta de un cliente con vínculo solo pendiente · 1…06 dieta ACTIVA de cli-a ·
--               1…07 dieta en borrador sin días · 1…10 dieta de cli-b (de pro-b)
--   plan 1…01:  días A (pos 0, «Lunes», lunes), B (pos 1, «Martes») y C (pos 5, sin nombre: el hueco se compacta al reordenar)
--               comidas de A: m1 (pos 0, con etiqueta, hora y notas; 2 ítems con ración, nota y macros), m2 (pos 1; 1 ítem), m3
--               (pos 2); comida m4 en B
--   plan 1…03:  días r1 (pos 0, «Pierna», lunes y miércoles; 2 ejercicios) y r2 (pos 1)
begin;

\ir support/harness.psql

select plan(107);

select pg_temp.setup_actors();

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Lo que se prueba al reordenar es el orden: los ids de los días de un plan, y de las comidas de un día, por posición
create function pg_temp.day_order(p_plan uuid) returns uuid[]
language sql stable as $f$ select array_agg(id order by position) from public.plan_days where plan_id = p_plan $f$;
create function pg_temp.day_positions(p_plan uuid) returns integer[]
language sql stable as $f$ select array_agg(position order by position) from public.plan_days where plan_id = p_plan $f$;
create function pg_temp.meal_order(p_day uuid) returns uuid[]
language sql stable as $f$ select array_agg(id order by position) from public.diet_meals where plan_day_id = p_day $f$;
create function pg_temp.meal_positions(p_day uuid) returns integer[]
language sql stable as $f$ select array_agg(position order by position) from public.diet_meals where plan_day_id = p_day $f$;

-- Los ítems de una comida sin ids, para comparar un original con su copia
create function pg_temp.meal_items(p_meal uuid)
returns table (pos integer, food_id uuid, quantity_g numeric, portion_id uuid, notes text, food_name text,
               kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric)
language sql stable as $f$
  select i.position, i.food_id, i.quantity_g, i.portion_id, i.notes, i.food_name, i.kcal, i.protein_g, i.carbs_g, i.fat_g, i.fiber_g
  from public.diet_meal_items i where i.meal_id = p_meal
$f$;
-- Las comidas de un día con sus ítems, sin ids
create function pg_temp.day_tree(p_day uuid)
returns table (mpos integer, meal_type text, label text, time_hint text, notes text, ipos integer, food_id uuid, quantity_g numeric,
               portion_id uuid, inotes text, food_name text, kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric)
language sql stable as $f$
  select m.position, m.meal_type::text, m.label, m.time_hint, m.notes, i.position, i.food_id, i.quantity_g, i.portion_id, i.notes,
         i.food_name, i.kcal, i.protein_g, i.carbs_g, i.fat_g, i.fiber_g
  from public.diet_meals m left join public.diet_meal_items i on i.meal_id = m.id
  where m.plan_day_id = p_day
$f$;
create function pg_temp.day_exercises(p_day uuid)
returns table (pos integer, exercise_id uuid, exercise_name text, sets integer, reps_min integer, reps_max integer,
               rest_seconds integer, target_rpe numeric, notes text)
language sql stable as $f$
  select r.position, r.exercise_id, r.exercise_name, r.sets, r.reps_min, r.reps_max, r.rest_seconds, r.target_rpe, r.notes
  from public.routine_exercises r where r.plan_day_id = p_day
$f$;

insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source, source_ref)
values
  ('f0000000-0000-4000-8000-000000000001', null, 'Pechuga de pollo', 110, 23, 0, 1.5, null, 'bedca', 'B001'),
  ('f0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Arroz de pro-a', 130, 2.7, 28, 0.3, 0.4, 'custom', null);
insert into public.food_portions (id, food_id, label, grams)
values ('90000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000011', '1 cucharada', 15);
insert into public.exercises (id, owner_id, name, source, source_ref)
values ('e0000000-0000-4000-8000-000000000001', null, 'Sentadilla', 'seed', 'S001');

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at, starts_on)
values
  ('10000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta en borrador', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', null, 'diet', 'Plantilla de dieta', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina en borrador', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta archivada', 'archived', now() - interval '60 days', null),
  ('10000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta activa', 'active', now() - interval '10 days', current_date - 10),
  ('10000000-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta sin días', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000010', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta de cli-b', 'draft', null, null);

-- Un cliente con un vínculo solo pendiente con pro-a (9999…) y una dieta suya
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
values (
  '00000000-0000-0000-0000-000000000000', '99999999-9999-4999-8999-999999999999', 'authenticated', 'authenticated',
  'pendiente@evocoach.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
);
update public.profiles set role = 'client', full_name = 'Cli pendiente' where id = '99999999-9999-4999-8999-999999999999';
select pg_temp.give_health_consent('99999999-9999-4999-8999-999999999999');
insert into public.client_links (professional_id, client_id, status) values ('11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999', 'pending');
insert into public.plans (id, professional_id, client_id, kind, name, status)
values ('10000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999', 'diet', 'Dieta de un vínculo pendiente', 'draft');

insert into public.plan_days (id, plan_id, position, name, weekdays)
values
  ('20000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000001', 0, 'Lunes', array[1]::smallint[]),
  ('20000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000001', 1, 'Martes', null),
  ('20000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000001', 5, null, null),
  ('20000000-0000-4000-8000-000000000201', '10000000-0000-4000-8000-000000000002', 0, 'Base', null),
  ('20000000-0000-4000-8000-000000000202', '10000000-0000-4000-8000-000000000002', 1, 'Variante', null),
  ('20000000-0000-4000-8000-000000000301', '10000000-0000-4000-8000-000000000003', 0, 'Pierna', array[1, 3]::smallint[]),
  ('20000000-0000-4000-8000-000000000302', '10000000-0000-4000-8000-000000000003', 1, 'Torso', null),
  ('20000000-0000-4000-8000-000000000401', '10000000-0000-4000-8000-000000000004', 0, 'Día', null),
  ('20000000-0000-4000-8000-000000000501', '10000000-0000-4000-8000-000000000005', 0, 'Día', null),
  ('20000000-0000-4000-8000-000000000601', '10000000-0000-4000-8000-000000000006', 0, 'Uno', null),
  ('20000000-0000-4000-8000-000000000602', '10000000-0000-4000-8000-000000000006', 1, 'Dos', null),
  ('20000000-0000-4000-8000-000000001001', '10000000-0000-4000-8000-000000000010', 0, 'Día', null);

insert into public.diet_meals (id, plan_day_id, position, meal_type, label, time_hint, notes)
values
  ('30000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000101', 0, 'breakfast', 'Desayuno', '08:00', 'Con prisa'),
  ('30000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000101', 1, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101', 2, 'dinner', null, null, null),
  ('30000000-0000-4000-8000-000000000104', '20000000-0000-4000-8000-000000000102', 0, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000401', '20000000-0000-4000-8000-000000000401', 0, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000501', '20000000-0000-4000-8000-000000000501', 0, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000601', '20000000-0000-4000-8000-000000000601', 0, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000001001', '20000000-0000-4000-8000-000000001001', 0, 'lunch', null, null, null);

insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g, portion_id, notes)
values
  ('40000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000101', 0, 'f0000000-0000-4000-8000-000000000011', 150, '90000000-0000-4000-8000-000000000001', 'sin sal'),
  ('40000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000101', 1, 'f0000000-0000-4000-8000-000000000001', 200, null, null),
  ('40000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000102', 0, 'f0000000-0000-4000-8000-000000000011', 100, null, null);

insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max, rest_seconds, target_rpe, notes)
values
  ('50000000-0000-4000-8000-000000000301', '20000000-0000-4000-8000-000000000301', 0, 'e0000000-0000-4000-8000-000000000001', 4, 8, 10, 90, 8.5, 'Profundidad'),
  ('50000000-0000-4000-8000-000000000302', '20000000-0000-4000-8000-000000000301', 1, 'e0000000-0000-4000-8000-000000000001', 3, 10, 12, null, null, null);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'reorder_plan_days', array['uuid', 'uuid[]'], 'existe public.reorder_plan_days');
select has_function('public', 'reorder_diet_meals', array['uuid', 'uuid[]'], 'existe public.reorder_diet_meals');
select has_function('public', 'duplicate_plan_day', array['uuid'], 'existe public.duplicate_plan_day');
select has_function('public', 'duplicate_diet_meal', array['uuid'], 'existe public.duplicate_diet_meal');
select has_function('private', 'lock_editable_plan', array['uuid'], 'existe private.lock_editable_plan');
select has_function('private', 'copy_diet_meal', array['uuid', 'uuid', 'integer'], 'existe private.copy_diet_meal');

-- EXECUTE: las RPC públicas y su lógica, solo para authenticated; las dos auxiliares, para nadie
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('reorder_plan_days', 'reorder_diet_meals', 'duplicate_plan_day', 'duplicate_diet_meal', 'lock_editable_plan', 'copy_diet_meal')
      and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'copy_diet_meal', false, false, false),
      ('private', 'duplicate_diet_meal', false, true, false),
      ('private', 'duplicate_plan_day', false, true, false),
      ('private', 'lock_editable_plan', false, false, false),
      ('private', 'reorder_diet_meals', false, true, false),
      ('private', 'reorder_plan_days', false, true, false),
      ('public', 'duplicate_diet_meal', false, true, false),
      ('public', 'duplicate_plan_day', false, true, false),
      ('public', 'reorder_diet_meals', false, true, false),
      ('public', 'reorder_plan_days', false, true, false)
  $$,
  'EXECUTE de las RPC de la estructura'
);
-- La capa pública no eleva privilegios; la lógica de bloqueo y permiso, sí, con search_path vacío; la copia corre con los permisos de quien la llama
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default", p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('reorder_plan_days', 'reorder_diet_meals', 'duplicate_plan_day', 'duplicate_diet_meal', 'lock_editable_plan', 'copy_diet_meal')
      and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'copy_diet_meal', false, 'search_path=""'),
      ('private', 'duplicate_diet_meal', true, 'search_path=""'),
      ('private', 'duplicate_plan_day', true, 'search_path=""'),
      ('private', 'lock_editable_plan', true, 'search_path=""'),
      ('private', 'reorder_diet_meals', true, 'search_path=""'),
      ('private', 'reorder_plan_days', true, 'search_path=""'),
      ('public', 'duplicate_diet_meal', false, 'search_path=""'),
      ('public', 'duplicate_plan_day', false, 'search_path=""'),
      ('public', 'reorder_diet_meals', false, 'search_path=""'),
      ('public', 'reorder_plan_days', false, 'search_path=""')
  $$,
  'las funciones públicas son SECURITY INVOKER y la lógica de permiso, SECURITY DEFINER; todas con search_path vacío'
);

-- anon no ejecuta ninguna -------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000101']::uuid[]) $$, '42501', 'permission denied for function reorder_plan_days', 'anon no reordena días');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', array['30000000-0000-4000-8000-000000000101']::uuid[]) $$, '42501', 'permission denied for function reorder_diet_meals', 'anon no reordena comidas');
select throws_ok($$ select public.duplicate_plan_day('20000000-0000-4000-8000-000000000101') $$, '42501', 'permission denied for function duplicate_plan_day', 'anon no duplica días');
select throws_ok($$ select public.duplicate_diet_meal('30000000-0000-4000-8000-000000000101') $$, '42501', 'permission denied for function duplicate_diet_meal', 'anon no duplica comidas');
select pg_temp.act_reset();

-- Quien no es profesional no puede -------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000101']::uuid[]) $$, '42501', 'forbidden', 'un cliente no reordena los días ni de su propio plan');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', array['30000000-0000-4000-8000-000000000101']::uuid[]) $$, '42501', 'forbidden', 'un cliente no reordena comidas');
select throws_ok($$ select public.duplicate_plan_day('20000000-0000-4000-8000-000000000601') $$, '42501', 'forbidden', 'un cliente no duplica días');
select throws_ok($$ select public.duplicate_diet_meal('30000000-0000-4000-8000-000000000601') $$, '42501', 'forbidden', 'un cliente no duplica comidas');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select public.duplicate_plan_day('20000000-0000-4000-8000-000000000101') $$, '42501', 'forbidden', 'quien no ha completado el alta no duplica días');
select pg_temp.act_reset();
-- Una sesión sin usuario en el JWT tampoco puede
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000101']::uuid[]) $$, '42501', 'forbidden', 'sin usuario en el JWT no se reordenan días');
select throws_ok($$ select public.duplicate_diet_meal('30000000-0000-4000-8000-000000000101') $$, '42501', 'forbidden', 'ni se duplican comidas');
reset role;

-- Lo ajeno o inexistente da el mismo error ------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000101']::uuid[]) $$, '42501', 'forbidden', 'pro-b no reordena los días del plan de pro-a');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', array['30000000-0000-4000-8000-000000000101']::uuid[]) $$, '42501', 'forbidden', 'ni las comidas');
select throws_ok($$ select public.duplicate_plan_day('20000000-0000-4000-8000-000000000101') $$, '42501', 'forbidden', 'ni duplica sus días');
select throws_ok($$ select public.duplicate_diet_meal('30000000-0000-4000-8000-000000000101') $$, '42501', 'forbidden', 'ni sus comidas');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-0000000000ff', '{}'::uuid[]) $$, '42501', 'forbidden', 'un plan que no existe da lo mismo que uno ajeno');
select throws_ok($$ select public.duplicate_plan_day('20000000-0000-4000-8000-0000000000ff') $$, '42501', 'forbidden', 'un día que no existe, también');
select throws_ok($$ select public.duplicate_diet_meal('30000000-0000-4000-8000-0000000000ff') $$, '42501', 'forbidden', 'una comida que no existe, también');
-- Con su propio plan no se cuelan días de otro: la lista no es la de su plan
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000010', array['20000000-0000-4000-8000-000000000101']::uuid[]) $$, 'P0001', 'conflict', 'con su plan y un día ajeno, conflicto');
select pg_temp.act_reset();
select is(pg_temp.day_order('10000000-0000-4000-8000-000000000001'), array['20000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000103']::uuid[], 'nada de eso movió los días de pro-a');

-- reorder_plan_days ------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000102']::uuid[]) $$,
  'pro-a reordena los días de su dieta en borrador (C, A, B)'
);
select pg_temp.act_reset();
select is(pg_temp.day_order('10000000-0000-4000-8000-000000000001'), array['20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000102']::uuid[], 'los días quedan en el orden pedido');
select is(pg_temp.day_positions('10000000-0000-4000-8000-000000000001'), array[0, 1, 2], 'las posiciones quedan en 0…n-1: el hueco (5) se compacta');
select is(pg_temp.meal_order('20000000-0000-4000-8000-000000000101'), array['30000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000103']::uuid[], 'las comidas de los días siguen donde estaban');

-- La lista tiene que ser exactamente la de los días del plan: si no, no se mueve nada
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101']::uuid[]) $$, 'P0001', 'conflict', 'una lista a la que le falta un día es un conflicto');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000601']::uuid[]) $$, 'P0001', 'conflict', 'una lista con un día de más (de otro plan) es un conflicto');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000601']::uuid[]) $$, 'P0001', 'conflict', 'una lista con el mismo número de días pero uno de otro plan es un conflicto');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101']::uuid[]) $$, 'P0001', 'conflict', 'una lista con un día repetido es un conflicto');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', '{}'::uuid[]) $$, 'P0001', 'conflict', 'una lista vacía en un plan con días es un conflicto');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', null) $$, 'P0001', 'conflict', 'una lista nula es un conflicto');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000001', array['20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101', null]::uuid[]) $$, 'P0001', 'conflict', 'una lista con un elemento nulo es un conflicto');
select pg_temp.act_reset();
select is(pg_temp.day_order('10000000-0000-4000-8000-000000000001'), array['20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000102']::uuid[], 'ningún conflicto cambió el orden');

-- Un plan sin días admite la lista vacía; una plantilla, una dieta activa y una rutina también se reordenan
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000007', '{}'::uuid[]) $$, 'un plan sin días admite la lista vacía');
select lives_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000002', array['20000000-0000-4000-8000-000000000202', '20000000-0000-4000-8000-000000000201']::uuid[]) $$, 'pro-a reordena los días de una plantilla');
select lives_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000006', array['20000000-0000-4000-8000-000000000602', '20000000-0000-4000-8000-000000000601']::uuid[]) $$, 'y los de una dieta activa (la RLS la deja editar)');
select lives_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000003', array['20000000-0000-4000-8000-000000000302', '20000000-0000-4000-8000-000000000301']::uuid[]) $$, 'y los de una rutina (los días son de los dos tipos de plan)');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000004', array['20000000-0000-4000-8000-000000000401']::uuid[]) $$, 'P0001', 'plan_archived', 'un plan archivado no se reordena');
select throws_ok($$ select public.reorder_plan_days('10000000-0000-4000-8000-000000000005', array['20000000-0000-4000-8000-000000000501']::uuid[]) $$, '42501', 'not_linked', 'el plan de un cliente sin vínculo activo no se reordena');
select pg_temp.act_reset();
select is(pg_temp.day_order('10000000-0000-4000-8000-000000000002'), array['20000000-0000-4000-8000-000000000202', '20000000-0000-4000-8000-000000000201']::uuid[], 'la plantilla quedó en el orden pedido');
select is(pg_temp.day_order('10000000-0000-4000-8000-000000000006'), array['20000000-0000-4000-8000-000000000602', '20000000-0000-4000-8000-000000000601']::uuid[], 'la dieta activa también');
select is(pg_temp.day_order('10000000-0000-4000-8000-000000000003'), array['20000000-0000-4000-8000-000000000302', '20000000-0000-4000-8000-000000000301']::uuid[], 'y la rutina');

-- reorder_diet_meals ---------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', array['30000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000102']::uuid[]) $$,
  'pro-a reordena las comidas de un día (m3, m1, m2)'
);
select pg_temp.act_reset();
select is(pg_temp.meal_order('20000000-0000-4000-8000-000000000101'), array['30000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000102']::uuid[], 'las comidas quedan en el orden pedido');
select is(pg_temp.meal_positions('20000000-0000-4000-8000-000000000101'), array[0, 1, 2], 'con posiciones 0…n-1');
select is((select count(*) from public.diet_meal_items where meal_id = '30000000-0000-4000-8000-000000000101'), 2::bigint, 'los alimentos siguen en su comida');

select pg_temp.act_as('pro_a');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', array['30000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000101']::uuid[]) $$, 'P0001', 'conflict', 'a la lista le falta una comida: conflicto');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', array['30000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000104']::uuid[]) $$, 'P0001', 'conflict', 'una comida de otro día no se cuela en la lista');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', array['30000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000101']::uuid[]) $$, 'P0001', 'conflict', 'una comida repetida es un conflicto');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', '{}'::uuid[]) $$, 'P0001', 'conflict', 'una lista vacía en un día con comidas es un conflicto');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000101', null) $$, 'P0001', 'conflict', 'una lista nula es un conflicto');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000401', array['30000000-0000-4000-8000-000000000401']::uuid[]) $$, 'P0001', 'plan_archived', 'las comidas de un plan archivado no se reordenan');
select throws_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000501', array['30000000-0000-4000-8000-000000000501']::uuid[]) $$, '42501', 'not_linked', 'ni las de un cliente sin vínculo activo');
select lives_ok($$ select public.reorder_diet_meals('20000000-0000-4000-8000-000000000102', array['30000000-0000-4000-8000-000000000104']::uuid[]) $$, 'un día con una sola comida admite su lista');
select pg_temp.act_reset();
select is(pg_temp.meal_order('20000000-0000-4000-8000-000000000101'), array['30000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000102']::uuid[], 'ningún conflicto cambió el orden de las comidas');

-- duplicate_diet_meal -----------------------------------------------------------------------------------------------------
-- El catálogo cambia después de guardar el plan: la copia conserva los macros del original (no los recalcula)
update public.foods set kcal_100g = 999 where id = 'f0000000-0000-4000-8000-000000000011';
-- Un ítem cuyo alimento se borra del catálogo conserva su copia (food_id nulo)
insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('f0000000-0000-4000-8000-0000000000a1', '11111111-1111-4111-8111-111111111111', 'Temporal', 200, 10, 20, 5);
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g) values ('40000000-0000-4000-8000-0000000000a1', '30000000-0000-4000-8000-000000000101', 2, 'f0000000-0000-4000-8000-0000000000a1', 50);
delete from public.foods where id = 'f0000000-0000-4000-8000-0000000000a1';

select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'meal_copy', public.duplicate_diet_meal('30000000-0000-4000-8000-000000000101') $$, 'pro-a duplica la comida m1 (con etiqueta, hora, notas y tres alimentos)');
select pg_temp.act_reset();
select is(
  pg_temp.meal_order('20000000-0000-4000-8000-000000000101'),
  array['30000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000101', pg_temp.id_of('meal_copy'), '30000000-0000-4000-8000-000000000102']::uuid[],
  'la copia queda justo después del original y lo que venía detrás se desplaza'
);
select is(pg_temp.meal_positions('20000000-0000-4000-8000-000000000101'), array[0, 1, 2, 3], 'con posiciones consecutivas');
select results_eq(
  $$ select plan_day_id, plan_id, meal_type::text collate "default", label::text collate "default", time_hint::text collate "default", notes::text collate "default" from public.diet_meals where id = pg_temp.id_of('meal_copy') $$,
  $$ select plan_day_id, plan_id, meal_type::text collate "default", label::text collate "default", time_hint::text collate "default", notes::text collate "default" from public.diet_meals where id = '30000000-0000-4000-8000-000000000101' $$,
  'la copia es del mismo día y plan, con el mismo tipo, etiqueta, hora y notas'
);
select results_eq(
  $$ select * from pg_temp.meal_items(pg_temp.id_of('meal_copy')) order by 1 $$,
  $$ select * from pg_temp.meal_items('30000000-0000-4000-8000-000000000101') order by 1 $$,
  'los alimentos se copian con cantidad, ración, nota y macros'
);
select is((select kcal from public.diet_meal_items where meal_id = pg_temp.id_of('meal_copy') and position = 0), 195.00::numeric, 'la copia conserva los macros del original aunque el catálogo haya cambiado (130 kcal × 150 g, no 999)');
select is((select portion_id from public.diet_meal_items where meal_id = pg_temp.id_of('meal_copy') and position = 0), '90000000-0000-4000-8000-000000000001'::uuid, 'la ración se conserva mientras siga siendo del alimento');
select results_eq(
  $$ select food_id, food_name::text collate "default", kcal from public.diet_meal_items where meal_id = pg_temp.id_of('meal_copy') and position = 2 $$,
  $$ values (null::uuid, 'Temporal'::text, 100.00::numeric) $$,
  'el alimento borrado del catálogo se copia sin alimento y con su nombre y macros'
);
select is((select count(*) from public.diet_meal_items where id in (select id from public.diet_meal_items where meal_id = '30000000-0000-4000-8000-000000000101') and meal_id = pg_temp.id_of('meal_copy')), 0::bigint, 'los ítems de la copia tienen ids nuevos');
select is(current_setting('app.copying_plan', true), 'off', 'tras copiar, la copia fiel queda desactivada');
-- Editar la copia no cambia el original
select pg_temp.act_as('pro_a');
select lives_ok($$ update public.diet_meal_items set quantity_g = 10 where meal_id = pg_temp.id_of('meal_copy') and position = 1 $$, 'pro-a cambia la cantidad de un alimento de la copia');
select pg_temp.act_reset();
select is((select quantity_g from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000102'), 200.00::numeric, 'el original no cambia');
-- Duplicar la última comida la pone al final
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'meal_copy_last', public.duplicate_diet_meal('30000000-0000-4000-8000-000000000102') $$, 'pro-a duplica la última comida del día (m2)');
select pg_temp.act_reset();
select is((pg_temp.meal_order('20000000-0000-4000-8000-000000000101'))[5], pg_temp.id_of('meal_copy_last'), 'la copia de la última comida queda al final');
select is(pg_temp.meal_positions('20000000-0000-4000-8000-000000000101'), array[0, 1, 2, 3, 4], 'con posiciones consecutivas');
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.duplicate_diet_meal('30000000-0000-4000-8000-000000000401') $$, 'P0001', 'plan_archived', 'una comida de un plan archivado no se duplica');
select throws_ok($$ select public.duplicate_diet_meal('30000000-0000-4000-8000-000000000501') $$, '42501', 'not_linked', 'ni la de un cliente sin vínculo activo');
select lives_ok($$ select public.duplicate_diet_meal('30000000-0000-4000-8000-000000000601') $$, 'una comida de una dieta activa sí se duplica');
select pg_temp.act_reset();
select is((select count(*) from public.diet_meals where plan_day_id = '20000000-0000-4000-8000-000000000401'), 1::bigint, 'el plan archivado sigue con su única comida');

-- duplicate_plan_day -------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'day_copy', public.duplicate_plan_day('20000000-0000-4000-8000-000000000101') $$, 'pro-a duplica el día A (con comidas y alimentos)');
select pg_temp.act_reset();
select is(
  pg_temp.day_order('10000000-0000-4000-8000-000000000001'),
  array['20000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000101', pg_temp.id_of('day_copy'), '20000000-0000-4000-8000-000000000102']::uuid[],
  'la copia queda justo después del original y lo que venía detrás se desplaza'
);
select is(pg_temp.day_positions('10000000-0000-4000-8000-000000000001'), array[0, 1, 2, 3], 'con posiciones consecutivas');
select results_eq(
  $$ select plan_id, name::text collate "default", weekdays::text collate "default" from public.plan_days where id = pg_temp.id_of('day_copy') $$,
  $$ select plan_id, name::text collate "default", weekdays::text collate "default" from public.plan_days where id = '20000000-0000-4000-8000-000000000101' $$,
  'la copia es del mismo plan, con el mismo nombre y días de la semana'
);
select results_eq(
  $$ select * from pg_temp.day_tree(pg_temp.id_of('day_copy')) order by 1, 6 $$,
  $$ select * from pg_temp.day_tree('20000000-0000-4000-8000-000000000101') order by 1, 6 $$,
  'las comidas y los alimentos de la copia son los del original (tipo, etiqueta, hora, notas, cantidad, ración y macros)'
);
select is((select count(*) from public.diet_meals where plan_day_id = pg_temp.id_of('day_copy')), 5::bigint, 'la copia tiene las 5 comidas del día (con las dos duplicadas antes)');
select is((select count(*) from public.diet_meals where id in (select id from public.diet_meals where plan_day_id = '20000000-0000-4000-8000-000000000101') and plan_day_id = pg_temp.id_of('day_copy')), 0::bigint, 'las comidas de la copia tienen ids nuevos');
select is((select kcal from public.diet_meal_items i join public.diet_meals m on m.id = i.meal_id where m.plan_day_id = pg_temp.id_of('day_copy') and i.quantity_g = 150 limit 1), 195.00::numeric, 'la copia conserva los macros del original aunque el catálogo haya cambiado');
select is(current_setting('app.copying_plan', true), 'off', 'tras copiar, la copia fiel queda desactivada');
select is((select count(*) from public.diet_meals where plan_day_id = '20000000-0000-4000-8000-000000000101'), 5::bigint, 'el original sigue con sus 5 comidas');
-- Un día sin nombre y sin comidas se copia igual; el hueco de posiciones no estorba
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'day_copy_c', public.duplicate_plan_day('20000000-0000-4000-8000-000000000103') $$, 'pro-a duplica el día C (sin nombre y sin comidas)');
select pg_temp.act_reset();
select is((select name from public.plan_days where id = pg_temp.id_of('day_copy_c')), null::text, 'la copia sin nombre sigue sin nombre');
select is((pg_temp.day_order('10000000-0000-4000-8000-000000000001'))[1:2], array['20000000-0000-4000-8000-000000000103', pg_temp.id_of('day_copy_c')]::uuid[], 'y queda justo detrás del original');
select is(pg_temp.day_positions('10000000-0000-4000-8000-000000000001'), array[0, 1, 2, 3, 4], 'con posiciones consecutivas');
-- Rutina: los ejercicios se copian con el día
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'routine_copy', public.duplicate_plan_day('20000000-0000-4000-8000-000000000301') $$, 'pro-a duplica un día de rutina');
select pg_temp.act_reset();
select results_eq(
  $$ select * from pg_temp.day_exercises(pg_temp.id_of('routine_copy')) order by 1 $$,
  $$ select * from pg_temp.day_exercises('20000000-0000-4000-8000-000000000301') order by 1 $$,
  'los ejercicios se copian con series, repeticiones, descanso, RPE y notas'
);
select is((select weekdays::text from public.plan_days where id = pg_temp.id_of('routine_copy')), '{1,3}', 'y los días de la semana también');
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.duplicate_plan_day('20000000-0000-4000-8000-000000000401') $$, 'P0001', 'plan_archived', 'un día de un plan archivado no se duplica');
select throws_ok($$ select public.duplicate_plan_day('20000000-0000-4000-8000-000000000501') $$, '42501', 'not_linked', 'ni el de un cliente sin vínculo activo');
select lives_ok($$ select public.duplicate_plan_day('20000000-0000-4000-8000-000000000601') $$, 'un día de una dieta activa sí se duplica');
select lives_ok($$ select public.duplicate_plan_day('20000000-0000-4000-8000-000000000201') $$, 'y uno de una plantilla');
select pg_temp.act_reset();
select is((select count(*) from public.plan_days where plan_id = '10000000-0000-4000-8000-000000000004'), 1::bigint, 'el plan archivado sigue con su único día');
select is((select count(*) from public.plan_days where plan_id = '10000000-0000-4000-8000-000000000010'), 1::bigint, 'el plan de pro-b no recibió ningún día');
select is(pg_temp.day_order('10000000-0000-4000-8000-000000000010'), array['20000000-0000-4000-8000-000000001001']::uuid[], 'ni cambió el suyo');

-- Una ración borrada del catálogo deja la referencia sin resolver (no hay clave foránea, ver la migración 005): el trigger de
-- los ítems rechazaría esa ración en la copia, así que la copia NO la arrastra y duplicar no falla.
delete from public.food_portions where id = '90000000-0000-4000-8000-000000000001';
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'meal_copy_dangling', public.duplicate_diet_meal('30000000-0000-4000-8000-000000000101') $$, 'duplicar una comida cuyo alimento llevaba una ración ya borrada no falla');
select pg_temp.act_reset();
select is((select portion_id from public.diet_meal_items where meal_id = pg_temp.id_of('meal_copy_dangling') and position = 0), null::uuid, 'la copia no arrastra la referencia a la ración borrada');

select * from finish();
rollback;

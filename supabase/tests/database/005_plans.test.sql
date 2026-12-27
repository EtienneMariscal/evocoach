-- Migración 005 (T1.6): planes de dieta y de rutina (plans, plan_days, diet_meals, diet_meal_items, routine_exercises)
-- con RLS, triggers de copia y la lectura de ejercicios del cliente.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   alimentos:  f…01 global (pollo, sin fibra) · f…11 de pro-a (arroz) · f…21 de pro-b
--   raciones:   9…01 de f…11 · 9…02 de f…21
--   ejercicios: e…01 y e…02 globales · e…11 de pro-a · e…21 de pro-b
--   planes:     1…01 plantilla de pro-a · 1…10 dieta activa de cli-a · 1…20 rutina activa de cli-a · 1…30 dieta en borrador de
--               cli-a · 1…40 dieta archivada de cli-a · 1…50 rutina en borrador de cli-a · 1…110 dieta activa de cli-b ·
--               1…201 plantilla de pro-sin-vínculo
--   días 2…, comidas 3…, ítems 4…, ejercicios de rutina 5…: uno por plan (ver el montaje)
begin;

\ir support/harness.psql

select plan(336);

-- Montaje (como postgres) -------------------------------------------------------------------------------------
select pg_temp.setup_actors();
-- La semilla de ejercicios (migración 016) no es parte de lo que prueba este fichero: se cuentan solo sus propios ejercicios.
delete from public.exercises where source = 'seed';

insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source, source_ref)
values
  ('f0000000-0000-4000-8000-000000000001', null, 'Pechuga de pollo', 110, 23, 0, 1.5, null, 'bedca', 'B001'),
  ('f0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Arroz de pro-a', 130, 2.7, 28, 0.3, 0.4, 'custom', null),
  ('f0000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'Arroz de pro-b', 100, 10, 10, 10, null, 'custom', null);
insert into public.food_portions (id, food_id, label, grams)
values
  ('90000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000011', '1 cucharada', 15),
  ('90000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000021', '1 plato', 200);
insert into public.exercises (id, owner_id, name, instructions, video_url, source, source_ref)
values
  ('e0000000-0000-4000-8000-000000000001', null, 'Sentadilla', 'Baja controlando.', 'https://example.com/sentadilla', 'seed', 'S001'),
  ('e0000000-0000-4000-8000-000000000002', null, 'Remo', null, null, 'seed', 'S002'),
  ('e0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Press de pro-a', 'Espalda apoyada.', null, 'custom', null),
  ('e0000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'Press de pro-b', null, null, 'custom', null);

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at, starts_on, kcal_target, protein_target_g)
values
  ('10000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', null, 'diet', 'Plantilla de pro-a', 'draft', null, null, null, null),
  ('10000000-0000-4000-8000-000000000010', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta activa de cli-a', 'active', now(), current_date, 2000, 150),
  ('10000000-0000-4000-8000-000000000020', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina activa de cli-a', 'active', now(), current_date, null, null),
  ('10000000-0000-4000-8000-000000000030', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta en borrador de cli-a', 'draft', null, null, null, null),
  ('10000000-0000-4000-8000-000000000040', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta archivada de cli-a', 'archived', now() - interval '30 days', null, null, null),
  ('10000000-0000-4000-8000-000000000050', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina en borrador de cli-a', 'draft', null, null, null, null),
  ('10000000-0000-4000-8000-000000000110', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta activa de cli-b', 'active', now(), current_date, null, null),
  ('10000000-0000-4000-8000-000000000201', '33333333-3333-4333-8333-333333333333', null, 'diet', 'Plantilla sin vínculo', 'draft', null, null, null, null);

insert into public.plan_days (id, plan_id, position, name, weekdays)
values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000010', 1, 'Lunes', array[1]::smallint[]),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000020', 1, 'Pierna', array[1, 3]::smallint[]),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000030', 1, 'Borrador', null),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000040', 1, 'Archivado', null),
  ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000050', 1, 'Borrador de rutina', null),
  ('20000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000110', 1, 'Día de cli-b', null),
  ('20000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000001', 1, 'Día de la plantilla', null);

-- plan_id lo copian los triggers del padre; los macros y nombres, de foods y exercises
insert into public.diet_meals (id, plan_day_id, position, meal_type)
values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 1, 'breakfast'),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003', 1, 'lunch'),
  ('30000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000004', 1, 'dinner'),
  ('30000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000011', 1, 'breakfast');
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g)
values
  ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 1, 'f0000000-0000-4000-8000-000000000011', 150),
  ('40000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003', 1, 'f0000000-0000-4000-8000-000000000001', 200),
  ('40000000-0000-4000-8000-000000000011', '30000000-0000-4000-8000-000000000011', 1, 'f0000000-0000-4000-8000-000000000021', 100);
insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max)
values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 1, 'e0000000-0000-4000-8000-000000000001', 4, 8, 10),
  ('50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 2, 'e0000000-0000-4000-8000-000000000011', 3, 10, 12),
  ('50000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000005', 1, 'e0000000-0000-4000-8000-000000000002', 3, 8, 8);

-- Las filas que crea la API no llevan un id elegido (lo pone la base de datos): se localizan por un dato propio.
create function pg_temp.plan_named(p_name text) returns uuid language sql stable as $f$ select id from public.plans where name = p_name $f$;
create function pg_temp.new_meal() returns uuid language sql stable as $f$
  select id from public.diet_meals where plan_day_id = '20000000-0000-4000-8000-000000000001' and position = 20
$f$;
grant execute on function pg_temp.plan_named(text), pg_temp.new_meal() to public;

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_table('public', 'plans', 'existe plans');
select has_table('public', 'plan_days', 'existe plan_days');
select has_table('public', 'diet_meals', 'existe diet_meals');
select has_table('public', 'diet_meal_items', 'existe diet_meal_items');
select has_table('public', 'routine_exercises', 'existe routine_exercises');

select ok((select relrowsecurity from pg_class where oid = 'public.plans'::regclass), 'RLS activado en plans');
select ok((select relrowsecurity from pg_class where oid = 'public.plan_days'::regclass), 'RLS activado en plan_days');
select ok((select relrowsecurity from pg_class where oid = 'public.diet_meals'::regclass), 'RLS activado en diet_meals');
select ok((select relrowsecurity from pg_class where oid = 'public.diet_meal_items'::regclass), 'RLS activado en diet_meal_items');
select ok((select relrowsecurity from pg_class where oid = 'public.routine_exercises'::regclass), 'RLS activado en routine_exercises');

select table_privs_are('public', 'plans', 'anon', array[]::text[], 'anon no tiene permisos en plans');
select table_privs_are('public', 'plan_days', 'anon', array[]::text[], 'anon no tiene permisos en plan_days');
select table_privs_are('public', 'diet_meals', 'anon', array[]::text[], 'anon no tiene permisos en diet_meals');
select table_privs_are('public', 'diet_meal_items', 'anon', array[]::text[], 'anon no tiene permisos en diet_meal_items');
select table_privs_are('public', 'routine_exercises', 'anon', array[]::text[], 'anon no tiene permisos en routine_exercises');
select table_privs_are('public', 'plans', 'service_role', array[]::text[], 'service_role no tiene permisos en plans');
select table_privs_are('public', 'plan_days', 'service_role', array[]::text[], 'service_role no tiene permisos en plan_days');
select table_privs_are('public', 'diet_meals', 'service_role', array[]::text[], 'service_role no tiene permisos en diet_meals');
select table_privs_are('public', 'diet_meal_items', 'service_role', array[]::text[], 'service_role no tiene permisos en diet_meal_items');
select table_privs_are('public', 'routine_exercises', 'service_role', array[]::text[], 'service_role no tiene permisos en routine_exercises');
select table_privs_are('public', 'plans', 'authenticated', array['DELETE', 'SELECT'], 'plans: authenticated lee y borra (insertar y editar, solo por columnas)');
select table_privs_are('public', 'plan_days', 'authenticated', array['DELETE', 'SELECT'], 'plan_days: authenticated lee y borra (insertar y editar, solo por columnas)');
select table_privs_are('public', 'diet_meals', 'authenticated', array['DELETE', 'SELECT'], 'diet_meals: authenticated lee y borra (insertar y editar, solo por columnas)');
select table_privs_are('public', 'diet_meal_items', 'authenticated', array['DELETE', 'SELECT'], 'diet_meal_items: authenticated lee y borra (insertar y editar, solo por columnas)');
select table_privs_are('public', 'routine_exercises', 'authenticated', array['DELETE', 'SELECT'], 'routine_exercises: authenticated lee y borra (insertar y editar, solo por columnas)');

-- Lista cerrada de permisos por columna: el estado, la versión, la publicación, la plantilla de origen, los ids de padre
-- (plan_id) y las copias de nombre y macros no los escribe la API.
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default",
           column_name::text collate "default", privilege_type::text collate "default"
    from information_schema.column_privileges
    where table_schema = 'public'
      and table_name in ('plans', 'plan_days', 'diet_meals', 'diet_meal_items', 'routine_exercises')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3, 4
  $$,
  $$
    select g::text collate "default", t::text collate "default", c::text collate "default", p::text collate "default"
    from (
      select 'authenticated' as g, col.table_name::text as t, col.column_name::text as c, 'SELECT' as p
      from information_schema.columns col
      where col.table_schema = 'public'
        and col.table_name in ('plans', 'plan_days', 'diet_meals', 'diet_meal_items', 'routine_exercises')
      union all
      select 'authenticated', i.t, i.c, 'INSERT' from (values
        ('plans', 'professional_id'), ('plans', 'client_id'), ('plans', 'kind'), ('plans', 'name'), ('plans', 'description'),
        ('plans', 'starts_on'), ('plans', 'ends_on'), ('plans', 'kcal_target'), ('plans', 'protein_target_g'),
        ('plans', 'carbs_target_g'), ('plans', 'fat_target_g'),
        ('plan_days', 'plan_id'), ('plan_days', 'position'), ('plan_days', 'name'), ('plan_days', 'weekdays'),
        ('diet_meals', 'plan_day_id'), ('diet_meals', 'position'), ('diet_meals', 'meal_type'), ('diet_meals', 'label'),
        ('diet_meals', 'time_hint'), ('diet_meals', 'notes'),
        ('diet_meal_items', 'meal_id'), ('diet_meal_items', 'position'), ('diet_meal_items', 'food_id'),
        ('diet_meal_items', 'quantity_g'), ('diet_meal_items', 'portion_id'), ('diet_meal_items', 'notes'),
        ('routine_exercises', 'plan_day_id'), ('routine_exercises', 'position'), ('routine_exercises', 'exercise_id'),
        ('routine_exercises', 'sets'), ('routine_exercises', 'reps_min'), ('routine_exercises', 'reps_max'),
        ('routine_exercises', 'rest_seconds'), ('routine_exercises', 'target_rpe'), ('routine_exercises', 'notes')
      ) as i(t, c)
      union all
      select 'authenticated', u.t, u.c, 'UPDATE' from (values
        ('plans', 'name'), ('plans', 'description'), ('plans', 'starts_on'), ('plans', 'ends_on'), ('plans', 'kcal_target'),
        ('plans', 'protein_target_g'), ('plans', 'carbs_target_g'), ('plans', 'fat_target_g'),
        ('plan_days', 'position'), ('plan_days', 'name'), ('plan_days', 'weekdays'),
        ('diet_meals', 'position'), ('diet_meals', 'meal_type'), ('diet_meals', 'label'), ('diet_meals', 'time_hint'),
        ('diet_meals', 'notes'),
        ('diet_meal_items', 'position'), ('diet_meal_items', 'food_id'), ('diet_meal_items', 'quantity_g'),
        ('diet_meal_items', 'portion_id'), ('diet_meal_items', 'notes'),
        ('routine_exercises', 'position'), ('routine_exercises', 'exercise_id'), ('routine_exercises', 'sets'),
        ('routine_exercises', 'reps_min'), ('routine_exercises', 'reps_max'), ('routine_exercises', 'rest_seconds'),
        ('routine_exercises', 'target_rpe'), ('routine_exercises', 'notes')
      ) as u(t, c)
    ) as x
    order by 1, 2, 3, 4
  $$,
  'permisos por columna de los planes: lista cerrada'
);

-- Conjunto cerrado de políticas: una política permisiva de más se detecta aquí
select policies_are('public', 'plans', array['plans_select_visible', 'plans_insert_own', 'plans_update_own', 'plans_delete_own'], 'políticas de plans');
select policies_are('public', 'plan_days', array['plan_days_select_visible', 'plan_days_insert_own', 'plan_days_update_own', 'plan_days_delete_own'], 'políticas de plan_days');
select policies_are('public', 'diet_meals', array['diet_meals_select_visible', 'diet_meals_insert_own', 'diet_meals_update_own', 'diet_meals_delete_own'], 'políticas de diet_meals');
select policies_are('public', 'diet_meal_items', array['diet_meal_items_select_visible', 'diet_meal_items_insert_own', 'diet_meal_items_update_own', 'diet_meal_items_delete_own'], 'políticas de diet_meal_items');
select policies_are('public', 'routine_exercises', array['routine_exercises_select_visible', 'routine_exercises_insert_own', 'routine_exercises_update_own', 'routine_exercises_delete_own'], 'políticas de routine_exercises');
select policies_are('public', 'exercises', array['exercises_select_visible', 'exercises_insert_own', 'exercises_update_own', 'exercises_delete_own', 'exercises_select_plan_client'], 'políticas de exercises (con la del cliente)');

-- EXECUTE de las funciones: las de consulta y las auxiliares solo para authenticated (is_valid_weekdays, también para
-- service_role); los triggers, para nadie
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
        'is_valid_weekdays', 'my_visible_plan_ids', 'my_editable_plan_ids', 'my_plan_exercise_ids', 'protect_plan',
        'fill_diet_meal_plan', 'fill_diet_item_plan', 'snapshot_diet_item', 'fill_routine_exercise_plan',
        'snapshot_routine_exercise'
      )
    order by 1
  $$,
  $$
    values
      ('fill_diet_item_plan', false, false, false),
      ('fill_diet_meal_plan', false, false, false),
      ('fill_routine_exercise_plan', false, false, false),
      ('is_valid_weekdays', false, true, true),
      ('my_editable_plan_ids', false, true, false),
      ('my_plan_exercise_ids', false, true, false),
      ('my_visible_plan_ids', false, true, false),
      ('protect_plan', false, false, false),
      ('snapshot_diet_item', false, false, false),
      ('snapshot_routine_exercise', false, false, false)
  $$,
  'EXECUTE de las funciones de planes'
);
select results_eq(
  $$
    select p.proname::text collate "default", p.prosecdef, p.provolatile::text collate "default",
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname in ('my_visible_plan_ids', 'my_editable_plan_ids', 'my_plan_exercise_ids')
    order by 1
  $$,
  $$
    values
      ('my_editable_plan_ids', true, 's', 'search_path=""'),
      ('my_plan_exercise_ids', true, 's', 'search_path=""'),
      ('my_visible_plan_ids', true, 's', 'search_path=""')
  $$,
  'las funciones my_*_ids son SECURITY DEFINER, STABLE y con search_path vacío'
);
select results_eq(
  $$
    select prosecdef, provolatile::text collate "default", proisstrict, proparallel::text collate "default",
           array_to_string(proconfig, ',')::text collate "default"
    from pg_proc where oid = 'private.is_valid_weekdays(smallint[])'::regprocedure
  $$,
  $$ values (false, 'i', true, 's', 'search_path=""') $$,
  'private.is_valid_weekdays: no es SECURITY DEFINER, es IMMUTABLE, STRICT, PARALLEL SAFE y con search_path vacío'
);
select results_eq(
  $$
    select p.proname::text collate "default", p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname in ('protect_plan', 'fill_diet_meal_plan', 'fill_diet_item_plan', 'snapshot_diet_item', 'fill_routine_exercise_plan', 'snapshot_routine_exercise')
    order by 1
  $$,
  $$
    values
      ('fill_diet_item_plan', false), ('fill_diet_meal_plan', false), ('fill_routine_exercise_plan', false),
      ('protect_plan', false), ('snapshot_diet_item', false), ('snapshot_routine_exercise', false)
  $$,
  'los triggers de copia leen con los permisos de quien escribe (no son SECURITY DEFINER)'
);

-- Índices: lista cerrada
select results_eq(
  $$
    select indexname::text collate "default" from pg_indexes
    where schemaname = 'public' and tablename in ('plans', 'plan_days', 'diet_meals', 'diet_meal_items', 'routine_exercises')
    order by 1
  $$,
  $$
    values
      ('diet_meal_items_food_idx'), ('diet_meal_items_meal_position_idx'), ('diet_meal_items_pkey'), ('diet_meal_items_plan_idx'),
      ('diet_meals_day_position_idx'), ('diet_meals_id_plan_key'), ('diet_meals_pkey'), ('diet_meals_plan_idx'),
      ('plan_days_id_plan_key'), ('plan_days_pkey'), ('plan_days_plan_position_key'),
      ('plans_client_idx'), ('plans_one_active_per_client_kind'), ('plans_pkey'), ('plans_professional_idx'),
      ('plans_source_template_idx'),
      ('routine_exercises_day_position_idx'), ('routine_exercises_exercise_idx'), ('routine_exercises_pkey'),
      ('routine_exercises_plan_idx')
  $$,
  'índices de los planes: lista cerrada'
);


-- Un cliente de prueba (8888…) para los planes que se borran después (cli-sin-rol sigue sin planes)
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
values (
  '00000000-0000-0000-0000-000000000000', '88888888-8888-4888-8888-888888888888', 'authenticated', 'authenticated',
  'prueba@evocoach.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
);
update public.profiles set role = 'client', full_name = 'Cli de prueba' where id = '88888888-8888-4888-8888-888888888888';

-- plans: restricciones (como postgres) --------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name) values ('11111111-1111-4111-8111-111111111111', 'diet', '') $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_name_valid"', 'el nombre del plan no está vacío'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name) values ('11111111-1111-4111-8111-111111111111', 'diet', E'​‮') $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_name_valid"', 'el nombre del plan no puede ser solo caracteres invisibles'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name) values ('11111111-1111-4111-8111-111111111111', 'diet', repeat('a', 121)) $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_name_valid"', 'el nombre del plan tiene como mucho 120 caracteres'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, description) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Tmp', repeat('a', 2001)) $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_description_length"', 'la descripción del plan tiene como mucho 2000 caracteres'
);
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '11111111-1111-4111-8111-111111111111', 'diet', 'Tmp') $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_not_own_client"', 'un profesional no es su propio cliente'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, starts_on, ends_on) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Tmp', date '2026-12-02', date '2026-12-01') $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_dates_order"', 'un plan no termina antes de empezar'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, version) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Tmp', 0) $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_version_positive"', 'la versión empieza en 1'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, status, published_at) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Tmp', 'active', now()) $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_template_not_active"', 'una plantilla no está activa'
);
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name, status) values ('11111111-1111-4111-8111-111111111111', '88888888-8888-4888-8888-888888888888', 'diet', 'Tmp', 'active') $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_active_is_published"', 'un plan activo tiene fecha de publicación'
);
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name, published_at) values ('11111111-1111-4111-8111-111111111111', '88888888-8888-4888-8888-888888888888', 'diet', 'Tmp', now()) $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_draft_unpublished"', 'un borrador no está publicado'
);
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name, status) values ('11111111-1111-4111-8111-111111111111', '88888888-8888-4888-8888-888888888888', 'diet', 'Tmp', 'archived') $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_archived_was_published"', 'un plan de un cliente no se archiva sin haberse publicado'
);
select lives_ok(
  $$ insert into public.plans (id, professional_id, kind, name, status) values ('10000000-0000-4000-8000-0000000000e1', '11111111-1111-4111-8111-111111111111', 'diet', 'Tmp plantilla archivada', 'archived') $$,
  'una plantilla sí puede estar archivada sin haberse publicado'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, starts_on) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Tmp', date 'infinity') $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_dates_range"', 'la fecha de inicio no puede ser infinita'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, ends_on) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Tmp', date '2101-01-01') $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_dates_range"', 'la fecha de fin no pasa de 2100'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, starts_on) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Tmp', date '1999-12-31') $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_dates_range"', 'la fecha de inicio no es anterior a 2000'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, kcal_target) values ('11111111-1111-4111-8111-111111111111', 'routine', 'Tmp', 2000) $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_targets_diet_only"', 'los objetivos de kcal y macros son de las dietas'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, kcal_target) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Tmp', 10000.1) $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_targets_range"', 'el objetivo de kcal no pasa de 10000'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, protein_target_g) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Tmp', -1) $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_targets_range"', 'el objetivo de proteínas no es negativo'
);
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name, status, published_at) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Tmp', 'active', now()) $$,
  '23505', 'duplicate key value violates unique constraint "plans_one_active_per_client_kind"', 'un cliente tiene como mucho un plan activo por tipo'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name) values ('44444444-4444-4444-8444-444444444444', 'diet', 'Tmp') $$,
  '23503', 'insert or update on table "plans" violates foreign key constraint "plans_professional_id_fkey"', 'solo un profesional crea planes'
);

-- plan_days: restricciones (como postgres) ----------------------------------------------------------------------
select throws_ok(
  $$ insert into public.plan_days (plan_id, position) values ('10000000-0000-4000-8000-000000000030', -1) $$,
  '23514', 'new row for relation "plan_days" violates check constraint "plan_days_position_range"', 'la posición del día no es negativa'
);
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, name) values ('10000000-0000-4000-8000-000000000030', 5, ' ') $$,
  '23514', 'new row for relation "plan_days" violates check constraint "plan_days_name_valid"', 'el nombre del día, si existe, no está en blanco'
);
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, weekdays) values ('10000000-0000-4000-8000-000000000030', 5, '{}') $$,
  '23514', 'new row for relation "plan_days" violates check constraint "plan_days_weekdays_valid"', 'los días de la semana no pueden ser una lista vacía'
);
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, weekdays) values ('10000000-0000-4000-8000-000000000030', 5, '{0}') $$,
  '23514', 'new row for relation "plan_days" violates check constraint "plan_days_weekdays_valid"', 'el día de la semana 0 no existe'
);
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, weekdays) values ('10000000-0000-4000-8000-000000000030', 5, '{8}') $$,
  '23514', 'new row for relation "plan_days" violates check constraint "plan_days_weekdays_valid"', 'el día de la semana 8 no existe'
);
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, weekdays) values ('10000000-0000-4000-8000-000000000030', 5, '{{1,2},{3,4}}') $$,
  '23514', 'new row for relation "plan_days" violates check constraint "plan_days_weekdays_valid"', 'los días de la semana son una lista de una dimensión'
);
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, weekdays) values ('10000000-0000-4000-8000-000000000030', 5, '{1,NULL}') $$,
  '23514', 'new row for relation "plan_days" violates check constraint "plan_days_weekdays_valid"', 'los días de la semana no llevan nulos'
);
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, weekdays) values ('10000000-0000-4000-8000-000000000030', 5, '{1,1}') $$,
  '23514', 'new row for relation "plan_days" violates check constraint "plan_days_weekdays_valid"', 'los días de la semana no se repiten'
);
select lives_ok(
  $$ insert into public.plan_days (id, plan_id, position, weekdays) values ('20000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-000000000030', 9, '{1,7}') $$,
  'una lista de días válida (lunes y domingo) se admite'
);
select is(private.is_valid_weekdays(null), null::boolean, 'is_valid_weekdays: nulo da nulo (el CHECK lo deja pasar)');
delete from public.plan_days where id = '20000000-0000-4000-8000-0000000000a1';

-- La posición única es diferida: dos días intercambian posición en una sola sentencia; fuera de eso, no se repite
set constraints public.plan_days_plan_position_key immediate;
select throws_ok(
  $$ insert into public.plan_days (plan_id, position) values ('10000000-0000-4000-8000-000000000010', 1) $$,
  '23505', 'duplicate key value violates unique constraint "plan_days_plan_position_key"', 'un plan no repite la posición de un día'
);
set constraints public.plan_days_plan_position_key deferred;
insert into public.plan_days (id, plan_id, position) values ('20000000-0000-4000-8000-0000000000a2', '10000000-0000-4000-8000-000000000010', 2);
select lives_ok(
  $$ update public.plan_days set position = case id when '20000000-0000-4000-8000-000000000001' then 2 else 1 end where id in ('20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-0000000000a2') $$,
  'dos días intercambian posición en una sola sentencia (restricción diferida)'
);
select lives_ok($$ set constraints public.plan_days_plan_position_key immediate $$, 'tras el intercambio no queda ninguna posición repetida');
delete from public.plan_days where id = '20000000-0000-4000-8000-0000000000a2';
update public.plan_days set position = 1 where id = '20000000-0000-4000-8000-000000000001';

-- diet_meals: restricciones y plan_id (como postgres) ------------------------------------------------------------
select throws_ok(
  $$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-000000000001', -1, 'lunch') $$,
  '23514', 'new row for relation "diet_meals" violates check constraint "diet_meals_position_range"', 'la posición de la comida no es negativa'
);
select throws_ok(
  $$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-000000000001', 5, 'brunch') $$,
  '22P02', 'invalid input value for enum meal_type: "brunch"', 'el tipo de comida es uno de los conocidos'
);
select throws_ok(
  $$ insert into public.diet_meals (plan_day_id, position, meal_type, label) values ('20000000-0000-4000-8000-000000000001', 5, 'lunch', ' ') $$,
  '23514', 'new row for relation "diet_meals" violates check constraint "diet_meals_label_valid"', 'la etiqueta de la comida, si existe, no está en blanco'
);
select throws_ok(
  $$ insert into public.diet_meals (plan_day_id, position, meal_type, time_hint) values ('20000000-0000-4000-8000-000000000001', 5, 'lunch', E'​') $$,
  '23514', 'new row for relation "diet_meals" violates check constraint "diet_meals_time_hint_valid"', 'la hora orientativa, si existe, tiene algo visible'
);
select throws_ok(
  $$ insert into public.diet_meals (plan_day_id, position, meal_type, notes) values ('20000000-0000-4000-8000-000000000001', 5, 'lunch', repeat('a', 501)) $$,
  '23514', 'new row for relation "diet_meals" violates check constraint "diet_meals_notes_length"', 'las notas de la comida tienen como mucho 500 caracteres'
);
select throws_ok(
  $$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-000000000002', 5, 'lunch') $$,
  '23514', 'meals only belong to diet plans', 'una comida no cuelga de un día de rutina'
);
select throws_ok(
  $$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-0000000000ff', 5, 'lunch') $$,
  '42501', 'plan day not available', 'una comida de un día que no existe da error'
);
insert into public.diet_meals (id, plan_day_id, position, meal_type) values ('30000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-000000000001', 2, 'snack');
select is((select plan_id from public.diet_meals where id = '30000000-0000-4000-8000-0000000000a1'), '10000000-0000-4000-8000-000000000010'::uuid, 'el trigger copia el plan del día a la comida');
delete from public.diet_meals where id = '30000000-0000-4000-8000-0000000000a1';

-- diet_meal_items: restricciones y copia de macros (como postgres) ------------------------------------------------
select results_eq(
  $$ select food_name::text collate "default", kcal, protein_g, carbs_g, fat_g, fiber_g from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000001' $$,
  $$ values ('Arroz de pro-a'::text, 195.00::numeric, 4.05::numeric, 42.00::numeric, 0.45::numeric, 0.60::numeric) $$,
  'arroz (130 kcal, 2,7 P, 28 C, 0,3 G, 0,4 fibra por 100 g) × 150 g = 195 kcal, 4,05 P, 42 C, 0,45 G, 0,6 fibra'
);
select results_eq(
  $$ select food_name::text collate "default", kcal, protein_g, carbs_g, fat_g, fiber_g from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000003' $$,
  $$ values ('Pechuga de pollo'::text, 220.00::numeric, 46.00::numeric, 0.00::numeric, 3.00::numeric, null::numeric) $$,
  'pollo × 200 g: sin fibra en el catálogo, sin fibra en el ítem'
);
select is((select plan_id from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000001'), '10000000-0000-4000-8000-000000000010'::uuid, 'el trigger copia el plan de la comida al ítem');
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g)
values ('40000000-0000-4000-8000-0000000000a1', '30000000-0000-4000-8000-000000000001', 5, 'f0000000-0000-4000-8000-000000000011', 33.33);
select results_eq(
  $$ select kcal, protein_g, carbs_g, fat_g, fiber_g from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a1' $$,
  $$ values (43.33::numeric, 0.90::numeric, 9.33::numeric, 0.10::numeric, 0.13::numeric) $$,
  '33,33 g de arroz: los macros se redondean a 2 decimales'
);
update public.diet_meal_items set quantity_g = 300 where id = '40000000-0000-4000-8000-0000000000a1';
select results_eq(
  $$ select kcal, protein_g, fiber_g from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a1' $$,
  $$ values (390.00::numeric, 8.10::numeric, 1.20::numeric) $$,
  'al cambiar la cantidad se recalculan los macros'
);
-- Editar el alimento del catálogo no cambia los ítems ya hechos; cambiar de alimento sí recalcula
update public.foods set kcal_100g = 999 where id = 'f0000000-0000-4000-8000-000000000011';
update public.diet_meal_items set notes = 'sin sal' where id = '40000000-0000-4000-8000-0000000000a1';
select is((select kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a1'), 390.00::numeric, 'editar el alimento del catálogo no cambia el ítem (ni editar sus notas)');
select is((select kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000001'), 195.00::numeric, 'ni los ítems que ya existían');
update public.foods set kcal_100g = 130 where id = 'f0000000-0000-4000-8000-000000000011';
update public.diet_meal_items set food_id = 'f0000000-0000-4000-8000-000000000001' where id = '40000000-0000-4000-8000-0000000000a1';
select results_eq(
  $$ select food_name::text collate "default", kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a1' $$,
  $$ values ('Pechuga de pollo'::text, 330.00::numeric) $$,
  'al cambiar de alimento se copian el nombre y los macros del nuevo (110 kcal × 300 g)'
);
delete from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a1';

-- La ración tiene que ser del alimento
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g, portion_id)
values ('40000000-0000-4000-8000-0000000000a2', '30000000-0000-4000-8000-000000000001', 6, 'f0000000-0000-4000-8000-000000000011', 15, '90000000-0000-4000-8000-000000000001');
select is((select portion_id from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a2'), '90000000-0000-4000-8000-000000000001'::uuid, 'un ítem admite una ración de su alimento');
select throws_ok(
  $$ update public.diet_meal_items set food_id = 'f0000000-0000-4000-8000-000000000001' where id = '40000000-0000-4000-8000-0000000000a2' $$,
  '23514', 'portion does not belong to the food', 'al cambiar de alimento, la ración tiene que ser del nuevo'
);
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g, portion_id) values ('30000000-0000-4000-8000-000000000001', 7, 'f0000000-0000-4000-8000-000000000011', 15, '90000000-0000-4000-8000-000000000002') $$,
  '23514', 'portion does not belong to the food', 'un ítem no usa la ración de otro alimento'
);
-- Cambiar solo la ración no recalcula los macros, aunque el alimento haya cambiado en el catálogo
insert into public.food_portions (id, food_id, label, grams) values ('90000000-0000-4000-8000-0000000000a3', 'f0000000-0000-4000-8000-000000000011', 'cucharón', 50);
update public.foods set kcal_100g = 999 where id = 'f0000000-0000-4000-8000-000000000011';
update public.diet_meal_items set portion_id = '90000000-0000-4000-8000-0000000000a3' where id = '40000000-0000-4000-8000-0000000000a2';
select is((select kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a2'), 19.50::numeric, 'cambiar solo la ración no recalcula los macros del ítem');
update public.foods set kcal_100g = 130 where id = 'f0000000-0000-4000-8000-000000000011';
update public.diet_meal_items set portion_id = '90000000-0000-4000-8000-000000000001' where id = '40000000-0000-4000-8000-0000000000a2';
delete from public.food_portions where id = '90000000-0000-4000-8000-0000000000a3';
delete from public.food_portions where id = '90000000-0000-4000-8000-000000000001';
select is((select portion_id from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a2'), '90000000-0000-4000-8000-000000000001'::uuid, 'si se borra la ración, el ítem no cambia: la referencia queda sin resolver (no hay clave foránea)');
select is((select kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a2'), 19.50::numeric, 'y conserva sus macros');
delete from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a2';

select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-000000000001', 7, 'f0000000-0000-4000-8000-000000000011', 0) $$,
  '23514', 'new row for relation "diet_meal_items" violates check constraint "diet_meal_items_quantity_range"', 'la cantidad es mayor que 0'
);
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-000000000001', 7, 'f0000000-0000-4000-8000-000000000011', 5000.01) $$,
  '23514', 'new row for relation "diet_meal_items" violates check constraint "diet_meal_items_quantity_range"', 'la cantidad no pasa de 5000 g'
);
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-000000000001', -1, 'f0000000-0000-4000-8000-000000000011', 10) $$,
  '23514', 'new row for relation "diet_meal_items" violates check constraint "diet_meal_items_position_range"', 'la posición del ítem no es negativa'
);
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g, notes) values ('30000000-0000-4000-8000-000000000001', 7, 'f0000000-0000-4000-8000-000000000011', 10, repeat('a', 501)) $$,
  '23514', 'new row for relation "diet_meal_items" violates check constraint "diet_meal_items_notes_length"', 'las notas del ítem tienen como mucho 500 caracteres'
);
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-000000000001', 31, 'f0000000-0000-4000-8000-000000000021', 10) $$,
  '42501', 'food not available', 'ni quien escribe con privilegios usa en un plan el alimento privado de otro profesional'
);
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-000000000001', 7, 'f0000000-0000-4000-8000-0000000000ff', 10) $$,
  '42501', 'food not available', 'un ítem con un alimento que no existe da error'
);
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-0000000000ff', 7, 'f0000000-0000-4000-8000-000000000011', 10) $$,
  '42501', 'meal not available', 'un ítem de una comida que no existe da error'
);
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, quantity_g) values ('30000000-0000-4000-8000-000000000001', 7, 10) $$,
  '23502', 'null value in column "food_name" of relation "diet_meal_items" violates not-null constraint', 'un ítem sin alimento ni copia no se puede crear'
);
select lives_ok(
  $$ insert into public.diet_meal_items (id, meal_id, position, quantity_g, food_name, kcal, protein_g, carbs_g, fat_g) values ('40000000-0000-4000-8000-0000000000a3', '30000000-0000-4000-8000-000000000001', 8, 100, 'Cena fuera', 700, 30, 60, 35) $$,
  'quien escribe con privilegios (una RPC) puede crear un ítem con copia propia y sin alimento'
);
select throws_ok(
  $$ update public.diet_meal_items set quantity_g = 200 where id = '40000000-0000-4000-8000-0000000000a3' $$,
  '23514', 'cannot change the quantity of an item without a food', 'un ítem sin alimento no cambia de cantidad'
);
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, quantity_g, food_name, kcal, protein_g, carbs_g, fat_g, portion_id) values ('30000000-0000-4000-8000-000000000001', 30, 100, 'Manual', 1, 1, 1, 1, '90000000-0000-4000-8000-0000000000ff') $$,
  '23514', 'cannot set a portion on an item without a food', 'un ítem sin alimento no lleva ración'
);
select throws_ok(
  $$ update public.diet_meal_items set portion_id = '90000000-0000-4000-8000-0000000000ff' where id = '40000000-0000-4000-8000-0000000000a3' $$,
  '23514', 'cannot set a portion on an item without a food', 'ni se le pone una ración después'
);
select throws_ok(
  $$ update public.diet_meal_items set kcal = -1 where id = '40000000-0000-4000-8000-0000000000a3' $$,
  '23514', 'new row for relation "diet_meal_items" violates check constraint "diet_meal_items_macros_range"', 'los macros del ítem no son negativos'
);
select throws_ok(
  $$ update public.diet_meal_items set food_name = ' ' where id = '40000000-0000-4000-8000-0000000000a3' $$,
  '23514', 'new row for relation "diet_meal_items" violates check constraint "diet_meal_items_food_name_valid"', 'el nombre copiado tiene algo visible'
);
delete from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a3';

-- Si se borra un alimento con una ración en uso, el ítem conserva su copia y la referencia a la ración
insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g)
values ('f0000000-0000-4000-8000-0000000000a2', '11111111-1111-4111-8111-111111111111', 'Con ración', 100, 5, 10, 2);
insert into public.food_portions (id, food_id, label, grams) values ('90000000-0000-4000-8000-0000000000a2', 'f0000000-0000-4000-8000-0000000000a2', 'plato', 250);
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g, portion_id)
values ('40000000-0000-4000-8000-0000000000a5', '30000000-0000-4000-8000-000000000001', 11, 'f0000000-0000-4000-8000-0000000000a2', 250, '90000000-0000-4000-8000-0000000000a2');
select lives_ok($$ delete from public.foods where id = 'f0000000-0000-4000-8000-0000000000a2' $$, 'se puede borrar un alimento cuya ración está en uso');
select results_eq(
  $$ select food_id, portion_id, kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a5' $$,
  $$ values (null::uuid, '90000000-0000-4000-8000-0000000000a2'::uuid, 250.00::numeric) $$,
  'el ítem se queda sin alimento, con su ración sin resolver y con sus macros'
);
delete from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a5';

-- Si se borra el alimento del catálogo, el ítem conserva su copia
insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g)
values ('f0000000-0000-4000-8000-0000000000a1', '11111111-1111-4111-8111-111111111111', 'Temporal', 200, 10, 20, 5);
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g)
values ('40000000-0000-4000-8000-0000000000a4', '30000000-0000-4000-8000-000000000001', 9, 'f0000000-0000-4000-8000-0000000000a1', 50);
delete from public.foods where id = 'f0000000-0000-4000-8000-0000000000a1';
select results_eq(
  $$ select food_id, food_name::text collate "default", kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a4' $$,
  $$ values (null::uuid, 'Temporal'::text, 100.00::numeric) $$,
  'borrar el alimento del catálogo deja el ítem sin food_id y con su nombre y macros'
);
select lives_ok($$ update public.diet_meal_items set position = 10 where id = '40000000-0000-4000-8000-0000000000a4' $$, 'un ítem sin alimento sí cambia de posición');
select throws_ok(
  $$ update public.diet_meal_items set quantity_g = 80 where id = '40000000-0000-4000-8000-0000000000a4' $$,
  '23514', 'cannot change the quantity of an item without a food', 'y no cambia de cantidad (los macros no se recalcularían)'
);
delete from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000a4';

-- routine_exercises: restricciones y copia del nombre (como postgres) -----------------------------------------------
select results_eq(
  $$ select exercise_name::text collate "default" from public.routine_exercises where id in ('50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002') order by 1 $$,
  $$ values ('Press de pro-a'::text), ('Sentadilla'::text) $$,
  'el trigger copia el nombre del ejercicio'
);
select is((select plan_id from public.routine_exercises where id = '50000000-0000-4000-8000-000000000001'), '10000000-0000-4000-8000-000000000020'::uuid, 'el trigger copia el plan del día al ejercicio');
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 0, 8, 10) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_sets_range"', 'una rutina tiene al menos 1 serie'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 21, 8, 10) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_sets_range"', 'una rutina tiene como mucho 20 series'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 3, 0, 10) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_reps_range"', 'las repeticiones mínimas son al menos 1'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 3, 10, 8) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_reps_range"', 'las repeticiones mínimas no superan las máximas'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 3, 8, 101) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_reps_range"', 'las repeticiones máximas no pasan de 100'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max, rest_seconds) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10, -1) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_rest_range"', 'el descanso no es negativo'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max, rest_seconds) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10, 3601) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_rest_range"', 'el descanso no pasa de una hora'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max, target_rpe) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10, 0.9) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_rpe_range"', 'el RPE objetivo es al menos 1'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max, target_rpe) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10, 10.1) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_rpe_range"', 'el RPE objetivo no pasa de 10'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max, notes) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10, repeat('a', 501)) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_notes_length"', 'las notas del ejercicio tienen como mucho 500 caracteres'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', -1, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10) $$,
  '23514', 'new row for relation "routine_exercises" violates check constraint "routine_exercises_position_range"', 'la posición del ejercicio no es negativa'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 32, 'e0000000-0000-4000-8000-000000000021', 3, 8, 10) $$,
  '42501', 'exercise not available', 'ni quien escribe con privilegios usa en una rutina el ejercicio privado de otro profesional'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-0000000000ff', 3, 8, 10) $$,
  '42501', 'exercise not available', 'un ejercicio que no existe da error'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 9, 3, 8, 10) $$,
  '23502', 'null value in column "exercise_name" of relation "routine_exercises" violates not-null constraint', 'un ejercicio sin catálogo ni copia no se puede crear'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000001', 9, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10) $$,
  '23514', 'exercises only belong to routine plans', 'un ejercicio no cuelga de un día de dieta'
);
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-0000000000ff', 9, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10) $$,
  '42501', 'plan day not available', 'un ejercicio de un día que no existe da error'
);
update public.routine_exercises set exercise_id = 'e0000000-0000-4000-8000-000000000002' where id = '50000000-0000-4000-8000-000000000002';
select is((select exercise_name from public.routine_exercises where id = '50000000-0000-4000-8000-000000000002'), 'Remo', 'al cambiar de ejercicio se copia el nombre del nuevo');
update public.routine_exercises set exercise_id = 'e0000000-0000-4000-8000-000000000011' where id = '50000000-0000-4000-8000-000000000002';

-- Si se borra el ejercicio del catálogo, queda su nombre
insert into public.exercises (id, owner_id, name) values ('e0000000-0000-4000-8000-0000000000a1', '11111111-1111-4111-8111-111111111111', 'Temporal');
insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max)
values ('50000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-0000000000a1', 3, 8, 10);
delete from public.exercises where id = 'e0000000-0000-4000-8000-0000000000a1';
select results_eq(
  $$ select exercise_id, exercise_name::text collate "default" from public.routine_exercises where id = '50000000-0000-4000-8000-0000000000a1' $$,
  $$ values (null::uuid, 'Temporal'::text) $$,
  'borrar el ejercicio del catálogo deja la fila sin exercise_id y con su nombre'
);
delete from public.routine_exercises where id = '50000000-0000-4000-8000-0000000000a1';

-- Ciclo de vida de un plan (trigger protect_plan, como postgres) ----------------------------------------------------
insert into public.plans (id, professional_id, client_id, kind, name)
values ('10000000-0000-4000-8000-0000000000a1', '11111111-1111-4111-8111-111111111111', '88888888-8888-4888-8888-888888888888', 'diet', 'Tmp ciclo');
select throws_ok(
  $$ update public.plans set professional_id = '22222222-2222-4222-8222-222222222222' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'plan owner, client and kind are immutable', 'un plan no cambia de profesional'
);
select throws_ok(
  $$ update public.plans set client_id = '44444444-4444-4444-8444-444444444444' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'plan owner, client and kind are immutable', 'un plan no cambia de cliente'
);
select throws_ok(
  $$ update public.plans set kind = 'routine' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'plan owner, client and kind are immutable', 'un plan no cambia de tipo'
);
select throws_ok(
  $$ update public.plans set source_template_id = '10000000-0000-4000-8000-000000000001' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'plan source template is immutable', 'la plantilla de origen no se cambia una vez creado el plan'
);
select throws_ok(
  $$ update public.plans set status = 'active' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_active_is_published"', 'un plan no pasa a activo sin fecha de publicación'
);
select lives_ok(
  $$ update public.plans set status = 'active', published_at = now(), version = 3 where id = '10000000-0000-4000-8000-0000000000a1' $$,
  'un borrador pasa a activo con su fecha de publicación'
);
select throws_ok(
  $$ update public.plans set status = 'draft' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'invalid plan status transition', 'un plan activo no vuelve a borrador'
);
select throws_ok(
  $$ update public.plans set version = 2 where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'plan version cannot decrease', 'la versión no baja'
);
select throws_ok(
  $$ update public.plans set published_at = now() - interval '1 day' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'plan publication date is immutable', 'la fecha de publicación no se reescribe'
);
select lives_ok(
  $$ update public.plans set name = 'Tmp ciclo editado', version = 4 where id = '10000000-0000-4000-8000-0000000000a1' $$,
  'un plan activo se edita y sube de versión'
);
select lives_ok(
  $$ update public.plans set status = 'archived' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  'un plan activo pasa a archivado'
);
select throws_ok(
  $$ update public.plans set status = 'active' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'invalid plan status transition', 'un plan archivado no vuelve a activo'
);
select throws_ok(
  $$ update public.plans set name = 'Cambiado' where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'archived plan is immutable', 'un plan archivado no se edita'
);
select throws_ok(
  $$ update public.plans set kcal_target = 1 where id = '10000000-0000-4000-8000-0000000000a1' $$,
  '42501', 'archived plan is immutable', 'ni sus objetivos'
);
insert into public.plans (id, professional_id, client_id, kind, name)
values ('10000000-0000-4000-8000-0000000000a2', '11111111-1111-4111-8111-111111111111', '88888888-8888-4888-8888-888888888888', 'diet', 'Tmp directo');
select throws_ok(
  $$ update public.plans set status = 'archived' where id = '10000000-0000-4000-8000-0000000000a2' $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_archived_was_published"', 'un borrador de un cliente no se archiva directamente (se borra)'
);
select lives_ok($$ update public.plans set status = 'archived' where id = '10000000-0000-4000-8000-0000000000a3' $$, 'una plantilla en borrador sí se archiva directamente');

-- Si se borra la plantilla de origen, el plan sigue (aunque esté archivado) y pierde la referencia
insert into public.plans (id, professional_id, kind, name) values ('10000000-0000-4000-8000-0000000000a8', '11111111-1111-4111-8111-111111111111', 'diet', 'Tmp plantilla de origen');
insert into public.plans (id, professional_id, client_id, kind, name, status, published_at, source_template_id)
values ('10000000-0000-4000-8000-0000000000a4', '11111111-1111-4111-8111-111111111111', '88888888-8888-4888-8888-888888888888', 'diet', 'Tmp copia archivada', 'archived', now() - interval '1 day', '10000000-0000-4000-8000-0000000000a8');
select lives_ok($$ delete from public.plans where id = '10000000-0000-4000-8000-0000000000a8' $$, 'se puede borrar una plantilla de la que salió un plan archivado');
select is((select source_template_id from public.plans where id = '10000000-0000-4000-8000-0000000000a4'), null::uuid, 'el plan archivado se queda sin plantilla de origen');

-- updated_at lo mantiene un trigger: se inserta una fila con fecha antigua (el INSERT no lo dispara) y se edita
insert into public.plans (id, professional_id, kind, name, updated_at)
values ('10000000-0000-4000-8000-0000000000a5', '11111111-1111-4111-8111-111111111111', 'diet', 'Tmp antiguo', timestamptz '2020-01-01');
update public.plans set description = 'editado' where id = '10000000-0000-4000-8000-0000000000a5';
select ok((select updated_at > timestamptz '2020-01-02' from public.plans where id = '10000000-0000-4000-8000-0000000000a5'), 'plans: updated_at se actualiza al editar');

-- Borrar un plan borra en cascada su árbol; borrar un cliente o un profesional, sus planes
insert into public.plans (id, professional_id, client_id, kind, name)
values ('10000000-0000-4000-8000-0000000000a6', '11111111-1111-4111-8111-111111111111', '88888888-8888-4888-8888-888888888888', 'diet', 'Tmp cascada');
insert into public.plan_days (id, plan_id, position) values ('20000000-0000-4000-8000-0000000000a3', '10000000-0000-4000-8000-0000000000a6', 1);
insert into public.diet_meals (id, plan_day_id, position, meal_type) values ('30000000-0000-4000-8000-0000000000a2', '20000000-0000-4000-8000-0000000000a3', 1, 'lunch');
insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-0000000000a2', 1, 'f0000000-0000-4000-8000-000000000001', 100);
delete from public.plans where id = '10000000-0000-4000-8000-0000000000a6';
select is(
  (select (select count(*) from public.plan_days where plan_id = '10000000-0000-4000-8000-0000000000a6')
        + (select count(*) from public.diet_meals where plan_id = '10000000-0000-4000-8000-0000000000a6')
        + (select count(*) from public.diet_meal_items where plan_id = '10000000-0000-4000-8000-0000000000a6')),
  0::bigint,
  'borrar un plan borra sus días, comidas e ítems'
);
insert into public.plans (id, professional_id, client_id, kind, name)
values ('10000000-0000-4000-8000-0000000000a7', '11111111-1111-4111-8111-111111111111', '88888888-8888-4888-8888-888888888888', 'routine', 'Tmp cliente');
insert into public.plan_days (id, plan_id, position) values ('20000000-0000-4000-8000-0000000000a4', '10000000-0000-4000-8000-0000000000a7', 1);
insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max)
values ('50000000-0000-4000-8000-0000000000a2', '20000000-0000-4000-8000-0000000000a4', 1, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10);
delete from auth.users where id = '88888888-8888-4888-8888-888888888888';
select is((select count(*) from public.plans where name like 'Tmp%' and client_id is not null), 0::bigint, 'borrar al cliente borra sus planes (las plantillas de prueba no tienen cliente)');
select is((select count(*) from public.routine_exercises where id = '50000000-0000-4000-8000-0000000000a2'), 0::bigint, 'y los ejercicios de esos planes');
-- Restos del montaje: las plantillas y los planes de prueba sin cliente
delete from public.plans where name like 'Tmp%';

-- anon -------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.plans $$, '42501', 'permission denied for table plans', 'anon no puede leer plans');
select throws_ok($$ select 1 from public.plan_days $$, '42501', 'permission denied for table plan_days', 'anon no puede leer plan_days');
select throws_ok($$ select 1 from public.diet_meals $$, '42501', 'permission denied for table diet_meals', 'anon no puede leer diet_meals');
select throws_ok($$ select 1 from public.diet_meal_items $$, '42501', 'permission denied for table diet_meal_items', 'anon no puede leer diet_meal_items');
select throws_ok($$ select 1 from public.routine_exercises $$, '42501', 'permission denied for table routine_exercises', 'anon no puede leer routine_exercises');
select throws_ok($$ select private.my_visible_plan_ids() $$, '42501', 'permission denied for schema private', 'anon no puede ejecutar las funciones de private');
select pg_temp.act_reset();

-- cli-sin-rol: no tiene planes ni lee nada ---------------------------------------------------------------------------
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.plans), 0::bigint, 'cli-sin-rol no ve ningún plan');
select is((select count(*) from public.plan_days) + (select count(*) from public.diet_meals) + (select count(*) from public.diet_meal_items) + (select count(*) from public.routine_exercises), 0::bigint, 'ni días, comidas, ítems ni ejercicios');
select is((select count(*) from public.exercises), 0::bigint, 'ni ejercicios del catálogo');
select results_eq($$ select id from public.plans order by 1 $$, $$ select private.my_visible_plan_ids() order by 1 $$, 'plans y my_visible_plan_ids dicen lo mismo para cli-sin-rol');
select pg_temp.act_reset();

-- cli-a: lee sus planes que no están en borrador ---------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is((select count(*) from public.plans), 3::bigint, 'cli-a ve sus 3 planes que no son borrador (dieta y rutina activas y la dieta archivada)');
select is_empty($$ select 1 from public.plans where id in ('10000000-0000-4000-8000-000000000030', '10000000-0000-4000-8000-000000000050') $$, 'cli-a no ve sus planes en borrador');
select results_eq($$ select id from public.plans order by 1 $$, $$ select private.my_visible_plan_ids() order by 1 $$, 'plans y my_visible_plan_ids dicen lo mismo para cli-a');
select is_empty($$ select 1 from public.plans where client_id is null $$, 'cli-a no ve plantillas');
select is_empty($$ select 1 from public.plans where professional_id <> '11111111-1111-4111-8111-111111111111' $$, 'cli-a no ve planes de otros profesionales');
select is((select count(*) from public.plan_days), 3::bigint, 'cli-a ve los días de esos planes');
select is((select count(*) from public.diet_meals), 2::bigint, 'cli-a ve las comidas de esos planes (la del plan archivado incluida)');
select is((select count(*) from public.diet_meal_items), 1::bigint, 'cli-a ve el ítem de su dieta activa (el del borrador no)');
select is((select count(*) from public.routine_exercises), 2::bigint, 'cli-a ve los ejercicios de su rutina activa (los del borrador no)');
select results_eq(
  $$ select food_name::text collate "default", kcal, protein_g from public.diet_meal_items $$,
  $$ values ('Arroz de pro-a'::text, 195.00::numeric, 4.05::numeric) $$,
  'cli-a lee la copia de nombre y macros del ítem sin tocar el catálogo'
);
select is((select count(*) from public.foods), 0::bigint, 'cli-a no lee el catálogo de alimentos');
select is((select count(*) from public.exercises), 2::bigint, 'cli-a lee los 2 ejercicios de sus planes que no son borrador (uno global y uno de su profesional)');
select is((select instructions from public.exercises where id = 'e0000000-0000-4000-8000-000000000001'), 'Baja controlando.', 'cli-a lee las instrucciones de un ejercicio de su rutina');
select is_empty($$ select 1 from public.exercises where id = 'e0000000-0000-4000-8000-000000000002' $$, 'cli-a no lee el ejercicio de su rutina en borrador');
select is_empty($$ select 1 from public.exercises where id = 'e0000000-0000-4000-8000-000000000021' $$, 'cli-a no lee un ejercicio de otro profesional');
-- No escribe nada
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Hack') $$,
  '42501', 'new row violates row-level security policy for table "plans"', 'cli-a no crea planes a nombre de su profesional'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name) values ('44444444-4444-4444-8444-444444444444', 'diet', 'Hack') $$,
  '23503', 'insert or update on table "plans" violates foreign key constraint "plans_professional_id_fkey"', 'cli-a no crea planes: no es profesional'
);
select lives_ok($$ update public.plans set name = 'Hack' $$, 'cli-a intenta editar sus planes: no falla, no toca nada');
select lives_ok($$ delete from public.plans $$, 'cli-a intenta borrar sus planes: no falla, no borra nada');
select throws_ok(
  $$ insert into public.plan_days (plan_id, position) values ('10000000-0000-4000-8000-000000000010', 9) $$,
  '42501', 'new row violates row-level security policy for table "plan_days"', 'cli-a no añade días a su plan'
);
select lives_ok($$ update public.plan_days set name = 'Hack' $$, 'cli-a intenta editar días: no falla, no toca nada');
select lives_ok($$ delete from public.plan_days $$, 'cli-a intenta borrar días: no falla, no borra nada');
select throws_ok(
  $$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-000000000001', 9, 'snack') $$,
  '42501', 'new row violates row-level security policy for table "diet_meals"', 'cli-a no añade comidas a su plan'
);
select lives_ok($$ update public.diet_meals set label = 'Hack' $$, 'cli-a intenta editar comidas: no falla, no toca nada');
select lives_ok($$ delete from public.diet_meals $$, 'cli-a intenta borrar comidas: no falla, no borra nada');
select throws_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-000000000001', 9, 'f0000000-0000-4000-8000-000000000011', 10) $$,
  '42501', 'food not available', 'cli-a no añade ítems: no ve el catálogo'
);
select lives_ok($$ update public.diet_meal_items set quantity_g = 1 $$, 'cli-a intenta editar ítems: no falla, no toca nada');
select lives_ok($$ delete from public.diet_meal_items $$, 'cli-a intenta borrar ítems: no falla, no borra nada');
select throws_ok(
  $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 9, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10) $$,
  '42501', 'new row violates row-level security policy for table "routine_exercises"', 'cli-a no añade ejercicios a su rutina'
);
select lives_ok($$ update public.routine_exercises set sets = 20 $$, 'cli-a intenta editar ejercicios: no falla, no toca nada');
select lives_ok($$ delete from public.routine_exercises $$, 'cli-a intenta borrar ejercicios: no falla, no borra nada');
select pg_temp.act_reset();

-- Nada cambió por los intentos de cli-a
select is((select count(*) from public.plans), 8::bigint, 'siguen los 8 planes del montaje');
select is((select count(*) from public.plan_days), 7::bigint, 'siguen los 7 días');
select is((select count(*) from public.diet_meals), 4::bigint, 'siguen las 4 comidas');
select is((select count(*) from public.diet_meal_items), 3::bigint, 'siguen los 3 ítems');
select is((select count(*) from public.routine_exercises), 3::bigint, 'siguen los 3 ejercicios de rutina');
select is((select count(*) from public.plans where name = 'Hack'), 0::bigint, 'ningún plan cambió de nombre');
select is((select kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000001'), 195.00::numeric, 'ningún ítem cambió de cantidad');

-- cli-b ve lo suyo y nada de cli-a ------------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select is((select count(*) from public.plans), 1::bigint, 'cli-b ve su único plan');
select results_eq($$ select id from public.plans order by 1 $$, $$ select private.my_visible_plan_ids() order by 1 $$, 'plans y my_visible_plan_ids dicen lo mismo para cli-b');
select is((select count(*) from public.plan_days) + (select count(*) from public.diet_meals) + (select count(*) from public.diet_meal_items), 3::bigint, 'y su día, su comida y su ítem');
select is((select count(*) from public.routine_exercises), 0::bigint, 'cli-b no ve ejercicios de rutina ajenos');
select is((select count(*) from public.exercises), 0::bigint, 'cli-b no lee ningún ejercicio (su plan es una dieta)');
select pg_temp.act_reset();

-- Un cliente con un vínculo solo pendiente con pro-a (9999…)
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

-- pro-a: lectura -------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is((select count(*) from public.plans), 6::bigint, 'pro-a ve su plantilla y sus 5 planes de cli-a (también borradores y el archivado)');
select is_empty($$ select 1 from public.plans where id in ('10000000-0000-4000-8000-000000000110', '10000000-0000-4000-8000-000000000201') $$, 'pro-a no ve los planes de pro-b ni la plantilla de otro profesional');
select results_eq($$ select id from public.plans order by 1 $$, $$ select private.my_visible_plan_ids() order by 1 $$, 'plans y my_visible_plan_ids dicen lo mismo para pro-a');
select is((select count(*) from public.plan_days), 6::bigint, 'pro-a ve los días de sus planes');
select is((select count(*) from public.diet_meals), 3::bigint, 'pro-a ve las comidas de sus planes');
select is((select count(*) from public.diet_meal_items), 2::bigint, 'pro-a ve los ítems de sus planes');
select is((select count(*) from public.routine_exercises), 3::bigint, 'pro-a ve los ejercicios de rutina de sus planes');
select is_empty($$ select 1 from public.plan_days where id = '20000000-0000-4000-8000-000000000011' $$, 'pro-a no ve el día de un plan de pro-b');
select is_empty($$ select 1 from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000011' $$, 'pro-a no ve los ítems de un plan de pro-b');
select is((select count(*) from public.exercises), 3::bigint, 'pro-a sigue viendo el catálogo: 2 globales y el suyo');

-- pro-a: planes -------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.plans (professional_id, kind, name) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Plantilla nueva') $$,
  'pro-a crea una plantilla'
);
select results_eq(
  $$ select status::text collate "default", version, published_at is null, source_template_id is null from public.plans where id = pg_temp.plan_named('Plantilla nueva') $$,
  $$ values ('draft'::text, 1, true, true) $$,
  'un plan nuevo es un borrador, en versión 1, sin publicar y sin plantilla de origen'
);
select lives_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina nueva') $$,
  'pro-a crea un plan para su cliente vinculado'
);
select lives_ok(
  $$ with i as (insert into public.plans (professional_id, kind, name) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Plantilla returning') returning id) select id from i $$,
  'pro-a crea una plantilla y recupera su id con returning'
);
select lives_ok(
  $$ with i as (insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Plan returning') returning id, status) select id, status from i $$,
  'pro-a crea un plan para su cliente y lo recupera con returning'
);
select is((select count(*) from public.plans where name in ('Plantilla returning', 'Plan returning')), 2::bigint, 'y los dos planes existen');
select lives_ok($$ delete from public.plans where name in ('Plantilla returning', 'Plan returning') $$, 'pro-a borra esos dos planes');
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555', 'diet', 'Hack') $$,
  '42501', 'new row violates row-level security policy for table "plans"', 'pro-a no crea planes para el cliente de otro profesional'
);
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '66666666-6666-4666-8666-666666666666', 'diet', 'Hack') $$,
  '42501', 'new row violates row-level security policy for table "plans"', 'pro-a no crea planes para alguien sin vínculo con él'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name) values ('22222222-2222-4222-8222-222222222222', 'diet', 'Hack') $$,
  '42501', 'new row violates row-level security policy for table "plans"', 'pro-a no crea planes a nombre de pro-b'
);
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999', 'diet', 'Hack') $$,
  '42501', 'new row violates row-level security policy for table "plans"', 'pro-a no crea planes para alguien con un vínculo solo pendiente'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, status, published_at) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Hack', 'active', now()) $$,
  '42501', 'permission denied for table plans', 'pro-a no elige el estado de un plan'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, version) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Hack', 5) $$,
  '42501', 'permission denied for table plans', 'pro-a no elige la versión'
);
select throws_ok(
  $$ insert into public.plans (professional_id, kind, name, source_template_id) values ('11111111-1111-4111-8111-111111111111', 'diet', 'Hack', '10000000-0000-4000-8000-000000000001') $$,
  '42501', 'permission denied for table plans', 'pro-a no elige la plantilla de origen'
);
select lives_ok($$ update public.plans set name = 'Dieta activa editada', kcal_target = 2100 where id = '10000000-0000-4000-8000-000000000010' $$, 'pro-a edita un plan activo');
select lives_ok($$ update public.plans set name = 'Borrador editado', description = 'Más proteína' where id = '10000000-0000-4000-8000-000000000030' $$, 'pro-a edita un borrador');
select results_eq(
  $$ select name::text collate "default", kcal_target from public.plans where id = '10000000-0000-4000-8000-000000000010' $$,
  $$ values ('Dieta activa editada'::text, 2100.0::numeric) $$,
  'la edición del plan activo se guardó'
);
select throws_ok($$ update public.plans set status = 'archived' where id = '10000000-0000-4000-8000-000000000010' $$, '42501', 'permission denied for table plans', 'pro-a no cambia el estado (lo hace la RPC)');
select throws_ok($$ update public.plans set version = 9 where id = '10000000-0000-4000-8000-000000000010' $$, '42501', 'permission denied for table plans', 'pro-a no cambia la versión');
select throws_ok($$ update public.plans set client_id = '55555555-5555-4555-8555-555555555555' where id = '10000000-0000-4000-8000-000000000030' $$, '42501', 'permission denied for table plans', 'pro-a no cambia de cliente un plan');
select throws_ok($$ update public.plans set professional_id = '22222222-2222-4222-8222-222222222222' where id = '10000000-0000-4000-8000-000000000030' $$, '42501', 'permission denied for table plans', 'pro-a no cambia de profesional un plan');
select lives_ok($$ update public.plans set name = 'Cambiado' where id in ('10000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000110', '10000000-0000-4000-8000-000000000201') $$, 'pro-a intenta editar un plan archivado, uno de pro-b y una plantilla ajena: no falla, no toca nada');
select lives_ok($$ delete from public.plans where id in ('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000110', '10000000-0000-4000-8000-000000000201') $$, 'pro-a intenta borrar un plan activo, uno archivado, uno de pro-b y una plantilla ajena: no falla, no borra nada');
select lives_ok($$ delete from public.plans where id = pg_temp.plan_named('Plantilla nueva') $$, 'pro-a borra una plantilla');
select lives_ok($$ delete from public.plans where id = pg_temp.plan_named('Rutina nueva') $$, 'pro-a borra un borrador');
select pg_temp.act_reset();
insert into public.plans (id, professional_id, kind, name, status) values ('10000000-0000-4000-8000-0000000000e2', '11111111-1111-4111-8111-111111111111', 'diet', 'Plantilla archivada de pro-a', 'archived');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.plans where id = '10000000-0000-4000-8000-0000000000e2'), 1::bigint, 'pro-a ve su plantilla archivada');
select lives_ok($$ delete from public.plans where id = '10000000-0000-4000-8000-0000000000e2' $$, 'pro-a borra una plantilla archivada');
select is((select count(*) from public.plans where id = '10000000-0000-4000-8000-0000000000e2'), 0::bigint, 'y ya no está');

-- pro-a: días -----------------------------------------------------------------------------------------------------------
select lives_ok($$ insert into public.plan_days (plan_id, position, name, weekdays) values ('10000000-0000-4000-8000-000000000030', 22, 'Martes', '{2}') $$, 'pro-a añade un día a un borrador');
select lives_ok($$ insert into public.plan_days (plan_id, position) values ('10000000-0000-4000-8000-000000000010', 25) $$, 'pro-a añade un día a un plan activo');
select throws_ok($$ insert into public.plan_days (plan_id, position) values ('10000000-0000-4000-8000-000000000040', 5) $$, '42501', 'new row violates row-level security policy for table "plan_days"', 'pro-a no añade días a un plan archivado');
select throws_ok($$ insert into public.plan_days (plan_id, position) values ('10000000-0000-4000-8000-000000000110', 5) $$, '42501', 'new row violates row-level security policy for table "plan_days"', 'pro-a no añade días al plan de pro-b');
select lives_ok($$ with i as (insert into public.plan_days (plan_id, position) values ('10000000-0000-4000-8000-000000000030', 26) returning id) select id from i $$, 'pro-a añade un día y recupera su id con returning');
select lives_ok($$ with i as (insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-000000000001', 26, 'snack') returning id, plan_id) select id, plan_id from i $$, 'pro-a añade una comida y recupera su id con returning');
select lives_ok($$ delete from public.plan_days where plan_id = '10000000-0000-4000-8000-000000000030' and position = 26 $$, 'pro-a borra ese día');
select lives_ok($$ delete from public.diet_meals where plan_day_id = '20000000-0000-4000-8000-000000000001' and position = 26 $$, 'pro-a borra esa comida');
select lives_ok($$ update public.plan_days set name = 'Martes editado' where plan_id = '10000000-0000-4000-8000-000000000030' and position = 22 $$, 'pro-a edita un día suyo');
select throws_ok($$ update public.plan_days set plan_id = '10000000-0000-4000-8000-000000000010' where plan_id = '10000000-0000-4000-8000-000000000030' and position = 22 $$, '42501', 'permission denied for table plan_days', 'pro-a no mueve un día a otro plan (plan_id no se edita)');
select lives_ok($$ update public.plan_days set name = 'Hack' where id in ('20000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000011') $$, 'pro-a intenta editar un día de un plan archivado y uno de pro-b: no falla, no toca nada');
select lives_ok($$ delete from public.plan_days where id in ('20000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000011') $$, 'pro-a intenta borrar un día de un plan archivado y uno de pro-b: no falla, no borra nada');
select lives_ok($$ delete from public.plan_days where (plan_id = '10000000-0000-4000-8000-000000000030' and position = 22) or (plan_id = '10000000-0000-4000-8000-000000000010' and position = 25) $$, 'pro-a borra los días que añadió');

-- pro-a: comidas ----------------------------------------------------------------------------------------------------------
select lives_ok($$ insert into public.diet_meals (plan_day_id, position, meal_type, label) values ('20000000-0000-4000-8000-000000000001', 20, 'snack', 'Merienda') $$, 'pro-a añade una comida a un día suyo');
select is((select plan_id from public.diet_meals where id = pg_temp.new_meal()), '10000000-0000-4000-8000-000000000010'::uuid, 'la comida lleva el plan de su día (lo copia el trigger)');
select throws_ok($$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-000000000002', 5, 'lunch') $$, '23514', 'meals only belong to diet plans', 'pro-a no añade comidas a un día de rutina');
select throws_ok($$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-000000000011', 5, 'lunch') $$, '42501', 'plan day not available', 'pro-a no añade comidas al día de pro-b');
select throws_ok($$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-0000000000ff', 5, 'lunch') $$, '42501', 'plan day not available', 'un día que no existe da el mismo error que uno ajeno (no revela qué existe)');
select throws_ok($$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-000000000004', 5, 'lunch') $$, '42501', 'new row violates row-level security policy for table "diet_meals"', 'pro-a no añade comidas a un plan archivado');
select throws_ok($$ insert into public.diet_meals (plan_id, plan_day_id, position, meal_type) values ('10000000-0000-4000-8000-000000000110', '20000000-0000-4000-8000-000000000001', 5, 'lunch') $$, '42501', 'permission denied for table diet_meals', 'pro-a no elige el plan de una comida (plan_id no se escribe)');
select lives_ok($$ update public.diet_meals set label = 'Merienda editada', meal_type = 'mid_morning' where id = pg_temp.new_meal() $$, 'pro-a edita una comida suya');
select throws_ok($$ update public.diet_meals set plan_day_id = '20000000-0000-4000-8000-000000000003' where id = pg_temp.new_meal() $$, '42501', 'permission denied for table diet_meals', 'pro-a no mueve una comida a otro día (plan_day_id no se edita)');
select lives_ok($$ update public.diet_meals set label = 'Hack' where id in ('30000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000011') $$, 'pro-a intenta editar una comida de un plan archivado y una de pro-b: no falla, no toca nada');
select lives_ok($$ delete from public.diet_meals where id in ('30000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000011') $$, 'pro-a intenta borrar una comida de un plan archivado y una de pro-b: no falla, no borra nada');

-- pro-a: ítems ------------------------------------------------------------------------------------------------------------
select lives_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values (pg_temp.new_meal(), 1, 'f0000000-0000-4000-8000-000000000011', 100) $$, 'pro-a añade un ítem con un alimento suyo');
select results_eq(
  $$ select food_name::text collate "default", kcal, protein_g, carbs_g, fat_g, fiber_g from public.diet_meal_items where meal_id = pg_temp.new_meal() and position = 1 $$,
  $$ values ('Arroz de pro-a'::text, 130.00::numeric, 2.70::numeric, 28.00::numeric, 0.30::numeric, 0.40::numeric) $$,
  'el ítem lleva la copia de nombre y macros calculada por el trigger'
);
select lives_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values (pg_temp.new_meal(), 2, 'f0000000-0000-4000-8000-000000000001', 100) $$, 'pro-a añade un ítem con un alimento del catálogo global');
select throws_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values (pg_temp.new_meal(), 3, 'f0000000-0000-4000-8000-000000000021', 100) $$, '42501', 'food not available', 'pro-a no usa un alimento de pro-b (y no lee sus macros)');
select throws_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values (pg_temp.new_meal(), 3, 'f0000000-0000-4000-8000-0000000000ff', 100) $$, '42501', 'food not available', 'un alimento que no existe da el mismo error que uno ajeno (no revela qué existe)');
select throws_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g, kcal) values (pg_temp.new_meal(), 3, 'f0000000-0000-4000-8000-000000000011', 100, 1) $$, '42501', 'permission denied for table diet_meal_items', 'pro-a no escribe los macros de un ítem');
select throws_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g, food_name) values (pg_temp.new_meal(), 3, 'f0000000-0000-4000-8000-000000000011', 100, 'Otro') $$, '42501', 'permission denied for table diet_meal_items', 'pro-a no escribe el nombre copiado de un ítem');
select throws_ok($$ insert into public.diet_meal_items (meal_id, position, quantity_g) values (pg_temp.new_meal(), 3, 100) $$, '23502', 'null value in column "food_name" of relation "diet_meal_items" violates not-null constraint', 'pro-a no crea un ítem sin alimento (la copia no la puede escribir)');
select throws_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g, portion_id) values (pg_temp.new_meal(), 3, 'f0000000-0000-4000-8000-000000000011', 100, '90000000-0000-4000-8000-000000000002') $$, '23514', 'portion does not belong to the food', 'pro-a no usa la ración de un alimento de pro-b');
select throws_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-000000000011', 3, 'f0000000-0000-4000-8000-000000000011', 100) $$, '42501', 'meal not available', 'pro-a no añade ítems a la comida de pro-b');
select throws_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-000000000004', 3, 'f0000000-0000-4000-8000-000000000011', 100) $$, '42501', 'new row violates row-level security policy for table "diet_meal_items"', 'pro-a no añade ítems a un plan archivado');
select lives_ok($$ update public.diet_meal_items set quantity_g = 200 where meal_id = pg_temp.new_meal() and position = 1 $$, 'pro-a cambia la cantidad de un ítem');
select is((select kcal from public.diet_meal_items where meal_id = pg_temp.new_meal() and position = 1), 260.00::numeric, 'y los macros se recalculan (130 kcal × 2)');
select throws_ok($$ update public.diet_meal_items set food_id = 'f0000000-0000-4000-8000-000000000021' where meal_id = pg_temp.new_meal() and position = 1 $$, '42501', 'food not available', 'pro-a no cambia un ítem a un alimento de pro-b');
select throws_ok($$ update public.diet_meal_items set kcal = 1 where meal_id = pg_temp.new_meal() and position = 1 $$, '42501', 'permission denied for table diet_meal_items', 'pro-a no edita los macros de un ítem');
select throws_ok($$ update public.diet_meal_items set meal_id = '30000000-0000-4000-8000-000000000003' where meal_id = pg_temp.new_meal() and position = 1 $$, '42501', 'permission denied for table diet_meal_items', 'pro-a no mueve un ítem a otra comida (meal_id no se edita)');
select lives_ok($$ update public.diet_meal_items set quantity_g = 1 where id = '40000000-0000-4000-8000-000000000011' $$, 'pro-a intenta editar el ítem de pro-b: no falla, no toca nada');
select lives_ok($$ delete from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000011' $$, 'pro-a intenta borrar el ítem de pro-b: no falla, no borra nada');
select lives_ok($$ delete from public.diet_meals where id = pg_temp.new_meal() $$, 'pro-a borra una comida suya y, con ella, sus ítems');
select is((select count(*) from public.diet_meal_items where plan_id = '10000000-0000-4000-8000-000000000010'), 1::bigint, 'los ítems de la comida borrada ya no están (queda el del montaje)');

-- pro-a: ejercicios de rutina -----------------------------------------------------------------------------------------------
select lives_ok($$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 23, 'e0000000-0000-4000-8000-000000000001', 3, 8, 12) $$, 'pro-a añade un ejercicio global a su rutina');
select is((select exercise_name from public.routine_exercises where plan_day_id = '20000000-0000-4000-8000-000000000002' and position = 23), 'Sentadilla', 'la fila lleva el nombre copiado');
select lives_ok($$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000005', 24, 'e0000000-0000-4000-8000-000000000011', 3, 8, 12) $$, 'pro-a añade un ejercicio suyo a una rutina en borrador');
select throws_ok($$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000002', 4, 'e0000000-0000-4000-8000-000000000021', 3, 8, 12) $$, '42501', 'exercise not available', 'pro-a no usa un ejercicio de pro-b');
select throws_ok($$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000001', 4, 'e0000000-0000-4000-8000-000000000001', 3, 8, 12) $$, '23514', 'exercises only belong to routine plans', 'pro-a no añade ejercicios a un día de dieta');
select throws_ok($$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max, exercise_name) values ('20000000-0000-4000-8000-000000000002', 4, 'e0000000-0000-4000-8000-000000000001', 3, 8, 12, 'Otro') $$, '42501', 'permission denied for table routine_exercises', 'pro-a no escribe el nombre copiado de un ejercicio');
select throws_ok($$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000011', 4, 'e0000000-0000-4000-8000-000000000001', 3, 8, 12) $$, '42501', 'plan day not available', 'pro-a no añade ejercicios al día de pro-b');
select lives_ok($$ update public.routine_exercises set sets = 5, rest_seconds = 90 where plan_day_id = '20000000-0000-4000-8000-000000000002' and position = 23 $$, 'pro-a edita un ejercicio de su rutina');
select throws_ok($$ update public.routine_exercises set exercise_id = 'e0000000-0000-4000-8000-000000000021' where plan_day_id = '20000000-0000-4000-8000-000000000002' and position = 23 $$, '42501', 'exercise not available', 'pro-a no cambia un ejercicio al de pro-b');
select lives_ok($$ update public.routine_exercises set exercise_id = 'e0000000-0000-4000-8000-000000000002' where plan_day_id = '20000000-0000-4000-8000-000000000002' and position = 23 $$, 'pro-a cambia un ejercicio a otro global');
select is((select exercise_name from public.routine_exercises where plan_day_id = '20000000-0000-4000-8000-000000000002' and position = 23), 'Remo', 'y se copia el nombre del nuevo');
select lives_ok($$ delete from public.routine_exercises where (plan_day_id = '20000000-0000-4000-8000-000000000002' and position = 23) or (plan_day_id = '20000000-0000-4000-8000-000000000005' and position = 24) $$, 'pro-a borra los ejercicios que añadió');
select pg_temp.act_reset();

-- Lo que pro-a intentó tocar sigue igual (como postgres)
select is((select count(*) from public.plans where name = 'Cambiado' or name = 'Hack'), 0::bigint, 'ningún plan ajeno ni archivado cambió de nombre');
select is((select count(*) from public.plans), 8::bigint, 'siguen los 8 planes del montaje (nada de lo ajeno se borró)');
select is((select kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000011'), 100.00::numeric, 'el ítem de pro-b sigue igual');
select is((select count(*) from public.plan_days where name = 'Hack'), 0::bigint, 'ningún día ajeno cambió de nombre');
select is((select count(*) from public.plan_days), 7::bigint, 'siguen los 7 días del montaje');
select is((select count(*) from public.diet_meals where label = 'Hack'), 0::bigint, 'ninguna comida ajena cambió');
select is((select count(*) from public.diet_meals), 4::bigint, 'siguen las 4 comidas del montaje');

-- Segunda capa: aunque se concediera update(plan_id), las políticas impiden mover una fila a un plan que pro-a ve pero no
-- puede editar (el archivado). Se concede dentro de la transacción y se retira después.
grant update (plan_id) on public.plan_days, public.diet_meals, public.diet_meal_items, public.routine_exercises to authenticated;
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ update public.plan_days set plan_id = '10000000-0000-4000-8000-000000000040' where id = '20000000-0000-4000-8000-000000000003' $$,
  '42501', 'new row violates row-level security policy for table "plan_days"', 'con update(plan_id) concedido, la política impide mover un día a un plan archivado'
);
select throws_ok(
  $$ update public.diet_meals set plan_id = '10000000-0000-4000-8000-000000000040' where id = '30000000-0000-4000-8000-000000000003' $$,
  '42501', 'new row violates row-level security policy for table "diet_meals"', 'con update(plan_id) concedido, la política impide mover una comida a un plan archivado'
);
select throws_ok(
  $$ update public.diet_meal_items set plan_id = '10000000-0000-4000-8000-000000000040' where id = '40000000-0000-4000-8000-000000000003' $$,
  '42501', 'new row violates row-level security policy for table "diet_meal_items"', 'con update(plan_id) concedido, la política impide mover un ítem a un plan archivado'
);
select throws_ok(
  $$ update public.routine_exercises set plan_id = '10000000-0000-4000-8000-000000000040' where id = '50000000-0000-4000-8000-000000000005' $$,
  '42501', 'new row violates row-level security policy for table "routine_exercises"', 'con update(plan_id) concedido, la política impide mover un ejercicio a un plan archivado'
);
select pg_temp.act_reset();
revoke update (plan_id) on public.plan_days, public.diet_meals, public.diet_meal_items, public.routine_exercises from authenticated;

-- pro-b y pro-sin-vínculo -----------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select is((select count(*) from public.plans), 1::bigint, 'pro-b ve su único plan');
select results_eq($$ select id from public.plans order by 1 $$, $$ select private.my_visible_plan_ids() order by 1 $$, 'plans y my_visible_plan_ids dicen lo mismo para pro-b');
select is((select count(*) from public.plan_days) + (select count(*) from public.diet_meals) + (select count(*) from public.diet_meal_items), 3::bigint, 'y su día, su comida y su ítem');
select is((select count(*) from public.routine_exercises), 0::bigint, 'pro-b no ve ejercicios de rutina de pro-a');
select is((select count(*) from public.exercises), 3::bigint, 'pro-b ve el catálogo: 2 globales y el suyo');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.plans), 1::bigint, 'pro-sin-vínculo ve su plantilla');
select results_eq($$ select id from public.plans order by 1 $$, $$ select private.my_visible_plan_ids() order by 1 $$, 'plans y my_visible_plan_ids dicen lo mismo para pro-sin-vínculo');
select is((select count(*) from public.plan_days), 0::bigint, 'pro-sin-vínculo no ve días ajenos');
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444', 'diet', 'Hack') $$,
  '42501', 'new row violates row-level security policy for table "plans"', 'pro-sin-vínculo no crea planes para el cliente de pro-a'
);
select lives_ok(
  $$ insert into public.plans (professional_id, kind, name) values ('33333333-3333-4333-8333-333333333333', 'routine', 'Su plantilla') $$,
  'pro-sin-vínculo crea una plantilla (no necesita clientes)'
);
select pg_temp.act_reset();

-- Si termina el vínculo, el profesional pierde los planes del cliente; el cliente conserva los suyos
update public.client_links set status = 'ended', ended_at = now(), ended_by = '11111111-1111-4111-8111-111111111111' where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
select pg_temp.act_as('pro_a');
select is((select count(*) from public.plans), 1::bigint, 'tras terminar el vínculo, pro-a solo ve su plantilla');
select is((select count(*) from public.plan_days), 1::bigint, 'y el día de la plantilla');
select is((select count(*) from public.diet_meal_items) + (select count(*) from public.routine_exercises), 0::bigint, 'pero ningún ítem ni ejercicio del cliente');
select throws_ok($$ insert into public.plan_days (plan_id, position) values ('10000000-0000-4000-8000-000000000010', 7) $$, '42501', 'new row violates row-level security policy for table "plan_days"', 'pro-a ya no añade días al plan del cliente');
select lives_ok($$ update public.plans set name = 'Hack' where id = '10000000-0000-4000-8000-000000000010' $$, 'ni edita el plan del cliente: no falla, no toca nada');
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Hack') $$,
  '42501', 'new row violates row-level security policy for table "plans"', 'ni crea planes nuevos para él'
);
select lives_ok($$ insert into public.plan_days (plan_id, position) values ('10000000-0000-4000-8000-000000000001', 2) $$, 'pero sigue editando sus plantillas');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.plans), 3::bigint, 'cli-a conserva sus 3 planes aunque termine el vínculo');
select is((select count(*) from public.exercises), 2::bigint, 'y la lectura de los ejercicios de esos planes');
select pg_temp.act_reset();

-- Cambio de profesional: cli-a termina con pro-a y se vincula con pro-b
insert into public.client_links (professional_id, client_id, status, started_at) values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', now());
select pg_temp.act_as('pro_b');
select lives_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta de pro-b') $$,
  'pro-b crea un plan para cli-a, su nuevo cliente'
);
select is((select count(*) from public.plans), 2::bigint, 'pro-b ve el plan de cli-b y el nuevo');
select is_empty($$ select 1 from public.plans where professional_id = '11111111-1111-4111-8111-111111111111' $$, 'pro-b no ve nada de los planes de pro-a');
select is((select count(*) from public.plan_days) + (select count(*) from public.diet_meals) + (select count(*) from public.routine_exercises), 2::bigint, 'ni sus días, comidas ni ejercicios (solo el día y la comida de cli-b)');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.plans), 3::bigint, 'cli-a sigue viendo los 3 planes publicados de pro-a, y no el borrador de pro-b');
select pg_temp.act_reset();
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name, status, published_at) values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina de pro-b', 'active', now()) $$,
  '23505', 'duplicate key value violates unique constraint "plans_one_active_per_client_kind"', 'el plan activo de pro-a sigue siendo el vigente: pro-b no activa otro del mismo tipo hasta que se archive (lo hará publish_plan)'
);

select * from finish();
rollback;

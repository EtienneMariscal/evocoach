-- Migración 006 (T1.12): RPC de planes (assign_template, duplicate_plan, publish_plan).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   alimentos:  f…01 global · f…11 de pro-a · f…21 de pro-b          ración: 9…01 de f…11
--   ejercicios: e…01 global · e…11 de pro-a · e…21 de pro-b
--   planes:     1…01 plantilla de dieta de pro-a (2 días, 3 comidas, 4 ítems) · 1…02 plantilla de rutina de pro-a (1 día, 2
--               ejercicios) · 1…10 dieta activa de cli-a · 1…20 rutina activa de cli-a · 1…30 dieta en borrador de cli-a
--               (con contenido) · 1…31 dieta en borrador sin días · 1…32 dieta con día y comida sin ítems · 1…33 rutina con día
--               sin ejercicios · 1…40 dieta archivada de cli-a · 1…110 dieta activa de cli-b · 1…201 plantilla de pro-b
begin;

\ir support/harness.psql

select plan(137);

select pg_temp.setup_actors();

-- Para guardar el id que devuelve una RPC y comparar después
create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Filas de un plan, sin ids, para comparar un original con su copia
create function pg_temp.day_rows(p_plan uuid) returns table (pos integer, name text, weekdays text)
language sql stable as $f$
  select d.position, d.name, d.weekdays::text from public.plan_days d where d.plan_id = p_plan
$f$;
create function pg_temp.meal_rows(p_plan uuid) returns table (dpos integer, pos integer, meal_type text, label text, time_hint text, notes text)
language sql stable as $f$
  select d.position, m.position, m.meal_type::text, m.label, m.time_hint, m.notes
  from public.diet_meals m join public.plan_days d on d.id = m.plan_day_id where m.plan_id = p_plan
$f$;
create function pg_temp.item_rows(p_plan uuid)
returns table (dpos integer, mpos integer, ipos integer, food_id uuid, quantity_g numeric, portion_id uuid, notes text, food_name text,
               kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric)
language sql stable as $f$
  select d.position, m.position, i.position, i.food_id, i.quantity_g, i.portion_id, i.notes, i.food_name,
         i.kcal, i.protein_g, i.carbs_g, i.fat_g, i.fiber_g
  from public.diet_meal_items i
  join public.diet_meals m on m.id = i.meal_id
  join public.plan_days d on d.id = m.plan_day_id
  where i.plan_id = p_plan
$f$;
create function pg_temp.exercise_rows(p_plan uuid)
returns table (dpos integer, pos integer, exercise_id uuid, exercise_name text, sets integer, reps_min integer, reps_max integer,
               rest_seconds integer, target_rpe numeric, notes text)
language sql stable as $f$
  select d.position, r.position, r.exercise_id, r.exercise_name, r.sets, r.reps_min, r.reps_max, r.rest_seconds, r.target_rpe, r.notes
  from public.routine_exercises r join public.plan_days d on d.id = r.plan_day_id where r.plan_id = p_plan
$f$;

insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source, source_ref)
values
  ('f0000000-0000-4000-8000-000000000001', null, 'Pechuga de pollo', 110, 23, 0, 1.5, null, 'bedca', 'B001'),
  ('f0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Arroz de pro-a', 130, 2.7, 28, 0.3, 0.4, 'custom', null),
  ('f0000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'Arroz de pro-b', 100, 10, 10, 10, null, 'custom', null);
insert into public.food_portions (id, food_id, label, grams)
values ('90000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000011', '1 cucharada', 15);
insert into public.exercises (id, owner_id, name, source, source_ref)
values
  ('e0000000-0000-4000-8000-000000000001', null, 'Sentadilla', 'seed', 'S001'),
  ('e0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Press de pro-a', 'custom', null),
  ('e0000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'Press de pro-b', 'custom', null);

insert into public.plans (id, professional_id, client_id, kind, name, description, status, published_at, starts_on, kcal_target, protein_target_g, carbs_target_g, fat_target_g)
values
  ('10000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', null, 'diet', 'Plantilla dieta', 'Base', 'draft', null, null, 2000, 150, 220, 60),
  ('10000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', null, 'routine', 'Plantilla rutina', null, 'draft', null, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000010', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta activa', null, 'active', now() - interval '10 days', current_date - 10, 1800, null, null, null),
  ('10000000-0000-4000-8000-000000000020', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina activa', null, 'active', now() - interval '10 days', current_date - 10, null, null, null, null),
  ('10000000-0000-4000-8000-000000000030', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta en borrador', null, 'draft', null, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000031', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Borrador sin días', null, 'draft', null, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000032', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Borrador sin ítems', null, 'draft', null, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000033', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Borrador sin ejercicios', null, 'draft', null, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000040', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta archivada', null, 'archived', now() - interval '60 days', null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000110', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta de cli-b', null, 'active', now(), current_date, null, null, null, null),
  ('10000000-0000-4000-8000-000000000201', '22222222-2222-4222-8222-222222222222', null, 'diet', 'Plantilla de pro-b', null, 'draft', null, null, null, null, null, null);

insert into public.plan_days (id, plan_id, position, name, weekdays)
values
  ('20000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000001', 1, 'Lunes', array[1]::smallint[]),
  ('20000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000001', 2, 'Martes', null),
  ('20000000-0000-4000-8000-000000000201', '10000000-0000-4000-8000-000000000002', 1, 'Pierna', array[1, 3]::smallint[]),
  ('20000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000010', 1, 'Día', null),
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000020', 1, 'Día', null),
  ('20000000-0000-4000-8000-000000000030', '10000000-0000-4000-8000-000000000030', 1, 'Día', null),
  ('20000000-0000-4000-8000-000000000032', '10000000-0000-4000-8000-000000000032', 1, 'Día', null),
  ('20000000-0000-4000-8000-000000000033', '10000000-0000-4000-8000-000000000033', 1, 'Día', null),
  ('20000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000040', 1, 'Día', null),
  ('20000000-0000-4000-8000-000000000110', '10000000-0000-4000-8000-000000000110', 1, 'Día', null),
  ('20000000-0000-4000-8000-000000000210', '10000000-0000-4000-8000-000000000201', 1, 'Día', null);

insert into public.diet_meals (id, plan_day_id, position, meal_type, label, time_hint, notes)
values
  ('30000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000101', 1, 'breakfast', 'Desayuno', '08:00', 'Con prisa'),
  ('30000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000101', 2, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000102', 1, 'dinner', null, null, null),
  ('30000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000010', 1, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000030', '20000000-0000-4000-8000-000000000030', 1, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000032', '20000000-0000-4000-8000-000000000032', 1, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000110', '20000000-0000-4000-8000-000000000110', 1, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000210', '20000000-0000-4000-8000-000000000210', 1, 'lunch', null, null, null);

insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g, portion_id, notes)
values
  ('40000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000101', 1, 'f0000000-0000-4000-8000-000000000011', 150, '90000000-0000-4000-8000-000000000001', 'sin sal'),
  ('40000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000101', 2, 'f0000000-0000-4000-8000-000000000001', 200, null, null),
  ('40000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000102', 1, 'f0000000-0000-4000-8000-000000000011', 100, null, null),
  ('40000000-0000-4000-8000-000000000104', '30000000-0000-4000-8000-000000000103', 1, 'f0000000-0000-4000-8000-000000000001', 50, null, null),
  ('40000000-0000-4000-8000-000000000010', '30000000-0000-4000-8000-000000000010', 1, 'f0000000-0000-4000-8000-000000000001', 100, null, null),
  ('40000000-0000-4000-8000-000000000030', '30000000-0000-4000-8000-000000000030', 1, 'f0000000-0000-4000-8000-000000000011', 120, null, null),
  ('40000000-0000-4000-8000-000000000110', '30000000-0000-4000-8000-000000000110', 1, 'f0000000-0000-4000-8000-000000000021', 100, null, null),
  ('40000000-0000-4000-8000-000000000210', '30000000-0000-4000-8000-000000000210', 1, 'f0000000-0000-4000-8000-000000000021', 100, null, null);

insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max, rest_seconds, target_rpe, notes)
values
  ('50000000-0000-4000-8000-000000000201', '20000000-0000-4000-8000-000000000201', 1, 'e0000000-0000-4000-8000-000000000001', 4, 8, 10, 90, 8.5, 'Profundidad'),
  ('50000000-0000-4000-8000-000000000202', '20000000-0000-4000-8000-000000000201', 2, 'e0000000-0000-4000-8000-000000000011', 3, 10, 12, null, null, null),
  ('50000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000020', 1, 'e0000000-0000-4000-8000-000000000001', 3, 8, 8, null, null, null);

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

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'assign_template', array['uuid', 'uuid', 'date'], 'existe public.assign_template');
select has_function('public', 'duplicate_plan', array['uuid', 'text'], 'existe public.duplicate_plan');
select has_function('public', 'publish_plan', array['uuid'], 'existe public.publish_plan');
select has_function('private', 'assign_template', array['uuid', 'uuid', 'date'], 'existe private.assign_template');
select has_function('private', 'duplicate_plan', array['uuid', 'text'], 'existe private.duplicate_plan');
select has_function('private', 'publish_plan', array['uuid'], 'existe private.publish_plan');
select has_function('private', 'copy_plan_tree', array['uuid', 'uuid'], 'existe private.copy_plan_tree');

-- EXECUTE: las RPC públicas y su lógica, solo para authenticated (la lógica porque la llama la capa pública con los permisos
-- de quien llama); la auxiliar de copia, para nadie
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('assign_template', 'duplicate_plan', 'publish_plan'))
       or (n.nspname = 'private' and p.proname in ('assign_template', 'duplicate_plan', 'publish_plan', 'copy_plan_tree'))
    order by 1, 2
  $$,
  $$
    values
      ('private', 'assign_template', false, true, false),
      ('private', 'copy_plan_tree', false, false, false),
      ('private', 'duplicate_plan', false, true, false),
      ('private', 'publish_plan', false, true, false),
      ('public', 'assign_template', false, true, false),
      ('public', 'duplicate_plan', false, true, false),
      ('public', 'publish_plan', false, true, false)
  $$,
  'EXECUTE de las RPC de planes'
);
-- La capa pública no eleva privilegios; la lógica sí, con search_path vacío; la copia corre con los permisos del dueño que la llama
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default", p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('assign_template', 'duplicate_plan', 'publish_plan'))
       or (n.nspname = 'private' and p.proname in ('assign_template', 'duplicate_plan', 'publish_plan', 'copy_plan_tree'))
    order by 1, 2
  $$,
  $$
    values
      ('private', 'assign_template', true, 'search_path=""'),
      ('private', 'copy_plan_tree', false, 'search_path=""'),
      ('private', 'duplicate_plan', true, 'search_path=""'),
      ('private', 'publish_plan', true, 'search_path=""'),
      ('public', 'assign_template', false, 'search_path=""'),
      ('public', 'duplicate_plan', false, 'search_path=""'),
      ('public', 'publish_plan', false, 'search_path=""')
  $$,
  'las funciones públicas son SECURITY INVOKER y la lógica, SECURITY DEFINER; todas con search_path vacío'
);

-- anon no ejecuta ninguna -------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444') $$, '42501', 'permission denied for function assign_template', 'anon no ejecuta assign_template');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000001') $$, '42501', 'permission denied for function duplicate_plan', 'anon no ejecuta duplicate_plan');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000030') $$, '42501', 'permission denied for function publish_plan', 'anon no ejecuta publish_plan');
select pg_temp.act_reset();

-- Quien no es profesional no puede -------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'un cliente no asigna plantillas');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000010') $$, '42501', 'forbidden', 'un cliente no duplica ni su propio plan');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000030') $$, '42501', 'forbidden', 'un cliente no publica planes');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'quien no ha completado el alta no asigna plantillas');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000030') $$, '42501', 'forbidden', 'ni publica planes');
select pg_temp.act_reset();

-- Una sesión sin usuario en el JWT tampoco puede
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'sin usuario en el JWT no se asignan plantillas');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'ni se duplican planes');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000030') $$, '42501', 'forbidden', 'ni se publican');
reset role;

-- assign_template -----------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ insert into pg_temp.ids select 'assign_diet', public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', date '2026-12-07') $$,
  'pro-a asigna su plantilla de dieta a cli-a'
);
select results_eq(
  $$
    select kind::text collate "default", name::text collate "default", description::text collate "default", status::text collate "default",
           professional_id, client_id, source_template_id, starts_on, ends_on, version, published_at is null,
           kcal_target, protein_target_g, carbs_target_g, fat_target_g
    from public.plans where id = pg_temp.id_of('assign_diet')
  $$,
  $$
    values (
      'diet', 'Plantilla dieta', 'Base', 'draft',
      '11111111-1111-4111-8111-111111111111'::uuid, '44444444-4444-4444-8444-444444444444'::uuid,
      '10000000-0000-4000-8000-000000000001'::uuid, date '2026-12-07', null::date, 1, true,
      2000.0::numeric, 150.0::numeric, 220.0::numeric, 60.0::numeric
    )
  $$,
  'el plan nuevo es un borrador de cli-a, con la plantilla de origen, las fechas y los objetivos'
);
select pg_temp.act_reset();
select results_eq($$ select * from pg_temp.day_rows(pg_temp.id_of('assign_diet')) order by 1 $$, $$ select * from pg_temp.day_rows('10000000-0000-4000-8000-000000000001') order by 1 $$, 'los días se copian (posición, nombre y días de la semana)');
select results_eq($$ select * from pg_temp.meal_rows(pg_temp.id_of('assign_diet')) order by 1, 2 $$, $$ select * from pg_temp.meal_rows('10000000-0000-4000-8000-000000000001') order by 1, 2 $$, 'las comidas se copian (tipo, etiqueta, hora y notas)');
select results_eq($$ select * from pg_temp.item_rows(pg_temp.id_of('assign_diet')) order by 1, 2, 3 $$, $$ select * from pg_temp.item_rows('10000000-0000-4000-8000-000000000001') order by 1, 2, 3 $$, 'los ítems se copian con alimento, cantidad, ración, notas y macros');
select is((select count(*) from public.plan_days where plan_id = pg_temp.id_of('assign_diet')), 2::bigint, 'la copia tiene 2 días');
select is((select count(*) from public.diet_meals where plan_id = pg_temp.id_of('assign_diet')), 3::bigint, 'la copia tiene 3 comidas');
select is((select count(*) from public.diet_meal_items where plan_id = pg_temp.id_of('assign_diet')), 4::bigint, 'la copia tiene 4 ítems');
select is(
  (select count(*) from public.plan_days where plan_id = pg_temp.id_of('assign_diet') and id in (select id from public.plan_days where plan_id = '10000000-0000-4000-8000-000000000001')),
  0::bigint,
  'los días de la copia tienen ids nuevos'
);
select is(
  (select portion_id from public.diet_meal_items where plan_id = pg_temp.id_of('assign_diet') and quantity_g = 150),
  '90000000-0000-4000-8000-000000000001'::uuid,
  'la ración se conserva mientras siga siendo del alimento'
);

-- La copia y la plantilla son independientes
select pg_temp.act_as('pro_a');
select lives_ok($$ update public.plan_days set name = 'Editado en la plantilla' where id = '20000000-0000-4000-8000-000000000101' $$, 'pro-a edita un día de la plantilla');
select lives_ok($$ update public.plan_days set name = 'Editado en la copia' where plan_id = pg_temp.id_of('assign_diet') and position = 2 $$, 'pro-a edita un día de la copia');
select lives_ok($$ delete from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000104' $$, 'pro-a borra un ítem de la plantilla');
select pg_temp.act_reset();
select is((select name from public.plan_days where plan_id = pg_temp.id_of('assign_diet') and position = 1), 'Lunes', 'editar la plantilla no cambia la copia');
select is((select name from public.plan_days where id = '20000000-0000-4000-8000-000000000102'), 'Martes', 'editar la copia no cambia la plantilla');
select is((select count(*) from public.diet_meal_items where plan_id = pg_temp.id_of('assign_diet')), 4::bigint, 'borrar un ítem de la plantilla no borra el de la copia');
-- Se restaura la plantilla para las pruebas siguientes
update public.plan_days set name = 'Lunes' where id = '20000000-0000-4000-8000-000000000101';
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g) values ('40000000-0000-4000-8000-000000000104', '30000000-0000-4000-8000-000000000103', 1, 'f0000000-0000-4000-8000-000000000001', 50);

-- Rutina: ejercicios con series, repeticiones, descanso y RPE
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ insert into pg_temp.ids select 'assign_routine', public.assign_template('10000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444') $$,
  'pro-a asigna su plantilla de rutina (sin fecha de inicio: el parámetro es opcional)'
);
select is((select starts_on from public.plans where id = pg_temp.id_of('assign_routine')), null::date, 'sin fecha de inicio, el plan se queda sin ella');
select pg_temp.act_reset();
select results_eq($$ select * from pg_temp.day_rows(pg_temp.id_of('assign_routine')) order by 1 $$, $$ select * from pg_temp.day_rows('10000000-0000-4000-8000-000000000002') order by 1 $$, 'el día de la rutina se copia');
select results_eq($$ select * from pg_temp.exercise_rows(pg_temp.id_of('assign_routine')) order by 1, 2 $$, $$ select * from pg_temp.exercise_rows('10000000-0000-4000-8000-000000000002') order by 1, 2 $$, 'los ejercicios se copian con nombre, series, repeticiones, descanso, RPE y notas');

-- Casos de borde de la copia: alimento y ejercicio borrados del catálogo, ración sin resolver y catálogo cambiado
insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('f0000000-0000-4000-8000-0000000000a1', '11111111-1111-4111-8111-111111111111', 'Temporal', 200, 10, 20, 5);
insert into public.food_portions (id, food_id, label, grams) values ('90000000-0000-4000-8000-0000000000a1', 'f0000000-0000-4000-8000-000000000011', 'efímera', 30);
insert into public.exercises (id, owner_id, name) values ('e0000000-0000-4000-8000-0000000000a1', '11111111-1111-4111-8111-111111111111', 'Temporal');
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g) values ('40000000-0000-4000-8000-0000000000a1', '30000000-0000-4000-8000-000000000102', 5, 'f0000000-0000-4000-8000-0000000000a1', 50);
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g, portion_id) values ('40000000-0000-4000-8000-0000000000a2', '30000000-0000-4000-8000-000000000102', 6, 'f0000000-0000-4000-8000-000000000011', 30, '90000000-0000-4000-8000-0000000000a1');
insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('50000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-000000000201', 5, 'e0000000-0000-4000-8000-0000000000a1', 3, 8, 10);
delete from public.foods where id = 'f0000000-0000-4000-8000-0000000000a1';
delete from public.food_portions where id = '90000000-0000-4000-8000-0000000000a1';
delete from public.exercises where id = 'e0000000-0000-4000-8000-0000000000a1';
update public.foods set kcal_100g = 999 where id = 'f0000000-0000-4000-8000-000000000011';
update public.exercises set name = 'Renombrado' where id = 'e0000000-0000-4000-8000-000000000011';
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'edge_diet', public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444') $$, 'se asigna una plantilla con un alimento borrado y una ración sin resolver');
select lives_ok($$ insert into pg_temp.ids select 'edge_routine', public.assign_template('10000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444') $$, 'y una rutina con un ejercicio borrado');
select lives_ok($$ insert into pg_temp.ids select 'edge_dup', public.duplicate_plan('10000000-0000-4000-8000-000000000001') $$, 'y se duplica esa misma plantilla');
select pg_temp.act_reset();
select results_eq(
  $$ select food_id, food_name::text collate "default", kcal from public.diet_meal_items where plan_id = pg_temp.id_of('edge_diet') and position = 5 $$,
  $$ values (null::uuid, 'Temporal'::text, 100.00::numeric) $$,
  'el ítem cuyo alimento se borró se copia sin alimento y con su nombre y macros'
);
select is((select portion_id from public.diet_meal_items where plan_id = pg_temp.id_of('edge_diet') and position = 6), null::uuid, 'la ración que ya no existe no se copia');
select is((select kcal from public.diet_meal_items where plan_id = pg_temp.id_of('edge_diet') and position = 6), 39.00::numeric, 'la copia conserva los macros del original aunque el catálogo haya cambiado (130 kcal × 30 g, no 999)');
select is((select kcal from public.diet_meal_items where id = '40000000-0000-4000-8000-000000000101'), 195.00::numeric, 'y el original no cambia');
select results_eq(
  $$ select food_id, food_name::text collate "default", kcal, portion_id from public.diet_meal_items where plan_id = pg_temp.id_of('edge_dup') and position in (5, 6) order by position $$,
  $$ values (null::uuid, 'Temporal'::text, 100.00::numeric, null::uuid), ('f0000000-0000-4000-8000-000000000011'::uuid, 'Arroz de pro-a'::text, 39.00::numeric, null::uuid) $$,
  'al duplicar, el ítem sin alimento y el de la ración sin resolver también se copian bien, con los macros del original'
);
select results_eq(
  $$ select exercise_id, exercise_name::text collate "default" from public.routine_exercises where plan_id = pg_temp.id_of('edge_routine') and position = 5 $$,
  $$ values (null::uuid, 'Temporal'::text) $$,
  'el ejercicio borrado del catálogo se copia sin ejercicio y con su nombre'
);
select is((select exercise_name from public.routine_exercises where plan_id = pg_temp.id_of('edge_routine') and position = 2), 'Press de pro-a', 'la copia conserva el nombre del ejercicio aunque el catálogo lo haya renombrado');
-- Se deshace lo de los casos de borde
update public.foods set kcal_100g = 130 where id = 'f0000000-0000-4000-8000-000000000011';
update public.exercises set name = 'Press de pro-a' where id = 'e0000000-0000-4000-8000-000000000011';
delete from public.plans where id in (pg_temp.id_of('edge_diet'), pg_temp.id_of('edge_routine'), pg_temp.id_of('edge_dup'));
delete from public.diet_meal_items where id in ('40000000-0000-4000-8000-0000000000a1', '40000000-0000-4000-8000-0000000000a2');
delete from public.routine_exercises where id = '50000000-0000-4000-8000-0000000000a1';

-- Errores de assign_template
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '55555555-5555-4555-8555-555555555555') $$, '42501', 'not_linked', 'pro-a no asigna a un cliente que es de otro profesional');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '66666666-6666-4666-8666-666666666666') $$, '42501', 'not_linked', 'ni a alguien sin vínculo con él');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '99999999-9999-4999-8999-999999999999') $$, '42501', 'not_linked', 'ni a alguien con un vínculo solo pendiente');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', null) $$, '42501', 'not_linked', 'ni sin cliente');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000201', '44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'pro-a no asigna la plantilla de pro-b');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-0000000000ff', '44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'una plantilla que no existe da el mismo error que una ajena (no revela qué existe)');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000030', '44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'un plan de un cliente no se asigna como si fuese una plantilla');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', date '1999-01-01') $$, '23514', 'new row for relation "plans" violates check constraint "plans_dates_range"', 'una fecha de inicio fuera de rango se rechaza');
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'otro profesional no asigna la plantilla de pro-a');
select pg_temp.act_reset();

-- Ni quien escribe con privilegios copia contenido ajeno: se fuerza (sin el trigger) un alimento y un ejercicio de pro-b en las
-- plantillas de pro-a
alter table public.diet_meal_items disable trigger diet_meal_items_2_snapshot;
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g, food_name, kcal, protein_g, carbs_g, fat_g)
values ('40000000-0000-4000-8000-0000000000f1', '30000000-0000-4000-8000-000000000103', 9, 'f0000000-0000-4000-8000-000000000021', 100, 'Arroz de pro-b', 100, 10, 10, 10);
alter table public.diet_meal_items enable trigger diet_meal_items_2_snapshot;
alter table public.routine_exercises disable trigger routine_exercises_2_snapshot;
insert into public.routine_exercises (id, plan_day_id, position, exercise_id, exercise_name, sets, reps_min, reps_max)
values ('50000000-0000-4000-8000-0000000000f1', '20000000-0000-4000-8000-000000000201', 9, 'e0000000-0000-4000-8000-000000000021', 'Press de pro-b', 3, 8, 10);
alter table public.routine_exercises enable trigger routine_exercises_2_snapshot;
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444') $$, '42501', 'food not available', 'assign_template no copia un alimento privado de otro profesional, aunque esté en la plantilla');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444') $$, '42501', 'exercise not available', 'ni un ejercicio privado de otro profesional');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000001') $$, '42501', 'food not available', 'duplicate_plan tampoco copia el alimento de otro profesional');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000002') $$, '42501', 'exercise not available', 'ni su ejercicio');
select pg_temp.act_reset();
select is((select count(*) from public.plans where source_template_id in ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002')), 2::bigint, 'y no queda ninguna copia a medias (solo las dos de antes)');
select is((select count(*) from public.plans where name in ('Plantilla dieta', 'Plantilla rutina') and client_id is null), 2::bigint, 'ni duplicados a medias de las plantillas');
delete from public.diet_meal_items where id = '40000000-0000-4000-8000-0000000000f1';
delete from public.routine_exercises where id = '50000000-0000-4000-8000-0000000000f1';

-- duplicate_plan -----------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'dup_template', public.duplicate_plan('10000000-0000-4000-8000-000000000001') $$, 'pro-a duplica su plantilla');
select lives_ok($$ insert into pg_temp.ids select 'dup_named', public.duplicate_plan('10000000-0000-4000-8000-000000000001', 'Copia de la plantilla') $$, 'y con otro nombre');
select lives_ok($$ insert into pg_temp.ids select 'dup_active', public.duplicate_plan('10000000-0000-4000-8000-000000000010') $$, 'pro-a duplica el plan activo de cli-a');
select lives_ok($$ insert into pg_temp.ids select 'dup_archived', public.duplicate_plan('10000000-0000-4000-8000-000000000040') $$, 'y uno archivado');
select lives_ok($$ insert into pg_temp.ids select 'dup_assigned', public.duplicate_plan(pg_temp.id_of('assign_diet')) $$, 'y una copia que salió de una plantilla');
select results_eq(
  $$
    select name::text collate "default", description::text collate "default", status::text collate "default", professional_id, client_id,
           source_template_id, starts_on, version, published_at is null, kcal_target
    from public.plans where id = pg_temp.id_of('dup_template')
  $$,
  $$
    values ('Plantilla dieta'::text, 'Base'::text, 'draft'::text, '11111111-1111-4111-8111-111111111111'::uuid, null::uuid, null::uuid, null::date, 1, true, 2000.0::numeric)
  $$,
  'la copia de una plantilla es una plantilla en borrador, con el mismo nombre y descripción'
);
select is((select name from public.plans where id = pg_temp.id_of('dup_named')), 'Copia de la plantilla', 'con el nombre que se pase');
select results_eq(
  $$ select status::text collate "default", client_id, starts_on, published_at is null, version, kcal_target from public.plans where id = pg_temp.id_of('dup_active') $$,
  $$ values ('draft'::text, '44444444-4444-4444-8444-444444444444'::uuid, null::date, true, 1, 1800.0::numeric) $$,
  'la copia de un plan activo es un borrador del mismo cliente, sin fechas y sin publicar'
);
select results_eq(
  $$ select status::text collate "default", client_id from public.plans where id = pg_temp.id_of('dup_archived') $$,
  $$ values ('draft'::text, '44444444-4444-4444-8444-444444444444'::uuid) $$,
  'la copia de un plan archivado es un borrador'
);
select is((select source_template_id from public.plans where id = pg_temp.id_of('dup_assigned')), '10000000-0000-4000-8000-000000000001'::uuid, 'la copia de una copia conserva la plantilla de origen');
select lives_ok($$ insert into pg_temp.ids select 'dup_routine', public.duplicate_plan('10000000-0000-4000-8000-000000000002') $$, 'pro-a duplica su plantilla de rutina');
select pg_temp.act_reset();
select results_eq($$ select * from pg_temp.exercise_rows(pg_temp.id_of('dup_routine')) order by 1, 2 $$, $$ select * from pg_temp.exercise_rows('10000000-0000-4000-8000-000000000002') order by 1, 2 $$, 'los ejercicios duplicados coinciden con los de la rutina original');
update public.foods set kcal_100g = 999 where id = 'f0000000-0000-4000-8000-000000000011';
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'dup_drift', public.duplicate_plan('10000000-0000-4000-8000-000000000001') $$, 'pro-a duplica la plantilla con el catálogo cambiado');
select pg_temp.act_reset();
select results_eq($$ select * from pg_temp.item_rows(pg_temp.id_of('dup_drift')) order by 1, 2, 3 $$, $$ select * from pg_temp.item_rows('10000000-0000-4000-8000-000000000001') order by 1, 2, 3 $$, 'la copia conserva los macros del original aunque el catálogo haya cambiado');
update public.foods set kcal_100g = 130 where id = 'f0000000-0000-4000-8000-000000000011';
select results_eq($$ select * from pg_temp.day_rows(pg_temp.id_of('dup_template')) order by 1 $$, $$ select * from pg_temp.day_rows('10000000-0000-4000-8000-000000000001') order by 1 $$, 'los días duplicados coinciden con los del original');
select results_eq($$ select * from pg_temp.meal_rows(pg_temp.id_of('dup_template')) order by 1, 2 $$, $$ select * from pg_temp.meal_rows('10000000-0000-4000-8000-000000000001') order by 1, 2 $$, 'las comidas duplicadas coinciden');
select results_eq($$ select * from pg_temp.item_rows(pg_temp.id_of('dup_template')) order by 1, 2, 3 $$, $$ select * from pg_temp.item_rows('10000000-0000-4000-8000-000000000001') order by 1, 2, 3 $$, 'los ítems duplicados coinciden');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000010'), 'active', 'duplicar un plan activo no lo toca');
select is((select count(*) from public.diet_meal_items where plan_id = pg_temp.id_of('dup_active')), 1::bigint, 'la copia del plan activo lleva su ítem');
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000001', '') $$, '23514', 'new row for relation "plans" violates check constraint "plans_name_valid"', 'un nombre vacío se rechaza');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000110') $$, '42501', 'forbidden', 'pro-a no duplica el plan de pro-b');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000201') $$, '42501', 'forbidden', 'ni su plantilla');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-0000000000ff') $$, '42501', 'forbidden', 'un plan que no existe da el mismo error que uno ajeno');
select pg_temp.act_reset();

-- publish_plan: errores (antes de publicar nada) ---------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.publish_plan(null) $$, '42501', 'forbidden', 'publish_plan sin id da forbidden');
select throws_ok($$ select public.duplicate_plan(null) $$, '42501', 'forbidden', 'duplicate_plan sin id da forbidden');
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000030') $$, '42501', 'forbidden', 'otro profesional no publica el plan de cli-a');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000030') $$, '42501', 'forbidden', 'ni lo duplica');
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000031') $$, 'P0001', 'plan_empty', 'un plan sin días no se publica');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000032') $$, 'P0001', 'plan_empty', 'un plan con una comida sin ítems no se publica');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000033') $$, 'P0001', 'plan_empty', 'una rutina sin ejercicios no se publica');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000001') $$, 'P0001', 'invalid_plan_state', 'una plantilla no se publica');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000040') $$, 'P0001', 'invalid_plan_state', 'un plan archivado no se publica');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000110') $$, '42501', 'forbidden', 'pro-a no publica el plan de pro-b');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-0000000000ff') $$, '42501', 'forbidden', 'un plan que no existe da el mismo error que uno ajeno');
select pg_temp.act_reset();
select results_eq(
  $$ select id, status::text collate "default" from public.plans where id in ('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000031', '10000000-0000-4000-8000-000000000040') order by 1 $$,
  $$ values ('10000000-0000-4000-8000-000000000010'::uuid, 'active'::text), ('10000000-0000-4000-8000-000000000031'::uuid, 'draft'::text), ('10000000-0000-4000-8000-000000000040'::uuid, 'archived'::text) $$,
  'las publicaciones que fallan no tocan el plan activo ni los demás'
);

-- Un cruce con otra publicación del mismo cliente y tipo da `conflict` y no deja nada a medias. Se simula con un disparador temporal
-- que, al activar el plan, inserta antes otro activo (lo que haría una publicación concurrente).
create function public.zz_sim_conflict() returns trigger language plpgsql as $f$
begin
  if new.status = 'active' and old.status = 'draft' then
    insert into public.plans (professional_id, client_id, kind, name, status, published_at)
    values (new.professional_id, new.client_id, new.kind, 'Rival', 'active', now());
  end if;
  return new;
end;
$f$;
create trigger zz_sim_conflict before update on public.plans for each row execute function public.zz_sim_conflict();
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000030') $$, '23505', 'conflict', 'un cruce con otra publicación del mismo cliente y tipo da conflict');
select pg_temp.act_reset();
drop trigger zz_sim_conflict on public.plans;
drop function public.zz_sim_conflict();
select results_eq(
  $$ select id, status::text collate "default" from public.plans where id in ('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000030') order by 1 $$,
  $$ values ('10000000-0000-4000-8000-000000000010'::uuid, 'active'::text), ('10000000-0000-4000-8000-000000000030'::uuid, 'draft'::text) $$,
  'y no deja nada a medias: el activo sigue activo y el borrador, borrador'
);
select is((select count(*) from public.plans where name = 'Rival'), 0::bigint, 'ni queda el plan rival');

-- Republicar un plan activo no pisa su fecha de publicación (la del montaje es anterior a now(): si se reescribiese con now(), cambiaría)
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text collate "default", version from public.publish_plan('10000000-0000-4000-8000-000000000010') $$,
  $$ values ('active'::text, 2) $$,
  'pro-a vuelve a publicar su dieta activa: sube la versión'
);
select pg_temp.act_reset();
select is((select published_at from public.plans where id = '10000000-0000-4000-8000-000000000010'), now() - interval '10 days', 'y su fecha de publicación sigue siendo la del montaje');

-- publish_plan: un borrador pasa a activo y archiva el activo anterior del mismo tipo --------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'published', (public.publish_plan('10000000-0000-4000-8000-000000000030')).id $$, 'pro-a publica el borrador de dieta de cli-a');
select pg_temp.act_reset();
select results_eq(
  $$ select status::text collate "default", version, published_at is not null from public.plans where id = '10000000-0000-4000-8000-000000000030' $$,
  $$ values ('active'::text, 1, true) $$,
  'el borrador pasa a activo, en versión 1 y con fecha de publicación'
);
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000010'), 'archived', 'el plan activo anterior de la misma dieta se archiva');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000020'), 'active', 'la rutina activa (otro tipo) sigue activa');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000110'), 'active', 'el plan de otro cliente no se toca');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000040'), 'archived', 'ni el archivado de antes');
select is((select count(*) from public.plans where client_id = '44444444-4444-4444-8444-444444444444' and kind = 'diet' and status = 'active'), 1::bigint, 'cli-a tiene un único plan de dieta activo');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.plans where kind = 'diet' and status in ('active', 'archived')), 3::bigint, 'cli-a ve la dieta nueva y las dos archivadas (la anterior y la de antes)');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000030'), 'active', 'cli-a ve activa la dieta recién publicada');
select pg_temp.act_as('pro_a');
-- Publicar otra vez un plan activo sube la versión y no cambia la fecha de publicación
select is((select published_at from public.plans where id = '10000000-0000-4000-8000-000000000030') is not null, true, 'el plan tiene fecha de publicación');
select results_eq(
  $$ select status::text collate "default", version from public.publish_plan('10000000-0000-4000-8000-000000000030') $$,
  $$ values ('active'::text, 2) $$,
  'publicar otra vez un plan activo sube la versión'
);
select is((select version from public.publish_plan('10000000-0000-4000-8000-000000000030')), 3, 'cada nueva publicación sube la versión una vez más');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000010'), 'archived', 'el plan archivado antes no se vuelve a tocar');
select is((select count(*) from public.plans where client_id = '44444444-4444-4444-8444-444444444444' and kind = 'diet' and status = 'active'), 1::bigint, 'sigue habiendo un único plan de dieta activo');

-- Rutina: publicar la copia de una plantilla archiva la rutina activa
select lives_ok($$ select public.publish_plan(pg_temp.id_of('assign_routine')) $$, 'pro-a publica la rutina copiada de su plantilla');
select pg_temp.act_reset();
select is((select status::text from public.plans where id = pg_temp.id_of('assign_routine')), 'active', 'la rutina nueva está activa');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000020'), 'archived', 'la rutina activa anterior se archiva');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000030'), 'active', 'y la dieta activa no se toca');

-- Fin del vínculo: pro-a pierde el acceso; el siguiente profesional publica sin chocar con el plan anterior ---------------
update public.client_links set status = 'ended', ended_at = now(), ended_by = '11111111-1111-4111-8111-111111111111' where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000030') $$, '42501', 'not_linked', 'pro-a ya no publica el plan de cli-a');
select throws_ok($$ select public.assign_template('10000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444') $$, '42501', 'not_linked', 'ni le asigna plantillas');
select throws_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000030') $$, '42501', 'forbidden', 'ni duplica sus planes');
select lives_ok($$ select public.duplicate_plan('10000000-0000-4000-8000-000000000001') $$, 'pero sigue duplicando sus plantillas');
select pg_temp.act_reset();
insert into public.client_links (professional_id, client_id, status, started_at) values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', now());
select pg_temp.act_as('pro_b');
select lives_ok($$ insert into pg_temp.ids select 'b_plan', public.assign_template('10000000-0000-4000-8000-000000000201', '44444444-4444-4444-8444-444444444444', current_date) $$, 'pro-b asigna su plantilla a cli-a, su nuevo cliente');
select lives_ok($$ select public.publish_plan(pg_temp.id_of('b_plan')) $$, 'y la publica sin chocar con el plan activo de pro-a');
select pg_temp.act_reset();
select is((select status::text from public.plans where id = pg_temp.id_of('b_plan')), 'active', 'el plan de pro-b es el activo de cli-a');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000030'), 'archived', 'el plan activo de pro-a se archivó al publicar pro-b');
select is((select status::text from public.plans where id = pg_temp.id_of('assign_routine')), 'active', 'la rutina activa de pro-a (otro tipo) sigue activa');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.plans where kind = 'diet' and status = 'active'), 1::bigint, 'cli-a tiene una sola dieta vigente: la de pro-b');
select pg_temp.act_reset();

-- Con N:M (se quita el índice del 1:1 dentro de la transacción), publicar no archiva en silencio el plan activo de un profesional
-- que sigue vinculado: da conflict
drop index public.client_links_one_open_per_client;
insert into public.client_links (professional_id, client_id, status, started_at) values ('11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555', 'active', now());
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'nm_plan', public.assign_template('10000000-0000-4000-8000-000000000001', '55555555-5555-4555-8555-555555555555') $$, 'pro-a asigna una plantilla a cli-b, que ahora también es suyo');
select throws_ok($$ select public.publish_plan(pg_temp.id_of('nm_plan')) $$, '23505', 'conflict', 'pro-a no publica encima del plan activo de pro-b, que sigue vinculado');
select pg_temp.act_reset();
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000110'), 'active', 'el plan activo de pro-b no se archivó en silencio');
select is((select status::text from public.plans where id = pg_temp.id_of('nm_plan')), 'draft', 'y el de pro-a sigue en borrador');

select * from finish();
rollback;

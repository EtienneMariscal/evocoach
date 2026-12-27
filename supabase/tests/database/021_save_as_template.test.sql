-- Migración 020 (T4.15): RPC `save_as_template` (guardar un plan como plantilla).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta prueba
-- se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   alimentos:  f…01 global · f…11 de pro-a        ración: 9…01 de f…11        ejercicio: e…01 global
--   planes:     1…01 dieta en borrador de cli-a (con descripción y objetivos) · 1…02 plantilla de dieta de pro-a · 1…03 rutina en
--               borrador de cli-a · 1…04 dieta archivada de cli-a · 1…05 dieta de un cliente con vínculo solo pendiente ·
--               1…06 dieta ACTIVA de cli-a · 1…10 dieta de cli-b (de pro-b) · 1…11 plantilla de pro-b
begin;

\ir support/harness.psql

select plan(45);

select pg_temp.setup_actors();

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Todo el árbol de un plan sin ids (días, comidas, ítems y ejercicios, por posición): lo que se compara entre un original y su copia
create function pg_temp.plan_json(p_plan uuid) returns jsonb
language sql stable as $f$
  select coalesce(jsonb_agg(jsonb_build_object(
    'pos', d.position, 'name', d.name, 'weekdays', d.weekdays,
    'meals', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'pos', m.position, 'type', m.meal_type, 'label', m.label, 'time', m.time_hint, 'notes', m.notes,
        'items', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'pos', i.position, 'food', i.food_id, 'qty', i.quantity_g, 'portion', i.portion_id, 'notes', i.notes,
            'name', i.food_name, 'kcal', i.kcal, 'p', i.protein_g, 'c', i.carbs_g, 'f', i.fat_g, 'fi', i.fiber_g
          ) order by i.position), '[]'::jsonb)
          from public.diet_meal_items i where i.meal_id = m.id
        )
      ) order by m.position), '[]'::jsonb)
      from public.diet_meals m where m.plan_day_id = d.id
    ),
    'exercises', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'pos', r.position, 'exercise', r.exercise_id, 'name', r.exercise_name, 'sets', r.sets, 'min', r.reps_min,
        'max', r.reps_max, 'rest', r.rest_seconds, 'rpe', r.target_rpe, 'notes', r.notes
      ) order by r.position), '[]'::jsonb)
      from public.routine_exercises r where r.plan_day_id = d.id
    )
  ) order by d.position), '[]'::jsonb)
  from public.plan_days d where d.plan_id = p_plan
$f$;
grant execute on function pg_temp.plan_json(uuid) to public;

-- Cuántos ids comparten un original y su copia (días, comidas, ítems y ejercicios): ninguno
create function pg_temp.shared_ids(p_a uuid, p_b uuid) returns bigint
language sql stable as $f$
  select (select count(*) from public.plan_days a join public.plan_days b on a.id = b.id where a.plan_id = p_a and b.plan_id = p_b)
       + (select count(*) from public.diet_meals a join public.diet_meals b on a.id = b.id where a.plan_id = p_a and b.plan_id = p_b)
       + (select count(*) from public.diet_meal_items a join public.diet_meal_items b on a.id = b.id where a.plan_id = p_a and b.plan_id = p_b)
       + (select count(*) from public.routine_exercises a join public.routine_exercises b on a.id = b.id where a.plan_id = p_a and b.plan_id = p_b)
$f$;
grant execute on function pg_temp.shared_ids(uuid, uuid) to public;

insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source, source_ref)
values
  ('f0000000-0000-4000-8000-000000000001', null, 'Pechuga de pollo', 110, 23, 0, 1.5, null, 'bedca', 'B001'),
  ('f0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Arroz de pro-a', 130, 2.7, 28, 0.3, 0.4, 'custom', null);
insert into public.food_portions (id, food_id, label, grams)
values ('90000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000011', '1 cucharada', 15);
insert into public.exercises (id, owner_id, name, source, source_ref)
values ('e0000000-0000-4000-8000-000000000001', null, 'Sentadilla', 'seed', 'S001');

insert into public.plans (id, professional_id, client_id, kind, name, description, status, published_at, starts_on, ends_on,
                          kcal_target, protein_target_g, carbs_target_g, fat_target_g)
values
  ('10000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta en borrador', 'Para definir', 'draft', null, current_date + 1, current_date + 30, 2000.5, 150, 220, 60),
  ('10000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', null, 'diet', 'Plantilla de dieta', null, 'draft', null, null, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina en borrador', null, 'draft', null, null, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta archivada', null, 'archived', now() - interval '60 days', null, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta activa', null, 'active', now() - interval '10 days', current_date - 10, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000010', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta de cli-b', null, 'draft', null, null, null, null, null, null, null),
  ('10000000-0000-4000-8000-000000000011', '22222222-2222-4222-8222-222222222222', null, 'diet', 'Plantilla de pro-b', null, 'draft', null, null, null, null, null, null, null);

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
  ('20000000-0000-4000-8000-000000000301', '10000000-0000-4000-8000-000000000003', 0, 'Pierna', array[1, 3]::smallint[]),
  ('20000000-0000-4000-8000-000000000302', '10000000-0000-4000-8000-000000000003', 1, 'Torso', null),
  ('20000000-0000-4000-8000-000000000401', '10000000-0000-4000-8000-000000000004', 0, 'Día', null),
  ('20000000-0000-4000-8000-000000000601', '10000000-0000-4000-8000-000000000006', 0, 'Uno', null),
  ('20000000-0000-4000-8000-000000001001', '10000000-0000-4000-8000-000000000010', 0, 'Día', null);

insert into public.diet_meals (id, plan_day_id, position, meal_type, label, time_hint, notes)
values
  ('30000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000101', 0, 'breakfast', 'Desayuno', '08:00', 'Con prisa'),
  ('30000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000101', 1, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000104', '20000000-0000-4000-8000-000000000102', 0, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000201', '20000000-0000-4000-8000-000000000201', 0, 'dinner', null, null, null),
  ('30000000-0000-4000-8000-000000000401', '20000000-0000-4000-8000-000000000401', 0, 'lunch', null, null, null),
  ('30000000-0000-4000-8000-000000000601', '20000000-0000-4000-8000-000000000601', 0, 'lunch', null, null, null);

insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g, portion_id, notes)
values
  ('40000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000101', 0, 'f0000000-0000-4000-8000-000000000011', 150, '90000000-0000-4000-8000-000000000001', 'sin sal'),
  ('40000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000101', 1, 'f0000000-0000-4000-8000-000000000001', 200, null, null),
  ('40000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000102', 0, 'f0000000-0000-4000-8000-000000000011', 100, null, null),
  ('40000000-0000-4000-8000-000000000201', '30000000-0000-4000-8000-000000000201', 0, 'f0000000-0000-4000-8000-000000000001', 120, null, null),
  ('40000000-0000-4000-8000-000000000601', '30000000-0000-4000-8000-000000000601', 0, 'f0000000-0000-4000-8000-000000000001', 90, null, null);

insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max, rest_seconds, target_rpe, notes)
values
  ('50000000-0000-4000-8000-000000000301', '20000000-0000-4000-8000-000000000301', 0, 'e0000000-0000-4000-8000-000000000001', 4, 8, 10, 90, 8.5, 'Profundidad'),
  ('50000000-0000-4000-8000-000000000302', '20000000-0000-4000-8000-000000000301', 1, 'e0000000-0000-4000-8000-000000000001', 3, 10, 12, null, null, null);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'save_as_template', array['uuid', 'text'], 'existe public.save_as_template');
select has_function('private', 'save_as_template', array['uuid', 'text'], 'existe private.save_as_template');

select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'save_as_template' and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'save_as_template', false, true, false),
      ('public', 'save_as_template', false, true, false)
  $$,
  'EXECUTE de save_as_template: solo authenticated'
);
select results_eq(
  $$
    select n.nspname::text collate "default", p.prosecdef, array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'save_as_template' and n.nspname in ('public', 'private')
    order by 1
  $$,
  $$
    values
      ('private', true, 'search_path=""'),
      ('public', false, 'search_path=""')
  $$,
  'la capa pública es SECURITY INVOKER y la lógica SECURITY DEFINER, las dos con search_path vacío'
);

-- Quién no puede ----------------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000001') $$, '42501', 'permission denied for function save_as_template', 'anon no ejecuta save_as_template');
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'un cliente no guarda plantillas ni de su propio plan');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'quien no ha completado el alta tampoco');
select pg_temp.act_reset();
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'sin usuario en el JWT tampoco');
reset role;

-- Guardar como plantilla --------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'tpl_diet', public.save_as_template('10000000-0000-4000-8000-000000000001') $$, 'pro-a guarda como plantilla la dieta en borrador de cli-a');
select lives_ok($$ insert into pg_temp.ids select 'tpl_routine', public.save_as_template('10000000-0000-4000-8000-000000000003', 'Mi rutina base') $$, 'y una rutina con otro nombre');
select lives_ok($$ insert into pg_temp.ids select 'tpl_archived', public.save_as_template('10000000-0000-4000-8000-000000000004') $$, 'y un plan archivado');
select lives_ok($$ insert into pg_temp.ids select 'tpl_active', public.save_as_template('10000000-0000-4000-8000-000000000006') $$, 'y el plan activo');
select lives_ok($$ insert into pg_temp.ids select 'tpl_from_template', public.save_as_template('10000000-0000-4000-8000-000000000002') $$, 'y una plantilla (equivale a duplicarla)');
select pg_temp.act_reset();

select results_eq(
  $$
    select client_id, kind::text, name, description, status::text, published_at, starts_on, ends_on, source_template_id, professional_id,
           kcal_target, protein_target_g, carbs_target_g, fat_target_g, version
    from public.plans where id = pg_temp.id_of('tpl_diet')
  $$,
  $$
    values (null::uuid, 'diet', 'Dieta en borrador', 'Para definir', 'draft', null::timestamptz, null::date, null::date, null::uuid,
            '11111111-1111-4111-8111-111111111111'::uuid, 2000.5::numeric, 150::numeric, 220::numeric, 60::numeric, 1)
  $$,
  'la plantilla no tiene cliente, está en borrador sin fechas ni origen, y conserva nombre, descripción y objetivos'
);
select is(pg_temp.plan_json(pg_temp.id_of('tpl_diet')), pg_temp.plan_json('10000000-0000-4000-8000-000000000001'), 'la dieta se copia entera: días, comidas, ítems con sus macros y raciones');
select is(pg_temp.plan_json(pg_temp.id_of('tpl_routine')), pg_temp.plan_json('10000000-0000-4000-8000-000000000003'), 'la rutina se copia entera: días y ejercicios');
select is(pg_temp.plan_json(pg_temp.id_of('tpl_from_template')), pg_temp.plan_json('10000000-0000-4000-8000-000000000002'), 'la copia de una plantilla es igual que ella');
select isnt(jsonb_array_length(pg_temp.plan_json(pg_temp.id_of('tpl_diet'))), 0, 'la copia de la dieta no está vacía (la comparación vale algo)');
select results_eq(
  $$ select name, kind::text, client_id, status::text from public.plans where id = pg_temp.id_of('tpl_routine') $$,
  $$ values ('Mi rutina base', 'routine', null::uuid, 'draft') $$,
  'con nombre propio, una rutina sin objetivos'
);
select results_eq(
  $$
    select p.client_id, p.status::text, p.published_at, p.starts_on, p.source_template_id
    from public.plans p where p.id in (pg_temp.id_of('tpl_archived'), pg_temp.id_of('tpl_active'))
  $$,
  $$ values (null::uuid, 'draft', null::timestamptz, null::date, null::uuid), (null::uuid, 'draft', null::timestamptz, null::date, null::uuid) $$,
  'de un plan archivado o activo sale una plantilla en borrador sin cliente, sin publicación ni fechas'
);
select is(pg_temp.shared_ids('10000000-0000-4000-8000-000000000001', pg_temp.id_of('tpl_diet')), 0::bigint, 'la copia de la dieta tiene ids nuevos');
select is(pg_temp.shared_ids('10000000-0000-4000-8000-000000000003', pg_temp.id_of('tpl_routine')), 0::bigint, 'y la de la rutina también');
select is((select count(*) from public.plans where client_id is null and professional_id = '11111111-1111-4111-8111-111111111111'), 6::bigint, 'pro-a tiene 6 plantillas: la suya y las cinco guardadas');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000006'), 'active', 'el plan activo original no cambia');

-- Independencia: editar el original no cambia la plantilla, ni al revés
update public.plan_days set name = 'Cambiado' where id = '20000000-0000-4000-8000-000000000101';
update public.diet_meal_items set quantity_g = 300 where id = '40000000-0000-4000-8000-000000000103';
select is((select name from public.plan_days where plan_id = pg_temp.id_of('tpl_diet') and position = 0), 'Lunes', 'renombrar un día del original no cambia la plantilla');
select is((select i.quantity_g from public.diet_meal_items i join public.diet_meals m on m.id = i.meal_id join public.plan_days d on d.id = m.plan_day_id
           where d.plan_id = pg_temp.id_of('tpl_diet') and i.position = 0 and m.position = 1), 100::numeric, 'ni cambiar la cantidad de un alimento');
update public.plan_days set name = 'Solo en la plantilla' where plan_id = pg_temp.id_of('tpl_diet') and position = 1;
select is((select name from public.plan_days where id = '20000000-0000-4000-8000-000000000102'), 'Martes', 'y editar la plantilla no cambia el original');

-- Errores -----------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000001', '') $$, '23514', 'new row for relation "plans" violates check constraint "plans_name_valid"', 'un nombre vacío se rechaza');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000010') $$, '42501', 'forbidden', 'pro-a no guarda el plan de pro-b');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000011') $$, '42501', 'forbidden', 'ni la plantilla de pro-b (una plantilla ajena no la frena ningún vínculo, solo el dueño)');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-0000000000ff') $$, '42501', 'forbidden', 'un plan que no existe da el mismo error que uno ajeno');
select throws_ok($$ select public.save_as_template(null) $$, '42501', 'forbidden', 'sin id da forbidden');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000005') $$, '42501', 'forbidden', 'ni el plan de un cliente con vínculo solo pendiente');
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'otro profesional no guarda el plan de cli-a');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000002') $$, '42501', 'forbidden', 'ni la plantilla de pro-a');
select pg_temp.act_reset();

-- Una plantilla solo la ve su dueño --------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is((select count(*) from public.plans where id = pg_temp.id_of('tpl_diet')), 1::bigint, 'pro-a ve su plantilla');
select is((select count(*) from public.plan_days where plan_id = pg_temp.id_of('tpl_diet')), 3::bigint, 'y sus días');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.plans where id = pg_temp.id_of('tpl_diet')), 0::bigint, 'pro-b no ve la plantilla de pro-a');
select is((select count(*) from public.plan_days where plan_id = pg_temp.id_of('tpl_diet')), 0::bigint, 'ni sus días');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.plans where id = pg_temp.id_of('tpl_routine')), 0::bigint, 'un profesional sin vínculos tampoco');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.plans where id = pg_temp.id_of('tpl_diet')), 0::bigint, 'cli-a, de quien salió la plantilla, tampoco la ve');
select is((select count(*) from public.diet_meal_items where plan_id = pg_temp.id_of('tpl_diet')), 0::bigint, 'ni sus alimentos');
select pg_temp.act_reset();

-- Fin del vínculo: pro-a deja de poder guardar los planes de cli-a, pero conserva lo ya guardado ----------------------
update public.client_links set status = 'ended', ended_at = now(), ended_by = '11111111-1111-4111-8111-111111111111' where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'tras el fin del vínculo pro-a ya no guarda planes de cli-a');
select lives_ok($$ select public.save_as_template('10000000-0000-4000-8000-000000000002') $$, 'pero sigue guardando sus plantillas');
select is((select count(*) from public.plans where id = pg_temp.id_of('tpl_diet')), 1::bigint, 'y la plantilla que ya había guardado sigue siendo suya');
select pg_temp.act_reset();

select * from finish();
rollback;

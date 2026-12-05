-- Migración 021 (T4.17): publicar un plan encola `plan_published` para el cliente, y RPC `archive_plan`.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta prueba
-- se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   alimento: f…01 global        ejercicio: e…01 global
--   planes:   1…01 dieta en borrador de cli-a (con contenido) · 1…02 dieta ACTIVA de cli-a (la vigente) · 1…03 rutina en borrador
--             de cli-a (con contenido) · 1…04 dieta en borrador de cli-a SIN contenido · 1…05 plantilla de dieta de pro-a ·
--             1…06 dieta archivada de cli-a · 1…10 dieta en borrador de cli-b (con contenido) · 1…11 dieta ACTIVA de cli-b
begin;

\ir support/harness.psql

select plan(46);

select pg_temp.setup_actors();

insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source, source_ref)
values ('f0000000-0000-4000-8000-000000000001', null, 'Pechuga de pollo', 110, 23, 0, 1.5, null, 'bedca', 'B001');
insert into public.exercises (id, owner_id, name, source, source_ref)
values ('e0000000-0000-4000-8000-000000000001', null, 'Sentadilla', 'seed', 'S001');

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values
  ('10000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta nueva', 'draft', null),
  ('10000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta vigente', 'active', now() - interval '10 days'),
  ('10000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina nueva', 'draft', null),
  ('10000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta vacía', 'draft', null),
  ('10000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', null, 'diet', 'Plantilla', 'draft', null),
  ('10000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta archivada', 'archived', now() - interval '60 days'),
  ('10000000-0000-4000-8000-000000000010', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta de cli-b', 'draft', null),
  ('10000000-0000-4000-8000-000000000011', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta vigente de cli-b', 'active', now() - interval '5 days');

insert into public.plan_days (id, plan_id, position, name)
values
  ('20000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000001', 0, 'Lunes'),
  ('20000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000003', 0, 'Pierna'),
  ('20000000-0000-4000-8000-000000000110', '10000000-0000-4000-8000-000000000010', 0, 'Lunes');
insert into public.diet_meals (id, plan_day_id, position, meal_type)
values
  ('30000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000101', 0, 'lunch'),
  ('30000000-0000-4000-8000-000000000110', '20000000-0000-4000-8000-000000000110', 0, 'lunch');
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g)
values
  ('40000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000101', 0, 'f0000000-0000-4000-8000-000000000001', 150),
  ('40000000-0000-4000-8000-000000000110', '30000000-0000-4000-8000-000000000110', 0, 'f0000000-0000-4000-8000-000000000001', 150);
insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max)
values ('50000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000103', 0, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10);

-- Cuántos avisos `plan_published` hay de un plan (como postgres, sin RLS de por medio)
create function pg_temp.queued_for(p_plan uuid) returns bigint
language sql stable as $f$
  select count(*) from public.notifications n where n.kind = 'plan_published' and n.payload ->> 'plan_id' = p_plan::text
$f$;
grant execute on function pg_temp.queued_for(uuid) to public;

-- Estructura y permisos de archive_plan -------------------------------------------------------------------------
select has_function('public', 'archive_plan', array['uuid'], 'existe public.archive_plan');
select has_function('private', 'archive_plan', array['uuid'], 'existe private.archive_plan');
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'archive_plan' and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'archive_plan', false, true, false),
      ('public', 'archive_plan', false, true, false)
  $$,
  'EXECUTE de archive_plan: solo authenticated'
);
select results_eq(
  $$
    select n.nspname::text collate "default", p.prosecdef, array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'archive_plan' and n.nspname in ('public', 'private')
    order by 1
  $$,
  $$
    values
      ('private', true, 'search_path=""'),
      ('public', false, 'search_path=""')
  $$,
  'la capa pública es SECURITY INVOKER y la lógica SECURITY DEFINER, las dos con search_path vacío'
);
select results_eq(
  $$
    select p.prosecdef, array_to_string(p.proconfig, ',')::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'publish_plan' and n.nspname = 'private'
  $$,
  $$ values (true, 'search_path=""', false, true) $$,
  'publish_plan sigue siendo SECURITY DEFINER con search_path vacío y solo para authenticated tras reemplazarla'
);

-- Publicar encola el aviso -------------------------------------------------------------------------------------
select is(pg_temp.queued_for('10000000-0000-4000-8000-000000000001'), 0::bigint, 'antes de publicar no hay ningún aviso');
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text, version, published_at is not null from public.publish_plan('10000000-0000-4000-8000-000000000001') $$,
  $$ values ('active', 1, true) $$,
  'pro-a publica el borrador de cli-a: pasa a activo con la versión 1'
);
select pg_temp.act_reset();
select results_eq(
  $$
    select user_id, kind::text, payload, dedupe_key, status::text, sent_at, read_at, scheduled_for <= now()
    from public.notifications where payload ->> 'plan_id' = '10000000-0000-4000-8000-000000000001'
  $$,
  $$
    values ('44444444-4444-4444-8444-444444444444'::uuid, 'plan_published',
            '{"plan_id": "10000000-0000-4000-8000-000000000001"}'::jsonb,
            'plan_published:10000000-0000-4000-8000-000000000001:1', 'queued', null::timestamptz, null::timestamptz, true)
  $$,
  'se encola UN aviso para cli-a: solo el id del plan en el payload, en cola, con la versión en la clave'
);
select results_eq(
  $$ select status::text from public.plans where id = '10000000-0000-4000-8000-000000000002' $$,
  $$ values ('archived') $$,
  'publicar archiva el plan activo anterior del mismo cliente y tipo'
);

select pg_temp.act_as('cli_a');
select is(pg_temp.queued_for('10000000-0000-4000-8000-000000000001'), 1::bigint, 'cli-a ve su aviso');
select pg_temp.act_as('cli_b');
select is(pg_temp.queued_for('10000000-0000-4000-8000-000000000001'), 0::bigint, 'cli-b no ve el aviso de cli-a');
select pg_temp.act_as('pro_a');
select is(pg_temp.queued_for('10000000-0000-4000-8000-000000000001'), 0::bigint, 'ni pro-a, que publicó: el aviso es del cliente');
select pg_temp.act_as('pro_b');
select is(pg_temp.queued_for('10000000-0000-4000-8000-000000000001'), 0::bigint, 'ni pro-b');
select pg_temp.act_reset();

-- Publicar los cambios de un plan activo: otra versión, otro aviso
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text, version from public.publish_plan('10000000-0000-4000-8000-000000000001') $$,
  $$ values ('active', 2) $$,
  'publicar un plan ya activo sube la versión'
);
select pg_temp.act_reset();
select results_eq(
  $$ select dedupe_key from public.notifications where payload ->> 'plan_id' = '10000000-0000-4000-8000-000000000001' order by dedupe_key $$,
  $$ values ('plan_published:10000000-0000-4000-8000-000000000001:1'), ('plan_published:10000000-0000-4000-8000-000000000001:2') $$,
  'y encola otro aviso: uno por versión publicada'
);

-- Un reintento de la misma versión no duplica el aviso ni falla: la clave de la versión 3 ya está
insert into public.notifications (user_id, kind, payload, dedupe_key)
values ('44444444-4444-4444-8444-444444444444', 'plan_published', '{"plan_id": "10000000-0000-4000-8000-000000000001"}',
        'plan_published:10000000-0000-4000-8000-000000000001:3');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000001') $$, 'publicar la versión 3 aunque su aviso ya esté en cola no falla');
select pg_temp.act_reset();
select is(pg_temp.queued_for('10000000-0000-4000-8000-000000000001'), 3::bigint, 'y no duplica el aviso de esa versión');
select is((select version from public.plans where id = '10000000-0000-4000-8000-000000000001'), 3, 'aunque la versión sí sube');

-- Una rutina es otro tipo: no archiva la dieta vigente
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000003') $$, 'pro-a publica la rutina en borrador');
select pg_temp.act_reset();
select is(pg_temp.queued_for('10000000-0000-4000-8000-000000000003'), 1::bigint, 'se encola su aviso, con el id de la rutina');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000001'), 'active', 'publicar una rutina no archiva la dieta vigente (otro tipo)');

-- Lo que falla no deja aviso -------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000004') $$, 'P0001', 'plan_empty', 'un plan sin contenido no se publica');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000005') $$, 'P0001', 'invalid_plan_state', 'una plantilla no se publica');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000006') $$, 'P0001', 'invalid_plan_state', 'un plan archivado no se publica');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000010') $$, '42501', 'forbidden', 'pro-a no publica el plan de cli-b');
select pg_temp.act_reset();
select is(
  (select count(*) from public.notifications where payload ->> 'plan_id' in (
    '10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000005',
    '10000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000010')),
  0::bigint,
  'ninguno de esos intentos dejó un aviso'
);
-- Sin vínculo activo tampoco se publica ni se avisa
update public.client_links set status = 'ended', ended_at = now() where professional_id = '22222222-2222-4222-8222-222222222222' and client_id = '55555555-5555-4555-8555-555555555555';
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000010') $$, '42501', 'not_linked', 'pro-b ya no publica para cli-b: su vínculo terminó');
select pg_temp.act_reset();
select is(pg_temp.queued_for('10000000-0000-4000-8000-000000000010'), 0::bigint, 'y no queda aviso');

-- archive_plan: quién no puede -------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000001') $$, '42501', 'permission denied for function archive_plan', 'anon no ejecuta archive_plan');
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'un cliente no archiva ni su propio plan');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'quien no ha completado el alta tampoco');
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'pro-b no archiva el plan de cli-a');
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000011') $$, '42501', 'forbidden', 'pro-a no archiva el plan activo de cli-b');
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-0000000000ff') $$, '42501', 'forbidden', 'un plan que no existe da el mismo error que uno ajeno');
select throws_ok($$ select public.archive_plan(null) $$, '42501', 'forbidden', 'sin id da forbidden');
select pg_temp.act_reset();
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'sin usuario en el JWT tampoco');
reset role;

-- archive_plan: estados que no se archivan ---------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000004') $$, 'P0001', 'invalid_plan_state', 'un borrador no se archiva (nunca se publicó)');
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000005') $$, 'P0001', 'invalid_plan_state', 'una plantilla no se archiva');
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000006') $$, 'P0001', 'invalid_plan_state', 'un plan ya archivado no se vuelve a archivar');
select pg_temp.act_reset();

-- archive_plan: archivar el activo ---------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text, version, published_at is not null from public.archive_plan('10000000-0000-4000-8000-000000000001') $$,
  $$ values ('archived', 3, true) $$,
  'pro-a archiva el plan activo: pasa a archivado, con su versión y su fecha de publicación'
);
select throws_ok($$ select public.archive_plan('10000000-0000-4000-8000-000000000001') $$, 'P0001', 'invalid_plan_state', 'archivarlo otra vez da invalid_plan_state');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000001') $$, 'P0001', 'invalid_plan_state', 'y un plan archivado a mano no se vuelve a publicar');
select pg_temp.act_reset();
select is(pg_temp.queued_for('10000000-0000-4000-8000-000000000001'), 3::bigint, 'archivar no encola ningún aviso ni borra los que había');
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000003'), 'active', 'archivar la dieta no toca la rutina activa');
select is((select count(*) from public.plans where client_id = '44444444-4444-4444-8444-444444444444' and kind = 'diet' and status = 'active'), 0::bigint, 'cli-a se queda sin dieta vigente');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.plans where id = '10000000-0000-4000-8000-000000000001' and status = 'archived'), 1::bigint, 'cli-a sigue viendo el plan archivado en su historial');
select pg_temp.act_reset();

select * from finish();
rollback;

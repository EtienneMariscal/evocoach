-- Migración 024 (T7.6): RPC de las preguntas de un cuestionario de check-in (reorder_checkin_questions, replace_checkin_question).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   plantillas: c1…01 de pro-a (vigente) · c1…02 de pro-a ARCHIVADA · c1…03 de pro-b · c1…04 de pro-a, vacía
--   plantilla c1…01: q1 (pos 0, escala, obligatoria) · q2 (pos 1, número kg 30–200) · q3 (pos 5, opción única: el hueco se compacta) ·
--                    q4 (pos 2, texto ARCHIVADA: no cuenta al reordenar y su posición no se toca)
--   c1…02: q5 · c1…03: q6
begin;

\ir support/harness.psql

select plan(60);

select pg_temp.setup_actors();

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Las preguntas vigentes de una plantilla, por posición, y sus posiciones
create function pg_temp.q_order(p_template uuid) returns uuid[]
language sql stable as $f$
  select array_agg(id order by position) from public.checkin_questions where template_id = p_template and archived_at is null
$f$;
create function pg_temp.q_positions(p_template uuid) returns integer[]
language sql stable as $f$
  select array_agg(position order by position) from public.checkin_questions where template_id = p_template and archived_at is null
$f$;

insert into public.checkin_templates (id, professional_id, name, archived_at)
values
  ('c1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Semanal', null),
  ('c1000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Antiguo', now()),
  ('c1000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'De pro-b', null),
  ('c1000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'Vacío', null);

insert into public.checkin_questions (id, template_id, position, type, label, help, required, config, archived_at)
values
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 0, 'scale', '¿Cómo te sientes?', 'De 1 a 10', true, '{}', null),
  ('c2000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001', 1, 'number', 'Peso', null, false, '{"min": 30, "max": 200, "unit": "kg"}', null),
  ('c2000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000001', 5, 'single_choice', 'Sueño', null, false, '{"options": ["Bien", "Regular"]}', null),
  ('c2000000-0000-4000-8000-000000000004', 'c1000000-0000-4000-8000-000000000001', 2, 'text', 'Comentario antiguo', null, false, '{}', now()),
  ('c2000000-0000-4000-8000-000000000005', 'c1000000-0000-4000-8000-000000000002', 0, 'yes_no', 'En una plantilla archivada', null, false, '{}', null),
  ('c2000000-0000-4000-8000-000000000006', 'c1000000-0000-4000-8000-000000000003', 0, 'yes_no', 'De pro-b', null, false, '{}', null);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'reorder_checkin_questions', array['uuid', 'uuid[]'], 'existe public.reorder_checkin_questions');
select has_function('public', 'replace_checkin_question', array['uuid', 'question_type', 'text', 'text', 'boolean', 'jsonb'], 'existe public.replace_checkin_question');
select has_function('private', 'reorder_checkin_questions', array['uuid', 'uuid[]'], 'existe private.reorder_checkin_questions');
select has_function('private', 'replace_checkin_question', array['uuid', 'question_type', 'text', 'text', 'boolean', 'jsonb'], 'existe private.replace_checkin_question');
select has_function('private', 'lock_editable_checkin_template', array['uuid'], 'existe private.lock_editable_checkin_template');

-- EXECUTE: las RPC públicas y su lógica, solo para authenticated; el bloqueo auxiliar, para nadie
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('reorder_checkin_questions', 'replace_checkin_question', 'lock_editable_checkin_template')
      and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'lock_editable_checkin_template', false, false, false),
      ('private', 'reorder_checkin_questions', false, true, false),
      ('private', 'replace_checkin_question', false, true, false),
      ('public', 'reorder_checkin_questions', false, true, false),
      ('public', 'replace_checkin_question', false, true, false)
  $$,
  'EXECUTE de las RPC de las preguntas de un cuestionario'
);
-- La capa pública no eleva privilegios; la lógica de permiso, sí, con search_path vacío
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default", p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('reorder_checkin_questions', 'replace_checkin_question', 'lock_editable_checkin_template')
      and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'lock_editable_checkin_template', true, 'search_path=""'),
      ('private', 'reorder_checkin_questions', true, 'search_path=""'),
      ('private', 'replace_checkin_question', true, 'search_path=""'),
      ('public', 'reorder_checkin_questions', false, 'search_path=""'),
      ('public', 'replace_checkin_question', false, 'search_path=""')
  $$,
  'las funciones públicas son SECURITY INVOKER y la lógica de permiso, SECURITY DEFINER; todas con search_path vacío'
);

-- anon no ejecuta ninguna -------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array['c2000000-0000-4000-8000-000000000001']::uuid[]) $$, '42501', 'permission denied for function reorder_checkin_questions', 'anon no reordena preguntas');
select throws_ok($$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000001', 'scale', 'x', null, false, '{}') $$, '42501', 'permission denied for function replace_checkin_question', 'anon no edita preguntas');
select pg_temp.act_reset();

-- Quien no es profesional no puede ------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array['c2000000-0000-4000-8000-000000000001']::uuid[]) $$, '42501', 'forbidden', 'un cliente no reordena preguntas');
select throws_ok($$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000001', 'scale', 'x', null, false, '{}') $$, '42501', 'forbidden', 'un cliente no edita preguntas');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000001', 'scale', 'x', null, false, '{}') $$, '42501', 'forbidden', 'quien no ha completado el alta no edita preguntas');
select pg_temp.act_reset();
-- Una sesión sin usuario en el JWT tampoco puede
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array['c2000000-0000-4000-8000-000000000001']::uuid[]) $$, '42501', 'forbidden', 'sin usuario en el JWT no se reordenan preguntas');
select throws_ok($$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000001', 'scale', 'x', null, false, '{}') $$, '42501', 'forbidden', 'ni se editan');
reset role;

-- Lo ajeno o inexistente da el mismo error --------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array['c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000003']::uuid[]) $$, '42501', 'forbidden', 'pro-b no reordena las preguntas de una plantilla de pro-a');
select throws_ok($$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000001', 'scale', 'x', null, false, '{}') $$, '42501', 'forbidden', 'ni edita sus preguntas');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-0000000000ff', '{}'::uuid[]) $$, '42501', 'forbidden', 'una plantilla que no existe da lo mismo que una ajena');
select throws_ok($$ select public.replace_checkin_question('c2000000-0000-4000-8000-0000000000ff', 'scale', 'x', null, false, '{}') $$, '42501', 'forbidden', 'una pregunta que no existe, también');
-- Con su propia plantilla no se cuelan preguntas de otra: la lista no es la de la plantilla
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000003', array['c2000000-0000-4000-8000-000000000001']::uuid[]) $$, 'P0001', 'conflict', 'con su plantilla y una pregunta ajena, conflicto');
select pg_temp.act_reset();
select is(pg_temp.q_order('c1000000-0000-4000-8000-000000000001'), array['c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000003']::uuid[], 'nada de eso movió las preguntas de pro-a');
select is((select count(*) from public.checkin_questions where archived_at is not null), 1::bigint, 'ni archivó ninguna (sigue solo la archivada del fixture)');

-- reorder_checkin_questions ------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array['c2000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002']::uuid[]) $$,
  'pro-a reordena las preguntas de su plantilla (q3, q1, q2)'
);
select pg_temp.act_reset();
select is(pg_temp.q_order('c1000000-0000-4000-8000-000000000001'), array['c2000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002']::uuid[], 'las preguntas quedan en el orden pedido');
select is(pg_temp.q_positions('c1000000-0000-4000-8000-000000000001'), array[0, 1, 2], 'las posiciones quedan en 0…n-1: el hueco (5) se compacta');
select is((select position from public.checkin_questions where id = 'c2000000-0000-4000-8000-000000000004'), 2, 'la pregunta archivada no se toca al reordenar (conserva su posición)');
select is((select count(*) from public.checkin_questions where template_id = 'c1000000-0000-4000-8000-000000000001'), 4::bigint, 'no se pierde ni se crea ninguna pregunta');

-- La lista tiene que ser exactamente la de las preguntas vigentes: si no, no se mueve nada
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array['c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002']::uuid[]) $$, 'P0001', 'conflict', 'una lista a la que le falta una pregunta es conflicto');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array['c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-000000000006']::uuid[]) $$, 'P0001', 'conflict', 'una lista con una pregunta de más, ajena, es conflicto');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array['c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002']::uuid[]) $$, 'P0001', 'conflict', 'una lista con un id repetido es conflicto');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array['c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000004']::uuid[]) $$, 'P0001', 'conflict', 'una lista con una pregunta archivada en lugar de una vigente es conflicto');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', null) $$, 'P0001', 'conflict', 'una lista nula es conflicto');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', '{}'::uuid[]) $$, 'P0001', 'conflict', 'una lista vacía, con preguntas vigentes, es conflicto');
select lives_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000004', '{}'::uuid[]) $$, 'una plantilla sin preguntas se reordena con la lista vacía');
select pg_temp.act_reset();
select is(pg_temp.q_order('c1000000-0000-4000-8000-000000000001'), array['c2000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002']::uuid[], 'ningún conflicto movió nada');

-- Una plantilla archivada es histórica
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000002', array['c2000000-0000-4000-8000-000000000005']::uuid[]) $$, 'P0001', 'conflict', 'no se reordena una plantilla archivada');
select throws_ok($$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000005', 'yes_no', 'x', null, false, '{}') $$, 'P0001', 'conflict', 'no se edita una pregunta de una plantilla archivada');
select pg_temp.act_reset();
select is((select archived_at is null from public.checkin_questions where id = 'c2000000-0000-4000-8000-000000000005'), true, 'la pregunta de la plantilla archivada sigue como estaba');

-- replace_checkin_question --------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ insert into pg_temp.ids select 'n1', public.replace_checkin_question('c2000000-0000-4000-8000-000000000001', 'number', 'Peso de hoy', 'En ayunas', false, '{"min": 30, "max": 200, "unit": "kg"}') $$,
  'pro-a edita la pregunta q1: devuelve el id de la nueva'
);
select pg_temp.act_reset();
select isnt(pg_temp.id_of('n1'), 'c2000000-0000-4000-8000-000000000001'::uuid, 'la pregunta nueva no es la antigua');
select is(
  (select archived_at is not null from public.checkin_questions where id = 'c2000000-0000-4000-8000-000000000001'),
  true,
  'la antigua queda archivada (las respuestas ya dadas siguen siendo de ella)'
);
select results_eq(
  $$ select type::text, label, help, required from public.checkin_questions where id = 'c2000000-0000-4000-8000-000000000001' $$,
  $$ values ('scale', '¿Cómo te sientes?', 'De 1 a 10', true) $$,
  'el contenido de la antigua no cambia'
);
select results_eq(
  $$
    select template_id, "position", type::text, label, help, required, config, archived_at is null
    from public.checkin_questions where id = pg_temp.id_of('n1')
  $$,
  $$
    values (
      'c1000000-0000-4000-8000-000000000001'::uuid, 1, 'number', 'Peso de hoy', 'En ayunas', false,
      '{"min": 30, "max": 200, "unit": "kg"}'::jsonb, true
    )
  $$,
  'la nueva es de la misma plantilla, ocupa la posición de la antigua (la de q1 tras reordenar: 1) y es vigente'
);
select is(
  pg_temp.q_order('c1000000-0000-4000-8000-000000000001'),
  array['c2000000-0000-4000-8000-000000000003', pg_temp.id_of('n1'), 'c2000000-0000-4000-8000-000000000002']::uuid[],
  'el orden del cuestionario no se mueve: la nueva está donde estaba la antigua'
);
select is((select count(*) from public.checkin_questions where template_id = 'c1000000-0000-4000-8000-000000000001'), 5::bigint, 'ahora hay una pregunta más (la antigua, archivada, se conserva)');

-- Editar otra vez la antigua, ya archivada: conflicto (otro dispositivo la editó antes)
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000001', 'scale', 'Otra vez', null, false, '{}') $$, 'P0001', 'conflict', 'editar una pregunta ya archivada es conflicto');
select throws_ok($$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000004', 'text', 'Otra', null, false, '{}') $$, 'P0001', 'conflict', 'editar una pregunta archivada del fixture, también');
select pg_temp.act_reset();
select is((select count(*) from public.checkin_questions where template_id = 'c1000000-0000-4000-8000-000000000001'), 5::bigint, 'ningún conflicto creó preguntas');

-- Todo o nada: si la nueva no vale, la antigua sigue vigente
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000002', 'number', 'x', null, false, '{"min": 10, "max": 1}') $$,
  '23514',
  'new row for relation "checkin_questions" violates check constraint "checkin_questions_config_valid"',
  'una configuración que no vale (mínimo mayor que el máximo) la rechaza la base'
);
select throws_ok(
  $$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000002', 'number', '', null, false, '{}') $$,
  '23514',
  'new row for relation "checkin_questions" violates check constraint "checkin_questions_label_valid"',
  'una etiqueta vacía la rechaza la base'
);
select throws_ok(
  $$ select public.replace_checkin_question('c2000000-0000-4000-8000-000000000002', 'single_choice', 'x', null, false, '{"options": ["Solo una"]}') $$,
  '23514',
  'new row for relation "checkin_questions" violates check constraint "checkin_questions_config_valid"',
  'una opción única con una sola opción, también'
);
select pg_temp.act_reset();
select is(
  (select archived_at is null from public.checkin_questions where id = 'c2000000-0000-4000-8000-000000000002'),
  true,
  'tras cada rechazo la pregunta antigua sigue vigente: no se archiva sin sustituta'
);
select is((select count(*) from public.checkin_questions where template_id = 'c1000000-0000-4000-8000-000000000001'), 5::bigint, 'y no se creó ninguna pregunta');

-- Cada tipo se puede sustituir por otro (la nueva pregunta es de su tipo)
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ insert into pg_temp.ids select 'n2', public.replace_checkin_question('c2000000-0000-4000-8000-000000000002', 'multi_choice', 'Qué comes', null, true, '{"options": ["Carne", "Pescado", "Verdura"]}') $$,
  'una pregunta puede pasar a otro tipo con su propia configuración'
);
select pg_temp.act_reset();
select results_eq(
  $$ select type::text, required, config from public.checkin_questions where id = pg_temp.id_of('n2') $$,
  $$ values ('multi_choice', true, '{"options": ["Carne", "Pescado", "Verdura"]}'::jsonb) $$,
  'la nueva lleva el tipo y la configuración pedidos'
);

-- Un cliente con un check-in de la plantilla sigue leyendo la pregunta antigua y la nueva (sus respuestas son de la antigua)
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values ('c3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'c1000000-0000-4000-8000-000000000001', current_date);
select pg_temp.act_as('cli_a');
select is(
  (select count(*) from public.checkin_questions where template_id = 'c1000000-0000-4000-8000-000000000001'),
  6::bigint,
  'cli-a lee las seis preguntas de la plantilla de su check-in, también las archivadas (su historial)'
);
select pg_temp.act_reset();

-- pro-b no ve nada de esto ni lo cambia
select pg_temp.act_as('pro_b');
select is((select count(*) from public.checkin_questions), 1::bigint, 'pro-b solo ve la pregunta de su plantilla');
select pg_temp.act_reset();
select is(pg_temp.q_order('c1000000-0000-4000-8000-000000000003'), array['c2000000-0000-4000-8000-000000000006']::uuid[], 'y su plantilla no cambió');

-- El reorden con la plantilla vigente sigue funcionando tras las ediciones (con la nueva y sin la antigua)
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.reorder_checkin_questions('c1000000-0000-4000-8000-000000000001', array[pg_temp.id_of('n2'), 'c2000000-0000-4000-8000-000000000003', pg_temp.id_of('n1')]::uuid[]) $$,
  'tras las ediciones se reordena con las preguntas vigentes (sin las archivadas)'
);
select pg_temp.act_reset();
select is(pg_temp.q_positions('c1000000-0000-4000-8000-000000000001'), array[0, 1, 2], 'quedan en 0, 1, 2');
select is(
  pg_temp.q_order('c1000000-0000-4000-8000-000000000001'),
  array[pg_temp.id_of('n2'), 'c2000000-0000-4000-8000-000000000003', pg_temp.id_of('n1')]::uuid[],
  'y en el orden pedido'
);

select * from finish();
rollback;

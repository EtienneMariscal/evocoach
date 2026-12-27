-- Migración 009 (T1.8): check-ins (plantillas, preguntas, check-ins y respuestas) y las columnas de asignación de client_links.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   plantillas (a2…N): 1 de pro-a (por defecto, asignada a cli-a), 2 de pro-a archivada (solo la usa un check-in antiguo),
--     3 de pro-b (asignada a cli-b, sin check-ins) y 4 de pro-b (solo la usa un check-in de cli-b)
--   preguntas (b2…): 01 escala obligatoria, 02 número obligatorio (30–200 kg), 03 sí/no, 04 opción única, 05 opción múltiple,
--     06 texto (200), 07 escala obligatoria ARCHIVADA y 11 número sin máximo, todas de la plantilla 1; 09 de la 2; 08 de la 3; 10 y 12 (texto libre, sin tope propio) de la 4
--   check-ins (c2…): 01 pendiente, 02 enviado (respuestas a las preguntas 01 y 02) y 03 revisado (plantilla 2) de cli-a;
--     04 pendiente de cli-b (plantilla 4)
begin;

\ir support/harness.psql

select plan(222);

select pg_temp.setup_actors();

create function pg_temp.today() returns date language sql stable as $f$ select (now() at time zone 'utc')::date $f$;
grant execute on function pg_temp.today() to public;
create function pg_temp.affected(p_sql text) returns bigint language plpgsql as $f$
declare
  n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end;
$f$;
grant execute on function pg_temp.affected(text) to public;
-- Para guardar el id que devuelve la API y comparar después
create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

insert into public.checkin_templates (id, professional_id, name, is_default, archived_at)
values
  ('a2000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Check-in semanal', true, null),
  ('a2000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Plantilla antigua', false, now() - interval '30 days'),
  ('a2000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'Plantilla de pro-b', false, null),
  ('a2000000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', 'Otra plantilla de pro-b', false, null);
insert into public.checkin_questions (id, template_id, position, type, label, required, config, archived_at)
values
  ('b2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 1, 'scale', 'Ánimo', true, '{}', null),
  ('b2000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000001', 2, 'number', 'Peso', true, '{"min": 30, "max": 200, "unit": "kg"}', null),
  ('b2000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-000000000001', 3, 'yes_no', 'Dormiste bien', false, '{}', null),
  ('b2000000-0000-4000-8000-000000000004', 'a2000000-0000-4000-8000-000000000001', 4, 'single_choice', 'Energía', false, '{"options": ["Bien", "Regular", "Mal"]}', null),
  ('b2000000-0000-4000-8000-000000000005', 'a2000000-0000-4000-8000-000000000001', 5, 'multi_choice', 'Síntomas', false, '{"options": ["Dolor", "Fatiga", "Hambre"]}', null),
  ('b2000000-0000-4000-8000-000000000006', 'a2000000-0000-4000-8000-000000000001', 6, 'text', 'Comentarios', false, '{"max_length": 200}', null),
  ('b2000000-0000-4000-8000-000000000007', 'a2000000-0000-4000-8000-000000000001', 7, 'scale', 'Pregunta antigua', true, '{}', now() - interval '10 days'),
  ('b2000000-0000-4000-8000-000000000011', 'a2000000-0000-4000-8000-000000000001', 9, 'number', 'Cintura', false, '{"unit": "cm"}', null),
  ('b2000000-0000-4000-8000-000000000009', 'a2000000-0000-4000-8000-000000000002', 1, 'scale', 'Pregunta de la plantilla antigua', false, '{}', null),
  ('b2000000-0000-4000-8000-000000000008', 'a2000000-0000-4000-8000-000000000003', 1, 'scale', 'Ánimo de pro-b', false, '{}', null),
  ('b2000000-0000-4000-8000-000000000010', 'a2000000-0000-4000-8000-000000000004', 1, 'scale', 'Otra de pro-b', false, '{}', null),
  ('b2000000-0000-4000-8000-000000000012', 'a2000000-0000-4000-8000-000000000004', 2, 'text', 'Comentario libre', false, '{}', null);
update public.client_links set checkin_template_id = 'a2000000-0000-4000-8000-000000000001', checkin_weekday = 1 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
update public.client_links set checkin_template_id = 'a2000000-0000-4000-8000-000000000003', checkin_weekday = 3 where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values
  ('c2000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today()),
  ('c2000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() - 7),
  ('c2000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000002', pg_temp.today() - 14),
  ('c2000000-0000-4000-8000-000000000004', '55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', 'a2000000-0000-4000-8000-000000000004', pg_temp.today());
insert into public.checkin_answers (id, checkin_id, question_id, value_number)
values
  ('d2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000001', 7),
  ('d2000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000002', 70.5);
update public.checkins set status = 'submitted', submitted_at = now() where id = 'c2000000-0000-4000-8000-000000000002';
update public.checkins set status = 'submitted', submitted_at = now() where id = 'c2000000-0000-4000-8000-000000000003';
update public.checkins set status = 'reviewed', reviewed_at = now(), professional_feedback = 'Muy bien, sigue así' where id = 'c2000000-0000-4000-8000-000000000003';
-- (el fixture anotó actividad: se parte de cero)
delete from public.client_activity;

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_table('public', 'checkin_templates', 'existe checkin_templates');
select has_table('public', 'checkin_questions', 'existe checkin_questions');
select has_table('public', 'checkins', 'existe checkins');
select has_table('public', 'checkin_answers', 'existe checkin_answers');
select has_column('public', 'client_links', 'checkin_template_id', 'client_links tiene la plantilla del check-in');
select has_column('public', 'client_links', 'checkin_weekday', 'y el día de la semana');
select is(
  (select count(*) from pg_class where oid in (
    'public.checkin_templates'::regclass, 'public.checkin_questions'::regclass, 'public.checkins'::regclass, 'public.checkin_answers'::regclass
  ) and relrowsecurity),
  4::bigint,
  'RLS activado en las cuatro tablas'
);

-- Permisos de tabla: anon y service_role, ninguno; authenticated, solo leer (escribir, por columnas en plantillas y preguntas)
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default", privilege_type::text collate "default"
    from information_schema.table_privileges
    where table_schema = 'public'
      and table_name in ('checkin_templates', 'checkin_questions', 'checkins', 'checkin_answers')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3
  $$,
  $$
    values
      ('authenticated', 'checkin_answers', 'SELECT'), ('authenticated', 'checkin_questions', 'SELECT'),
      ('authenticated', 'checkin_templates', 'SELECT'), ('authenticated', 'checkins', 'SELECT')
  $$,
  'permisos de tabla: lista cerrada (nada para anon ni service_role, y la API solo lee)'
);
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default",
           column_name::text collate "default", privilege_type::text collate "default"
    from information_schema.column_privileges
    where table_schema = 'public'
      and table_name in ('checkin_templates', 'checkin_questions', 'checkins', 'checkin_answers')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3, 4
  $$,
  $$
    select g::text collate "default", t::text collate "default", c::text collate "default", p::text collate "default"
    from (
      select 'authenticated' as g, col.table_name::text as t, col.column_name::text as c, 'SELECT' as p
      from information_schema.columns col
      where col.table_schema = 'public'
        and col.table_name in ('checkin_templates', 'checkin_questions', 'checkins', 'checkin_answers')
      union all
      select 'authenticated', v.t, c, 'INSERT'
      from (values
        ('checkin_templates', array['professional_id', 'name', 'is_default']),
        ('checkin_questions', array['template_id', 'position', 'type', 'label', 'help', 'required', 'config'])
      ) as v(t, cols), unnest(v.cols) as c
      union all
      select 'authenticated', v.t, c, 'UPDATE'
      from (values
        ('checkin_templates', array['name', 'is_default', 'archived_at']),
        ('checkin_questions', array['position', 'archived_at'])
      ) as v(t, cols), unnest(v.cols) as c
    ) as x
    order by 1, 2, 3, 4
  $$,
  'permisos por columna: lista cerrada (de una pregunta solo cambian su posición y su archivado)'
);
select policies_are('public', 'checkin_templates', array['checkin_templates_select', 'checkin_templates_insert_own', 'checkin_templates_update_own'], 'políticas de checkin_templates');
select policies_are('public', 'checkin_questions', array['checkin_questions_select', 'checkin_questions_insert_own', 'checkin_questions_update_own'], 'políticas de checkin_questions');
select policies_are('public', 'checkins', array['checkins_select'], 'políticas de checkins (solo lectura)');
select policies_are('public', 'checkin_answers', array['checkin_answers_select'], 'políticas de checkin_answers (solo lectura)');
select policies_are('public', 'client_links', array['client_links_select_own'], 'client_links sigue con su única política: la API no escribe en el vínculo');

select results_eq(
  $$
    select p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute'),
           p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname in (
      'is_valid_question_config', 'my_client_template_ids', 'my_template_ids', 'my_editable_template_ids',
      'protect_checkin_template', 'protect_checkin_question', 'prepare_checkin', 'touch_activity_from_checkin', 'prepare_checkin_answer'
    )
    order by 1
  $$,
  $$
    values
      ('is_valid_question_config', false, true, true, false, 'search_path=""'),
      ('my_client_template_ids', false, true, false, true, 'search_path=""'),
      ('my_editable_template_ids', false, true, false, true, 'search_path=""'),
      ('my_template_ids', false, true, false, true, 'search_path=""'),
      ('prepare_checkin', false, false, false, true, 'search_path=""'),
      ('prepare_checkin_answer', false, false, false, true, 'search_path=""'),
      ('protect_checkin_question', false, false, false, false, 'search_path=""'),
      ('protect_checkin_template', false, false, false, false, 'search_path=""'),
      ('touch_activity_from_checkin', false, false, false, true, 'search_path=""')
  $$,
  'EXECUTE y SECURITY DEFINER de las funciones de los check-ins: lista cerrada, todas con search_path vacío'
);
select results_eq(
  $$
    select c.relname::text collate "default", t.tgname::text collate "default",
           (t.tgtype & 2) <> 0 as before_row, (t.tgtype & 4) <> 0 as on_insert, (t.tgtype & 16) <> 0 as on_update
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
      and c.relname in ('checkin_templates', 'checkin_questions', 'checkins', 'checkin_answers')
    order by 1, 2
  $$,
  $$
    values
      ('checkin_answers', 'checkin_answers_prepare', true, true, true),
      ('checkin_questions', 'checkin_questions_limit', false, true, false),
      ('checkin_questions', 'checkin_questions_protect', true, false, true),
      ('checkin_templates', 'checkin_templates_limit', false, true, false),
      ('checkin_templates', 'checkin_templates_protect', true, false, true),
      ('checkin_templates', 'checkin_templates_release_assignments', false, false, true),
      ('checkins', 'checkins_prepare', true, true, true),
      ('checkins', 'checkins_touch_activity', false, false, true)
  $$,
  'triggers de los check-ins: lista cerrada'
);

-- Configuración de las preguntas ---------------------------------------------------------------------------------------
select results_eq(
  $$ select n, private.is_valid_question_config(t, c) from (values
       (1, 'scale'::public.question_type, '{}'::jsonb), (2, 'scale', '{"min": 1}'), (3, 'yes_no', '{}'), (4, 'yes_no', '{"x": 1}'),
       (5, 'text', '{}'), (6, 'text', '{"max_length": 1}'), (7, 'text', '{"max_length": 2000}'), (8, 'text', '{"max_length": 0}'),
       (9, 'text', '{"max_length": 2001}'), (10, 'text', '{"max_length": "5"}'), (11, 'text', '{"max_length": 1.5}'), (12, 'text', '{"otra": 1}'),
       (13, 'number', '{}'), (14, 'number', '{"min": 0, "max": 10}'), (15, 'number', '{"min": 10, "max": 0}'), (16, 'number', '{"min": "a"}'),
       (17, 'number', '{"max": "a"}'), (18, 'number', '{"step": 0}'), (19, 'number', '{"step": 0.5}'), (20, 'number', '{"step": "1"}'),
       (21, 'number', '{"unit": "kg"}'), (22, 'number', '{"unit": ""}'), (23, 'number', jsonb_build_object('unit', repeat('x', 21))),
       (24, 'number', jsonb_build_object('unit', repeat('x', 20))), (25, 'number', '{"unit": 5}'), (26, 'number', '{"foo": 1}'),
       (27, 'number', '{"min": 5, "max": 5}'), (28, 'number', '{"unit": "   "}'),
       (29, 'single_choice', '{"options": ["a", "b"]}'), (30, 'single_choice', '{"options": ["a"]}'),
       (31, 'single_choice', (select jsonb_build_object('options', jsonb_agg('o' || g)) from generate_series(1, 21) g)),
       (32, 'single_choice', (select jsonb_build_object('options', jsonb_agg('o' || g)) from generate_series(1, 20) g)),
       (33, 'multi_choice', '{"options": ["a", "a"]}'), (34, 'multi_choice', '{"options": ["a", 1]}'), (35, 'multi_choice', '{"options": ["a", ""]}'),
       (36, 'multi_choice', jsonb_build_object('options', jsonb_build_array('a', repeat('x', 81)))),
       (37, 'multi_choice', jsonb_build_object('options', jsonb_build_array('a', repeat('x', 80)))),
       (38, 'multi_choice', '{"options": ["a", "   "]}'), (39, 'multi_choice', '{"options": ["a", "b"], "extra": 1}'), (40, 'multi_choice', '{}'),
       (41, 'multi_choice', '{"options": "ab"}'), (42, 'single_choice', '{"options": {"a": 1, "b": 2}}'),
       (43, 'scale', null), (44, 'scale', '[]'), (45, 'scale', '"x"'), (46, 'number', '[1]'),
       (47, 'number', '{"min": 99999999.9999}'), (48, 'number', '{"min": 100000000}'), (49, 'number', '{"max": -100000000}'),
       (50, 'number', '{"step": 0.0001}'), (51, 'number', '{"step": 0.00009}'), (52, 'number', '{"min": -99999999.9999, "max": 99999999.9999}'),
       (53, 'number', '{"max": 100000000}'), (54, 'number', '{"min": -100000000}')
     ) as x(n, t, c) order by n $$,
  $$ values
       (1, true), (2, false), (3, true), (4, false),
       (5, true), (6, true), (7, true), (8, false),
       (9, false), (10, false), (11, false), (12, false),
       (13, true), (14, true), (15, false), (16, false),
       (17, false), (18, false), (19, true), (20, false),
       (21, true), (22, false), (23, false),
       (24, true), (25, false), (26, false),
       (27, true), (28, false),
       (29, true), (30, false),
       (31, false),
       (32, true),
       (33, false), (34, false), (35, false),
       (36, false),
       (37, true),
       (38, false), (39, false), (40, false),
       (41, false), (42, false),
       (43, false), (44, false), (45, false), (46, false),
       (47, true), (48, false), (49, false),
       (50, true), (51, false), (52, true),
       (53, false), (54, false)
  $$,
  'configuración válida de cada tipo de pregunta, y las que no lo son'
);

-- checkin_templates -----------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ with i as (insert into public.checkin_templates (professional_id, name) values ('11111111-1111-4111-8111-111111111111', 'Check-in mensual') returning id)
     insert into pg_temp.ids select 'tpl_a', id from i $$,
  'pro-a crea una plantilla (con returning: la política de lectura lo permite)'
);
select results_eq(
  $$ select professional_id, name::text collate "default", is_default, archived_at is null from public.checkin_templates where id = pg_temp.id_of('tpl_a') $$,
  $$ values ('11111111-1111-4111-8111-111111111111'::uuid, 'Check-in mensual'::text, false, true) $$,
  'es suya, no es la de por defecto y no está archivada'
);
select throws_ok(
  $$ insert into public.checkin_templates (professional_id, name) values ('22222222-2222-4222-8222-222222222222', 'Ajena') $$,
  '42501', 'new row violates row-level security policy for table "checkin_templates"',
  'pro-a no crea plantillas a nombre de pro-b'
);
select throws_ok(
  $$ insert into public.checkin_templates (professional_id, name) values ('11111111-1111-4111-8111-111111111111', '') $$,
  '23514', 'new row for relation "checkin_templates" violates check constraint "checkin_templates_name_valid"',
  'el nombre no puede estar vacío'
);
select throws_ok(
  $$ insert into public.checkin_templates (professional_id, name) values ('11111111-1111-4111-8111-111111111111', '   ') $$,
  '23514', 'new row for relation "checkin_templates" violates check constraint "checkin_templates_name_valid"',
  'ni en blanco'
);
select throws_ok(
  $$ insert into public.checkin_templates (professional_id, name) values ('11111111-1111-4111-8111-111111111111', repeat('x', 121)) $$,
  '23514', 'new row for relation "checkin_templates" violates check constraint "checkin_templates_name_valid"',
  'ni de más de 120 caracteres'
);
select lives_ok(
  $$ insert into public.checkin_templates (professional_id, name) values ('11111111-1111-4111-8111-111111111111', repeat('x', 120)) $$,
  'pero 120 sí'
);
-- Una plantilla por defecto como mucho
select throws_ok(
  $$ insert into public.checkin_templates (professional_id, name, is_default) values ('11111111-1111-4111-8111-111111111111', 'Otra por defecto', true) $$,
  '23505', 'duplicate key value violates unique constraint "checkin_templates_one_default"',
  'solo una plantilla por defecto por profesional'
);
select lives_ok(
  $$ update public.checkin_templates set is_default = false where id = 'a2000000-0000-4000-8000-000000000001' $$,
  'se quita la de por defecto'
);
select lives_ok(
  $$ update public.checkin_templates set is_default = true where id = pg_temp.id_of('tpl_a') $$,
  'y se pone otra'
);
select is(
  (select count(*) from public.checkin_templates where professional_id = '11111111-1111-4111-8111-111111111111' and is_default),
  1::bigint,
  'pro-a tiene una sola por defecto'
);
select throws_ok(
  $$ update public.checkin_templates set archived_at = now() where id = pg_temp.id_of('tpl_a') $$,
  '23514', 'new row for relation "checkin_templates" violates check constraint "checkin_templates_default_not_archived"',
  'la plantilla por defecto no se archiva sin dejar de serlo'
);
select lives_ok(
  $$ update public.checkin_templates set archived_at = now(), is_default = false where id = pg_temp.id_of('tpl_a') $$,
  'se archiva dejando de ser la de por defecto'
);
select lives_ok($$ update public.checkin_templates set name = 'Check-in renombrado' where id = pg_temp.id_of('tpl_a') $$, 'el nombre se edita');
select lives_ok($$ update public.checkin_templates set name = 'x' where id = pg_temp.id_of('tpl_a') $$, 'un nombre de un solo carácter vale');
select throws_ok($$ update public.checkin_templates set professional_id = '22222222-2222-4222-8222-222222222222' where id = pg_temp.id_of('tpl_a') $$, '42501', 'permission denied for table checkin_templates', 'pero el dueño no: la API no puede escribirlo');
select throws_ok($$ delete from public.checkin_templates where id = pg_temp.id_of('tpl_a') $$, '42501', 'permission denied for table checkin_templates', 'las plantillas no se borran: se archivan');
select pg_temp.act_reset();
select throws_ok($$ update public.checkin_templates set professional_id = '22222222-2222-4222-8222-222222222222' where id = 'a2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin template owner is immutable', 'ni quien escribe con privilegios cambia el dueño');
select throws_ok($$ update public.checkin_templates set id = 'a2000000-0000-4000-8000-0000000000aa' where id = 'a2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin template owner is immutable', 'ni el id');
select throws_ok($$ update public.checkin_templates set created_at = now() - interval '1 year' where id = 'a2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin template owner is immutable', 'ni la fecha de creación');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.checkin_templates), 2::bigint, 'pro-b ve sus dos plantillas y ninguna de pro-a');
select is(pg_temp.affected($$ update public.checkin_templates set name = 'Hackeada' where id = 'a2000000-0000-4000-8000-000000000001' $$), 0::bigint, 'pro-b no edita plantillas de pro-a');
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select id from public.checkin_templates order by 1 $$,
  $$ values ('a2000000-0000-4000-8000-000000000001'::uuid), ('a2000000-0000-4000-8000-000000000002'::uuid) $$,
  'cli-a lee la plantilla asignada en su vínculo y la de su check-in antiguo, y ninguna más'
);
select throws_ok(
  $$ insert into public.checkin_templates (professional_id, name) values ('44444444-4444-4444-8444-444444444444', 'De un cliente') $$,
  '23503', 'insert or update on table "checkin_templates" violates foreign key constraint "checkin_templates_professional_id_fkey"',
  'un cliente no crea plantillas: no es profesional'
);
select is(pg_temp.affected($$ update public.checkin_templates set name = 'Hackeada' where id = 'a2000000-0000-4000-8000-000000000001' $$), 0::bigint, 'ni edita la que lee');
select pg_temp.act_as('cli_b');
select results_eq(
  $$ select id from public.checkin_templates order by 1 $$,
  $$ values ('a2000000-0000-4000-8000-000000000003'::uuid), ('a2000000-0000-4000-8000-000000000004'::uuid) $$,
  'cli-b lee la asignada en su vínculo (sin check-ins) y la de su check-in (no asignada)'
);
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.checkin_templates), 0::bigint, 'un profesional sin plantillas no ve las de otros');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.checkin_templates), 0::bigint, 'quien no ha completado el alta, tampoco');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.checkin_templates $$, '42501', 'permission denied for table checkin_templates', 'anon no lee checkin_templates');
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.checkin_templates $$, '42501', 'permission denied for table checkin_templates', 'service_role tampoco');
select pg_temp.act_reset();

-- checkin_questions --------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ with i as (insert into public.checkin_questions (template_id, position, type, label, config) values ('a2000000-0000-4000-8000-000000000001', 8, 'number', 'Cintura', '{"unit": "cm"}') returning id)
     insert into pg_temp.ids select 'q_a', id from i $$,
  'pro-a añade una pregunta a su plantilla'
);
select lives_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label, help)
     select id, 1, 'scale', repeat('x', 200), repeat('y', 500) from public.checkin_templates where professional_id = '11111111-1111-4111-8111-111111111111' and name = repeat('x', 120) $$,
  'una pregunta con el texto de 200 caracteres y la ayuda de 500 vale'
);
select results_eq(
  $$ select position, type::text collate "default", label::text collate "default", required, config::text collate "default", archived_at is null from public.checkin_questions where id = pg_temp.id_of('q_a') $$,
  $$ values (8, 'number'::text, 'Cintura'::text, false, '{"unit": "cm"}'::text, true) $$,
  'con lo que se pidió, no obligatoria y sin archivar'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label, config) values ('a2000000-0000-4000-8000-000000000001', 9, 'scale', 'Mal configurada', '{"min": 1}') $$,
  '23514', 'new row for relation "checkin_questions" violates check constraint "checkin_questions_config_valid"',
  'una configuración que no es del tipo no vale'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-000000000001', 9, 'scale', '') $$,
  '23514', 'new row for relation "checkin_questions" violates check constraint "checkin_questions_label_valid"',
  'el texto de la pregunta no puede estar vacío'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-000000000001', 9, 'scale', '   ') $$,
  '23514', 'new row for relation "checkin_questions" violates check constraint "checkin_questions_label_valid"',
  'ni en blanco'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-000000000001', 9, 'scale', repeat('x', 201)) $$,
  '23514', 'new row for relation "checkin_questions" violates check constraint "checkin_questions_label_valid"',
  'ni de más de 200 caracteres'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label, help) values ('a2000000-0000-4000-8000-000000000001', 9, 'scale', 'Con ayuda', repeat('x', 501)) $$,
  '23514', 'new row for relation "checkin_questions" violates check constraint "checkin_questions_help_length"',
  'la ayuda tiene un máximo de 500 caracteres'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label, help) values ('a2000000-0000-4000-8000-000000000001', 9, 'scale', 'Ayuda vacía', '') $$,
  '23514', 'new row for relation "checkin_questions" violates check constraint "checkin_questions_help_length"',
  'la ayuda, si hay, no está vacía'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label, help) values ('a2000000-0000-4000-8000-000000000001', 9, 'scale', 'Ayuda en blanco', '   ') $$,
  '23514', 'new row for relation "checkin_questions" violates check constraint "checkin_questions_help_length"',
  'ni en blanco'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-000000000001', -1, 'scale', 'Posición negativa') $$,
  '23514', 'new row for relation "checkin_questions" violates check constraint "checkin_questions_position_range"',
  'la posición no es negativa'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-000000000003', 1, 'scale', 'En la plantilla de pro-b') $$,
  '42501', 'new row violates row-level security policy for table "checkin_questions"',
  'pro-a no añade preguntas a la plantilla de pro-b'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-000000000002', 2, 'scale', 'En una archivada') $$,
  '42501', 'new row violates row-level security policy for table "checkin_questions"',
  'ni a una plantilla archivada'
);
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-0000000000ff', 1, 'scale', 'En una que no existe') $$,
  '42501', 'new row violates row-level security policy for table "checkin_questions"',
  'ni a una que no existe: el mismo error'
);
-- Solo-añadir: la API solo cambia la posición y el archivado
select throws_ok($$ update public.checkin_questions set label = 'Otro texto' where id = pg_temp.id_of('q_a') $$, '42501', 'permission denied for table checkin_questions', 'el texto de una pregunta no se edita: se archiva y se crea otra');
select throws_ok($$ update public.checkin_questions set type = 'text' where id = pg_temp.id_of('q_a') $$, '42501', 'permission denied for table checkin_questions', 'ni su tipo');
select throws_ok($$ update public.checkin_questions set help = 'Ayuda' where id = pg_temp.id_of('q_a') $$, '42501', 'permission denied for table checkin_questions', 'ni su ayuda');
select throws_ok($$ update public.checkin_questions set required = true where id = pg_temp.id_of('q_a') $$, '42501', 'permission denied for table checkin_questions', 'ni si es obligatoria');
select throws_ok($$ update public.checkin_questions set config = '{}' where id = pg_temp.id_of('q_a') $$, '42501', 'permission denied for table checkin_questions', 'ni su configuración');
select throws_ok($$ update public.checkin_questions set template_id = 'a2000000-0000-4000-8000-000000000003' where id = pg_temp.id_of('q_a') $$, '42501', 'permission denied for table checkin_questions', 'ni su plantilla');
select throws_ok($$ delete from public.checkin_questions where id = pg_temp.id_of('q_a') $$, '42501', 'permission denied for table checkin_questions', 'ni se borra');
select lives_ok($$ update public.checkin_questions set position = 9 where id = pg_temp.id_of('q_a') $$, 'la posición sí cambia');
select lives_ok($$ update public.checkin_questions set archived_at = now() where id = pg_temp.id_of('q_a') $$, 'y se archiva');
select throws_ok($$ update public.checkin_questions set archived_at = null where id = pg_temp.id_of('q_a') $$, '42501', 'archived checkin question cannot be restored', 'pero una archivada no se restaura');
select throws_ok($$ update public.checkin_questions set archived_at = now() + interval '1 day' where id = pg_temp.id_of('q_a') $$, '42501', 'archived checkin question cannot be restored', 'ni se le cambia la fecha de archivado');
select is(pg_temp.affected($$ update public.checkin_questions set position = 5 where id = 'b2000000-0000-4000-8000-000000000009' $$), 0::bigint, 'las preguntas de una plantilla archivada no se tocan');
select pg_temp.act_reset();
select throws_ok($$ update public.checkin_questions set label = 'Otro texto' where id = 'b2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin question content is immutable', 'ni quien escribe con privilegios cambia el texto');
select throws_ok($$ update public.checkin_questions set type = 'text', config = '{}' where id = 'b2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin question content is immutable', 'ni el tipo');
select throws_ok($$ update public.checkin_questions set help = 'Ayuda' where id = 'b2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin question content is immutable', 'ni la ayuda');
select throws_ok($$ update public.checkin_questions set required = false where id = 'b2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin question content is immutable', 'ni si es obligatoria');
select throws_ok($$ update public.checkin_questions set config = '{"x": 1}' where id = 'b2000000-0000-4000-8000-000000000002' $$, '42501', 'checkin question content is immutable', 'ni la configuración');
select throws_ok($$ update public.checkin_questions set template_id = 'a2000000-0000-4000-8000-000000000003' where id = 'b2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin question content is immutable', 'ni la plantilla');
select throws_ok($$ update public.checkin_questions set id = 'b2000000-0000-4000-8000-0000000000aa' where id = 'b2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin question content is immutable', 'ni el id');
select throws_ok($$ update public.checkin_questions set created_at = now() - interval '1 year' where id = 'b2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin question content is immutable', 'ni la fecha de creación');
select pg_temp.act_as('pro_b');
select is(pg_temp.affected($$ update public.checkin_questions set position = 5 where id = 'b2000000-0000-4000-8000-000000000001' $$), 0::bigint, 'pro-b no mueve preguntas de pro-a');
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-000000000001', 1, 'scale', 'En la plantilla de pro-a') $$,
  '42501', 'new row violates row-level security policy for table "checkin_questions"',
  'ni añade preguntas a plantillas de pro-a'
);
select is((select count(*) from public.checkin_questions), 3::bigint, 'pro-b ve las preguntas de sus plantillas y ninguna de pro-a');
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ insert into public.checkin_questions (template_id, position, type, label) values ('a2000000-0000-4000-8000-000000000001', 1, 'scale', 'Del cliente') $$,
  '42501', 'new row violates row-level security policy for table "checkin_questions"',
  'un cliente no añade preguntas'
);
select is(pg_temp.affected($$ update public.checkin_questions set position = 5 where id = 'b2000000-0000-4000-8000-000000000001' $$), 0::bigint, 'ni las mueve');
select is((select count(*) from public.checkin_questions where template_id = 'a2000000-0000-4000-8000-000000000001'), 9::bigint, 'cli-a lee las preguntas de su plantilla, también las archivadas');
select is((select count(*) from public.checkin_questions where template_id = 'a2000000-0000-4000-8000-000000000002'), 1::bigint, 'y las de la plantilla de su check-in antiguo');
select is((select count(*) from public.checkin_questions), 10::bigint, 'y ninguna otra');
select pg_temp.act_as('cli_b');
select results_eq(
  $$ select id from public.checkin_questions order by 1 $$,
  $$ values ('b2000000-0000-4000-8000-000000000008'::uuid), ('b2000000-0000-4000-8000-000000000010'::uuid), ('b2000000-0000-4000-8000-000000000012'::uuid) $$,
  'cli-b lee las de la plantilla asignada y las de la de su check-in'
);
select pg_temp.act_as('pro_a');
select is((select count(*) from public.checkin_questions), 11::bigint, 'pro-a ve las preguntas de sus plantillas');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.checkin_questions), 0::bigint, 'un profesional sin plantillas no ve preguntas');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.checkin_questions), 0::bigint, 'quien no ha completado el alta, tampoco');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.checkin_questions $$, '42501', 'permission denied for table checkin_questions', 'anon no lee checkin_questions');
select pg_temp.act_reset();

-- checkins ----------------------------------------------------------------------------------------------------------------
-- Los crea el job (como postgres): lo que se exige a quien escriba
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on, status, submitted_at) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 7, 'submitted', now()) $$,
  '23514', 'checkin must start pending',
  'un check-in nace pendiente'
);
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222', 'a2000000-0000-4000-8000-000000000003', pg_temp.today() + 7) $$,
  '42501', 'checkin link not available',
  'dirigido a un profesional sin vínculo activo con el cliente, no'
);
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '33333333-3333-4333-8333-333333333333', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 7) $$,
  '42501', 'checkin link not available',
  'ni a uno sin clientes'
);
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000003', pg_temp.today() + 7) $$,
  '42501', 'checkin template not available',
  'con una plantilla de otro profesional, no'
);
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-0000000000ff', pg_temp.today() + 7) $$,
  '42501', 'checkin template not available',
  'ni con una que no existe: el mismo error'
);
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today()) $$,
  '23505', 'duplicate key value violates unique constraint "checkins_client_due_key"',
  'un check-in por cliente y día'
);
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', date '1999-12-31') $$,
  '23514', 'new row for relation "checkins" violates check constraint "checkins_due_range"',
  'el día no puede ser anterior al año 2000'
);
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on, professional_feedback) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 7, 'Sin revisar') $$,
  '23514', 'new row for relation "checkins" violates check constraint "checkins_feedback_valid"',
  'un check-in sin revisar no lleva comentario'
);
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on, submitted_at) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 7, now()) $$,
  '23514', 'new row for relation "checkins" violates check constraint "checkins_status_times"',
  'ni hora de envío'
);
select throws_ok(
  $$ insert into public.checkins (client_id, client_role, professional_id, template_id, due_on) values ('11111111-1111-4111-8111-111111111111', 'client', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 7) $$,
  '42501', 'checkin link not available',
  'un profesional no es cliente de nadie (ni de sí mismo)'
);
select lives_ok(
  $$ insert into public.checkins (id, client_id, professional_id, template_id, due_on, client_updated_at) values ('c2000000-0000-4000-8000-000000000011', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 7, '-infinity') $$,
  'un check-in con una hora de cliente de -infinity'
);
select is((select client_updated_at from public.checkins where id = 'c2000000-0000-4000-8000-000000000011'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
select lives_ok(
  $$ insert into public.checkins (id, client_id, professional_id, template_id, due_on, client_updated_at) values ('c2000000-0000-4000-8000-000000000012', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 14, now() + interval '2 days') $$,
  'y con una hora de cliente adelantada'
);
select is((select client_updated_at from public.checkins where id = 'c2000000-0000-4000-8000-000000000012'), now(), 'se acota a la hora del servidor');
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on, client_updated_at) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 50, null) $$,
  '23502', 'null value in column "client_updated_at" of relation "checkins" violates not-null constraint',
  'una hora de cliente NULL falla (no se disfraza de 2000-01-01)'
);
select throws_ok(
  $$ update public.checkins set client_updated_at = null where id = 'c2000000-0000-4000-8000-000000000012' $$,
  '23502', 'null value in column "client_updated_at" of relation "checkins" violates not-null constraint',
  'tampoco al editar'
);
select lives_ok(
  $$ insert into public.checkins (id, client_id, professional_id, template_id, due_on) values ('c2000000-0000-4000-8000-000000000013', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000002', pg_temp.today() + 21) $$,
  'una plantilla archivada también origina un check-in (la archivó el profesional después de asignarla)'
);
-- Ciclo de vida
select throws_ok($$ update public.checkins set status = 'reviewed', submitted_at = now(), reviewed_at = now() where id = 'c2000000-0000-4000-8000-000000000001' $$, '42501', 'invalid checkin status transition', 'pendiente no pasa directo a revisado');
select throws_ok($$ update public.checkins set status = 'submitted', submitted_at = now() where id = 'c2000000-0000-4000-8000-000000000001' $$, '23514', 'checkin is incomplete', 'no se envía sin las respuestas obligatorias');
select throws_ok($$ update public.checkins set status = 'pending', submitted_at = null where id = 'c2000000-0000-4000-8000-000000000002' $$, '42501', 'invalid checkin status transition', 'uno enviado no vuelve a pendiente');
select throws_ok($$ update public.checkins set status = 'submitted', reviewed_at = null, professional_feedback = null where id = 'c2000000-0000-4000-8000-000000000003' $$, '42501', 'invalid checkin status transition', 'ni uno revisado a enviado');
select throws_ok($$ update public.checkins set submitted_at = now() - interval '1 day' where id = 'c2000000-0000-4000-8000-000000000002' $$, '42501', 'submitted checkin is immutable', 'el envío no se reescribe');
select throws_ok($$ update public.checkins set client_updated_at = now() - interval '1 day' where id = 'c2000000-0000-4000-8000-000000000002' $$, '42501', 'submitted checkin is immutable', 'ni la hora del cliente');
select throws_ok($$ update public.checkins set professional_feedback = 'Otro comentario' where id = 'c2000000-0000-4000-8000-000000000003' $$, '42501', 'reviewed checkin is immutable', 'un check-in revisado no cambia de comentario');
select throws_ok($$ update public.checkins set reviewed_at = now() + interval '1 hour' where id = 'c2000000-0000-4000-8000-000000000003' $$, '42501', 'reviewed checkin is immutable', 'ni de hora de revisión');
select throws_ok($$ update public.checkins set template_id = 'a2000000-0000-4000-8000-000000000002' where id = 'c2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin key is immutable', 'la plantilla de un check-in no cambia');
select throws_ok($$ update public.checkins set professional_id = '22222222-2222-4222-8222-222222222222' where id = 'c2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin key is immutable', 'ni su profesional');
select throws_ok($$ update public.checkins set client_id = '55555555-5555-4555-8555-555555555555' where id = 'c2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin key is immutable', 'ni su cliente');
select throws_ok($$ update public.checkins set due_on = pg_temp.today() + 100 where id = 'c2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin key is immutable', 'ni su día');
select throws_ok($$ update public.checkins set id = 'c2000000-0000-4000-8000-0000000000aa' where id = 'c2000000-0000-4000-8000-000000000001' $$, '42501', 'checkin key is immutable', 'ni su id');
select throws_ok($$ update public.checkins set status = 'reviewed', reviewed_at = now(), professional_feedback = repeat('x', 2001) where id = 'c2000000-0000-4000-8000-000000000002' $$, '23514', 'new row for relation "checkins" violates check constraint "checkins_feedback_valid"', 'el comentario tiene un máximo de 2000 caracteres');
select throws_ok($$ update public.checkins set status = 'reviewed', reviewed_at = now(), professional_feedback = '   ' where id = 'c2000000-0000-4000-8000-000000000002' $$, '23514', 'new row for relation "checkins" violates check constraint "checkins_feedback_valid"', 'ni en blanco');
select throws_ok($$ update public.checkins set status = 'reviewed', reviewed_at = now() - interval '1 day' where id = 'c2000000-0000-4000-8000-000000000002' $$, '23514', 'new row for relation "checkins" violates check constraint "checkins_status_times"', 'ni se revisa antes de enviarse');
select throws_ok($$ update public.checkins set status = 'reviewed' where id = 'c2000000-0000-4000-8000-000000000002' $$, '23514', 'new row for relation "checkins" violates check constraint "checkins_status_times"', 'una revisión lleva su hora');
select lives_ok($$ update public.checkins set status = 'reviewed', reviewed_at = now(), professional_feedback = repeat('x', 2000) where id = 'c2000000-0000-4000-8000-000000000002' $$, 'un comentario de 2000 caracteres sí vale');
select is((select status::text from public.checkins where id = 'c2000000-0000-4000-8000-000000000002'), 'reviewed', 'y el check-in queda revisado');
-- La pregunta obligatoria archivada (07) no impide enviar; las respuestas obligatorias vigentes sí: se envía el 01 con ellas
insert into public.checkin_answers (checkin_id, question_id, value_number) values ('c2000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001', 4);
select throws_ok($$ update public.checkins set status = 'submitted', submitted_at = now() where id = 'c2000000-0000-4000-8000-000000000001' $$, '23514', 'checkin is incomplete', 'con una sola de las dos obligatorias, tampoco');
insert into public.checkin_answers (checkin_id, question_id, value_number) values ('c2000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000002', 82.5);
select is((select count(*) from public.client_activity), 0::bigint, 'hasta aquí no se ha enviado ningún check-in nuevo: no hay actividad');
select lives_ok($$ update public.checkins set status = 'submitted', submitted_at = now(), client_updated_at = now() where id = 'c2000000-0000-4000-8000-000000000001' $$, 'con las dos obligatorias respondidas se envía (la 07, archivada y obligatoria, no cuenta)');
select results_eq(
  $$ select last_checkin_at = now(), last_activity_at = now(), last_weight_on is null from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true, true) $$,
  'enviar un check-in anota el último check-in y la actividad del cliente'
);
select throws_ok(
  $$ insert into public.checkin_answers (checkin_id, question_id, value_text) values ('c2000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000006', 'Tarde') $$,
  '55000', 'checkin is not open',
  'ya enviado, no admite respuestas nuevas'
);
-- Las horas de envío y de revisión se acotan entre 2000-01-01 y ahora; el cliente envía y el profesional revisa
select lives_ok(
  $$ update public.checkins set status = 'submitted', submitted_at = timestamptz '2099-01-01 00:00+00' where id = 'c2000000-0000-4000-8000-000000000013' $$,
  'se envía un check-in con una hora de envío en el año 2099'
);
select is((select submitted_at from public.checkins where id = 'c2000000-0000-4000-8000-000000000013'), now(), 'se acota a la hora del servidor');
select lives_ok(
  $$ update public.checkins set status = 'reviewed', reviewed_at = timestamptz '2099-01-01 00:00+00', professional_feedback = 'Visto' where id = 'c2000000-0000-4000-8000-000000000013' $$,
  'y se revisa con una hora de revisión en el año 2099'
);
select is((select reviewed_at from public.checkins where id = 'c2000000-0000-4000-8000-000000000013'), now(), 'también acotada');
select lives_ok(
  $$ insert into public.checkins (id, client_id, professional_id, template_id, due_on) values ('c2000000-0000-4000-8000-000000000014', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000002', pg_temp.today() + 28) $$,
  'otro check-in pendiente de la plantilla antigua'
);
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok(
  $$ update public.checkins set status = 'submitted', submitted_at = '-infinity' where id = 'c2000000-0000-4000-8000-000000000014' $$,
  'cli-a, con sesión, envía su check-in (con una hora de envío de -infinity)'
);
select pg_temp.act_reset();
select is((select submitted_at from public.checkins where id = 'c2000000-0000-4000-8000-000000000014'), timestamptz '2000-01-01 00:00+00', 'se acota por abajo a 2000-01-01');
-- La API no escribe check-ins
select pg_temp.act_as('cli_a');
select throws_ok($$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 30) $$, '42501', 'permission denied for table checkins', 'cli-a no crea check-ins');
select throws_ok($$ update public.checkins set status = 'submitted', submitted_at = now() where id = 'c2000000-0000-4000-8000-000000000011' $$, '42501', 'permission denied for table checkins', 'ni los envía por la API (lo hace la RPC)');
select throws_ok($$ delete from public.checkins where id = 'c2000000-0000-4000-8000-000000000011' $$, '42501', 'permission denied for table checkins', 'ni los borra');
select is((select count(*) from public.checkins where client_id = '44444444-4444-4444-8444-444444444444'), 7::bigint, 'cli-a ve sus siete check-ins');
select is((select count(*) from public.checkins where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y ninguno de cli-b');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.checkins), 1::bigint, 'cli-b solo ve el suyo');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.checkins where client_id = '44444444-4444-4444-8444-444444444444'), 7::bigint, 'pro-a ve los check-ins dirigidos a él de su cliente');
select is((select count(*) from public.checkins where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y ninguno de cli-b');
select throws_ok($$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 30) $$, '42501', 'permission denied for table checkins', 'pro-a no crea check-ins por la API');
select throws_ok($$ update public.checkins set status = 'reviewed', reviewed_at = now(), professional_feedback = 'Hecho' where id = 'c2000000-0000-4000-8000-000000000001' $$, '42501', 'permission denied for table checkins', 'ni los revisa por la API (lo hace la RPC)');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.checkins), 1::bigint, 'pro-b solo ve el check-in de su cliente');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.checkins), 0::bigint, 'un profesional sin clientes no ve nada');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.checkins), 0::bigint, 'quien no ha completado el alta, tampoco');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.checkins $$, '42501', 'permission denied for table checkins', 'anon no lee checkins');
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.checkins $$, '42501', 'permission denied for table checkins', 'service_role tampoco');
select pg_temp.act_reset();

-- Actividad al enviar: la hora es la del cliente (no la de llegada), el último check-in es la hora de envío, ninguna de las dos
-- retrocede, y editar un check-in sin enviarlo no anota nada
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values
  ('c2000000-0000-4000-8000-000000000015', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000002', pg_temp.today() + 60),
  ('c2000000-0000-4000-8000-000000000016', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000002', pg_temp.today() + 61),
  ('c2000000-0000-4000-8000-000000000017', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000002', pg_temp.today() + 62);
delete from public.client_activity;
update public.checkins set status = 'submitted', client_updated_at = now() - interval '10 days', submitted_at = now() - interval '9 days' where id = 'c2000000-0000-4000-8000-000000000015';
select results_eq(
  $$ select last_activity_at = now() - interval '10 days', last_checkin_at = now() - interval '9 days' from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true) $$,
  'un envío anota la hora del cliente como actividad y la de envío como último check-in, no la de llegada'
);
update public.checkins set status = 'submitted', client_updated_at = now() - interval '20 days', submitted_at = now() - interval '19 days' where id = 'c2000000-0000-4000-8000-000000000016';
select results_eq(
  $$ select last_activity_at = now() - interval '10 days', last_checkin_at = now() - interval '9 days' from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true) $$,
  'un envío más antiguo que el último no hace retroceder ni la actividad ni el último check-in'
);
update public.checkins set status = 'submitted', client_updated_at = now() - interval '1 day', submitted_at = now() - interval '2 hours' where id = 'c2000000-0000-4000-8000-000000000017';
select results_eq(
  $$ select last_activity_at = now() - interval '1 day', last_checkin_at = now() - interval '2 hours' from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (true, true) $$,
  'y uno más reciente sí los adelanta'
);
delete from public.client_activity;
update public.checkins set status = 'submitted' where id = 'c2000000-0000-4000-8000-000000000015';
select is((select count(*) from public.client_activity), 0::bigint, 'una edición que no envía nada no anota actividad');

-- checkin_answers --------------------------------------------------------------------------------------------------------
-- Cada intento se hace sobre el check-in pendiente 04 de cli-b (plantilla 4 de pro-b) con una plantilla propia de preguntas de
-- todos los tipos: se monta una pendiente nueva de cli-b y se prueban las preguntas de la plantilla 1 sobre un check-in de cli-a
insert into public.checkins (id, client_id, professional_id, template_id, due_on) values ('c2000000-0000-4000-8000-000000000021', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 40);
create function pg_temp.try_answer(p_question uuid, p_number numeric, p_text text, p_json jsonb) returns text
language plpgsql
as $f$
begin
  insert into public.checkin_answers (checkin_id, question_id, value_number, value_text, value_json)
  values ('c2000000-0000-4000-8000-000000000021', p_question, p_number, p_text, p_json);
  delete from public.checkin_answers where checkin_id = 'c2000000-0000-4000-8000-000000000021' and question_id = p_question;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$f$;
select results_eq(
  $$ select n, pg_temp.try_answer(q, num, txt, js) from (values
       (1, 'b2000000-0000-4000-8000-000000000001'::uuid, 1::numeric, null::text, null::jsonb),
       (2, 'b2000000-0000-4000-8000-000000000001', 10, null, null),
       (3, 'b2000000-0000-4000-8000-000000000001', 0, null, null),
       (4, 'b2000000-0000-4000-8000-000000000001', 11, null, null),
       (5, 'b2000000-0000-4000-8000-000000000001', 5.5, null, null),
       (6, 'b2000000-0000-4000-8000-000000000001', null, 'siete', null),
       (7, 'b2000000-0000-4000-8000-000000000002', 30, null, null),
       (8, 'b2000000-0000-4000-8000-000000000002', 200, null, null),
       (9, 'b2000000-0000-4000-8000-000000000002', 29.9999, null, null),
       (10, 'b2000000-0000-4000-8000-000000000002', 200.0001, null, null),
       (11, 'b2000000-0000-4000-8000-000000000002', null, 'mucho', null),
       (12, 'b2000000-0000-4000-8000-000000000003', null, null, 'true'),
       (13, 'b2000000-0000-4000-8000-000000000003', null, null, 'false'),
       (14, 'b2000000-0000-4000-8000-000000000003', null, null, '1'),
       (15, 'b2000000-0000-4000-8000-000000000003', null, 'sí', null),
       (16, 'b2000000-0000-4000-8000-000000000004', null, 'Bien', null),
       (17, 'b2000000-0000-4000-8000-000000000004', null, 'Otra', null),
       (18, 'b2000000-0000-4000-8000-000000000004', 3, null, null),
       (19, 'b2000000-0000-4000-8000-000000000005', null, null, '["Dolor"]'),
       (20, 'b2000000-0000-4000-8000-000000000005', null, null, '["Dolor", "Fatiga", "Hambre"]'),
       (21, 'b2000000-0000-4000-8000-000000000005', null, null, '[]'),
       (22, 'b2000000-0000-4000-8000-000000000005', null, null, '["Otra"]'),
       (23, 'b2000000-0000-4000-8000-000000000005', null, null, '["Dolor", "Dolor"]'),
       (24, 'b2000000-0000-4000-8000-000000000005', null, null, '[1]'),
       (25, 'b2000000-0000-4000-8000-000000000005', null, null, '["Dolor", "Fatiga", "Hambre", "Dolor"]'),
       (26, 'b2000000-0000-4000-8000-000000000005', null, null, '{"a": 1}'),
       (27, 'b2000000-0000-4000-8000-000000000005', null, 'Dolor', null),
       (28, 'b2000000-0000-4000-8000-000000000006', null, 'Todo bien', null),
       (29, 'b2000000-0000-4000-8000-000000000006', null, repeat('x', 200), null),
       (30, 'b2000000-0000-4000-8000-000000000006', null, repeat('x', 201), null),
       (31, 'b2000000-0000-4000-8000-000000000006', 5, null, null),
       (32, 'b2000000-0000-4000-8000-000000000001', 1, 'dos valores', null),
       (33, 'b2000000-0000-4000-8000-000000000001', null, null, null),
       (34, 'b2000000-0000-4000-8000-000000000007', 3, null, null),
       (35, 'b2000000-0000-4000-8000-000000000008', 3, null, null),
       (36, 'b2000000-0000-4000-8000-0000000000ff', 3, null, null),
       (37, 'b2000000-0000-4000-8000-000000000006', null, '', null),
       (38, 'b2000000-0000-4000-8000-000000000006', null, '   ', null),
       (39, 'b2000000-0000-4000-8000-000000000006', null, E'\u202e   ', null),
       (40, 'b2000000-0000-4000-8000-000000000011', 'NaN', null, null),
       (41, 'b2000000-0000-4000-8000-000000000011', -5, null, null),
       (42, 'b2000000-0000-4000-8000-000000000011', 1234.5, null, null),
       (43, 'b2000000-0000-4000-8000-000000000002', 'NaN', null, null)
     ) as x(n, q, num, txt, js) order by n $$,
  $$ values
       (1, 'ok'), (2, 'ok'),
       (3, 'new row for relation "checkin_answers" violates check constraint "checkin_answers_value_type"'),
       (4, 'new row for relation "checkin_answers" violates check constraint "checkin_answers_value_type"'),
       (5, 'new row for relation "checkin_answers" violates check constraint "checkin_answers_value_type"'),
       (6, 'new row for relation "checkin_answers" violates check constraint "checkin_answers_value_type"'),
       (7, 'ok'), (8, 'ok'),
       (9, 'answer does not match the question'),
       (10, 'answer does not match the question'),
       (11, 'answer does not match the question'),
       (12, 'ok'), (13, 'ok'),
       (14, 'new row for relation "checkin_answers" violates check constraint "checkin_answers_value_type"'),
       (15, 'new row for relation "checkin_answers" violates check constraint "checkin_answers_value_type"'),
       (16, 'ok'),
       (17, 'answer does not match the question'),
       (18, 'answer does not match the question'),
       (19, 'ok'), (20, 'ok'),
       (21, 'answer does not match the question'),
       (22, 'answer does not match the question'),
       (23, 'answer does not match the question'),
       (24, 'answer does not match the question'),
       (25, 'answer does not match the question'),
       (26, 'answer does not match the question'),
       (27, 'answer does not match the question'),
       (28, 'ok'), (29, 'ok'),
       (30, 'answer does not match the question'),
       (31, 'answer does not match the question'),
       (32, 'new row for relation "checkin_answers" violates check constraint "checkin_answers_one_value"'),
       (33, 'new row for relation "checkin_answers" violates check constraint "checkin_answers_one_value"'),
       (34, 'ok'),
       (35, 'question not available'),
       (36, 'question not available'),
       (37, 'answer does not match the question'),
       (38, 'answer does not match the question'),
       (39, 'answer does not match the question'),
       (40, 'new row for relation "checkin_answers" violates check constraint "checkin_answers_value_type"'),
       (41, 'ok'),
       (42, 'ok'),
       (43, 'answer does not match the question')
  $$,
  'respuestas por tipo de pregunta: lo que vale, lo que no encaja con la pregunta y lo que no encaja con el tipo'
);
create function pg_temp.try_answer_on(p_checkin uuid, p_question uuid, p_text text) returns text
language plpgsql
as $f$
begin
  insert into public.checkin_answers (checkin_id, question_id, value_text) values (p_checkin, p_question, p_text);
  delete from public.checkin_answers where checkin_id = p_checkin and question_id = p_question;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$f$;
select results_eq(
  $$ select n, pg_temp.try_answer_on('c2000000-0000-4000-8000-000000000004', 'b2000000-0000-4000-8000-000000000012', t)
     from (values (1, repeat('x', 2000)), (2, repeat('x', 2001)), (3, 'Hola')) as x(n, t) order by n $$,
  $$ values (1, 'ok'), (2, 'answer does not match the question'), (3, 'ok') $$,
  'una pregunta de texto sin max_length admite hasta 2000 caracteres'
);
select lives_ok(
  $$ insert into public.checkin_answers (id, checkin_id, client_id, professional_id, question_id, question_label, question_type, value_number)
     values ('d2000000-0000-4000-8000-000000000010', 'c2000000-0000-4000-8000-000000000021', '55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', 'b2000000-0000-4000-8000-000000000001', 'Otro texto', 'text', 6) $$,
  'quien escribe manda cliente, profesional, texto y tipo de la pregunta distintos de los reales'
);
select results_eq(
  $$ select client_id, professional_id, question_label::text collate "default", question_type::text collate "default" from public.checkin_answers where id = 'd2000000-0000-4000-8000-000000000010' $$,
  $$ values ('44444444-4444-4444-8444-444444444444'::uuid, '11111111-1111-4111-8111-111111111111'::uuid, 'Ánimo'::text, 'scale'::text) $$,
  'pero se guardan los del check-in y de la pregunta'
);
select throws_ok(
  $$ insert into public.checkin_answers (checkin_id, question_id, value_number) values ('c2000000-0000-4000-8000-000000000021', 'b2000000-0000-4000-8000-000000000001', 3) $$,
  '23505', 'duplicate key value violates unique constraint "checkin_answers_natural_key"',
  'una respuesta por pregunta y check-in'
);
select throws_ok(
  $$ insert into public.checkin_answers (checkin_id, question_id, value_number) values ('c2000000-0000-4000-8000-0000000000ff', 'b2000000-0000-4000-8000-000000000001', 3) $$,
  '42501', 'checkin not available',
  'un check-in que no existe'
);
select throws_ok(
  $$ insert into public.checkin_answers (checkin_id, question_id, value_number) values ('c2000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000003', 3) $$,
  '55000', 'checkin is not open',
  'uno revisado no admite respuestas'
);
select lives_ok($$ update public.checkin_answers set value_number = 8 where id = 'd2000000-0000-4000-8000-000000000010' $$, 'mientras el check-in está pendiente la respuesta se corrige');
select throws_ok($$ update public.checkin_answers set value_number = 11 where id = 'd2000000-0000-4000-8000-000000000010' $$, '23514', 'new row for relation "checkin_answers" violates check constraint "checkin_answers_value_type"', 'con un valor que encaje con la pregunta');
select throws_ok($$ update public.checkin_answers set question_id = 'b2000000-0000-4000-8000-000000000002' where id = 'd2000000-0000-4000-8000-000000000010' $$, '42501', 'checkin answer key is immutable', 'la pregunta de una respuesta no cambia');
select throws_ok($$ update public.checkin_answers set checkin_id = 'c2000000-0000-4000-8000-000000000001' where id = 'd2000000-0000-4000-8000-000000000010' $$, '42501', 'checkin answer key is immutable', 'ni su check-in');
select throws_ok($$ update public.checkin_answers set client_id = '55555555-5555-4555-8555-555555555555' where id = 'd2000000-0000-4000-8000-000000000010' $$, '42501', 'checkin answer key is immutable', 'ni su cliente');
select throws_ok($$ update public.checkin_answers set professional_id = '22222222-2222-4222-8222-222222222222' where id = 'd2000000-0000-4000-8000-000000000010' $$, '42501', 'checkin answer key is immutable', 'ni su profesional');
select throws_ok($$ update public.checkin_answers set question_label = 'Otro' where id = 'd2000000-0000-4000-8000-000000000010' $$, '42501', 'checkin answer key is immutable', 'ni el texto copiado de la pregunta');
select throws_ok($$ update public.checkin_answers set question_type = 'text' where id = 'd2000000-0000-4000-8000-000000000010' $$, '42501', 'checkin answer key is immutable', 'ni su tipo');
select throws_ok($$ update public.checkin_answers set id = 'd2000000-0000-4000-8000-0000000000aa' where id = 'd2000000-0000-4000-8000-000000000010' $$, '42501', 'checkin answer key is immutable', 'ni su id');
select throws_ok($$ update public.checkin_answers set value_number = 5 where id = 'd2000000-0000-4000-8000-000000000001' $$, '55000', 'checkin is not open', 'una respuesta de un check-in ya enviado no se edita');
-- La API no escribe respuestas
select pg_temp.act_as('cli_a');
select throws_ok($$ insert into public.checkin_answers (checkin_id, question_id, value_number) values ('c2000000-0000-4000-8000-000000000021', 'b2000000-0000-4000-8000-000000000001', 3) $$, '42501', 'permission denied for table checkin_answers', 'cli-a no escribe respuestas por la API (lo hace la RPC de envío)');
select throws_ok($$ update public.checkin_answers set value_number = 5 where id = 'd2000000-0000-4000-8000-000000000010' $$, '42501', 'permission denied for table checkin_answers', 'ni las edita');
select throws_ok($$ delete from public.checkin_answers where id = 'd2000000-0000-4000-8000-000000000010' $$, '42501', 'permission denied for table checkin_answers', 'ni las borra');
select is((select count(*) from public.checkin_answers where client_id = '44444444-4444-4444-8444-444444444444'), 5::bigint, 'cli-a lee sus cinco respuestas');
select is((select count(*) from public.checkin_answers where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y ninguna de cli-b');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.checkin_answers), 0::bigint, 'cli-b no ve las de cli-a');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.checkin_answers where client_id = '44444444-4444-4444-8444-444444444444'), 5::bigint, 'pro-a lee las respuestas de su cliente dirigidas a él');
select throws_ok($$ insert into public.checkin_answers (checkin_id, question_id, value_number) values ('c2000000-0000-4000-8000-000000000021', 'b2000000-0000-4000-8000-000000000001', 3) $$, '42501', 'permission denied for table checkin_answers', 'pro-a no escribe respuestas');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.checkin_answers), 0::bigint, 'pro-b no lee las respuestas de cli-a');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.checkin_answers), 0::bigint, 'un profesional sin clientes no ve nada');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.checkin_answers $$, '42501', 'permission denied for table checkin_answers', 'anon no lee checkin_answers');
select pg_temp.act_reset();

-- Con un usuario informado (una RPC llamada por alguien): solo el cliente dueño responde, el cliente envía y el profesional revisa
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select is(pg_temp.try_answer('b2000000-0000-4000-8000-000000000003', null, null, 'true'), 'checkin not available', 'cli-b, con sesión, no responde en un check-in de cli-a');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select is(pg_temp.try_answer('b2000000-0000-4000-8000-000000000003', null, null, 'true'), 'checkin not available', 'ni pro-a, que es el profesional de ese check-in');
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select is(pg_temp.try_answer('b2000000-0000-4000-8000-000000000003', null, null, 'true'), 'ok', 'cli-a, dueño del check-in, sí');
select pg_temp.act_reset();
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok(
  $$ update public.checkins set status = 'submitted', submitted_at = now() where id = 'c2000000-0000-4000-8000-000000000021' $$,
  '42501', 'checkin transition not allowed',
  'el profesional no envía el check-in de su cliente'
);
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select throws_ok(
  $$ update public.checkins set status = 'reviewed', reviewed_at = now(), professional_feedback = 'Autorrevisado' where id = 'c2000000-0000-4000-8000-000000000001' $$,
  '42501', 'checkin transition not allowed',
  'el cliente no revisa su propio check-in'
);
select pg_temp.act_reset();

-- client_links: plantilla y día del check-in ------------------------------------------------------------------------------
select throws_ok(
  $$ update public.client_links set checkin_template_id = 'a2000000-0000-4000-8000-000000000003' where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$,
  '23503', 'insert or update on table "client_links" violates foreign key constraint "client_links_checkin_template_fkey"',
  'un vínculo no admite la plantilla de otro profesional'
);
select throws_ok($$ update public.client_links set checkin_weekday = 0 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, '23514', 'new row for relation "client_links" violates check constraint "client_links_checkin_weekday_range"', 'el día de la semana va de 1 a 7: el 0 no');
select throws_ok($$ update public.client_links set checkin_weekday = 8 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, '23514', 'new row for relation "client_links" violates check constraint "client_links_checkin_weekday_range"', 'ni el 8');
select lives_ok($$ update public.client_links set checkin_weekday = 7 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, 'el 7 sí');
select lives_ok($$ update public.client_links set checkin_weekday = 1 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, 'y el 1');
select pg_temp.act_as('pro_a');
select throws_ok($$ update public.client_links set checkin_weekday = 2 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, '42501', 'permission denied for table client_links', 'pro-a no cambia el día por la API (lo hará la RPC de T7.7)');
select throws_ok($$ update public.client_links set checkin_template_id = null where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, '42501', 'permission denied for table client_links', 'ni la plantilla');
select results_eq(
  $$ select checkin_template_id, checkin_weekday from public.client_links where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$,
  $$ values ('a2000000-0000-4000-8000-000000000001'::uuid, 1::smallint) $$,
  'pro-a lee la plantilla y el día de su vínculo'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select checkin_template_id, checkin_weekday from public.client_links $$,
  $$ values ('a2000000-0000-4000-8000-000000000001'::uuid, 1::smallint) $$,
  'y cli-a también'
);
select pg_temp.act_reset();
select pg_temp.act_as('cli_b');
select lives_ok($$ select public.end_link('dddddddd-dddd-4ddd-8ddd-ddddddddddd1') $$, 'cli-b termina su vínculo con pro-b');
select results_eq(
  $$ select id from public.checkin_templates order by 1 $$,
  $$ values ('a2000000-0000-4000-8000-000000000004'::uuid) $$,
  'y deja de leer la plantilla asignada en ese vínculo (conserva la de su check-in)'
);
select pg_temp.act_reset();
-- Si se borra la plantilla asignada, el vínculo se queda sin plantilla (y sin tocar el resto)
delete from public.checkin_templates where id = 'a2000000-0000-4000-8000-000000000003';
select results_eq(
  $$ select checkin_template_id, checkin_weekday from public.client_links where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1' $$,
  $$ values (null::uuid, 3::smallint) $$,
  'al borrar la plantilla asignada el vínculo se queda sin ella y conserva el día'
);
select is((select count(*) from public.checkin_questions where template_id = 'a2000000-0000-4000-8000-000000000003'), 0::bigint, 'y se borran sus preguntas');
select is((select count(*) from public.checkins where client_id = '55555555-5555-4555-8555-555555555555'), 1::bigint, 'pero no el check-in de cli-b (era de otra plantilla)');

-- Fin del vínculo, borrado de cuentas ----------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, 'cli-a termina su vínculo con pro-a');
select is((select count(*) from public.checkins where client_id = '44444444-4444-4444-8444-444444444444'), 11::bigint, 'cli-a conserva sus check-ins');
select is((select count(*) from public.checkin_answers where client_id = '44444444-4444-4444-8444-444444444444'), 5::bigint, 'y sus respuestas');
select is((select count(*) from public.checkin_templates), 2::bigint, 'y sigue leyendo sus dos plantillas');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.checkins), 0::bigint, 'pro-a ya no ve ningún check-in de cli-a');
select is((select count(*) from public.checkin_answers), 0::bigint, 'ni respuestas');
select is((select count(*) from public.checkin_templates where professional_id = '11111111-1111-4111-8111-111111111111'), 4::bigint, 'pero sigue viendo sus plantillas');
select pg_temp.act_reset();
select throws_ok(
  $$ insert into public.checkins (client_id, professional_id, template_id, due_on) values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000001', pg_temp.today() + 90) $$,
  '42501', 'checkin link not available',
  'un vínculo terminado ya no origina check-ins'
);
-- Un profesional nuevo no lee los check-ins dirigidos al anterior
insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'NWV00234', 'redeemed', '44444444-4444-4444-8444-444444444444', now());
insert into public.client_links (professional_id, client_id, status, invitation_id, started_at)
values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', now());
select pg_temp.act_as('pro_b');
select is((select count(*) from public.checkins where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'pro-b, con vínculo nuevo con cli-a, no lee los check-ins dirigidos a pro-a');
select is((select count(*) from public.checkin_answers where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'ni sus respuestas');
select pg_temp.act_reset();
-- Borrar al cliente borra sus check-ins, respuestas y actividad
delete from auth.users where id = '44444444-4444-4444-8444-444444444444';
select is((select count(*) from public.checkins where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'al borrar a cli-a se borran sus check-ins');
select is((select count(*) from public.checkin_answers where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'sus respuestas');
select is((select count(*) from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'y su actividad');
select is((select count(*) from public.checkin_templates where professional_id = '11111111-1111-4111-8111-111111111111'), 4::bigint, 'las plantillas de pro-a siguen');

select * from finish();
rollback;

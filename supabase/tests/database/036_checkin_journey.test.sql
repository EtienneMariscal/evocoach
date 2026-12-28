-- T7.11: el recorrido completo de un check-in, de la plantilla a la revisión, con todas las piezas de M7 juntas.
--
-- Cada pieza tiene su prueba (032 preguntas, 033 asignación, 034 job, 030 `submit_checkin`, 035 `review_checkin`, 081 la matriz de RLS); esta
-- las encadena como las recorre la app, para que un cambio en una no rompa en silencio lo que otra da por hecho: lo que crea el job lo
-- acepta `submit_checkin`, lo que envía el cliente lo lee el profesional y lo que revisa el profesional lo lee el cliente.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a (`cccccccc-…-ccc1`) y pro-b ↔ cli-b. Lo propio de
-- esta prueba se monta aquí y todo se deshace al final de la transacción.
--   plantilla c8…01 de pro-a, asignada a cli-a los lunes: q1 «¿Cómo te sientes?» (escala, obligatoria) · q2 «Peso de hoy» (número, de 30 a 200) ·
--   q3 «Comentarios» (texto). pro-b y cli-b no tienen nada asignado: son el control de que nada se cuela entre inquilinos.
-- Calendario: 2026-12-14, 21 y 28 y 2027-01-04 son lunes; cli-a está en Europe/Madrid (UTC+1 en invierno), así que el job crea el check-in en
-- la primera pasada desde las 07:00 UTC.
begin;

\ir support/harness.psql

select plan(54);

select pg_temp.setup_actors();

update public.profiles set timezone = 'Europe/Madrid' where id = pg_temp.actor('cli_a');

insert into public.checkin_templates (id, professional_id, name)
values ('c8000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Semanal');

insert into public.checkin_questions (id, template_id, position, type, label, required, config)
values
  ('c9000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000001', 0, 'scale', '¿Cómo te sientes?', true, '{}'),
  ('c9000000-0000-4000-8000-000000000002', 'c8000000-0000-4000-8000-000000000001', 1, 'number', 'Peso de hoy', false, '{"min": 30, "max": 200, "unit": "kg"}'),
  ('c9000000-0000-4000-8000-000000000003', 'c8000000-0000-4000-8000-000000000001', 2, 'text', 'Comentarios', false, '{}');

-- Una pasada del job a una hora dada: «creados/fallidos»
create function pg_temp.pass(p_now timestamptz) returns text
language sql as $f$
  select c.created || '/' || c.failed from private.create_due_checkins(p_now) c
$f$;
grant execute on function pg_temp.pass(timestamptz) to public;

-- Los ids de los check-ins que va creando el job para cli-a, guardados como postgres para poder pedirlos cuando la RLS ya los oculta. Solo los suyos: la
-- semilla trae uno de otro cliente que vence HOY, y si hoy es uno de los lunes de esta prueba se guardaría ese en su lugar.
create temporary table ids (due_on date primary key, id uuid not null);
grant select on ids to public;
create function pg_temp.keep_ids() returns void
language sql as $f$
  insert into ids select due_on, id from public.checkins where client_id = pg_temp.actor('cli_a') on conflict do nothing
$f$;
grant execute on function pg_temp.keep_ids() to public;
create function pg_temp.cid(p_due date) returns uuid
language sql stable as $f$
  select id from ids where due_on = p_due
$f$;
grant execute on function pg_temp.cid(date) to public;

-- El check-in de un día, tal como lo ve quien llama (la RLS decide: para otro inquilino es nulo)
create function pg_temp.chk(p_due date) returns uuid
language sql stable as $f$
  select id from public.checkins where due_on = p_due
$f$;
grant execute on function pg_temp.chk(date) to public;

-- La pregunta vigente (o la archivada) con esa etiqueta, tal como la ve quien llama
create function pg_temp.qid(p_label text, p_archived boolean default false) returns uuid
language sql stable as $f$
  select id from public.checkin_questions
  where label = p_label and (archived_at is not null) = p_archived
$f$;
grant execute on function pg_temp.qid(text, boolean) to public;

-- Respuesta de una pregunta: {question_id, value}
create function pg_temp.answer(p_question uuid, p_value jsonb) returns jsonb
language sql immutable as $f$
  select jsonb_build_object('question_id', p_question, 'value', p_value)
$f$;
grant execute on function pg_temp.answer(uuid, jsonb) to public;

-- «estado/comentario» de un check-in, tal como lo ve quien llama
create function pg_temp.state(p_due date) returns text
language sql stable as $f$
  select status::text || '/' || coalesce(professional_feedback, 'null') from public.checkins where due_on = p_due
$f$;
grant execute on function pg_temp.state(date) to public;

-- Los textos de las respuestas de un día, en el orden que se guardaron: «etiqueta=valor, …»
create function pg_temp.answers(p_due date) returns text
language sql stable as $f$
  select coalesce(string_agg(
    a.question_label || '=' || coalesce(trim_scale(a.value_number)::text, a.value_text, a.value_json::text),
    ', ' order by a.question_label), '')
  from public.checkin_answers a join public.checkins c on c.id = a.checkin_id
  where c.due_on = p_due
$f$;
grant execute on function pg_temp.answers(date) to public;

-- 1. El profesional asigna la plantilla a su cliente (los lunes) -----------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.assign_checkin_template(pg_temp.actor('cli_a'), 'c8000000-0000-4000-8000-000000000001', 1::smallint) $$,
  'pro-a asigna la plantilla a cli-a los lunes'
);
select throws_ok(
  $$ select public.assign_checkin_template(pg_temp.actor('cli_b'), 'c8000000-0000-4000-8000-000000000001', 1::smallint) $$,
  '42501', 'not_linked',
  'pro-a no asigna nada a un cliente con quien no tiene vínculo (not_linked)'
);
select pg_temp.act_reset();

-- 2. El job crea el check-in del lunes y avisa al cliente ---------------------------------------------------------------
select is(pg_temp.pass('2026-12-14 06:45:00+00'), '0/0', 'a las 07:45 en Madrid aún no son las 08:00: el job no crea nada');
select is(pg_temp.pass('2026-12-14 07:15:00+00'), '1/0', 'desde las 08:00 locales el job crea el check-in de cli-a (y solo ese)');
select pg_temp.keep_ids();
select is(pg_temp.pass('2026-12-14 07:30:00+00'), '0/0', 'otra pasada el mismo día no lo duplica');
select is(
  (select count(*) from public.notifications where kind = 'checkin_due'),
  1::bigint,
  'y encola un aviso checkin_due'
);

-- 3. El cliente ve lo suyo y nadie más -------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(pg_temp.state('2026-12-14'), 'pending/null', 'cli-a ve su check-in pendiente');
select is(
  (select count(*) from public.checkin_questions where template_id = 'c8000000-0000-4000-8000-000000000001' and archived_at is null),
  3::bigint,
  'y las tres preguntas vigentes de su plantilla'
);
select is(
  (select count(*) from public.notifications where kind = 'checkin_due' and (payload ->> 'checkin_id')::uuid = pg_temp.chk('2026-12-14')),
  1::bigint,
  'y su aviso, que lleva solo el id del check-in'
);
select pg_temp.act_as('cli_b');
select is((select count(*) from public.checkins), 0::bigint, 'cli-b no ve ningún check-in');
select is((select count(*) from public.notifications), 0::bigint, 'ni avisos');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.checkins), 0::bigint, 'pro-b tampoco ve el check-in de un cliente ajeno');
select pg_temp.act_reset();

-- 4. El cliente lo responde ------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is(
  (select count(*) from public.checkins where status = 'submitted'),
  0::bigint,
  'la bandeja de pro-a está vacía: aún no hay nada enviado'
);
select pg_temp.act_as('cli_b');
select throws_ok(
  $$ select public.submit_checkin(pg_temp.cid('2026-12-14'), '[]'::jsonb) $$,
  '42501', 'forbidden',
  'cli-b no puede enviar el check-in de cli-a (para él ni existe)'
);
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ select public.submit_checkin(pg_temp.chk('2026-12-14'), jsonb_build_array(pg_temp.answer(pg_temp.qid('Peso de hoy'), '72.5'::jsonb))) $$,
  'P0001', 'validation',
  'sin la respuesta de la pregunta obligatoria no se envía (validation)'
);
select is(pg_temp.state('2026-12-14'), 'pending/null', 'y el check-in sigue pendiente, sin respuestas a medias');
select is(pg_temp.answers('2026-12-14'), '', 'ni una respuesta guardada');
select throws_ok(
  $$ select public.submit_checkin(pg_temp.chk('2026-12-14'), jsonb_build_array(
       pg_temp.answer(pg_temp.qid('¿Cómo te sientes?'), '7'::jsonb),
       pg_temp.answer(pg_temp.qid('Peso de hoy'), '500'::jsonb))) $$,
  'P0001', 'validation',
  'un peso fuera del rango de la pregunta tampoco (todo o nada)'
);
select lives_ok(
  $$ select public.submit_checkin(pg_temp.chk('2026-12-14'), jsonb_build_array(
       pg_temp.answer(pg_temp.qid('¿Cómo te sientes?'), '7'::jsonb),
       pg_temp.answer(pg_temp.qid('Comentarios'), '"Buena semana"'::jsonb))) $$,
  'cli-a envía la escala y el comentario (el peso es opcional)'
);
select is(pg_temp.state('2026-12-14'), 'submitted/null', 'queda enviado y sin comentario');
select is(
  pg_temp.answers('2026-12-14'),
  '¿Cómo te sientes?=7, Comentarios=Buena semana',
  'con las dos respuestas, con la pregunta copiada junto a cada una'
);
select throws_ok(
  $$ select public.submit_checkin(pg_temp.chk('2026-12-14'), jsonb_build_array(pg_temp.answer(pg_temp.qid('¿Cómo te sientes?'), '9'::jsonb))) $$,
  'P0001', 'already_submitted',
  'enviarlo otra vez da already_submitted y no toca nada'
);
select is(
  pg_temp.answers('2026-12-14'),
  '¿Cómo te sientes?=7, Comentarios=Buena semana',
  'las respuestas siguen siendo las primeras'
);
select pg_temp.act_reset();

-- 5. El profesional lo ve en su bandeja, lo revisa y el cliente lee el comentario ----------------------------------------
select pg_temp.act_as('pro_b');
select is((select count(*) from public.checkins where status = 'submitted'), 0::bigint, 'pro-b no ve el check-in enviado');
select is((select count(*) from public.checkin_answers), 0::bigint, 'ni sus respuestas');
select throws_ok(
  $$ select public.review_checkin(pg_temp.cid('2026-12-14'), 'Lo reviso yo') $$,
  '42501', 'forbidden',
  'ni lo puede revisar'
);
select pg_temp.act_as('pro_a');
select is((select count(*) from public.checkins where status = 'submitted'), 1::bigint, 'pro-a lo ve por revisar en su bandeja');
select is(
  pg_temp.answers('2026-12-14'),
  '¿Cómo te sientes?=7, Comentarios=Buena semana',
  'con las respuestas del cliente'
);
select lives_ok(
  $$ select public.review_checkin(pg_temp.chk('2026-12-14'), 'Muy bien, sigue así') $$,
  'pro-a lo revisa con un comentario'
);
select is((select count(*) from public.checkins where status = 'submitted'), 0::bigint, 'y sale de la bandeja');
select pg_temp.act_as('cli_a');
select is(pg_temp.state('2026-12-14'), 'reviewed/Muy bien, sigue así', 'cli-a lee el comentario de su profesional');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.checkins where professional_feedback is not null), 0::bigint, 'cli-b no lo ve');
select pg_temp.act_reset();

-- 6. La semana siguiente: el job sigue y el profesional cambia el cuestionario a mitad de ciclo ------------------------
select is(pg_temp.pass('2026-12-21 07:15:00+00'), '1/0', 'el lunes siguiente el job crea otro check-in (el revisado no estorba)');
select pg_temp.keep_ids();
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.replace_checkin_question(pg_temp.qid('¿Cómo te sientes?'), 'scale', 'Tu energía', null, true, '{}'::jsonb) $$,
  'pro-a reescribe la pregunta obligatoria con el check-in pendiente ya creado'
);
select is(
  (select count(*) from public.checkin_questions where template_id = 'c8000000-0000-4000-8000-000000000001' and archived_at is null),
  3::bigint,
  'la plantilla sigue teniendo tres preguntas vigentes (la vieja queda archivada)'
);
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ select public.submit_checkin(pg_temp.chk('2026-12-21'), jsonb_build_array(pg_temp.answer(pg_temp.qid('¿Cómo te sientes?', true), '6'::jsonb))) $$,
  'P0001', 'validation',
  'contestar solo la pregunta vieja (archivada) no basta: falta la obligatoria vigente'
);
select lives_ok(
  $$ select public.submit_checkin(pg_temp.chk('2026-12-21'), jsonb_build_array(
       pg_temp.answer(pg_temp.qid('Tu energía'), '8'::jsonb),
       pg_temp.answer(pg_temp.qid('Peso de hoy'), '71.8'::jsonb))) $$,
  'con la pregunta nueva sí se envía'
);
select is(pg_temp.answers('2026-12-21'), 'Peso de hoy=71.8, Tu energía=8', 'cada respuesta lleva el texto de la pregunta con que se contestó');
select is(
  pg_temp.answers('2026-12-14'),
  '¿Cómo te sientes?=7, Comentarios=Buena semana',
  'y la primera semana conserva el texto antiguo, aunque la pregunta ya se haya reescrito'
);
select pg_temp.act_as('pro_a');
select is((select count(*) from public.checkins where status = 'submitted'), 1::bigint, 'pro-a tiene otro check-in por revisar');
select is(
  (select count(*) from public.checkins where status in ('submitted', 'reviewed')),
  2::bigint,
  'y los dos (el revisado y el nuevo) en el historial de su cliente'
);
select lives_ok($$ select public.review_checkin(pg_temp.chk('2026-12-21')) $$, 'lo revisa sin comentario');
select is(pg_temp.state('2026-12-21'), 'reviewed/null', 'queda revisado, sin comentario');
select throws_ok(
  $$ select public.review_checkin(pg_temp.chk('2026-12-21'), 'Ahora sí') $$,
  'P0001', 'conflict',
  'revisarlo de nuevo da conflict y no se escribe nada'
);
select is(pg_temp.state('2026-12-21'), 'reviewed/null', 'el estado no cambia');
select pg_temp.act_reset();

-- 7. El vínculo termina con un check-in pendiente y otro por revisar ------------------------------------------------------
select is(pg_temp.pass('2026-12-28 07:15:00+00'), '1/0', 'el tercer lunes el job crea el siguiente check-in');
select pg_temp.keep_ids();
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ select public.submit_checkin(pg_temp.chk('2026-12-28'), jsonb_build_array(pg_temp.answer(pg_temp.qid('Tu energía'), '5'::jsonb))) $$,
  'cli-a envía también el tercero'
);
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, 'pro-a termina el vínculo con cli-a');
select is((select count(*) from public.checkins), 0::bigint, 'y deja de ver todos sus check-ins');
select throws_ok(
  $$ select public.review_checkin(pg_temp.cid('2026-12-28'), 'Tarde') $$,
  '42501', 'not_linked',
  'y revisar el tercero, que sigue enviado, da not_linked'
);
select pg_temp.act_reset();
select is(pg_temp.pass('2027-01-04 07:15:00+00'), '0/0', 'el job ya no crea check-ins para un vínculo terminado');
select pg_temp.act_as('cli_a');
select is(
  (select count(*) from public.checkins where status in ('submitted', 'reviewed')),
  3::bigint,
  'cli-a conserva su historial de tres check-ins'
);
select is(pg_temp.state('2026-12-14'), 'reviewed/Muy bien, sigue así', 'y el comentario de la primera semana');
select is(pg_temp.state('2026-12-28'), 'submitted/null', 'el tercero se quedó sin revisar');
select pg_temp.act_reset();

select * from finish();
rollback;

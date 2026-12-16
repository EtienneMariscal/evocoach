-- Migración 027 (T7.10): revisar un check-in y dejar el comentario al cliente (review_checkin).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a (`cccccccc-…-ccc1`) y pro-b ↔ cli-b
-- (`dddddddd-…-ddd1`). Lo propio de esta prueba se monta aquí (como postgres) y todo se deshace al final de la transacción.
--   plantillas: c6…01 de pro-a (sin preguntas: se envía sin respuestas) · c6…02 de pro-b
--   check-ins de cli-a (pro-a): c7…01 enviado (se revisa con comentario) · c7…02 PENDIENTE · c7…03 enviado (comentario en blanco) ·
--                               c7…04 enviado (sin comentario) · c7…05 enviado (comentarios inválidos; luego, tras terminar el vínculo) ·
--                               c7…08 enviado (comentario de 2000 caracteres) · c7…09 enviado (se revisa sin el segundo argumento)
--   check-in de cli-b (pro-b): c7…06 enviado
begin;

\ir support/harness.psql

select plan(52);

select pg_temp.setup_actors();

insert into public.checkin_templates (id, professional_id, name)
values
  ('c6000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Semanal'),
  ('c6000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'De pro-b');

insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values
  ('c7000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'c6000000-0000-4000-8000-000000000001', '2026-12-07'),
  ('c7000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'c6000000-0000-4000-8000-000000000001', '2026-12-14'),
  ('c7000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'c6000000-0000-4000-8000-000000000001', '2026-11-30'),
  ('c7000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'c6000000-0000-4000-8000-000000000001', '2026-11-23'),
  ('c7000000-0000-4000-8000-000000000005', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'c6000000-0000-4000-8000-000000000001', '2026-11-16'),
  ('c7000000-0000-4000-8000-000000000006', '55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', 'c6000000-0000-4000-8000-000000000002', '2026-12-07'),
  ('c7000000-0000-4000-8000-000000000008', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'c6000000-0000-4000-8000-000000000001', '2026-11-02'),
  ('c7000000-0000-4000-8000-000000000009', '44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'c6000000-0000-4000-8000-000000000001', '2026-10-26');

-- Enviados: todos menos el pendiente (c7…02)
update public.checkins
set status = 'submitted', submitted_at = now() - interval '1 hour'
where id in (
  'c7000000-0000-4000-8000-000000000001', 'c7000000-0000-4000-8000-000000000003', 'c7000000-0000-4000-8000-000000000004',
  'c7000000-0000-4000-8000-000000000005', 'c7000000-0000-4000-8000-000000000006', 'c7000000-0000-4000-8000-000000000008',
  'c7000000-0000-4000-8000-000000000009'
);

-- «estado/comentario» de un check-in, leído sin RLS (se llama con el rol de la sesión)
create function pg_temp.state(p_id uuid) returns text
language sql stable as $f$
  select status::text || '/' || coalesce(professional_feedback, 'null') from public.checkins where id = p_id
$f$;

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'review_checkin', array['uuid', 'text'], 'existe public.review_checkin');
select has_function('private', 'review_checkin', array['uuid', 'text'], 'existe private.review_checkin');

select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'review_checkin' and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'review_checkin', false, true, false),
      ('public', 'review_checkin', false, true, false)
  $$,
  'EXECUTE de review_checkin: solo authenticated'
);
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default", p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'review_checkin' and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'review_checkin', true, 'search_path=""'),
      ('public', 'review_checkin', false, 'search_path=""')
  $$,
  'la función pública es SECURITY INVOKER y la lógica, SECURITY DEFINER; las dos con search_path vacío'
);

-- anon no ejecuta ------------------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000001', 'Hola') $$, '42501', 'permission denied for function review_checkin', 'anon no revisa');
select pg_temp.act_reset();

-- Quien no es profesional no puede ----------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000001', 'Me lo apunto yo') $$, '42501', 'forbidden', 'un cliente no revisa ni su propio check-in');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000001', 'Hola') $$, '42501', 'forbidden', 'quien no ha completado el alta no revisa');
select pg_temp.act_reset();
select is(pg_temp.state('c7000000-0000-4000-8000-000000000001'), 'submitted/null', 'ningún intento de quien no es profesional tocó el check-in');

-- Check-ins que no son de quien llama: el mismo forbidden que si no existieran -------------------------------------------
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000001', 'Soy otro profesional') $$, '42501', 'forbidden', 'pro-b no revisa el check-in de un cliente de pro-a');
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000001', 'Sin vínculo') $$, '42501', 'forbidden', 'un profesional sin clientes no revisa');
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000006', 'De otro') $$, '42501', 'forbidden', 'pro-a no revisa el check-in de un cliente de pro-b');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-0000000000ff', 'Fantasma') $$, '42501', 'forbidden', 'un check-in que no existe da el MISMO forbidden');
select pg_temp.act_reset();
select is(pg_temp.state('c7000000-0000-4000-8000-000000000001'), 'submitted/null', 'pro-b y pro-sin-vínculo no tocaron el check-in de pro-a');
select is(pg_temp.state('c7000000-0000-4000-8000-000000000006'), 'submitted/null', 'pro-a no tocó el check-in de pro-b');

-- Argumentos que no valen ----------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.review_checkin(null, 'Hola') $$, '22023', 'validation', 'sin check-in no se revisa');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000005', repeat('a', 2001)) $$, '22023', 'validation', '2001 caracteres es demasiado');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000005', repeat('á', 2001)) $$, '22023', 'validation', 'se cuentan caracteres, no bytes: 2001 «á» es demasiado');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000005', chr(10240) || chr(10240)) $$, '22023', 'validation', 'un comentario con solo caracteres invisibles no vale');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000005', ' ' || chr(12644) || ' ') $$, '22023', 'validation', 'ni uno con espacios y un carácter invisible');
select pg_temp.act_reset();
select is(pg_temp.state('c7000000-0000-4000-8000-000000000005'), 'submitted/null', 'un comentario que no vale no revisa nada');

-- Un check-in pendiente no se revisa ----------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000002', 'Aún no lo ha enviado') $$, 'P0001', 'conflict', 'un check-in pendiente da conflict');
select pg_temp.act_reset();
select is(pg_temp.state('c7000000-0000-4000-8000-000000000002'), 'pending/null', 'el pendiente sigue pendiente');

-- Revisar con comentario --------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is(
  (select r.status::text || '/' || coalesce(r.professional_feedback, 'null') from public.review_checkin('c7000000-0000-4000-8000-000000000001', E'  \n Buen trabajo esta semana.  \t') r),
  'reviewed/Buen trabajo esta semana.',
  'revisar devuelve el check-in revisado con el comentario SIN los espacios de los extremos'
);
select pg_temp.act_reset();
select is(pg_temp.state('c7000000-0000-4000-8000-000000000001'), 'reviewed/Buen trabajo esta semana.', 'el check-in queda revisado con su comentario');
select ok(
  (select reviewed_at is not null and reviewed_at >= submitted_at and submitted_at = now() - interval '1 hour' and due_on = date '2026-12-07'
   from public.checkins where id = 'c7000000-0000-4000-8000-000000000001'),
  'se anota la hora de la revisión y no cambia el envío ni el día'
);

-- Revisar dos veces: la segunda no pisa la primera --------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000001', 'Otro comentario') $$, 'P0001', 'conflict', 'un check-in ya revisado da conflict');
select pg_temp.act_reset();
select is(pg_temp.state('c7000000-0000-4000-8000-000000000001'), 'reviewed/Buen trabajo esta semana.', 'la segunda revisión no cambió el comentario');

-- Sin comentario ------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000003', E' \n\t  ') $$, 'un comentario en blanco se acepta');
select lives_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000004', null) $$, 'sin comentario (nulo) se acepta');
select lives_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000009') $$, 'el segundo argumento es opcional');
select pg_temp.act_reset();
select is(pg_temp.state('c7000000-0000-4000-8000-000000000003'), 'reviewed/null', 'en blanco = revisado sin comentario');
select is(pg_temp.state('c7000000-0000-4000-8000-000000000004'), 'reviewed/null', 'nulo = revisado sin comentario');
select is(pg_temp.state('c7000000-0000-4000-8000-000000000009'), 'reviewed/null', 'sin el argumento = revisado sin comentario');

-- El tope: 2000 caracteres justos ----------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000008', repeat('á', 2000)) $$, '2000 caracteres (4000 bytes) caben');
select pg_temp.act_reset();
select is((select char_length(professional_feedback) from public.checkins where id = 'c7000000-0000-4000-8000-000000000008'), 2000, 'se guardó entero');

-- Quién lee el comentario ---------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(
  (select professional_feedback from public.checkins where id = 'c7000000-0000-4000-8000-000000000001'),
  'Buen trabajo esta semana.',
  'el cliente lee el comentario de su check-in'
);
select is(
  (select status::text from public.checkins where id = 'c7000000-0000-4000-8000-000000000001'),
  'reviewed',
  'y ve que está revisado'
);
select pg_temp.act_as('cli_b');
select is((select count(*) from public.checkins where id = 'c7000000-0000-4000-8000-000000000001'), 0::bigint, 'otro cliente no lee el check-in ni el comentario');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.checkins where id = 'c7000000-0000-4000-8000-000000000001'), 0::bigint, 'otro profesional tampoco');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.checkins where status = 'reviewed'), 5::bigint, 'el profesional lee sus cinco check-ins revisados');
select pg_temp.act_reset();

-- La API no escribe check-ins: el comentario solo sale de la RPC ------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ update public.checkins set professional_feedback = 'A mano' $$, '42501', 'permission denied for table checkins', 'el profesional no escribe el comentario por la API');
select pg_temp.act_as('cli_a');
select throws_ok($$ update public.checkins set professional_feedback = 'Me lo pongo yo' $$, '42501', 'permission denied for table checkins', 'el cliente tampoco');
select pg_temp.act_reset();

-- Tras terminar el vínculo el profesional ya no revisa ----------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, 'pro-a termina el vínculo con cli-a');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000005', 'Ya no es mi cliente') $$, '42501', 'not_linked', 'sin vínculo activo da not_linked');
select is((select count(*) from public.checkins where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'y ya no lee sus check-ins');
select pg_temp.act_as('cli_a');
select is(
  (select professional_feedback from public.checkins where id = 'c7000000-0000-4000-8000-000000000001'),
  'Buen trabajo esta semana.',
  'el cliente conserva el comentario aunque el vínculo haya terminado: son sus datos'
);
select pg_temp.act_reset();
select is(pg_temp.state('c7000000-0000-4000-8000-000000000005'), 'submitted/null', 'el check-in sin revisar sigue enviado');

-- El otro par no se ha visto afectado -------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select is((select r.status::text from public.review_checkin('c7000000-0000-4000-8000-000000000006', 'Bien, Eva') r), 'reviewed', 'pro-b sigue revisando a su cliente');
select pg_temp.act_as('cli_b');
select is(
  (select professional_feedback from public.checkins where id = 'c7000000-0000-4000-8000-000000000006'),
  'Bien, Eva',
  'cli-b lee el suyo'
);
select pg_temp.act_reset();

-- Un vínculo activo con OTRA parte no sirve -----------------------------------------------------------------------------------
-- El check-in c7…05 es de cli-a para pro-a y ese vínculo está terminado. Ahora pro-b termina con cli-b, pro-a se queda con cli-b y
-- cli-a pasa a pro-b: pro-a tiene un vínculo activo (con otro cliente) y cli-a tiene uno activo (con otro profesional), pero ninguno
-- es el del check-in.
select pg_temp.act_as('pro_b');
select lives_ok($$ select public.end_link('dddddddd-dddd-4ddd-8ddd-ddddddddddd1') $$, 'pro-b termina el vínculo con cli-b');
select pg_temp.act_reset();
insert into public.client_links (professional_id, client_id, status, started_at)
values
  ('11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555', 'active', now()),
  ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', now());
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.review_checkin('c7000000-0000-4000-8000-000000000005', 'Con otro vínculo activo') $$, '42501', 'not_linked', 'el vínculo activo de pro-a con otro cliente, o el de cli-a con otro profesional, no cuenta: not_linked');
select pg_temp.act_reset();
select is(pg_temp.state('c7000000-0000-4000-8000-000000000005'), 'submitted/null', 'y el check-in sigue sin revisar');

select * from finish();
rollback;

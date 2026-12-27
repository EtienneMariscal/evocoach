-- T9.2: retirar el consentimiento de los datos de salud (migración 035, ADR 0082). Quien lo retira deja de tener profesional al instante, no
-- puede vincularse ni guardar más datos de salud hasta volver a darlo, y conserva lo que ya tenía. Retirar otra finalidad no hace nada de eso.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a (`cccccccc-…-ccc1`) y pro-b ↔ cli-b
-- (`dddddddd-…-ddd1`), que es el control: nada de lo que hace cli-a le toca. Todo se deshace al final de la transacción.
--   cli-a: dieta activa c1…01 (un día, una comida), rutina en borrador c1…02, una comida marcada, un peso, una foto y un check-in pendiente
--   invitaciones de pro-a sin usar: HCNS0001 y HCNS0002 (la de `complete_onboarding`)
begin;

\ir support/harness.psql

select plan(66);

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

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values
  ('c1000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'diet', 'Dieta', 'active', now()),
  ('c1000000-0000-4000-8000-000000000002', pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'routine', 'Rutina', 'draft', null),
  ('c1000000-0000-4000-8000-000000000003', pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'diet', 'Dieta de cli-b', 'active', now());
insert into public.plan_days (id, plan_id, position)
values ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 0);
insert into public.diet_meals (id, plan_day_id, position, meal_type)
values ('c3000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 0, 'lunch');
insert into public.checkin_templates (id, professional_id, name)
values ('c4000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'Semanal');
insert into public.checkin_questions (id, template_id, position, type, label, required, config)
values ('c5000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000001', 0, 'text', '¿Qué tal?', false, '{}');
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values ('c6000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'c4000000-0000-4000-8000-000000000001', pg_temp.today());
insert into public.invitations (id, professional_id, code, status, expires_at)
values
  ('c7000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'HCNS0001', 'pending', now() + interval '7 days'),
  ('c7000000-0000-4000-8000-000000000002', pg_temp.actor('pro_a'), 'HCNS0002', 'pending', now() + interval '7 days');

-- Lo que lee un profesional de cli-a, tabla a tabla (la RLS decide): «perfil/datos/planes/comidas/medidas/fotos/check-ins/actividad/panel»
create function pg_temp.pro_sees() returns text language sql stable as $f$
  select concat_ws('/',
    (select count(*) from public.profiles where id = pg_temp.actor('cli_a')),
    (select count(*) from public.client_profiles where user_id = pg_temp.actor('cli_a')),
    (select count(*) from public.plans where client_id = pg_temp.actor('cli_a')),
    (select count(*) from public.meal_completions where client_id = pg_temp.actor('cli_a')),
    (select count(*) from public.body_measurements where client_id = pg_temp.actor('cli_a')),
    (select count(*) from public.progress_photos where client_id = pg_temp.actor('cli_a')),
    (select count(*) from public.checkins where client_id = pg_temp.actor('cli_a')),
    (select count(*) from public.client_activity where client_id = pg_temp.actor('cli_a')),
    (select count(*) from public.get_dashboard() where client_id = pg_temp.actor('cli_a')))
$f$;
grant execute on function pg_temp.pro_sees() to public;

-- Las escrituras del cliente, como las hace la app. La hora del peso crece con su valor: en una transacción now() no avanza y manda el último.
create function pg_temp.weigh(p_id uuid, p_value numeric, p_day date default pg_temp.today()) returns numeric language sql as $f$
  select value from public.upsert_measurement(p_id, 'weight', p_day, p_value, now() - make_interval(mins => 100 - p_value::integer))
$f$;
create function pg_temp.photo(p_id uuid) returns void language sql as $f$
  insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
  select p_id, (select auth.uid()), pg_temp.today(), 'front', (select auth.uid()) || '/' || p_id || '.jpg', 1200, 1600, 1000
$f$;
grant execute on function pg_temp.weigh(uuid, numeric, date), pg_temp.photo(uuid) to public;

-- 1. Con el permiso dado ------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(pg_temp.weigh('c8000000-0000-4000-8000-000000000001', 70), 70::numeric, 'con el permiso que dio al vincularse, cli-a registra su peso');
select lives_ok($$ select pg_temp.photo('c9000000-0000-4000-8000-000000000001') $$, 'y una foto');
select lives_ok(
  $$ select public.upsert_meal_completion('ca000000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000001', pg_temp.today(), 'done', now()) $$,
  'y una comida'
);
select lives_ok($$ select public.record_consent('health_data', true, '0.1', null, 'onboarding') $$, 'repetir el permiso de los datos de salud no molesta');
select lives_ok($$ select public.record_consent('progress_photos', true, '0.1', null, 'onboarding') $$, 'y el de las fotos');
select lives_ok($$ select public.record_consent('analytics', true, '0.1', null, 'onboarding') $$, 'y el de medir el uso');
select is((select count(*) from public.client_links where status = 'active'), 1::bigint, 'dar permisos no toca su vínculo');
select pg_temp.act_as('pro_a');
select is(pg_temp.pro_sees(), '1/1/2/1/1/1/1/1/1', 'pro-a ve todo lo de cli-a');

-- 2. Retirar otra finalidad no termina nada ------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is((select granted from public.record_consent('analytics', false, '0.1', null, 'settings')), false, 'cli-a retira el permiso de medir el uso');
select is((select granted from public.record_consent('progress_photos', false, '0.1', null, 'settings')), false, 'y el de las fotos');
select is((select count(*) from public.client_links where status = 'active'), 1::bigint, 'su vínculo sigue');
select is(pg_temp.weigh('c8000000-0000-4000-8000-000000000001', 71), 71::numeric, 'y sigue registrando');
select pg_temp.act_as('pro_a');
select is(pg_temp.pro_sees(), '1/1/2/1/1/0/1/1/1', 'pro-a solo deja de ver las fotos');
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.record_consent('progress_photos', true, '0.1', null, 'settings') $$, 'lo de las fotos lo vuelve a dar');

-- 3. Un profesional no pierde a sus clientes por retirar el suyo -----------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.record_consent('health_data', false, '0.1', null, 'settings') $$, 'pro-a registra que no en datos de salud (la app no se lo pregunta)');
select is((select count(*) from public.client_links where status = 'active'), 1::bigint, 'y su vínculo con cli-a sigue: el consentimiento es el del cliente');

-- 4. Retirar los datos de salud ------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select user_id, purpose::text collate "default", granted, source::text collate "default" from public.record_consent('health_data', false, '0.1', null, 'settings') $$,
  $$ values ('44444444-4444-4444-8444-444444444444'::uuid, 'health_data'::text, false, 'settings'::text) $$,
  'cli-a retira el permiso de los datos de salud: queda la fila'
);
select results_eq(
  $$ select status::text collate "default", ended_by, ended_at = now() from public.client_links where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$,
  $$ values ('ended'::text, '44444444-4444-4444-8444-444444444444'::uuid, true) $$,
  'y su vínculo termina en la misma transacción, a su nombre'
);
select is(public.my_professional(), null, '«Tu profesional» ya no devuelve a nadie');
select is((select status::text from public.plans where id = 'c1000000-0000-4000-8000-000000000001'), 'archived', 'la dieta activa queda archivada');
select pg_temp.act_as('pro_a');
select is(pg_temp.pro_sees(), '0/0/0/0/0/0/0/0/0', 'pro-a deja de verlo TODO al instante, aunque el permiso de las fotos siga dado');
select is(pg_temp.affected($$ update public.plans set name = 'x' where id = 'c1000000-0000-4000-8000-000000000002' $$), 0::bigint, 'ni edita el borrador que tenía a medias');
select throws_ok($$ select public.publish_plan('c1000000-0000-4000-8000-000000000002') $$, '42501', null, 'ni lo publica');
select throws_ok($$ select public.request_photo_access('c9000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'ni pide una foto');

-- 5. No se guardan más datos de salud ---------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select throws_ok($$ select pg_temp.weigh('c8000000-0000-4000-8000-000000000002', 72, pg_temp.today() - 1) $$, 'P0001', 'consent_missing', 'cli-a no registra un peso nuevo');
select throws_ok($$ select pg_temp.weigh('c8000000-0000-4000-8000-000000000001', 72) $$, 'P0001', 'consent_missing', 'ni corrige el que tenía');
select throws_ok(
  $$ insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
     values ('c8000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'waist', 80, now()) $$,
  'P0001', 'consent_missing', 'tampoco escribiendo en la tabla sin la RPC'
);
select throws_ok($$ update public.body_measurements set value = 72 where id = 'c8000000-0000-4000-8000-000000000001' $$, 'P0001', 'consent_missing', 'ni editándola');
select throws_ok($$ select pg_temp.photo('c9000000-0000-4000-8000-000000000002') $$, 'P0001', 'consent_missing', 'ni registra una foto');
select throws_ok(
  $$ select public.upsert_meal_completion('ca000000-0000-4000-8000-000000000002', 'c3000000-0000-4000-8000-000000000001', pg_temp.today() - 1, 'done', now()) $$,
  null, null, 'ni una comida: su plan está archivado'
);
select throws_ok($$ select public.submit_checkin('c6000000-0000-4000-8000-000000000001', '[]'::jsonb) $$, '42501', 'not_linked', 'ni envía el check-in que tenía pendiente');

-- 6. Lo que ya tenía sigue siendo suyo ------------------------------------------------------------------------------------------------
select is((select value from public.body_measurements where id = 'c8000000-0000-4000-8000-000000000001'), 71::numeric, 'cli-a sigue leyendo su peso, sin cambios');
select is((select count(*) from public.progress_photos), 1::bigint, 'y su foto');
select is((select count(*) from public.meal_completions), 1::bigint, 'y su comida');
select is(pg_temp.affected($$ delete from public.meal_completions where id = 'ca000000-0000-4000-8000-000000000001' $$), 1::bigint, 'y puede borrar lo suyo');

-- 7. No se puede vincular sin el permiso ----------------------------------------------------------------------------------------------
select throws_ok($$ select public.redeem_invitation('HCNS0001') $$, 'P0001', 'consent_missing', 'cli-a no canjea otro código');
select is(public.redeem_invitation('ZZZZ9999') ->> 'error', 'invitation_invalid', 'uno que no existe sigue dando su error');
select is((select count(*) from public.client_links where status = 'active'), 0::bigint, 'sigue sin vínculo');
select pg_temp.act_reset();
select is((select status::text from public.invitations where code = 'HCNS0001'), 'pending', 'y la invitación no se ha gastado');
select is(
  (select sum(hits) from private.rate_limits where user_id = pg_temp.actor('cli_a') and action = 'invitation_code'),
  1::bigint, 'el código que no existe sí ha contado como intento: adivinar no sale gratis'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at)
     values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', now()) $$,
  'P0001', 'consent_missing', 'ni quien escribe con privilegios crea un vínculo activo'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status)
     values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'pending') $$,
  'P0001', 'consent_missing', 'ni uno pendiente'
);
select lives_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at, ended_at)
     values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'ended', now() - interval '1 day', now()) $$,
  'uno ya terminado sí: es historia'
);

-- 8. A los demás no les toca ------------------------------------------------------------------------------------------------------------
select is((select status::text from public.client_links where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 'active', 'el vínculo de cli-b sigue');
select is((select status::text from public.plans where id = 'c1000000-0000-4000-8000-000000000003'), 'active', 'y su dieta');
select pg_temp.act_as('cli_b');
select is(pg_temp.weigh('c8000000-0000-4000-8000-000000000004', 80), 80::numeric, 'cli-b registra su peso');

-- 9. Repetir la retirada -------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(
  (select id from public.record_consent('health_data', false, '0.1', null, 'settings')),
  (select max(id) from public.consents where purpose = 'health_data'),
  'repetir la retirada devuelve la misma fila'
);
select is((select count(*) from public.consents where purpose = 'health_data'), 2::bigint, 'y no crea otra');

-- 10. Volver a darlo ----------------------------------------------------------------------------------------------------------------------
select is((select granted from public.record_consent('health_data', true, '0.1', null, 'settings')), true, 'cli-a vuelve a dar el permiso');
select is(pg_temp.weigh('c8000000-0000-4000-8000-000000000001', 73), 73::numeric, 'y vuelve a registrar');
select lives_ok($$ select pg_temp.photo('c9000000-0000-4000-8000-000000000002') $$, 'también fotos');
select is((select status::text from public.client_links where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'ended', 'el vínculo terminado no revive');
select pg_temp.act_as('pro_a');
select is(pg_temp.pro_sees(), '0/0/0/0/0/0/0/0/0', 'así que pro-a sigue sin ver nada');
select pg_temp.act_as('cli_a');
select is(public.redeem_invitation('HCNS0001') ->> 'ok', 'true', 'con otro código sí se vincula de nuevo');
select pg_temp.act_as('pro_a');
select is(pg_temp.pro_sees(), '1/1/2/0/1/2/1/1/1', 'y pro-a vuelve a ver lo de cli-a');

-- 11. Una retirada anterior a esta migración, con el vínculo abierto ------------------------------------------------------------------
-- La fila se escribe directamente (como las que guardaba la 011, que no tocaban el vínculo); repetir la retirada lo termina
select pg_temp.act_reset();
insert into public.consents (user_id, purpose, granted, policy_version) values (pg_temp.actor('cli_a'), 'health_data', false, '0.1');
select is((select count(*) from public.client_links where client_id = pg_temp.actor('cli_a') and status = 'active'), 1::bigint, 'retirado por la vía antigua, el vínculo sigue abierto');
select pg_temp.act_as('cli_a');
select is((select granted from public.record_consent('health_data', false, '0.1')), false, 'cli-a lo retira otra vez');
select is((select count(*) from public.client_links where status = 'active'), 0::bigint, 'y ahora sí termina');
select is((select count(*) from public.consents where purpose = 'health_data'), 4::bigint, 'sin una fila de más');

-- 12. El alta tampoco vincula a quien lo ha retirado -------------------------------------------------------------------------------------
select pg_temp.act_as('cli_sin_rol');
select lives_ok($$ select public.record_consent('health_data', false, '0.1') $$, 'quien no ha completado el alta también puede decir que no (sin vínculo que terminar)');
select throws_ok(
  $$ select public.complete_onboarding('client', 'Cli sin rol', null, 'HCNS0002') $$,
  'P0001', 'consent_missing', 'y el alta de cliente no se completa'
);
select is((select role::text from public.profiles where id = '66666666-6666-4666-8666-666666666666'), null, 'ni fija el rol');
select lives_ok($$ select public.record_consent('health_data', true, '0.1') $$, 'al darlo');
select is(public.complete_onboarding('client', 'Cli sin rol', null, 'HCNS0002') ->> 'ok', 'true', 'se completa');

-- 13. Nadie llama a las funciones internas -------------------------------------------------------------------------------------------------
select is(
  (select count(*) from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('health_consent_given', 'require_health_consent', 'require_health_consent_for_link')
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
       or has_function_privilege('service_role', p.oid, 'execute') or not p.prosecdef or p.proconfig is distinct from array['search_path=""'])),
  0::bigint, 'ni la app ni anon ni service_role las ejecutan, y fijan su search_path'
);
select throws_ok(
  $$ select private.health_consent_given('44444444-4444-4444-8444-444444444444') $$,
  '42501', null, 'preguntar por el consentimiento de otra persona no está al alcance de la API'
);

select * from finish();
rollback;

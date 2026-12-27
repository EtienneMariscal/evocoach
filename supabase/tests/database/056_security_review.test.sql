-- T10.5: lo que encontró la revisión de seguridad independiente (migraciones 044, 045 y 046, ADR 0096). Cada bloque es un ataque que antes salía
-- bien llamando a la API con una sesión propia, sin pasar por la app.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b, los dos clientes con el permiso de los
-- datos de salud dado; a5…01 no ha contestado nunca. Todo se deshace al final de la transacción.
--   invitaciones de pro-a sin usar: SCRV0001 (para el alta) y SCRV0002 (para el canje)
begin;

\ir support/harness.psql

select plan(46);

select pg_temp.setup_actors();
select pg_temp.new_user('a5000000-0000-4000-8000-000000000001');
insert into public.invitations (id, professional_id, code, status, expires_at)
values
  ('a7000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'SCRV0001', 'pending', now() + interval '7 days'),
  ('a7000000-0000-4000-8000-000000000002', pg_temp.actor('pro_a'), 'SCRV0002', 'pending', now() + interval '7 days');

create function pg_temp.today() returns date language sql stable as $f$ select (now() at time zone 'utc')::date $f$;
create function pg_temp.say(p_purpose text, p_granted boolean) returns boolean language sql as $f$
  select granted from public.record_consent(p_purpose::public.consent_purpose, p_granted, '0.1', null, 'settings')
$f$;
create function pg_temp.weigh_for(p_client uuid) returns void language sql as $f$
  insert into public.body_measurements (id, client_id, local_date, type, value) values (gen_random_uuid(), p_client, pg_temp.today(), 'weight', 70)
$f$;
create function pg_temp.photo_for(p_client uuid) returns void language sql as $f$
  insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
  select g.id, p_client, pg_temp.today(), 'front', p_client || '/' || g.id || '.jpg', 1200, 1600, 1000 from (select gen_random_uuid() as id) g
$f$;
-- Lo que responde la base a una orden: el código y el texto del error, o «ok»
create function pg_temp.answer(p_sql text) returns text language plpgsql as $f$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end
$f$;
grant execute on function pg_temp.today(), pg_temp.say(text, boolean), pg_temp.weigh_for(uuid), pg_temp.photo_for(uuid), pg_temp.answer(text) to public;

-- 1. Nadie averigua el permiso de otra persona --------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(pg_temp.say('health_data', false), false, 'cli-a retira el permiso de los datos de salud');
select pg_temp.act_as('cli_b');
select is(pg_temp.say('progress_photos', false), false, 'cli-b retira el de las fotos');

-- pro-a es ahora el exprofesional de cli-a; pro-sin-vinculo no ha tenido nunca nada que ver con ninguno
select pg_temp.act_as('pro_a');
select matches(pg_temp.answer($$ select pg_temp.weigh_for(pg_temp.actor('cli_a')) $$), '^42501 .*row-level security', 'su exprofesional intenta escribir un peso de cli-a: lo para la RLS');
select is(
  pg_temp.answer($$ select pg_temp.weigh_for(pg_temp.actor('cli_a')) $$),
  pg_temp.answer($$ select pg_temp.weigh_for(pg_temp.actor('cli_b')) $$),
  'y con el mismo error que por un cliente que no lo ha retirado'
);
select is(
  pg_temp.answer($$ select pg_temp.weigh_for(pg_temp.actor('cli_a')) $$),
  pg_temp.answer($$ select pg_temp.weigh_for('a5000000-0000-4000-8000-0000000000ff') $$),
  'o que por alguien que no existe'
);
select is(
  pg_temp.answer($$ select pg_temp.photo_for(pg_temp.actor('cli_a')) $$),
  pg_temp.answer($$ select pg_temp.photo_for('a5000000-0000-4000-8000-0000000000ff') $$),
  'una foto de cli-a (sin permiso de salud) tampoco lo dice'
);
select is(
  pg_temp.answer($$ select pg_temp.photo_for(pg_temp.actor('cli_b')) $$),
  pg_temp.answer($$ select pg_temp.photo_for('a5000000-0000-4000-8000-0000000000ff') $$),
  'ni una de cli-b (sin permiso de fotos)'
);
select pg_temp.act_as('cli_b');
select is(
  pg_temp.answer($$ select pg_temp.weigh_for(pg_temp.actor('cli_a')) $$),
  pg_temp.answer($$ select pg_temp.weigh_for('a5000000-0000-4000-8000-0000000000ff') $$),
  'otro cliente, igual'
);
select matches(pg_temp.answer($$ select pg_temp.photo_for(pg_temp.actor('cli_b')) $$), '^P0001 consent_missing', 'a cada uno sí se le dice lo SUYO');
select pg_temp.act_as('cli_a');
select matches(pg_temp.answer($$ select pg_temp.weigh_for(pg_temp.actor('cli_a')) $$), '^P0001 consent_missing', 'también el de los datos de salud');

-- 2. Sin un sí expreso no hay vínculo ni datos ------------------------------------------------------------------------------------------
select pg_temp.act_as('a5000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.complete_onboarding('client', 'Sin permiso', null, 'SCRV0001') $$, 'P0001', 'consent_missing', 'un alta con código y sin haber contestado: no');
select is(pg_temp.say('analytics', true), true, 'da el permiso del uso de la app');
select throws_ok($$ select public.complete_onboarding('client', 'Sin permiso', null, 'SCRV0001') $$, 'P0001', 'consent_missing', 'que no es el de los datos de salud');
select is((select role from public.profiles where id = (select auth.uid())), null, 'y el alta no se queda a medias');
select pg_temp.act_reset();
select is((select status::text from public.invitations where code = 'SCRV0001'), 'pending', 'ni se gasta la invitación');
select is((select count(*) from public.client_links where client_id = 'a5000000-0000-4000-8000-000000000001'), 0::bigint, 'ni queda ningún vínculo');

-- Un cliente que ya lo era y del que no consta ninguna respuesta (de antes de la 044): a él también se le exige
update public.profiles set role = 'client', full_name = 'Sin respuesta' where id = 'a5000000-0000-4000-8000-000000000001';
insert into public.client_profiles (user_id) values ('a5000000-0000-4000-8000-000000000001');
select throws_ok($$ select pg_temp.weigh_for('a5000000-0000-4000-8000-000000000001') $$, 'P0001', 'consent_missing', 'lo que escriba el servidor en su nombre, tampoco sin permiso');
select pg_temp.act_as('a5000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.redeem_invitation('SCRV0002') $$, 'P0001', 'consent_missing', 'un cliente que no ha contestado no canjea un código');
select throws_ok($$ select public.upsert_measurement(gen_random_uuid(), 'weight', pg_temp.today(), 70, now()) $$, 'P0001', 'consent_missing', 'ni guarda su peso por la RPC de la app');
select throws_ok($$ select pg_temp.weigh_for((select auth.uid())) $$, 'P0001', 'consent_missing', 'ni directamente en la tabla');
select throws_ok($$ select pg_temp.photo_for((select auth.uid())) $$, 'P0001', 'consent_missing', 'ni una foto');
select is(pg_temp.say('health_data', true), true, 'da el permiso');
select lives_ok($$ select public.upsert_measurement(gen_random_uuid(), 'weight', pg_temp.today(), 70, now()) $$, 'ya puede guardar el peso');
select lives_ok($$ select pg_temp.photo_for((select auth.uid())) $$, 'y una foto: no haber contestado al de las fotos sigue siendo la decisión abierta de la 011');
select is((public.redeem_invitation('SCRV0002') ->> 'ok')::boolean, true, 'y vincularse');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.body_measurements where client_id = 'a5000000-0000-4000-8000-000000000001'), 1::bigint, 'ahora sí lo ve su profesional');
select is((select count(*) from public.progress_photos where client_id = 'a5000000-0000-4000-8000-000000000001'), 0::bigint, 'y la foto no: para eso hace falta un sí expreso');

-- 3. Con una cuenta en pausa no se escribe ----------------------------------------------------------------------------------------------
select pg_temp.act_reset();
insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values ('a1000000-0000-4000-8000-000000000001', pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'diet', 'Dieta', 'active', now());
insert into public.checkin_templates (id, professional_id, name) values ('a2000000-0000-4000-8000-000000000001', pg_temp.actor('pro_b'), 'Semanal');
insert into public.checkin_questions (id, template_id, position, type, label, required, config)
values ('a3000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 0, 'text', '¿Qué tal?', false, '{}');
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values ('a4000000-0000-4000-8000-000000000001', pg_temp.actor('cli_b'), pg_temp.actor('pro_b'), 'a2000000-0000-4000-8000-000000000001', date '2026-11-02');
update public.checkins set status = 'submitted', submitted_at = now() where id = 'a4000000-0000-4000-8000-000000000001';
update public.client_links set checkin_template_id = 'a2000000-0000-4000-8000-000000000001', checkin_weekday = 1 where client_id = pg_temp.actor('cli_b');
-- Un lunes a mediodía en España: a cli-b le toca
create function pg_temp.job() returns integer language sql as $f$ select created from private.create_due_checkins(timestamptz '2026-11-09 11:00+00') $f$;

update public.profiles set deleted_at = now() where id = pg_temp.actor('cli_b');
select is(pg_temp.job(), 0, 'cliente en pausa: el job no le crea el check-in');
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.archive_plan('a1000000-0000-4000-8000-000000000001') $$, '42501', 'not_linked', 'su profesional no archiva su plan');
select throws_ok($$ select public.review_checkin('a4000000-0000-4000-8000-000000000001', 'Hola') $$, '42501', 'not_linked', 'ni contesta su check-in');
select pg_temp.act_reset();
update public.profiles set deleted_at = null where id = pg_temp.actor('cli_b');

update public.profiles set deleted_at = now() where id = pg_temp.actor('pro_b');
select is(pg_temp.job(), 0, 'profesional en pausa: el job no le pide el check-in al cliente');
select is((select count(*) from public.notifications where user_id = pg_temp.actor('cli_b') and kind = 'checkin_due'), 0::bigint, 'ni le avisa');
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.archive_plan('a1000000-0000-4000-8000-000000000001') $$, '42501', 'not_linked', 'tampoco archiva');
select throws_ok($$ select public.review_checkin('a4000000-0000-4000-8000-000000000001', 'Hola') $$, '42501', 'not_linked', 'ni contesta');
select pg_temp.act_reset();
update public.profiles set deleted_at = null where id = pg_temp.actor('pro_b');

select is(pg_temp.job(), 1, 'cancelada la baja, el job crea el que toca');
select pg_temp.act_as('pro_b');
select is((select status::text from public.review_checkin('a4000000-0000-4000-8000-000000000001', 'Hola')), 'reviewed', 'el profesional contesta');
select is((select status::text from public.archive_plan('a1000000-0000-4000-8000-000000000001')), 'archived', 'y archiva');

-- 4. Un nombre que no engaña --------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok(E'update public.profiles set full_name = E\'Ana \\u202Eleon\' where id = (select auth.uid())', '23514', null, 'el nombre no admite un cambio de dirección');
select throws_ok(E'update public.profiles set full_name = E\'Ana\\nPérez\' where id = (select auth.uid())', '23514', null, 'ni un salto de línea');
select throws_ok(E'update public.profiles set full_name = E\'Ana\\u200B\' where id = (select auth.uid())', '23514', null, 'ni un carácter invisible');
select lives_ok($$ update public.profiles set full_name = 'Begoña Müller-Ibáñez O’Connor' where id = (select auth.uid()) $$, 'uno normal, con tildes y signos, sí');
select throws_ok(E'update public.professional_profiles set business_name = E\'Clínica \\u202Eleon\' where user_id = (select auth.uid())', '23514', null, 'el del negocio tampoco');
select lives_ok($$ update public.professional_profiles set business_name = 'Nutrición & Fuerza, S. L.' where user_id = (select auth.uid()) $$, 'uno normal, sí');
select lives_ok($$ update public.professional_profiles set business_name = null where user_id = (select auth.uid()) $$, 'y puede quedarse sin él');

-- 5. Las funciones de apoyo no se llaman por la API ------------------------------------------------------------------------------------------
select throws_ok($$ select private.health_consent_given('55555555-5555-4555-8555-555555555555') $$, '42501', null, 'nadie pregunta por el permiso de otro');
select throws_ok($$ select private.is_someone_elses('55555555-5555-4555-8555-555555555555') $$, '42501', null, 'ni usa la otra');

select pg_temp.act_reset();
select * from finish();
rollback;

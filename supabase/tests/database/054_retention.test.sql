-- Migraciones 042, 043 y 050 (T9.9, T9.11 y T9.1, ADR 0093 y 0113): qué borra el job de retención, cuándo, y qué no toca.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo se deshace al final.
-- Cada fila lleva en su id lo que se espera de ella: `d…` se borra y `a…` se queda. Las que se quedan por poco están justo en el límite.
begin;

\ir support/harness.psql

select plan(27);

select pg_temp.setup_actors();
delete from public.access_logs;
delete from public.notifications;
delete from public.checkins;
delete from cron.job_run_details;
delete from auth.audit_log_entries;
create function pg_temp.at_now() returns timestamptz language sql immutable as $f$ select timestamptz '2027-03-31 10:00:00+00' $f$;
-- Los ids que quedan en una tabla, por su primer y su último carácter.
create function pg_temp.left_in(p_table text) returns text language plpgsql as $f$
declare v_ids text;
begin
  execute format('select string_agg(left(id::text, 1) || right(id::text, 1), '' '' order by id) from %s', p_table) into v_ids;
  return coalesce(v_ids, '-');
end;
$f$;

-- 1. Permisos y programación -----------------------------------------------------------------------------------------------------------------------
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('purge_expired_data', 'run_retention_job')
     and p.prosecdef and p.proconfig = array['search_path=""']), 2::bigint, 'las dos son SECURITY DEFINER con search_path vacío'
);
select is(
  (select count(*) from pg_proc p cross join (values ('anon'::name), ('authenticated'), ('service_role')) as r (rolname)
   where p.proname in ('purge_expired_data', 'run_retention_job') and has_function_privilege(r.rolname, p.oid, 'execute')), 0::bigint,
  'ningún rol de la API las ejecuta'
);
select is(
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname ~ 'purge_expired|retention'), 0::bigint, 'ni hay RPC pública'
);
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'retention' $$, $$ values ('23 4 * * *', 'select private.run_retention_job()') $$, 'corre una vez al día'
);

-- 2. Lo que hay ----------------------------------------------------------------------------------------------------------------------------------------
insert into public.access_logs (actor_id, subject_id, action, at) values
  (pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'view_client', '2026-03-31 09:59:59+00'),
  (pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'view_photo', '2026-03-31 10:00:00+00'),
  (null, pg_temp.actor('cli_b'), 'view_client', '2020-01-01 00:00:00+00'),
  (pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'view_client', '2027-03-31 09:00:00+00');

insert into public.notifications (id, user_id, kind, payload, status, sent_at, error, created_at) values
  ('d1000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), 'checkin_due', '{}', 'sent', '2026-12-31 09:59:59+00', null, '2026-12-31 09:59:59+00'),
  ('d1000000-0000-4000-8000-000000000002', pg_temp.actor('cli_a'), 'checkin_due', '{}', 'cancelled', null, null, '2026-10-01 00:00:00+00'),
  ('d1000000-0000-4000-8000-000000000003', pg_temp.actor('pro_a'), 'client_inactive', '{}', 'failed', null, 'SendFailed', '2026-10-01 00:00:00+00'),
  ('d1000000-0000-4000-8000-000000000004', pg_temp.actor('pro_a'), 'client_inactive', '{}', 'queued', null, null, '2026-10-01 00:00:00+00'),
  -- Reciente, pero habla de alguien que ya no tiene cuenta.
  ('d1000000-0000-4000-8000-000000000005', pg_temp.actor('pro_a'), 'client_inactive', '{"client_id": "ee000000-0000-4000-8000-000000000001"}', 'queued', null, null, '2027-03-31 09:00:00+00'),
  ('a1000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), 'checkin_due', '{}', 'sent', '2026-12-31 10:00:00+00', null, '2026-12-31 10:00:00+00'),
  ('a1000000-0000-4000-8000-000000000002', pg_temp.actor('pro_a'), 'client_inactive', jsonb_build_object('client_id', pg_temp.actor('cli_a')), 'queued', null, null, '2027-03-31 09:00:00+00'),
  -- Un check-in que ya no existe no es una persona.
  ('a1000000-0000-4000-8000-000000000003', pg_temp.actor('cli_a'), 'checkin_due', '{"checkin_id": "ee000000-0000-4000-8000-000000000002"}', 'queued', null, null, '2027-03-31 09:00:00+00');
insert into public.push_tokens (id, user_id, expo_token, platform)
values ('ab000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), 'ExponentPushToken[retencion0000000000001]', 'android');
insert into private.push_deliveries (ticket_id, notification_id, token_id) values
  ('dd000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'ab000000-0000-4000-8000-000000000001'),
  ('ad000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'ab000000-0000-4000-8000-000000000001');

insert into public.data_exports (id, user_id, requested_at, ready_at, storage_path, expires_at) values
  ('d2000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), '2027-03-24 09:59:59+00', '2027-03-24 10:05:00+00',
    pg_temp.actor('cli_a') || '/d2000000-0000-4000-8000-000000000001.zip', '2027-03-25 10:05:00+00'),
  ('d2000000-0000-4000-8000-000000000002', pg_temp.actor('cli_b'), '2027-03-01 00:00:00+00', null, null, null),
  ('a2000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), '2027-03-24 10:00:00+00', '2027-03-24 10:05:00+00',
    pg_temp.actor('cli_a') || '/a2000000-0000-4000-8000-000000000001.zip', '2027-03-25 10:05:00+00'),
  ('a2000000-0000-4000-8000-000000000002', pg_temp.actor('cli_b'), '2027-03-31 09:00:00+00', null, null, null);

insert into public.checkin_templates (id, professional_id, name) values
  ('a8000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'Semanal'), ('a8000000-0000-4000-8000-000000000002', pg_temp.actor('pro_b'), 'Semanal');
insert into public.checkins (id, client_id, professional_id, template_id, due_on) values
  ('d3000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'a8000000-0000-4000-8000-000000000001', '2027-03-02'),
  ('d3000000-0000-4000-8000-000000000002', pg_temp.actor('cli_b'), pg_temp.actor('pro_b'), 'a8000000-0000-4000-8000-000000000002', '2026-12-01'),
  ('a3000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'a8000000-0000-4000-8000-000000000001', '2027-03-03'),
  ('a3000000-0000-4000-8000-000000000002', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'a8000000-0000-4000-8000-000000000001', '2026-01-05'),
  ('a3000000-0000-4000-8000-000000000003', pg_temp.actor('cli_b'), pg_temp.actor('pro_b'), 'a8000000-0000-4000-8000-000000000002', '2026-01-05');
update public.checkins set status = 'submitted', submitted_at = now(), client_updated_at = now()
where id in ('a3000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-000000000003');
update public.checkins set status = 'reviewed', reviewed_at = now() where id = 'a3000000-0000-4000-8000-000000000003';

-- El registro de Auth: lo que hizo una persona, lo que le hizo el servidor, y lo de alguien que ya no tiene cuenta.
create function pg_temp.auth_log(p_id text, p_actor text, p_person text, p_at timestamptz) returns void language sql as $f$
  insert into auth.audit_log_entries (id, payload, created_at, ip_address)
  values (p_id::uuid, json_build_object('action', 'login', 'actor_id', p_actor, 'traits', json_build_object('user_id', p_person)), p_at, '')
$f$;
select pg_temp.auth_log('d5000000-0000-4000-8000-000000000001', 'ee000000-0000-4000-8000-000000000001', null, '2027-03-31 09:00:00+00');
select pg_temp.auth_log('d5000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'ee000000-0000-4000-8000-000000000001', '2027-03-31 09:00:00+00');
select pg_temp.auth_log('d5000000-0000-4000-8000-000000000003', pg_temp.actor('cli_a')::text, null, '2026-12-31 09:59:59+00');
select pg_temp.auth_log('a5000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a')::text, null, '2026-12-31 10:00:00+00');
select pg_temp.auth_log('a5000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', pg_temp.actor('cli_b')::text, '2027-03-31 09:00:00+00');

-- El historial de pg_cron: la 101 no llegó a empezar y no tiene hora; la 104, tampoco, pero es reciente.
insert into cron.job_run_details (jobid, runid, username, command, status, start_time, end_time) values
  (1, 100, current_user, 'x', 'succeeded', '2027-03-20 00:00:00+00', '2027-03-20 00:00:01+00'), (1, 101, current_user, 'x', 'failed', null, null),
  (1, 102, current_user, 'x', 'succeeded', '2027-03-24 09:59:59+00', '2027-03-24 10:00:01+00'),
  (1, 103, current_user, 'x', 'succeeded', '2027-03-24 10:00:00+00', '2027-03-24 10:00:01+00'), (1, 104, current_user, 'x', 'failed', null, null);

-- Denuncias: 12 meses desde que se cierran. Una abierta no caduca.
insert into private.content_reports (id, reporter_id, reported_id, reason, details, created_at, resolved_at, resolution) values
  ('d6000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'other', 'x', '2026-03-01 00:00:00+00', '2026-03-31 09:59:59+00', 'nada'),
  ('a6000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'other', 'x', '2026-03-01 00:00:00+00', '2026-03-31 10:00:00+00', 'nada'),
  ('a6000000-0000-4000-8000-000000000002', pg_temp.actor('cli_b'), pg_temp.actor('pro_b'), 'other', 'x', '2020-01-01 00:00:00+00', null, null);

-- Datos de salud de hace años: no caducan.
insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
values ('a4000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), '2021-01-01', 'weight', 70, '2021-01-01 10:00:00+00');
create temp table untouched as
select (select count(*) from public.consents) as consents, (select count(*) from public.client_links) as links, (select count(*) from public.profiles) as profiles;

-- 3. Una pasada ------------------------------------------------------------------------------------------------------------------------------------------
select is(private.purge_expired_data(pg_temp.at_now()), 15, 'dice cuántas filas ha borrado, sin contar el historial de pg_cron');
select results_eq(
  $$ select at from public.access_logs order by at $$, $$ values (timestamptz '2026-03-31 10:00:00+00'), ('2027-03-31 09:00:00+00') $$,
  'los accesos duran 12 meses, tengan actor o no'
);
select is(pg_temp.left_in('public.notifications'), 'a1 a2 a3', 'los avisos, 90 días en cualquier estado; el que habla de alguien sin cuenta, nada');
select is((select string_agg(left(ticket_id::text, 2), ' ') from private.push_deliveries), 'ad', 'con cada aviso se van sus entregas');
select is(pg_temp.left_in('public.data_exports'), 'a1 a2', 'las copias, 7 días desde que se pidieron, terminadas o no');
select is(pg_temp.left_in('public.checkins'), 'a1 a2 a3', 'un check-in sin contestar, 28 días; uno enviado o revisado, siempre');
select is(pg_temp.left_in('auth.audit_log_entries'), 'a1 a2', 'el registro de Auth, 90 días; el de alguien sin cuenta, nada');
select is(pg_temp.left_in('private.content_reports'), 'a1 a2', 'una denuncia, 12 meses desde que se cierra; abierta, siempre');
select results_eq(
  $$ select runid from cron.job_run_details order by runid $$, $$ values (103::bigint), (104) $$, 'el historial de pg_cron, 7 días, también de lo que no llegó a empezar'
);
select is((select count(*) from public.body_measurements where local_date = '2021-01-01'), 1::bigint, 'un dato de salud no caduca');
select results_eq(
  $$ select (select count(*) from public.consents), (select count(*) from public.client_links), (select count(*) from public.profiles) $$,
  $$ select consents, links, profiles from untouched $$, 'ni los consentimientos, los vínculos o las cuentas'
);
select is(private.purge_expired_data(pg_temp.at_now()), 0, 'otra pasada no encuentra nada');

-- 4. Al borrar una cuenta, los avisos que hablan de ella -------------------------------------------------------------------------------------------
delete from auth.users where id = pg_temp.actor('cli_a');
select is(pg_temp.left_in('public.notifications'), 'a2', 'los suyos se van con ella, pero queda el de su profesional');
select is(private.purge_expired_data(pg_temp.at_now()), 2, 'que cae en la siguiente pasada');
select is(pg_temp.left_in('public.notifications'), '-', 'y no queda ninguno');
select is(pg_temp.left_in('auth.audit_log_entries'), 'a2', 'ni sus entradas en el registro de Auth; las de los demás siguen');

-- 5. Sin historial, y el archivo de una copia borrada ----------------------------------------------------------------------------------------------
delete from cron.job_run_details;
insert into cron.job_run_details (jobid, runid, username, command, status) values (1, 200, current_user, 'x', 'starting');
select is(private.purge_expired_data(pg_temp.at_now()), 0, 'con una sola pasada en marcha no falla');
select is((select count(*) from cron.job_run_details), 1::bigint, 'ni la borra');
insert into storage.objects (bucket_id, name, created_at)
values ('exports', pg_temp.actor('cli_b') || '/d2000000-0000-4000-8000-000000000002.zip', now() - interval '8 days');
select is(
  (select count(*) from private.orphan_storage_objects(1000) where name like '%/d2000000-0000-4000-8000-000000000002.zip'), 1::bigint,
  'el archivo de una copia cuya fila ya no está le sigue tocando al barrido'
);

-- 6. El job -------------------------------------------------------------------------------------------------------------------------------------------------
delete from private.job_runs where job = 'retention';
insert into public.access_logs (actor_id, subject_id, action, at) values
  (pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'view_client', now() - interval '13 months'), (pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'view_client', now() - interval '14 months');
select lives_ok($$ select private.run_retention_job() $$, 'la pasada del job');
select results_eq(
  $$ select last_run_at, last_count, last_failed, runs from private.job_runs where job = 'retention' $$, $$ values (now(), 2, 0, 1::bigint) $$, 'deja su latido con lo que ha borrado'
);
select private.run_retention_job();
select results_eq(
  $$ select last_count, runs from private.job_runs where job = 'retention' $$, $$ values (0, 2::bigint) $$, 'y lo pone al día en la siguiente'
);
select is((select count(*) from public.access_logs where at < now() - interval '12 months'), 0::bigint, 'evaluando la hora de ahora');

select * from finish();
rollback;

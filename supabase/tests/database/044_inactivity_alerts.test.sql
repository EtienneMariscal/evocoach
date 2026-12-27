-- Migración 033 (T8.8, ADR 0077): el job que encola un aviso por cliente inactivo y día para su profesional.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. La hora se fija con `p_now`:
-- jueves 2027-06-10 12:30 UTC = 14:30 en Madrid y 00:30 del día 11 en Auckland. Umbral de pro-a: el de fábrica (3). El de pro-b: 5.
--
-- Clientes de pro-a, en Madrid salvo que se diga (días sin actividad entre paréntesis):
--   1 justo en el umbral (3) · 2 uno menos (2) · 3 sin fila de actividad, vínculo de hace 3 días (3) · 4 fila sin última actividad, vínculo
--   de hace 2 (2) · 5 Auckland (3 allí, 2 en Madrid) · 6 activo el 8 a la 01:30 de Madrid, aún día 7 en UTC (2) · 8 vínculo terminado ·
--   9 vínculo pendiente · 10 cuenta borrada
-- Clientes de pro-b: 11 (4: por debajo de SU umbral) · 12 (5: justo)
begin;

\ir support/harness.psql

select plan(36);

select pg_temp.setup_actors();
delete from public.notifications;
-- El par dado de alta en la semilla (pro-e ↔ cli-e) no interviene.
update public.client_links set status = 'ended', ended_at = now()
where status = 'active' and client_id not in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'));

create function pg_temp.at_now() returns timestamptz language sql immutable as $f$ select timestamptz '2027-06-10 12:30+00' $f$;
grant execute on function pg_temp.at_now() to public;

create function pg_temp.cid(p_n integer) returns uuid
language sql immutable as $f$ select ('d7000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid $f$;
grant execute on function pg_temp.cid(integer) to public;

-- Un cliente con su vínculo y su última actividad (`p_last` nulo = fila sin actividad; `p_row` falso = sin fila).
create function pg_temp.client(
  p_n integer, p_pro text, p_last timestamptz, p_since timestamptz default '2027-05-01 10:00+00',
  p_tz text default 'Europe/Madrid', p_status text default 'active', p_row boolean default true
) returns void
language plpgsql as $f$
begin
  perform pg_temp.new_user(pg_temp.cid(p_n));
  update public.profiles set role = 'client', full_name = 'C' || p_n, timezone = p_tz where id = pg_temp.cid(p_n);
  perform pg_temp.give_health_consent(pg_temp.cid(p_n));
  insert into public.client_links (professional_id, client_id, status, started_at, ended_at)
  values (
    pg_temp.actor(p_pro), pg_temp.cid(p_n), p_status::public.link_status,
    case when p_status <> 'pending' then p_since end, case when p_status = 'ended' then p_since + interval '1 day' end
  );
  delete from public.client_activity where client_id = pg_temp.cid(p_n);
  if p_row then
    insert into public.client_activity (client_id, last_activity_at) values (pg_temp.cid(p_n), p_last);
  end if;
end $f$;

-- Los clientes por los que se ha avisado a un profesional, en orden.
create function pg_temp.alerted(p_pro text) returns text language sql stable as $f$
  select coalesce(string_agg(ltrim(right(payload ->> 'client_id', 12), '0'), ',' order by payload ->> 'client_id'), '')
  from public.notifications where user_id = pg_temp.actor(p_pro) and kind = 'client_inactive'
$f$;

-- Los del arnés quedan activos hoy: no intervienen.
delete from public.client_activity where client_id in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'));
insert into public.client_activity (client_id, last_activity_at)
values (pg_temp.actor('cli_a'), pg_temp.at_now()), (pg_temp.actor('cli_b'), pg_temp.at_now());
update public.professional_profiles set inactivity_threshold_days = 5 where user_id = pg_temp.actor('pro_b');

select pg_temp.client(1, 'pro_a', '2027-06-07 10:00+00');
select pg_temp.client(2, 'pro_a', '2027-06-08 10:00+00');
select pg_temp.client(3, 'pro_a', null, '2027-06-07 10:00+00', p_row => false);
select pg_temp.client(4, 'pro_a', null, '2027-06-08 10:00+00');
select pg_temp.client(5, 'pro_a', '2027-06-08 10:00+00', p_tz => 'Pacific/Auckland');
select pg_temp.client(6, 'pro_a', '2027-06-07 23:30+00');
select pg_temp.client(8, 'pro_a', '2027-05-21 10:00+00', p_status => 'ended');
select pg_temp.client(9, 'pro_a', '2027-05-21 10:00+00', p_status => 'pending');
select pg_temp.client(10, 'pro_a', '2027-05-21 10:00+00');
update public.profiles set deleted_at = now() where id = pg_temp.cid(10);
select pg_temp.client(11, 'pro_b', '2027-06-06 10:00+00');
select pg_temp.client(12, 'pro_b', '2027-06-05 10:00+00');

-- Estructura y permisos ---------------------------------------------------------------------------------------------------------
select has_function('private', 'enqueue_inactivity_alerts', array['timestamp with time zone'], 'existe private.enqueue_inactivity_alerts');
select has_function('private', 'run_inactivity_job', array[]::text[], 'existe private.run_inactivity_job');
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'private'::regnamespace
     and p.proname in ('enqueue_inactivity_alerts', 'run_inactivity_job') and p.prosecdef and 'search_path=""' = any (p.proconfig)),
  2::bigint, 'las dos son SECURITY DEFINER con search_path vacío'
);
select is(
  (select coalesce(string_agg(r.rolname || ':' || p.proname, ', '), '') from pg_proc p, pg_roles r
   where p.pronamespace = 'private'::regnamespace and p.proname in ('enqueue_inactivity_alerts', 'run_inactivity_job')
     and r.rolname in ('anon', 'authenticated', 'service_role') and has_function_privilege(r.oid, p.oid, 'execute')),
  '', 'ningún rol de la API las ejecuta'
);
select is((select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname ~ 'inactivity'), 0::bigint, 'no hay RPC pública');
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'inactivity-alerts' $$,
  $$ values ('10,25,40,55 * * * *', 'select private.run_inactivity_job()') $$, 'el job corre cada 15 minutos'
);

-- A quién se avisa ------------------------------------------------------------------------------------------------------------------
select is(private.enqueue_inactivity_alerts(pg_temp.at_now()), 4, 'encola cuatro avisos');
select is(pg_temp.alerted('pro_a'), '1,3,5', 'pro-a: el del umbral justo, el que no ha hecho nada y el de la zona adelantada');
select is(pg_temp.alerted('pro_b'), '12', 'pro-b: con SU umbral (5 días), no el de fábrica');
select is((select count(*) from public.notifications where kind <> 'client_inactive'), 0::bigint, 'no encola nada más');
select is(
  (select count(*) from public.notifications where user_id not in (pg_temp.actor('pro_a'), pg_temp.actor('pro_b'))), 0::bigint,
  'nadie más recibe avisos (tampoco el propio cliente)'
);

-- La misma cuenta que el panel, con los mismos clientes (salvo la cuenta borrada, que el panel aún enseña hasta T9.4).
create temp table panel (pro text, client_id uuid);
grant select, insert on table pg_temp.panel to public;
select pg_temp.act_as('pro_a');
insert into panel select 'pro_a', client_id from private.get_dashboard(null, pg_temp.at_now()) where 'inactive' = any (flags);
select pg_temp.act_as('pro_b');
insert into panel select 'pro_b', client_id from private.get_dashboard(null, pg_temp.at_now()) where 'inactive' = any (flags);
select pg_temp.act_reset();
select set_eq(
  $$ select (payload ->> 'client_id')::uuid from public.notifications where user_id = pg_temp.actor('pro_a') $$,
  $$ select client_id from panel where pro = 'pro_a' and client_id <> pg_temp.cid(10) $$, 'pro-a: avisa de los mismos que el panel marca inactivos'
);
select set_eq(
  $$ select (payload ->> 'client_id')::uuid from public.notifications where user_id = pg_temp.actor('pro_b') $$,
  $$ select client_id from panel where pro = 'pro_b' $$, 'pro-b: también'
);

-- Qué lleva el aviso --------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select payload, dedupe_key, scheduled_for, status::text, read_at is null from public.notifications where user_id = pg_temp.actor('pro_b') $$,
  $$ values (
       jsonb_build_object('client_id', pg_temp.cid(12)), 'client_inactive:' || pg_temp.cid(12) || ':2027-06-10',
       timestamptz '2027-06-10 12:30+00', 'queued', true
     ) $$,
  'solo el id del cliente, su clave del día y en cola desde ya'
);

-- Una vez por cliente y día -----------------------------------------------------------------------------------------------------------------
select is(private.enqueue_inactivity_alerts(pg_temp.at_now()), 0, 'la siguiente pasada no repite');
select is(private.enqueue_inactivity_alerts('2027-06-10 21:59+00'), 0, 'ni a las 23:59 de Madrid');
update public.notifications set status = 'sent', sent_at = now() where user_id = pg_temp.actor('pro_b');
select is(private.enqueue_inactivity_alerts('2027-06-10 15:00+00'), 0, 'tampoco cuando el de hoy ya se envió');
select is((select count(*) from public.notifications), 4::bigint, 'siguen siendo cuatro');
select is(private.enqueue_inactivity_alerts('2027-06-10 22:30+00'), 0, 'pasada la medianoche local aún no: es de madrugada');
select is(private.enqueue_inactivity_alerts('2027-06-11 06:59+00'), 0, 'a las 08:59 tampoco');
-- El día 11 siguen inactivos los de ayer y se suman 2, 4 y 6 (3 días) y 11 (5 días).
select is(private.enqueue_inactivity_alerts('2027-06-11 07:00+00'), 8, 'a las 09:00 justas del día siguiente, uno por cada cliente inactivo');
select is(
  (select count(*) from public.notifications where payload ->> 'client_id' = pg_temp.cid(1)::text), 2::bigint, 'el mismo cliente, un aviso por día'
);

-- El día y la hora son del profesional ----------------------------------------------------------------------------------------------------------
delete from public.notifications;
update public.profiles set timezone = 'America/New_York' where id = pg_temp.actor('pro_b');
select is(private.enqueue_inactivity_alerts('2027-06-10 12:59+00'), 3, 'a las 08:59 de Nueva York solo se avisa a pro-a');
select is(pg_temp.alerted('pro_b'), '', 'pro-b aún no');
select is(private.enqueue_inactivity_alerts('2027-06-10 13:00+00'), 1, 'a las 09:00 de Nueva York, a pro-b');
delete from public.notifications;
update public.profiles set timezone = 'Pacific/Auckland' where id = pg_temp.actor('pro_b');
select private.enqueue_inactivity_alerts('2027-06-10 21:30+00');
select is(pg_temp.alerted('pro_b'), '12', 'a las 09:30 del 11 en Auckland, a pro-b');
select is(
  (select distinct right(dedupe_key, 10) from public.notifications where user_id = pg_temp.actor('pro_b')), '2027-06-11',
  'la clave lleva la fecha del profesional'
);

-- Deja de avisar ---------------------------------------------------------------------------------------------------------------------------------
delete from public.notifications;
update public.profiles set timezone = 'Europe/Madrid' where id = pg_temp.actor('pro_b');
update public.client_activity set last_activity_at = pg_temp.at_now() where client_id = pg_temp.cid(1);
select private.enqueue_inactivity_alerts(pg_temp.at_now());
select is(pg_temp.alerted('pro_a'), '3,5', 'en cuanto el cliente registra algo');
delete from public.notifications;
update public.professional_profiles set inactivity_threshold_days = 4 where user_id = pg_temp.actor('pro_a');
select private.enqueue_inactivity_alerts(pg_temp.at_now());
select is(pg_temp.alerted('pro_a'), '', 'si el profesional sube su umbral');
delete from public.notifications;
update public.profiles set deleted_at = now() where id = pg_temp.actor('pro_b');
select private.enqueue_inactivity_alerts(pg_temp.at_now());
select is(pg_temp.alerted('pro_b'), '', 'si la cuenta del profesional está borrada');

update public.profiles set deleted_at = null where id = pg_temp.actor('pro_b');

-- El envío los recoge: un dispositivo del profesional basta.
delete from public.notifications;
insert into public.push_tokens (user_id, expo_token, platform) values (pg_temp.actor('pro_a'), 'ExponentPushToken[inactividad0001]', 'android');
update public.professional_profiles set inactivity_threshold_days = 3 where user_id = pg_temp.actor('pro_a');
select private.enqueue_inactivity_alerts(pg_temp.at_now());
select is(
  (select count(*) from private.claim_push_messages(100, pg_temp.at_now()) where kind = 'client_inactive'), 2::bigint,
  'send-push los reclama para el dispositivo del profesional'
);
select is((select count(*) from private.claim_push_messages(100, pg_temp.at_now())), 0::bigint, 'y solo una vez');

-- El job --------------------------------------------------------------------------------------------------------------------------------------------
-- Usa el reloj de verdad: un cliente inactivo respecto a `now()` y pro-b en una zona donde ahora es de día (siempre hay una de las cuatro).
delete from public.notifications;
delete from private.job_runs where job = 'inactivity_alerts';
update public.client_activity set last_activity_at = now() - interval '10 days' where client_id = pg_temp.cid(12);
update public.profiles set timezone = (
  select z from unnest(array['Europe/Madrid', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Auckland']) as z
  where extract(hour from now() at time zone z) between 10 and 22 limit 1
) where id = pg_temp.actor('pro_b');
select lives_ok($$ select private.run_inactivity_job() $$, 'una pasada del job');
select results_eq(
  $$ select last_run_at = now(), last_count, last_failed, runs from private.job_runs where job = 'inactivity_alerts' $$,
  $$ values (true, 1, 0, 1::bigint) $$, 'deja su latido con cuántos encoló'
);
select lives_ok($$ select private.run_inactivity_job() $$, 'otra pasada');
select results_eq(
  $$ select last_count, runs from private.job_runs where job = 'inactivity_alerts' $$, $$ values (0, 2::bigint) $$, 'cuenta pasadas y no repite avisos'
);

select * from finish();
rollback;

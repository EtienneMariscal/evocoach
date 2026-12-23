-- Migración 034 (T8.9, ADR 0078): el envío de avisos respeta el tipo desactivado y las horas silenciosas.
--
-- Actores y fixture común: support/harness.psql (T1.14). La hora se fija con `p_now`. En enero Madrid va una hora por delante de UTC
-- (21:00 UTC = 22:00). cli-a y pro-a tienen un dispositivo; cli-b también, en Nueva York.
begin;

\ir support/harness.psql

select plan(47);

select pg_temp.setup_actors();
delete from public.notifications;
delete from public.push_tokens;
delete from public.notification_preferences;

update public.profiles set timezone = 'Europe/Madrid' where id in (pg_temp.actor('cli_a'), pg_temp.actor('pro_a'));
update public.profiles set timezone = 'America/New_York' where id = pg_temp.actor('cli_b');
insert into public.push_tokens (user_id, expo_token, platform)
values
  (pg_temp.actor('cli_a'), 'ExponentPushToken[preferencias01]', 'android'),
  (pg_temp.actor('cli_b'), 'ExponentPushToken[preferencias02]', 'android'),
  (pg_temp.actor('pro_a'), 'ExponentPushToken[preferencias03]', 'android');

-- Un único aviso en la cola, como si fuera el primero.
create function pg_temp.only_notice(p_actor text, p_kind public.notification_kind, p_at timestamptz) returns void language plpgsql as $f$
begin
  delete from public.notifications;
  insert into public.notifications (user_id, kind, payload, scheduled_for) values (pg_temp.actor(p_actor), p_kind, '{}', p_at);
end $f$;
create function pg_temp.pref(p_actor text, p_kind public.notification_kind, p_enabled boolean, p_start time default null, p_end time default null)
returns void language sql as $f$
  insert into public.notification_preferences (user_id, kind, enabled, quiet_start, quiet_end)
  values (pg_temp.actor(p_actor), p_kind, p_enabled, p_start, p_end)
  on conflict (user_id, kind) do update
  set enabled = excluded.enabled, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end
$f$;
-- Cuántos avisos salen en ese instante, y en qué estado queda el único que hay.
create function pg_temp.claimed(p_now timestamptz) returns bigint language sql volatile as $f$
  select count(*) from private.claim_push_messages(50, p_now)
$f$;
create function pg_temp.state() returns text language sql stable as $f$
  select string_agg(status::text || ':' || attempts, ',' order by status::text) from public.notifications
$f$;

-- Estructura y permisos -------------------------------------------------------------------------------------------------------------
select has_function('private', 'in_quiet_hours', array['time without time zone', 'time without time zone', 'time without time zone'], 'existe private.in_quiet_hours');
select has_function('private', 'push_decision', array['uuid', 'notification_kind', 'timestamp with time zone'], 'existe private.push_decision');
select is(
  (select coalesce(string_agg(r.rolname || ':' || p.proname, ', '), '') from pg_proc p, pg_roles r
   where p.pronamespace = 'private'::regnamespace and p.proname in ('in_quiet_hours', 'push_decision')
     and r.rolname in ('anon', 'authenticated', 'service_role') and has_function_privilege(r.oid, p.oid, 'execute')),
  '', 'ningún rol de la API las ejecuta'
);
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'private'::regnamespace and not p.prosecdef
     and p.proname in ('in_quiet_hours', 'push_decision') and 'search_path=""' = any (p.proconfig)),
  2::bigint, 'son INVOKER, con search_path vacío: solo las llaman las funciones de la cola'
);
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.prosecdef
     and p.proname in ('claim_push_messages', 'invoke_send_push') and 'search_path=""' = any (p.proconfig)),
  2::bigint, 'las sustituidas siguen siendo SECURITY DEFINER'
);
select is(has_function_privilege('service_role', 'private.claim_push_messages(integer, timestamptz)', 'execute'), true, 'service_role sigue reclamando');
select is(has_function_privilege('authenticated', 'private.claim_push_messages(integer, timestamptz)', 'execute'), false, 'un usuario sigue sin poder');
select is(has_function_privilege('service_role', 'private.invoke_send_push(timestamptz)', 'execute'), false, 'el job sigue sin ser de nadie');

-- La franja -------------------------------------------------------------------------------------------------------------------------------
select is(private.in_quiet_hours(h, s, e), expected, format('%s en %s–%s: %s', h, s, e, expected))
from (values
  (time '13:59', time '14:00', time '16:00', false),
  (time '14:00', time '14:00', time '16:00', true),
  (time '15:59', time '14:00', time '16:00', true),
  (time '16:00', time '14:00', time '16:00', false),
  (time '21:59', time '22:00', time '08:00', false),
  (time '22:00', time '22:00', time '08:00', true),
  (time '00:00', time '22:00', time '08:00', true),
  (time '07:59', time '22:00', time '08:00', true),
  (time '08:00', time '22:00', time '08:00', false),
  (time '12:00', time '22:00', time '08:00', false),
  (time '23:59', time '14:00', time '00:00', true),
  (time '00:00', time '14:00', time '00:00', false)
) as c (h, s, e, expected);
select is(private.in_quiet_hours(time '03:00', null, null), false, 'sin horas no hay silencio');

-- Sin preferencias, como hasta ahora ----------------------------------------------------------------------------------------------------------
select pg_temp.only_notice('cli_a', 'checkin_due', '2027-01-14 02:00+00');
select is(pg_temp.claimed('2027-01-14 02:00+00'), 1::bigint, 'sin fila de preferencias se envía, también de madrugada');

-- Tipo desactivado -------------------------------------------------------------------------------------------------------------------------------
select pg_temp.pref('cli_a', 'checkin_due', false);
select pg_temp.only_notice('cli_a', 'checkin_due', '2027-01-14 11:00+00');
select is(pg_temp.claimed('2027-01-14 10:59+00'), 0::bigint, 'antes de su hora no se envía');
select is(pg_temp.state(), 'queued:0', 'ni se cancela: puede volver a activarlo');
select is(pg_temp.claimed('2027-01-14 11:00+00'), 0::bigint, 'un tipo desactivado no se envía');
select is(pg_temp.state(), 'cancelled:0', 'y queda cancelado, sin contar un intento');
select pg_temp.pref('cli_a', 'checkin_due', true);
select is(pg_temp.claimed('2027-01-14 11:01+00'), 0::bigint, 'volver a activarlo no resucita lo cancelado');

select pg_temp.pref('cli_a', 'checkin_due', false);
select pg_temp.only_notice('cli_a', 'plan_published', '2027-01-14 11:00+00');
select is(pg_temp.claimed('2027-01-14 11:00+00'), 1::bigint, 'los demás tipos del mismo usuario se envían');
select pg_temp.only_notice('cli_b', 'checkin_due', '2027-01-14 11:00+00');
select is(pg_temp.claimed('2027-01-14 11:00+00'), 1::bigint, 'y el mismo tipo de otro usuario también');

-- Reclamado por otra ejecución: no se le quita de las manos.
select pg_temp.only_notice('cli_a', 'checkin_due', '2027-01-14 11:00+00');
update public.notifications set claimed_at = '2027-01-14 11:00+00', attempts = 1;
select pg_temp.claimed('2027-01-14 11:02+00');
select is(pg_temp.state(), 'queued:1', 'uno que se está enviando no se cancela a la mitad');

-- Desactivado y en silencio a la vez: se cancela, no espera.
select pg_temp.pref('cli_a', 'checkin_due', false, '22:00', '08:00');
select pg_temp.only_notice('cli_a', 'checkin_due', '2027-01-14 23:00+00');
select pg_temp.claimed('2027-01-14 23:00+00');
select is(pg_temp.state(), 'cancelled:0', 'desactivado gana a las horas silenciosas');

-- Horas silenciosas ----------------------------------------------------------------------------------------------------------------------------------
-- cli-a, Madrid, 22:00–08:00. El aviso es de las 22:00 en punto.
select pg_temp.pref('cli_a', 'checkin_due', true, '22:00', '08:00');
select pg_temp.only_notice('cli_a', 'checkin_due', '2027-01-14 20:59+00');
select is(pg_temp.claimed('2027-01-14 20:59+00'), 1::bigint, 'a las 21:59 de Madrid se envía');
select pg_temp.only_notice('cli_a', 'checkin_due', '2027-01-14 21:00+00');
select is(pg_temp.claimed('2027-01-14 21:00+00'), 0::bigint, 'a las 22:00 espera');
select is(pg_temp.state(), 'queued:0', 'en la cola, sin contar un intento');
select is(pg_temp.claimed('2027-01-15 06:59+00'), 0::bigint, 'a las 07:59 sigue esperando');
select is(pg_temp.claimed('2027-01-15 07:00+00'), 1::bigint, 'a las 08:00 sale');

-- La hora es la del usuario: a las 21:00 UTC son las 16:00 en Nueva York; a las 03:00 UTC, las 22:00.
select pg_temp.pref('cli_b', 'checkin_due', true, '22:00', '08:00');
select pg_temp.only_notice('cli_b', 'checkin_due', '2027-01-14 21:00+00');
select is(pg_temp.claimed('2027-01-14 21:00+00'), 1::bigint, 'cuando en Madrid es de noche, en Nueva York no');
select pg_temp.only_notice('cli_b', 'checkin_due', '2027-01-15 03:00+00');
select is(pg_temp.claimed('2027-01-15 03:00+00'), 0::bigint, 'y al revés');

-- El silencio más largo posible (23 h 59 min) no hace caducar el aviso.
select pg_temp.pref('cli_a', 'checkin_due', true, '10:01', '10:00');
select pg_temp.only_notice('cli_a', 'checkin_due', '2027-01-14 09:01+00');
select is(pg_temp.claimed('2027-01-15 08:59+00'), 0::bigint, 'casi un día en silencio');
select is(pg_temp.claimed('2027-01-15 09:00+00'), 1::bigint, 'y sale en su único minuto');

-- Lo que espera no ocupa sitio en el lote.
select pg_temp.pref('cli_a', 'checkin_due', true, '22:00', '08:00');
select pg_temp.only_notice('cli_a', 'checkin_due', '2027-01-14 22:00+00');
insert into public.notifications (user_id, kind, payload, scheduled_for)
values (pg_temp.actor('pro_a'), 'client_inactive', '{}', '2027-01-14 22:30+00');
select results_eq(
  $$ select kind::text from private.claim_push_messages(1, '2027-01-14 23:00+00') $$, $$ values ('client_inactive') $$,
  'con sitio para uno, sale el que puede salir'
);

-- El job no despierta a la función por lo que espera ---------------------------------------------------------------------------------------------------------
delete from private.push_deliveries;
delete from net.http_request_queue;
select vault.create_secret('http://kong:8000', 'project_url');
select vault.create_secret('secreto-de-prueba', 'send_push_secret');
select pg_temp.only_notice('cli_a', 'checkin_due', '2027-01-14 21:00+00');
select is(private.invoke_send_push('2027-01-14 21:00+00'), false, 'en horas silenciosas no la llama');
select is((select count(*) from net.http_request_queue), 0::bigint, 'ni encola ninguna petición');
select is(private.invoke_send_push('2027-01-15 07:00+00'), true, 'al terminar, sí');
select pg_temp.pref('cli_a', 'checkin_due', false);
select is(private.invoke_send_push('2027-01-14 21:00+00'), true, 'también para cancelar un tipo desactivado');
select is(private.invoke_send_push('2027-01-14 20:59+00'), false, 'pero no antes de su hora');
delete from public.push_tokens where user_id = pg_temp.actor('cli_a');
select pg_temp.pref('cli_a', 'checkin_due', true);
select is(private.invoke_send_push('2027-01-15 07:00+00'), false, 'sin dispositivo sigue sin llamarla');

select * from finish();
rollback;

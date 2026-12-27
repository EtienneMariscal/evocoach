-- Migración 032 (T8.7, ADR 0076): la cola de avisos push, las entregas, los recibos y el job que llama a `send-push`.
--
-- Actores y fixture común: support/harness.psql (T1.14). Todo se monta como `postgres` y se deshace al final. Las funciones `private`
-- admiten `p_now`; aquí el «ahora» es el `now()` de la transacción y los instantes se dan como desplazamientos respecto a él (así la
-- comparación «el token se registró antes de reclamar el aviso» usa la misma referencia que el trigger de `push_tokens`).
begin;

\ir support/harness.psql

select plan(80);

select pg_temp.setup_actors();

delete from public.notifications;
delete from public.push_tokens;

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;

-- Un aviso en cola para un usuario, con su hora, reclamo e intentos.
create function pg_temp.notif(p_key text, p_user uuid, p_kind public.notification_kind, p_at interval, p_claimed interval default null, p_attempts integer default 0)
returns void language plpgsql as $f$
declare v_id uuid := gen_random_uuid();
begin
  insert into public.notifications (id, user_id, kind, payload, scheduled_for, claimed_at, attempts)
  values (v_id, p_user, p_kind, '{}', now() + p_at, case when p_claimed is null then null else now() + p_claimed end, p_attempts);
  insert into pg_temp.ids values (p_key, v_id);
end $f$;

-- Un dispositivo con su último registro (el trigger lo pisaría: se apaga solo para fijarlo).
create function pg_temp.device(p_key text, p_user uuid, p_body text, p_seen interval default '0', p_revoked boolean default false, p_invalid boolean default false)
returns void language plpgsql as $f$
declare v_id uuid := gen_random_uuid();
begin
  alter table public.push_tokens disable trigger push_tokens_protect;
  insert into public.push_tokens (id, user_id, expo_token, platform, last_seen_at, revoked_at, invalidated_at)
  values (v_id, p_user, 'ExponentPushToken[' || p_body || ']', 'android', now() + p_seen,
          case when p_revoked then now() end, case when p_invalid then now() end);
  alter table public.push_tokens enable trigger push_tokens_protect;
  insert into pg_temp.ids values (p_key, v_id);
end $f$;

-- Estructura y permisos -------------------------------------------------------------------------------------------------------------
select has_function('public', 'claim_push_messages', array['integer'], 'existe public.claim_push_messages');
select has_function('public', 'record_push_results', array['jsonb'], 'existe public.record_push_results');
select has_function('public', 'claim_push_receipts', array['integer'], 'existe public.claim_push_receipts');
select has_function('public', 'record_push_receipts', array['jsonb'], 'existe public.record_push_receipts');
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(claim|record)_push' and p.prosecdef),
  0::bigint, 'las envolturas públicas son SECURITY INVOKER'
);
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'private'::regnamespace
     and p.proname in ('claim_push_messages', 'record_push_results', 'claim_push_receipts', 'record_push_receipts', 'invoke_send_push', 'run_send_push_job')
     and p.prosecdef),
  6::bigint, 'las privadas son SECURITY DEFINER'
);
select is(
  (select coalesce(string_agg(r.rolname || ':' || p.proname, ', ' order by 1), '')
   from pg_proc p, pg_roles r
   where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname ~ '(^(claim|record)_push|send_push)'
     and r.rolname in ('anon', 'authenticated') and has_function_privilege(r.oid, p.oid, 'execute')),
  '', 'ni anon ni authenticated ejecutan ninguna'
);
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(claim|record)_push'
     and has_function_privilege('service_role', p.oid, 'execute')),
  4::bigint, 'service_role ejecuta las cuatro públicas'
);
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('invoke_send_push', 'run_send_push_job')
     and has_function_privilege('service_role', p.oid, 'execute')),
  0::bigint, 'el job no lo ejecuta service_role'
);
select table_privs_are('private', 'push_deliveries', 'service_role', array[]::text[], 'service_role no toca las entregas');
select table_privs_are('private', 'push_deliveries', 'authenticated', array[]::text[], 'ni authenticated');
select is((select schedule from cron.job where jobname = 'send-push'), '* * * * *', 'el job corre cada minuto');

set local role service_role;
select lives_ok($$ select * from public.claim_push_messages(10) $$, 'service_role puede reclamar por la envoltura pública');
reset role;
select pg_temp.act_as('cli_a');
select throws_ok($$ select * from public.claim_push_messages(10) $$, '42501', null, 'un usuario no puede reclamar la cola (vería tokens ajenos)');
select throws_ok($$ select public.record_push_results('[]') $$, '42501', null, 'ni anotar resultados');
select pg_temp.act_reset();

-- Con USAGE en `private` (para las envolturas), esto es TODO lo que service_role alcanza allí: las cuatro de la cola, las dos del borrado de cuentas (T9.4) y los
-- validadores puros que usan los CHECK. Ninguna tabla.
select is(
  (select string_agg(p.proname, ', ' order by p.proname) from pg_proc p
   where p.pronamespace = 'private'::regnamespace and has_function_privilege('service_role', p.oid, 'execute')),
  'account_storage_objects, advance_data_export, claim_due_deletions, claim_push_messages, claim_push_receipts, is_valid_notification_payload, is_valid_question_config, is_valid_weekdays, is_visible_text, orphan_storage_objects, record_push_receipts, record_push_results, search_key',
  'service_role solo ejecuta en private la cola de avisos, el borrado de cuentas (T9.4), la lista de archivos sin fila (T9.5), las copias de datos (T9.6) y los validadores'
);
select is(
  (select count(*) from pg_class c where c.relnamespace = 'private'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
     and (has_table_privilege('service_role', c.oid, 'select, insert, update, delete, truncate, references, trigger')
       or has_any_column_privilege('service_role', c.oid, 'select, insert, update, references'))),
  0::bigint,
  'y ninguna tabla'
);

-- Reclamar ----------------------------------------------------------------------------------------------------------------------------
-- cli-a: dos dispositivos activos, uno revocado y uno muerto; idioma ca-ES. cli-b: ninguno. pro-a: uno. La cuenta borrada: uno.
update public.profiles set locale = 'ca-ES' where id = '44444444-4444-4444-8444-444444444444';
select pg_temp.device('a_old', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa01', '-1 hour');
select pg_temp.device('a_new', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa02', '-1 minute');
select pg_temp.device('a_revoked', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa03', '0', true, false);
select pg_temp.device('a_dead', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa04', '0', false, true);
select pg_temp.device('pro', '11111111-1111-4111-8111-111111111111', 'pppppppppp01');
update public.profiles set deleted_at = now() where id = '66666666-6666-4666-8666-666666666666';
select pg_temp.device('gone', '66666666-6666-4666-8666-666666666666', 'gggggggggg01');

select pg_temp.notif('n_due', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute');
select pg_temp.notif('n_future', '44444444-4444-4444-8444-444444444444', 'plan_published', '1 hour');
select pg_temp.notif('n_nodevice', '55555555-5555-4555-8555-555555555555', 'checkin_due', '-2 minutes');
select pg_temp.notif('n_pro', '11111111-1111-4111-8111-111111111111', 'client_inactive', '-3 minutes');
select pg_temp.notif('n_stale', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-24 hours -1 second');
select pg_temp.notif('n_day', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-24 hours');
select pg_temp.notif('n_tired', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-5 minutes', '-6 minutes', 5);
select pg_temp.notif('n_leased', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-6 minutes', '-4 minutes -59 seconds', 1);
select pg_temp.notif('n_lapsed', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-7 minutes', '-5 minutes', 1);
select pg_temp.notif('n_deleted', '66666666-6666-4666-8666-666666666666', 'checkin_due', '-1 minute');
select pg_temp.notif('n_busy', '55555555-5555-4555-8555-555555555555', 'checkin_due', '-25 hours', '-1 minute', 1);

create temp table claimed as select * from private.claim_push_messages(100);
select results_eq(
  $$ select n.k, c.expo_token from claimed c join pg_temp.ids n on n.id = c.notification_id order by n.k, c.expo_token $$,
  $$ values
     ('n_day', 'ExponentPushToken[aaaaaaaaaa01]'), ('n_day', 'ExponentPushToken[aaaaaaaaaa02]'),
     ('n_due', 'ExponentPushToken[aaaaaaaaaa01]'), ('n_due', 'ExponentPushToken[aaaaaaaaaa02]'),
     ('n_lapsed', 'ExponentPushToken[aaaaaaaaaa01]'), ('n_lapsed', 'ExponentPushToken[aaaaaaaaaa02]'),
     ('n_pro', 'ExponentPushToken[pppppppppp01]') $$,
  'reclama lo que toca, con los dispositivos activos de cada usuario (ni revocados ni muertos)'
);
select is(
  (select distinct c.locale from claimed c where c.notification_id = pg_temp.id_of('n_due')), 'ca-ES',
  'y el idioma del usuario'
);
select is((select distinct c.kind::text from claimed c where c.notification_id = pg_temp.id_of('n_pro')), 'client_inactive', 'con su tipo');
select results_eq(
  $$ select attempts::int, claimed_at = now() from public.notifications where id = pg_temp.id_of('n_due') $$,
  $$ values (1, true) $$, 'queda reclamado y cuenta un intento'
);
select results_eq(
  $$ select attempts::int from public.notifications where id = pg_temp.id_of('n_lapsed') $$,
  $$ values (2) $$, 'el plazo de reclamo vence a los 5 minutos justos'
);
select is((select status::text from public.notifications where id = pg_temp.id_of('n_stale')), 'cancelled', 'lo de hace más de 24 h se cancela');
select is((select status::text from public.notifications where id = pg_temp.id_of('n_deleted')), 'cancelled', 'y lo de una cuenta borrada');
select is((select status::text from public.notifications where id = pg_temp.id_of('n_busy')), 'queued', 'pero no lo que otra ejecución tiene reclamado');
select results_eq(
  $$ select status::text, error from public.notifications where id = pg_temp.id_of('n_tired') $$,
  $$ values ('failed', 'TooManyAttempts') $$, 'tras cinco intentos sin resultado se da por fallido'
);
select results_eq(
  $$ select status::text, attempts::int, claimed_at is null from public.notifications where id = pg_temp.id_of('n_nodevice') $$,
  $$ values ('queued', 0, true) $$, 'sin ningún dispositivo se queda en la cola, sin gastar intentos'
);
select is((select status::text from public.notifications where id = pg_temp.id_of('n_future')), 'queued', 'lo programado para luego espera');
select is((select count(*) from private.claim_push_messages(100)), 0::bigint, 'reclamar otra vez al instante no devuelve nada');
select throws_ok($$ select * from private.claim_push_messages(0) $$, '22023', 'validation', 'el límite es de 1…');
select throws_ok($$ select * from private.claim_push_messages(101) $$, '22023', 'validation', '…a 100');
select throws_ok($$ select * from private.claim_push_messages(null) $$, '22023', 'validation', 'y no puede faltar');

-- El orden con un límite: el más antiguo primero.
delete from public.notifications;
delete from pg_temp.ids where k like 'n\_%';
select pg_temp.notif('n_second', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute');
select pg_temp.notif('n_first', '11111111-1111-4111-8111-111111111111', 'client_inactive', '-2 minutes');
select is(
  (select distinct notification_id from private.claim_push_messages(1)), pg_temp.id_of('n_first'),
  'con límite 1 sale primero lo que lleva más tiempo'
);

-- Como mucho 10 dispositivos, los vistos más recientemente.
delete from public.notifications;
delete from public.push_tokens;
delete from pg_temp.ids;
select pg_temp.device('many' || i, '44444444-4444-4444-8444-444444444444', 'mmmmmmmmmm' || lpad(i::text, 2, '0'), make_interval(mins => -i))
from generate_series(1, 12) as i;
select pg_temp.notif('n_many', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute');
select results_eq(
  $$ select right(expo_token, 3) from private.claim_push_messages(10) order by expo_token $$,
  $$ values ('01]'), ('02]'), ('03]'), ('04]'), ('05]'), ('06]'), ('07]'), ('08]'), ('09]'), ('10]') $$,
  'diez dispositivos como mucho, los más recientes'
);

-- Anotar el resultado ------------------------------------------------------------------------------------------------------------------
delete from public.notifications;
delete from public.push_tokens;
delete from pg_temp.ids;
select pg_temp.device('t1', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa01', '-2 hours');
select pg_temp.device('t2', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa02', '-1 hour');
select pg_temp.device('t_b', '55555555-5555-4555-8555-555555555555', 'bbbbbbbbbb01', '-1 hour');
select pg_temp.device('t_again', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa03', '0');
select pg_temp.notif('n_sent', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute', '-10 seconds', 1);
select pg_temp.notif('n_gone', '44444444-4444-4444-8444-444444444444', 'plan_published', '-1 minute', '-10 seconds', 1);
select pg_temp.notif('n_rate', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute', '-10 seconds', 1);
select pg_temp.notif('n_weird', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute', '-10 seconds', 1);
select pg_temp.notif('n_again', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute', '-10 minutes', 1);
select pg_temp.notif('n_other', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute', '-10 seconds', 1);

select lives_ok(
  format(
    $$ select private.record_push_results(%L) $$,
    jsonb_build_array(
      jsonb_build_object('notification_id', pg_temp.id_of('n_sent'), 'token_id', pg_temp.id_of('t1'), 'ok', false, 'error', 'DeviceNotRegistered'),
      jsonb_build_object('notification_id', pg_temp.id_of('n_sent'), 'token_id', pg_temp.id_of('t2'), 'ok', true, 'ticket_id', 'dddddddd-0000-4000-8000-000000000002'),
      jsonb_build_object('notification_id', pg_temp.id_of('n_gone'), 'token_id', pg_temp.id_of('t2'), 'ok', false, 'error', 'MessageTooBig'),
      jsonb_build_object('notification_id', pg_temp.id_of('n_rate'), 'token_id', pg_temp.id_of('t2'), 'ok', false, 'error', 'MessageRateExceeded'),
      jsonb_build_object('notification_id', pg_temp.id_of('n_rate'), 'token_id', pg_temp.id_of('t1'), 'ok', false, 'error', 'DeviceNotRegistered'),
      jsonb_build_object('notification_id', pg_temp.id_of('n_weird'), 'token_id', pg_temp.id_of('t2'), 'ok', false, 'error', 'peso 80 kg'),
      jsonb_build_object('notification_id', pg_temp.id_of('n_again'), 'token_id', pg_temp.id_of('t_again'), 'ok', false, 'error', 'DeviceNotRegistered'),
      jsonb_build_object('notification_id', pg_temp.id_of('n_other'), 'token_id', pg_temp.id_of('t_b'), 'ok', true, 'ticket_id', 'dddddddd-0000-4000-8000-000000000009')
    )
  ),
  'se anotan los resultados de un lote'
);
select results_eq(
  $$ select status::text, sent_at = now(), expo_ticket_id, error is null from public.notifications where id = pg_temp.id_of('n_sent') $$,
  $$ values ('sent', true, 'dddddddd-0000-4000-8000-000000000002', true) $$,
  'con un dispositivo que lo aceptó queda enviado, con su ticket'
);
select results_eq(
  $$ select ticket_id::text, token_id, checked_at is null, created_at = now() from private.push_deliveries where notification_id = pg_temp.id_of('n_sent') $$,
  $$ values ('dddddddd-0000-4000-8000-000000000002', pg_temp.id_of('t2'), true, true) $$,
  'y una entrega pendiente de recibo del que sí'
);
select results_eq(
  $$ select invalidated_at = now(), last_seen_at = now() - interval '2 hours' from public.push_tokens where id = pg_temp.id_of('t1') $$,
  $$ values (true, true) $$, 'el token que Expo no conoce se invalida, sin «verlo»'
);
select results_eq(
  $$ select status::text, error from public.notifications where id = pg_temp.id_of('n_gone') $$,
  $$ values ('failed', 'MessageTooBig') $$, 'si ninguno lo acepta, fallido con su código'
);
select results_eq(
  $$ select status::text, attempts::int, claimed_at is null from public.notifications where id = pg_temp.id_of('n_rate') $$,
  $$ values ('queued', 1, true) $$, 'por el ritmo del proveedor vuelve a la cola (los intentos se conservan)'
);
select is((select error from public.notifications where id = pg_temp.id_of('n_weird')), 'Unknown', 'un código con forma rara no se guarda (podría llevar datos)');
select is(
  (select invalidated_at is null from public.push_tokens where id = pg_temp.id_of('t_again')), true,
  'un token registrado DESPUÉS de reclamar el aviso no se invalida'
);
select is((select status::text from public.notifications where id = pg_temp.id_of('n_again')), 'failed', 'aunque el aviso falle');
select is(
  (select count(*) from private.push_deliveries where notification_id = pg_temp.id_of('n_other')), 0::bigint,
  'un resultado con el token de OTRO usuario no crea entregas'
);
select results_eq(
  $$ select invalidated_at is null from public.push_tokens where id = pg_temp.id_of('t_b') $$, $$ values (true) $$, 'ni le toca el token'
);
select lives_ok(
  format(
    $$ select private.record_push_results(%L) $$,
    jsonb_build_array(
      jsonb_build_object('notification_id', pg_temp.id_of('n_weird'), 'token_id', pg_temp.id_of('t_b'), 'ok', false, 'error', 'DeviceNotRegistered'),
      jsonb_build_object('notification_id', pg_temp.id_of('n_gone'), 'token_id', pg_temp.id_of('t2'), 'ok', true, 'ticket_id', 'dddddddd-0000-4000-8000-000000000003')
    )
  ),
  'un resultado tardío de un aviso ya fallido no falla'
);
select is((select invalidated_at is null from public.push_tokens where id = pg_temp.id_of('t_b')), true, 'ni un «muerto» con el token de otro usuario lo toca');
select is((select status::text from public.notifications where id = pg_temp.id_of('n_gone')), 'failed', 'y el aviso sigue fallido (su estado es final)');
select lives_ok(
  format(
    $$ select private.record_push_results(%L) $$,
    jsonb_build_array(jsonb_build_object('notification_id', pg_temp.id_of('n_sent'), 'token_id', pg_temp.id_of('t2'), 'ok', true, 'ticket_id', 'dddddddd-0000-4000-8000-000000000002'))
  ),
  'anotar lo mismo otra vez no falla'
);
select is((select count(*) from private.push_deliveries where notification_id = pg_temp.id_of('n_sent')), 1::bigint, 'ni duplica la entrega');
select throws_ok($$ select private.record_push_results('{}') $$, '22023', 'validation', 'tiene que ser una lista');
select throws_ok($$ select private.record_push_results(null) $$, '22023', 'validation', 'y no puede faltar');
select throws_ok(
  $$ select private.record_push_results((select jsonb_agg(jsonb_build_object()) from generate_series(1, 1001))) $$,
  '22023', 'validation', 'ni pasar de mil'
);

-- El registro siguiente (register_push_token) sí refresca «visto» al reactivar.
update public.push_tokens set invalidated_at = null where id = pg_temp.id_of('t1');
select is((select last_seen_at = now() from public.push_tokens where id = pg_temp.id_of('t1')), true, 'reactivar un token sí cuenta como visto');

-- Recibos -----------------------------------------------------------------------------------------------------------------------------
delete from private.push_deliveries;
delete from public.notifications;
delete from public.push_tokens;
delete from pg_temp.ids;
select pg_temp.device('t1', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa01', '-2 days');
select pg_temp.device('t2', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa02', '-1 minute');
select pg_temp.notif('n', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 hour');
insert into private.push_deliveries (ticket_id, notification_id, token_id, created_at)
values
  ('eeeeeeee-0000-4000-8000-000000000001', pg_temp.id_of('n'), pg_temp.id_of('t1'), now() - interval '16 minutes'),
  ('eeeeeeee-0000-4000-8000-000000000002', pg_temp.id_of('n'), pg_temp.id_of('t2'), now() - interval '15 minutes'),
  ('eeeeeeee-0000-4000-8000-000000000003', pg_temp.id_of('n'), pg_temp.id_of('t1'), now() - interval '14 minutes 59 seconds'),
  ('eeeeeeee-0000-4000-8000-000000000004', pg_temp.id_of('n'), pg_temp.id_of('t1'), now() - interval '24 hours 1 second'),
  ('eeeeeeee-0000-4000-8000-000000000005', pg_temp.id_of('n'), pg_temp.id_of('t1'), now() - interval '8 days'),
  ('eeeeeeee-0000-4000-8000-000000000006', pg_temp.id_of('n'), pg_temp.id_of('t2'), now() - interval '20 minutes'),
  ('eeeeeeee-0000-4000-8000-000000000007', pg_temp.id_of('n'), pg_temp.id_of('t2'), now() - interval '23 hours 30 minutes');
select results_eq(
  $$ select right(ticket_id::text, 1) from private.claim_push_receipts(10) order by 1 $$,
  $$ values ('1'), ('2'), ('6'), ('7') $$,
  'pide recibos de lo de hace 15 minutos o más (ni lo reciente, ni lo caducado)'
);
select results_eq(
  $$ select right(ticket_id::text, 1), error from private.push_deliveries where checked_at is not null $$,
  $$ values ('4', 'ReceiptExpired') $$, 'pasadas 24 h el recibo se da por caducado'
);
select is((select count(*) from private.push_deliveries where ticket_id = 'eeeeeeee-0000-4000-8000-000000000005'), 0::bigint, 'y a los 7 días se borra');
select is((select count(*) from private.claim_push_receipts(1)), 1::bigint, 'respeta el límite');
select throws_ok($$ select * from private.claim_push_receipts(1001) $$, '22023', 'validation', 'de 1 a 1000');

select lives_ok(
  $$ select private.record_push_receipts('[
    {"ticket_id":"eeeeeeee-0000-4000-8000-000000000001","error":"DeviceNotRegistered"},
    {"ticket_id":"eeeeeeee-0000-4000-8000-000000000006","error":"DeviceNotRegistered"},
    {"ticket_id":"eeeeeeee-0000-4000-8000-000000000002","error":null}
  ]') $$,
  'se anotan los recibos'
);
select is((select invalidated_at = now() from public.push_tokens where id = pg_temp.id_of('t1')), true, 'el token muerto se invalida');
select is(
  (select invalidated_at is null from public.push_tokens where id = pg_temp.id_of('t2')), true,
  'pero no el que se registró después de enviarle'
);
select results_eq(
  $$ select right(ticket_id::text, 1), checked_at = now(), error from private.push_deliveries
     where ticket_id in ('eeeeeeee-0000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000002') order by 1 $$,
  $$ values ('1', true, 'DeviceNotRegistered'), ('2', true, null) $$,
  'y las entregas quedan comprobadas con su código (nulo = entregado)'
);
select lives_ok(
  $$ select private.record_push_receipts('[{"ticket_id":"eeeeeeee-0000-4000-8000-000000000001","error":"MessageTooBig"}]') $$,
  'un recibo repetido no falla'
);
select is(
  (select error from private.push_deliveries where ticket_id = 'eeeeeeee-0000-4000-8000-000000000001'), 'DeviceNotRegistered',
  'ni sobrescribe lo ya anotado'
);
select lives_ok(
  $$ select private.record_push_receipts('[{"ticket_id":"eeeeeeee-0000-4000-8000-000000000003","error":"con espacios"}]') $$,
  'un código raro'
);
select is((select error from private.push_deliveries where ticket_id = 'eeeeeeee-0000-4000-8000-000000000003'), 'Unknown', 'se guarda como Unknown');
select throws_ok($$ select private.record_push_receipts('"x"') $$, '22023', 'validation', 'tiene que ser una lista');

-- El job ------------------------------------------------------------------------------------------------------------------------------
delete from private.push_deliveries;
delete from public.notifications;
delete from public.push_tokens;
delete from pg_temp.ids;
delete from net.http_request_queue;

select pg_temp.device('t1', '44444444-4444-4444-8444-444444444444', 'aaaaaaaaaa01');
select pg_temp.notif('n', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute');
select is(private.invoke_send_push(), false, 'sin los secretos de Vault no llama a nada');
select vault.create_secret('http://kong:8000', 'project_url');
select is(private.invoke_send_push(), false, 'con solo uno tampoco');
select vault.create_secret('secreto-de-prueba', 'send_push_secret');
delete from public.notifications;
delete from pg_temp.ids where k = 'n';
select is(private.invoke_send_push(), false, 'sin nada que hacer no llama');
select pg_temp.notif('n_nodevice', '55555555-5555-4555-8555-555555555555', 'checkin_due', '-1 minute');
select is(private.invoke_send_push(), false, 'un aviso de alguien sin dispositivo no la despierta');
select pg_temp.notif('n_later', '44444444-4444-4444-8444-444444444444', 'checkin_due', '1 hour');
select is(private.invoke_send_push(), false, 'ni uno programado para luego');
select is((select count(*) from net.http_request_queue), 0::bigint, 'y no se ha encolado ninguna petición');

select pg_temp.notif('n_due', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 minute');
select is(private.invoke_send_push(), true, 'con un aviso que enviar llama');
select results_eq(
  $$ select url, headers ->> 'x-send-push-secret', headers ->> 'Content-Type', method::text from net.http_request_queue $$,
  $$ values ('http://kong:8000/functions/v1/send-push', 'secreto-de-prueba', 'application/json', 'POST') $$,
  'a la función, con el secreto en su cabecera'
);
delete from net.http_request_queue;
delete from public.notifications;
delete from pg_temp.ids where k like 'n%';
select pg_temp.notif('n_stale', '55555555-5555-4555-8555-555555555555', 'checkin_due', '-25 hours');
select is(private.invoke_send_push(), true, 'también para cancelar lo caducado');
delete from public.notifications;
delete from pg_temp.ids where k like 'n%';
select pg_temp.notif('n_r', '44444444-4444-4444-8444-444444444444', 'checkin_due', '-1 hour', '-1 hour', 1);
update public.notifications set status = 'sent', sent_at = now() - interval '1 hour' where id = pg_temp.id_of('n_r');
insert into private.push_deliveries (ticket_id, notification_id, token_id, created_at)
values ('ffffffff-0000-4000-8000-000000000001', pg_temp.id_of('n_r'), pg_temp.id_of('t1'), now() - interval '20 minutes');
select is(private.invoke_send_push(), true, 'y para pedir recibos pendientes');

select lives_ok($$ select private.run_send_push_job() $$, 'una pasada del job');
select results_eq(
  $$ select last_run_at = now(), runs >= 1, last_failed from private.job_runs where job = 'send_push' $$,
  $$ values (true, true, 0) $$, 'deja su latido'
);

select * from finish();
rollback;

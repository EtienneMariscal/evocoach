-- Migración 049 (T10.6, ADR 0101): el job que le dice a Sentry, cada hora, si los demás van bien.
--
-- Ninguna petición sale de aquí: `pg_net` las encola y solo las manda al confirmar la transacción, y esta se deshace.
begin;

\ir support/harness.psql

select plan(24);

delete from vault.secrets where name in ('sentry_dsn', 'sentry_environment');
delete from net.http_request_queue;
create function pg_temp.sent() returns bigint language sql as $f$ select count(*) from net.http_request_queue $f$;

-- 1. Permisos y programación ----------------------------------------------------------------------------------------------------------------------
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('send_heartbeat', 'run_heartbeat_job')
     and p.prosecdef and p.proconfig = array['search_path=""']), 2::bigint, 'las dos son SECURITY DEFINER con search_path vacío'
);
select is(
  (select count(*) from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) as r
   where p.proname in ('send_heartbeat', 'run_heartbeat_job', 'job_health') and has_function_privilege(r, p.oid, 'execute')), 0::bigint,
  'ningún rol de la API las ejecuta'
);
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'heartbeat' $$, $$ values ('33 * * * *', 'select private.run_heartbeat_job()') $$, 'corre cada hora'
);

-- 2. Sin configurar, no llama a nadie ---------------------------------------------------------------------------------------------------------
select is(private.send_heartbeat(true), false, 'sin nada en Vault no manda la señal');
select vault.create_secret('staging', 'sentry_environment');
select is(private.send_heartbeat(true), false, 'ni sin el DSN');
create function pg_temp.with_dsn(p_dsn text) returns boolean language plpgsql as $f$
begin
  delete from vault.secrets where name = 'sentry_dsn';
  perform vault.create_secret(p_dsn, 'sentry_dsn');
  return private.send_heartbeat(true);
end
$f$;
select is(pg_temp.with_dsn('https://0123abcd@o4500.ingest.us.sentry.io/4501'), false, 'ni con uno de la región de EE. UU.');
select is(pg_temp.with_dsn('https://0123abcd@o4500.ingest.sentry.io/4501'), false, 'ni sin región');
select is(pg_temp.with_dsn('http://0123abcd@o4500.ingest.de.sentry.io/4501'), false, 'ni sin cifrar');
select is(pg_temp.with_dsn('https://0123abcd@o4500.ingest.de.sentry.io.example.com/4501'), false, 'ni con un servidor que solo lo parece');
select is(pg_temp.with_dsn('https://0123abcd@o4500.ingestXdeXsentryXio/4501'), false, 'ni con uno que cambia los puntos');
select is(pg_temp.with_dsn('https://0123abcd@o4500.ingest.de.sentry.io/4501/otra'), false, 'ni con algo detrás');
delete from vault.secrets where name = 'sentry_environment';
select is(pg_temp.with_dsn('https://0123abcd@o4500.ingest.de.sentry.io/4501'), false, 'ni sin saber qué entorno es');
select is(pg_temp.sent(), 0::bigint, 'y no se ha encolado ninguna petición');

-- 3. La señal ----------------------------------------------------------------------------------------------------------------------------------------
select vault.create_secret('staging', 'sentry_environment');
select is(private.send_heartbeat(true), true, 'configurada, la manda');
select results_eq(
  $$ select method::text, url, headers ->> 'Content-Type', convert_from(body, 'utf8')::jsonb from net.http_request_queue $$,
  $$ values ('POST', 'https://o4500.ingest.de.sentry.io/api/4501/cron/evocoach-jobs/0123abcd/', 'application/json',
    jsonb_build_object('status', 'ok', 'environment', 'staging', 'monitor_config', jsonb_build_object(
      'schedule', jsonb_build_object('type', 'crontab', 'value', (select schedule from cron.job where jobname = 'heartbeat')),
      'timezone', 'UTC', 'checkin_margin', 15, 'failure_issue_threshold', 2, 'recovery_threshold', 1))) $$,
  'al vigilante del proyecto, con el mismo horario que el job y nada más que el estado y el entorno'
);

-- 4. Cuándo es buena y cuándo mala --------------------------------------------------------------------------------------------------------------
create function pg_temp.beat() returns text language plpgsql as $f$
declare
  v_result text;
begin
  delete from net.http_request_queue;
  perform private.run_heartbeat_job();
  select format('%s %s', convert_from(q.body, 'utf8')::jsonb ->> 'status', r.last_count) into v_result
  from net.http_request_queue q cross join private.job_runs r where r.job = 'heartbeat';
  return v_result;
end
$f$;
delete from cron.job_run_details;
delete from private.job_runs;
select is(pg_temp.beat(), 'ok 0', 'jobs que aún no han corrido nunca no son un fallo');
insert into private.job_runs (job, last_run_at, last_count, last_failed, runs)
select replace(jobname, '-', '_'), now(), 0, 0, 1 from cron.job where jobname <> 'heartbeat';
select is(pg_temp.beat(), 'ok 0', 'todos bien');
update private.job_runs set last_run_at = now() - interval '3 days', last_failed = 1 where job = 'heartbeat';
select is(pg_temp.beat(), 'ok 0', 'no se mira a sí mismo: tras una parada su latido siempre es viejo');
update private.job_runs set last_run_at = now() - interval '3 hours' where job = 'send_push';
select is(pg_temp.beat(), 'error 1', 'uno que se ha parado');
update private.job_runs set last_failed = 2 where job = 'retention';
select is(pg_temp.beat(), 'error 2', 'otro que falla');
select cron.alter_job((select jobid from cron.job where jobname = 'purge-orphans'), active := false);
select is(pg_temp.beat(), 'error 3', 'y otro desactivado');

-- Uno que falla desde el primer día no tiene latido, pero `pg_cron` sabe que lo ha intentado.
delete from private.job_runs where job in ('delete_account', 'inactivity_alerts');
insert into cron.job_run_details (jobid, runid, username, command, status, start_time)
select j.jobid, 900000 + j.jobid, current_user, 'x', case j.jobname when 'delete-account' then 'failed' else 'running' end, now()
from cron.job j where j.jobname in ('delete-account', 'inactivity-alerts');
select results_eq(
  $$ select job, status from private.job_health() where job in ('delete-account', 'inactivity-alerts') $$,
  $$ values ('delete-account', 'late'), ('inactivity-alerts', 'never') $$, 'fallar desde el primer día no es lo mismo que estar por estrenar'
);

-- 5. Su propio latido -------------------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select last_run_at, last_failed from private.job_runs where job = 'heartbeat' $$, $$ values (now(), 0) $$, 'deja constancia de que la ha mandado'
);
delete from vault.secrets where name = 'sentry_dsn';
select private.run_heartbeat_job();
select results_eq(
  $$ select last_failed, runs, (select h.status from private.job_health() h where h.job = 'heartbeat') from private.job_runs where job = 'heartbeat' $$,
  $$ values (1, 7::bigint, 'failing') $$, 'y, sin configurar, de que no'
);

select * from finish();
rollback;

-- T10.6 · Migración 049: que un job parado avise solo (plan §12, ADR 0101).
--
-- Cada hora, un job más, `heartbeat`, mira si los demás van bien y se lo dice a un vigilante de Sentry («Cron Monitor»). Sentry escribe un correo si la señal dice
-- que algo va mal o si DEJA DE LLEGAR, que es lo que pasa cuando se paran `pg_cron` o la base entera: por eso no basta con que avise la base.
--
-- Solo sale «bien» o «mal» y el nombre del entorno: ni qué job es, ni ningún dato de nadie. Para saber cuál, `private.job_health()` (048).
--
-- Hasta que Vault tenga `sentry_dsn` y `sentry_environment` no llama a nadie: es el caso en local y en el CI. Cómo se activa: docs/runbooks/metricas.md.

-- 1. Un job que falla desde el primer día ------------------------------------------------------------------------------------------------------
-- Su latido no llega a escribirse nunca, así que salía «never», como uno recién creado que aún espera su hora. Si `pg_cron` ya lo ha intentado y ha fallado, es
-- «late». Lo demás es igual que en la 048.
create or replace function private.job_health(p_now timestamptz default now())
returns table (job text, schedule text, last_run_at timestamptz, status text)
language sql
stable
set search_path = ''
as $$
  select
    j.jobname,
    j.schedule,
    r.last_run_at,
    case
      when not j.active then 'off'
      when r.last_run_at is null then
        case when exists (select 1 from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed') then 'late' else 'never' end
      -- Con hora fija corre una vez al día; si no, al menos una vez por hora.
      when r.last_run_at < p_now - case split_part(j.schedule, ' ', 2) when '*' then interval '2 hours' else interval '26 hours' end then 'late'
      when r.last_failed > 0 then 'failing'
      else 'ok'
    end
  from cron.job j
  left join private.job_runs r on r.job = replace(j.jobname, '-', '_')
  order by j.jobname
$$;

-- 2. La señal ---------------------------------------------------------------------------------------------------------------------------------------
-- Devuelve si la ha mandado. La primera crea el vigilante en Sentry, y cada una lleva su configuración: avisa a la segunda señal mala o perdida seguida, para no
-- escribir por un tropiezo de la red, y lo da por resuelto con la primera buena.
--
-- El DSN es el del proyecto de la app, y solo vale uno de la región UE, como en la app (`isEuSentryDsn`): con otro no se manda nada.
create function private.send_heartbeat(p_healthy boolean) returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_dsn text[];
  v_environment text;
begin
  select regexp_match(s.decrypted_secret, '^https://([0-9a-f]+)@(o[0-9]+\.ingest\.de\.sentry\.io)/([0-9]+)$') into v_dsn
  from vault.decrypted_secrets s where s.name = 'sentry_dsn';
  select s.decrypted_secret into v_environment from vault.decrypted_secrets s where s.name = 'sentry_environment';
  if v_dsn is null or v_environment is null then
    return false;
  end if;
  perform net.http_post(
    url := 'https://' || v_dsn[2] || '/api/' || v_dsn[3] || '/cron/evocoach-jobs/' || v_dsn[1] || '/',
    body := jsonb_build_object(
      'status', case when p_healthy then 'ok' else 'error' end,
      'environment', v_environment,
      'monitor_config', jsonb_build_object(
        'schedule', jsonb_build_object('type', 'crontab', 'value', '33 * * * *'),
        'timezone', 'UTC',
        'checkin_margin', 15,
        'failure_issue_threshold', 2,
        'recovery_threshold', 1
      )
    ),
    timeout_milliseconds := 10000
  );
  return true;
end;
$$;
revoke all on function private.send_heartbeat(boolean) from public, anon, authenticated, service_role;
comment on function private.send_heartbeat(boolean) is
  'Dice al vigilante de Sentry si los jobs van bien, si Vault tiene sentry_dsn y sentry_environment. Solo la ejecuta el job, o postgres a mano para probarlo.';

-- 3. El job -------------------------------------------------------------------------------------------------------------------------------------------
-- `last_count` son los jobs que van mal; `last_failed`, 1 si no ha podido mandar la señal porque falta configurarla. No se mira a sí mismo: tras una parada, su
-- propio latido siempre es viejo. Un «never» no es un fallo: es un job que aún espera su primera hora.
create function private.run_heartbeat_job() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unhealthy integer;
  v_sent boolean;
begin
  select count(*) into v_unhealthy
  from private.job_health() h
  where h.job <> 'heartbeat' and h.status in ('late', 'failing', 'off');
  v_sent := private.send_heartbeat(v_unhealthy = 0);
  insert into private.job_runs as j (job, last_run_at, last_count, last_failed, runs)
  values ('heartbeat', now(), v_unhealthy, case when v_sent then 0 else 1 end, 1)
  on conflict (job) do update
  set last_run_at = excluded.last_run_at,
      last_count = excluded.last_count,
      last_failed = excluded.last_failed,
      runs = j.runs + 1;
end;
$$;
revoke all on function private.run_heartbeat_job() from public, anon, authenticated, service_role;
comment on function private.run_heartbeat_job() is
  'Una pasada del vigilante: cuenta los jobs que van mal, manda la señal a Sentry y pone al día su fila de private.job_runs. La programa pg_cron.';

-- Cada hora, en el minuto 33. Si cambia, cambia también en `monitor_config` (lo comprueba la prueba 059).
select cron.schedule('heartbeat', '33 * * * *', $job$select private.run_heartbeat_job()$job$);

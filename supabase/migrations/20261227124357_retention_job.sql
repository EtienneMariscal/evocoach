-- T9.9 · Migración 042: el job diario que borra lo que ya no hace falta guardar (plan §7.4, ADR 0093).
--
--   Accesos a los datos de un cliente      12 meses
--   Avisos                                 90 días, enviados o no; y los que hablan de un cliente que ya no tiene cuenta, en la siguiente pasada
--   Copias de los datos                    7 días desde que se pidieron. Solo la fila: el archivo lo borra `purge-orphans` (038 y 040), también sin ella
--   Check-ins sin contestar                28 días desde el día en que tocaban. Uno contestado no se borra nunca
--   Historial de `pg_cron`                 7 días: no se limpia solo y crece unas 1700 filas al día
--
-- Los datos de salud no caducan: se borran con la cuenta (037). Los registros sin enviar que quedan en el móvil los borra la app a los 30 días (T6.2).
--
-- Sin índices nuevos: una pasada al día puede recorrer estas tablas enteras.

-- `p_now` es el instante que se evalúa: las pruebas lo fijan. Devuelve las filas borradas, sin contar el historial de `pg_cron`.
create function private.purge_expired_data(p_now timestamptz default now()) returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with logs as (
    delete from public.access_logs l where l.at < p_now - interval '12 months' returning 1
  ), notices as (
    delete from public.notifications n
    where n.created_at < p_now - interval '90 days'
      or (n.payload ? 'client_id' and not exists (select 1 from public.profiles p where p.id = (n.payload ->> 'client_id')::uuid))
    returning 1
  ), exports as (
    delete from public.data_exports e where e.requested_at < p_now - interval '7 days' returning 1
  ), unanswered as (
    delete from public.checkins c where c.status = 'pending' and c.due_on < p_now::date - 28 returning 1
  ), cron_history as (
    -- Por el número de pasada: una que no llegó a empezar no tiene hora.
    delete from cron.job_run_details d
    where d.runid <= (select max(old.runid) from cron.job_run_details old where old.start_time < p_now - interval '7 days')
  )
  select ((select count(*) from logs) + (select count(*) from notices) + (select count(*) from exports) + (select count(*) from unanswered))::integer;
$$;
revoke all on function private.purge_expired_data(timestamptz) from public, anon, authenticated, service_role;
comment on function private.purge_expired_data(timestamptz) is
  'Borra lo que ha pasado su plazo de retención (ADR 0093) y devuelve cuántas filas, sin contar el historial de pg_cron. Solo la ejecuta el job.';

create function private.run_retention_job() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purged integer;
begin
  v_purged := private.purge_expired_data();
  insert into private.job_runs as j (job, last_run_at, last_count, last_failed, runs)
  values ('retention', now(), v_purged, 0, 1)
  on conflict (job) do update
  set last_run_at = excluded.last_run_at,
      last_count = excluded.last_count,
      last_failed = excluded.last_failed,
      runs = j.runs + 1;
end;
$$;
revoke all on function private.run_retention_job() from public, anon, authenticated, service_role;
comment on function private.run_retention_job() is
  'Una pasada del job de retención: borra lo caducado y pone al día su fila de private.job_runs. La programa pg_cron.';

-- Cada día a las 04:23 UTC.
select cron.schedule('retention', '23 4 * * *', $job$select private.run_retention_job()$job$);

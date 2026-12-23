-- T8.8 · Migración 033: el job que avisa al profesional de los clientes que llevan días sin actividad.
--
-- `client_inactive` existe como tipo de aviso desde la 001 y `send-push` (032) ya tiene su texto, pero nadie lo encolaba. Este job recorre los
-- vínculos ACTIVOS y, por cada cliente inactivo, encola UN aviso al día para su profesional. El envío es de la 032.
--
-- Reglas (cada una tiene su prueba en 044_inactivity_alerts.test.sql):
--   * «Inactivo» es lo MISMO que la bandera `inactive` del panel (029): días de calendario, en la zona horaria DEL CLIENTE, desde su última
--     actividad (o desde que empezó el vínculo si no ha hecho nada), mayor o igual que el umbral DEL PROFESIONAL (T8.4). Una prueba compara
--     las dos cuentas con los mismos clientes: si una cambia sin la otra, falla.
--   * Un aviso por cliente y día. El día es el DEL PROFESIONAL, que es quien lo recibe: `dedupe_key = 'client_inactive:<cliente>:<fecha>'`.
--     Mientras el cliente siga inactivo, el aviso se repite cada día.
--   * Desde las 09:00 locales del profesional. No es «a las 09:00 en punto»: el job corre cada 15 minutos y encola en la primera pasada desde esa
--     hora; si una pasada falla, la siguiente lo recupera ese mismo día.
--   * Sin aviso si la cuenta del cliente o la del profesional está marcada como borrada (`profiles.deleted_at`).
--
-- El aviso lleva SOLO el identificador del cliente (`payload = {client_id}`, validado por el CHECK de `notifications`), que además no sale hacia
-- el proveedor: `send-push` manda un texto fijo y el id del aviso (ADR 0076).
--
-- Permisos: ni `anon`, ni `authenticated`, ni `service_role` ejecutan estas funciones (no hay RPC pública); las ejecuta `postgres`, que las programa.

-- 1. Encolar los avisos que tocan ahora ----------------------------------------------------------------------------------------
-- `p_now` es el instante que se evalúa (por defecto, ahora): las pruebas lo fijan. Devuelve cuántos avisos ha encolado.
create function private.enqueue_inactivity_alerts(p_now timestamptz default now()) returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Hora local del profesional a partir de la cual se avisa (ver la cabecera).
  c_from constant time := time '09:00';
  v_enqueued integer;
begin
  insert into public.notifications (user_id, kind, payload, dedupe_key, scheduled_for)
  select
    l.professional_id,
    'client_inactive',
    pg_catalog.jsonb_build_object('client_id', l.client_id),
    'client_inactive:' || l.client_id::text || ':' || pg_catalog.to_char(p_now at time zone pro.timezone, 'YYYY-MM-DD'),
    p_now
  from public.client_links l
  join public.profiles pro on pro.id = l.professional_id
  join public.profiles cli on cli.id = l.client_id
  join public.professional_profiles pp on pp.user_id = l.professional_id
  left join public.client_activity a on a.client_id = l.client_id
  where l.status = 'active'
    and pro.deleted_at is null
    and cli.deleted_at is null
    and (p_now at time zone pro.timezone)::time >= c_from
    and (p_now at time zone cli.timezone)::date
        - (coalesce(a.last_activity_at, l.started_at) at time zone cli.timezone)::date
        >= pp.inactivity_threshold_days
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
  get diagnostics v_enqueued = row_count;
  return v_enqueued;
end;
$$;
revoke all on function private.enqueue_inactivity_alerts(timestamptz) from public, anon, authenticated, service_role;
comment on function private.enqueue_inactivity_alerts(timestamptz) is
  'Encola un aviso client_inactive por cliente inactivo y día (del profesional), desde las 09:00 locales. Idempotente. Solo la ejecuta el job.';

-- 2. La pasada del job: encolar y dejar el latido ---------------------------------------------------------------------------------
create function private.run_inactivity_job() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enqueued integer;
begin
  v_enqueued := private.enqueue_inactivity_alerts();
  insert into private.job_runs as j (job, last_run_at, last_count, last_failed, runs)
  values ('inactivity_alerts', now(), v_enqueued, 0, 1)
  on conflict (job) do update
  set last_run_at = excluded.last_run_at,
      last_count = excluded.last_count,
      last_failed = excluded.last_failed,
      runs = j.runs + 1;
end;
$$;
revoke all on function private.run_inactivity_job() from public, anon, authenticated, service_role;
comment on function private.run_inactivity_job() is
  'Una pasada del job de inactividad: encola los avisos que tocan y pone al día su fila de private.job_runs. La programa pg_cron.';

-- 3. Programarlo: cada 15 minutos ------------------------------------------------------------------------------------------------
-- En los minutos 10, 25, 40 y 55: tres después del que recalcula `client_activity` (7, 22, 37, 52) y sin coincidir con el de check-ins.
select cron.schedule('inactivity-alerts', '10,25,40,55 * * * *', $job$select private.run_inactivity_job()$job$);

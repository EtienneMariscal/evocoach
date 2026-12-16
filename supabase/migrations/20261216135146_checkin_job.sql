-- T7.8 · Migración 026: el job que crea cada semana el check-in de cada cliente y le avisa (pg_cron).
--
-- Es el primer job de `pg_cron` del proyecto: instala la extensión (la migración 001 la dejó para cuando se usara) y estrena `private.job_runs`,
-- el latido de los jobs (plan §4.3 y §12). El job lee lo que asignó T7.7 (`client_links.checkin_template_id` y `.checkin_weekday`) y, para cada
-- vínculo ACTIVO, crea el `checkins` del día en que toca y encola el aviso `checkin_due` para el cliente. El formulario del cliente es T7.9 y la
-- bandeja del profesional T7.10; el envío del aviso es `send-push` (T8.7).
--
-- Reglas (cada una tiene su prueba en 034_checkin_job.test.sql):
--   * El día es el del CLIENTE: `checkin_weekday` (1 = lunes … 7 = domingo) se compara con la fecha local del cliente según `profiles.timezone`, y
--     `checkins.due_on` es esa fecha local (la misma «fecha de día» de todo el proyecto). Un cliente en Auckland recibe el lunes a su hora aunque
--     en UTC siga siendo domingo.
--   * La hora: desde las 08:00 locales del cliente. No es «a las 08:00 en punto»: el job corre cada 15 minutos y crea el check-in en la primera
--     pasada desde esa hora (zonas con medias horas o cuartos incluidas), y si una pasada falla, la siguiente lo recupera ese mismo día. Si el job
--     estuviera parado un día entero, ese check-in no se crea más tarde (no hay manera de saber desde cuándo estaba asignado): el latido avisa.
--   * Solo vínculos activos con una plantilla VIGENTE y con algo que responder (al menos una pregunta vigente): una plantilla sin preguntas no
--     envía un formulario vacío. Un cliente con la cuenta marcada como borrada (`profiles.deleted_at`) no recibe nada.
--   * Idempotente: `checkins` es único por `(client_id, due_on)`, de modo que dos pasadas (o dos jobs a la vez) no duplican nada, y el aviso lleva
--     `dedupe_key = 'checkin_due:<id del check-in>'` y solo se encola cuando el check-in se acaba de crear. Check-in y aviso van en la misma
--     transacción de la fila: no hay check-in sin aviso ni aviso sin check-in.
--   * Una fila rota no bloquea a las demás: cada una va en su propio bloque con `exception`; las que fallan se cuentan (`last_failed`) y solo se
--     escribe el SQLSTATE en el aviso del servidor (nunca un dato del cliente).
--
-- El aviso lleva SOLO el identificador del check-in (`payload = {checkin_id}`, ya validado por el CHECK de `notifications`): el texto lo pone
-- `send-push` según el idioma del cliente y nada de salud viaja en él.
--
-- Permisos: ni `anon`, ni `authenticated`, ni `service_role` ejecutan estas funciones (no hay RPC pública: el job es del servidor); las ejecuta
-- `postgres`, que es quien las programa y su dueño. `private.job_runs` no la lee ningún rol de la API.

-- 1. Extensión ---------------------------------------------------------------------------------------------------------
-- Como pide la documentación de Supabase: en `pg_catalog`, y `postgres` (el rol de las migraciones y de los jobs) con acceso al esquema `cron`.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- 2. Latido de los jobs -----------------------------------------------------------------------------------------------
-- Una fila por job, que cada pasada completa pone al día. Tabla en `private` (la API no la expone): RLS activado sin políticas y sin permisos
-- para ningún rol de la API, como `rate_limits`. Solo cuentas, nunca datos de nadie. Un job que no da señales (la fila no avanza) se ve con
--   select job from private.job_runs where last_run_at < now() - interval '1 hour';
-- Los fallos de una pasada entera (la transacción se deshace) quedan en `cron.job_run_details`.
create table private.job_runs (
  job text primary key,
  last_run_at timestamptz not null,
  -- Filas que la última pasada completó y filas que falló (cada una se aísla de las demás).
  last_count integer not null default 0,
  last_failed integer not null default 0,
  -- Pasadas completas desde que existe el job.
  runs bigint not null default 0,
  constraint job_runs_job_valid check (job ~ '^[a-z][a-z0-9_]{0,63}$'),
  constraint job_runs_counts_nonnegative check (last_count >= 0 and last_failed >= 0 and runs >= 0)
);
comment on table private.job_runs is 'Latido de los jobs de pg_cron: una fila por job con la hora de la última pasada completa y cuántas filas procesó o falló. Solo lo escriben funciones SECURITY DEFINER.';
alter table private.job_runs enable row level security;
revoke all on table private.job_runs from public, anon, authenticated, service_role;

-- 3. Crear los check-ins que tocan ahora ---------------------------------------------------------------------------------
-- `p_now` es el instante que se evalúa (por defecto, ahora): las pruebas lo fijan para recorrer zonas horarias y cambios de hora.
-- Devuelve cuántos check-ins creó y cuántas filas falló. SECURITY DEFINER porque escribe `checkins` y `notifications`, que la API solo lee.
create function private.create_due_checkins(
  p_now timestamptz default now(),
  out created integer,
  out failed integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Hora local del cliente a partir de la cual toca (ver la cabecera).
  c_from constant time := time '08:00';
  r record;
  v_checkin uuid;
begin
  created := 0;
  failed := 0;
  for r in
    select
      l.client_id,
      l.professional_id,
      l.checkin_template_id as template_id,
      (p_now at time zone cp.timezone)::date as due_on
    from public.client_links l
    join public.profiles cp on cp.id = l.client_id
    join public.checkin_templates t
      on t.id = l.checkin_template_id and t.professional_id = l.professional_id
    where l.status = 'active'
      and l.checkin_weekday is not null
      and t.archived_at is null
      and cp.deleted_at is null
      and extract(isodow from (p_now at time zone cp.timezone)) = l.checkin_weekday
      and (p_now at time zone cp.timezone)::time >= c_from
      and exists (
        select 1 from public.checkin_questions q where q.template_id = t.id and q.archived_at is null
      )
      and not exists (
        select 1 from public.checkins c
        where c.client_id = l.client_id and c.due_on = (p_now at time zone cp.timezone)::date
      )
    order by l.client_id
  loop
    begin
      v_checkin := null;
      insert into public.checkins (client_id, professional_id, template_id, due_on)
      values (r.client_id, r.professional_id, r.template_id, r.due_on)
      on conflict (client_id, due_on) do nothing
      returning id into v_checkin;

      if v_checkin is not null then
        insert into public.notifications (user_id, kind, payload, dedupe_key, scheduled_for)
        values (
          r.client_id,
          'checkin_due',
          pg_catalog.jsonb_build_object('checkin_id', v_checkin),
          'checkin_due:' || v_checkin::text,
          p_now
        )
        on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
        created := created + 1;
      end if;
    exception
      when others then
        failed := failed + 1;
        raise warning 'create_due_checkins: a row failed (SQLSTATE %)', sqlstate;
    end;
  end loop;
end;
$$;
revoke all on function private.create_due_checkins(timestamptz) from public, anon, authenticated, service_role;
comment on function private.create_due_checkins(timestamptz) is
  'Crea el check-in de hoy de cada cliente vinculado cuyo día y hora local han llegado, y encola su aviso checkin_due. Idempotente. Solo la ejecuta el job.';

-- 4. La pasada del job: crear y dejar el latido ---------------------------------------------------------------------------
create function private.run_checkin_job() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_created integer;
  v_failed integer;
begin
  select c.created, c.failed into v_created, v_failed from private.create_due_checkins() c;
  insert into private.job_runs as j (job, last_run_at, last_count, last_failed, runs)
  values ('create_due_checkins', now(), v_created, v_failed, 1)
  on conflict (job) do update
  set last_run_at = excluded.last_run_at,
      last_count = excluded.last_count,
      last_failed = excluded.last_failed,
      runs = j.runs + 1;
end;
$$;
revoke all on function private.run_checkin_job() from public, anon, authenticated, service_role;
comment on function private.run_checkin_job() is
  'Una pasada del job de check-ins: crea los que tocan y pone al día su fila de private.job_runs. La programa pg_cron.';

-- 5. Programarlo: cada 15 minutos ---------------------------------------------------------------------------------------------
-- Con el mismo nombre se reemplaza, no se duplica.
select cron.schedule('create-due-checkins', '*/15 * * * *', $job$select private.run_checkin_job()$job$);

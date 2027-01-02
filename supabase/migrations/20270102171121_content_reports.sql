-- T9.1 · Migración 050: denunciar desde la app lo que hace o escribe la otra persona del vínculo (ADR 0113).
--
--   report_content(motivo, texto, cliente, foto)   la llama la app
--   private.open_reports()                         las que están por atender
--   private.resolve_report(id, qué se ha hecho)    cierra una
--
-- Las dos últimas se ejecutan a mano en el editor SQL del panel, como `postgres` (docs/runbooks/denuncias.md). Ningún rol de la API lee una denuncia, ni
-- siquiera quien la ha puesto: el texto puede hablar de la otra persona y de su salud.
--
-- Quien recibe una denuncia no se entera por la base. Se sabe que hay una porque el vigilante de los jobs (049) da «mal» mientras quede alguna abierta.

-- 1. La tabla -----------------------------------------------------------------------------------------------------------------------------------------
create type public.report_reason as enum ('sexual', 'minor', 'harassment', 'danger', 'impersonation', 'privacy', 'other');

create table private.content_reports (
  id uuid primary key default gen_random_uuid(),
  -- Se van con cualquiera de las dos cuentas, como todo lo demás (037). Entre que se pide el borrado y se ejecuta pasan 14 días.
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_id uuid not null references public.profiles (id) on delete cascade,
  reason public.report_reason not null,
  details text,
  -- La foto que se denuncia, tal como la manda la app. Sin clave ajena ni comprobar: borrar la foto no puede tirar la denuncia.
  photo_id uuid,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolution text,
  constraint content_reports_two_people check (reporter_id <> reported_id),
  -- Sin foto hay que decir qué es y dónde está (art. 16.2 del Reglamento de Servicios Digitales).
  constraint content_reports_says_what check (details is not null or photo_id is not null),
  constraint content_reports_details_valid check (char_length(details) <= 2000 and private.is_visible_text(details)),
  constraint content_reports_resolved_says_how check ((resolved_at is null) = (resolution is null))
);
create index content_reports_reporter_idx on private.content_reports (reporter_id);
create index content_reports_reported_idx on private.content_reports (reported_id);
alter table private.content_reports enable row level security;
revoke all on private.content_reports from public, anon, authenticated, service_role;
comment on table private.content_reports is 'Denuncias entre cliente y profesional (ADR 0113). Solo se leen y se cierran a mano, con private.open_reports() y private.resolve_report().';

-- 2. Denunciar ----------------------------------------------------------------------------------------------------------------------------------------
-- El profesional dice a qué cliente. El cliente no dice nada: no conoce el id de su profesional, y es el de su último vínculo.
--
-- Vale también con el vínculo ya terminado: que la otra persona lo corte mientras se escribe no puede impedir denunciarla.
create function private.report_content(p_reason public.report_reason, p_details text, p_client_id uuid, p_photo_id uuid) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_reported uuid;
  v_details text := nullif(pg_catalog.btrim(p_details, E' \t\r\n'), '');
begin
  select case when p_client_id is null then l.professional_id else l.client_id end into v_reported
  from public.client_links l
  where l.started_at is not null
    and case when p_client_id is null then l.client_id = v_uid else l.client_id = p_client_id and l.professional_id = v_uid end
  order by l.started_at desc
  limit 1;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_reason is null
    or (v_details is null and p_photo_id is null)
    or pg_catalog.char_length(v_details) > 2000
    or not private.is_visible_text(v_details) then
    raise exception 'validation' using errcode = '22023';
  end if;
  perform private.hit_rate_limit('report_content', 20, interval '1 day');
  -- Repetir la misma, porque la respuesta se perdió o se pulsó dos veces, no abre otra.
  insert into private.content_reports (reporter_id, reported_id, reason, details, photo_id)
  select v_uid, v_reported, p_reason, v_details, p_photo_id
  where not exists (
    select 1 from private.content_reports r
    where r.reporter_id = v_uid and r.reported_id = v_reported and r.resolved_at is null
      and (r.reason, r.details, r.photo_id) is not distinct from (p_reason, v_details, p_photo_id)
  );
end;
$$;
revoke all on function private.report_content(public.report_reason, text, uuid, uuid) from public, anon;
grant execute on function private.report_content(public.report_reason, text, uuid, uuid) to authenticated;

create function public.report_content(p_reason public.report_reason, p_details text default null, p_client_id uuid default null, p_photo_id uuid default null)
returns void
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.report_content(p_reason, p_details, p_client_id, p_photo_id);
$$;
revoke all on function public.report_content(public.report_reason, text, uuid, uuid) from public, anon;
grant execute on function public.report_content(public.report_reason, text, uuid, uuid) to authenticated;
comment on function public.report_content(public.report_reason, text, uuid, uuid) is
  'Denuncia a la otra persona del vínculo: el profesional dice a qué cliente (p_client_id); el cliente, nada. Con texto, con foto o con los dos.';

-- 3. Atenderlas ---------------------------------------------------------------------------------------------------------------------------------------
create function private.open_reports()
returns table (
  id uuid,
  created_at timestamptz,
  reason public.report_reason,
  details text,
  reporter_name text,
  reporter_email text,
  reported_role public.user_role,
  reported_name text,
  reported_email text,
  reported_id uuid,
  photo_path text
)
language sql
stable
set search_path = ''
as $$
  select r.id, r.created_at, r.reason, r.details, a.full_name, au.email::text, b.role, b.full_name, bu.email::text, b.id,
    -- Solo si es de la persona denunciada: el id lo manda la app. Vacío con `photo_id` puesto es que la foto ya no está.
    (select f.storage_path from public.progress_photos f where f.id = r.photo_id and f.client_id = r.reported_id)
  from private.content_reports r
  join public.profiles a on a.id = r.reporter_id
  join auth.users au on au.id = a.id
  join public.profiles b on b.id = r.reported_id
  join auth.users bu on bu.id = b.id
  where r.resolved_at is null
  order by r.created_at, r.id
$$;
revoke all on function private.open_reports() from public, anon, authenticated, service_role;
comment on function private.open_reports() is 'Las denuncias por atender, la más antigua primero. Se ejecuta a mano (ADR 0113).';

create function private.resolve_report(p_id uuid, p_resolution text) returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  if pg_catalog.btrim(coalesce(p_resolution, '')) = '' then
    raise exception 'say what was done';
  end if;
  update private.content_reports r set resolved_at = now(), resolution = p_resolution where r.id = p_id and r.resolved_at is null;
  if not found then
    raise exception 'no open report with that id';
  end if;
end;
$$;
revoke all on function private.resolve_report(uuid, text) from public, anon, authenticated, service_role;
comment on function private.resolve_report(uuid, text) is 'Cierra una denuncia y anota qué se ha hecho. Se ejecuta a mano (ADR 0113).';

-- 4. Que se sepa que hay una -----------------------------------------------------------------------------------------------------------------------------
-- La misma de la 049, con una razón más para dar «mal»: una denuncia abierta. Sentry no recibe cuál de las dos es. `last_count` sigue siendo el número de jobs
-- que van mal.
create or replace function private.run_heartbeat_job() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unhealthy integer;
  v_reports boolean;
  v_sent boolean;
begin
  select count(*) into v_unhealthy
  from private.job_health() h
  where h.job <> 'heartbeat' and h.status in ('late', 'failing', 'off');
  v_reports := exists (select 1 from private.content_reports r where r.resolved_at is null);
  v_sent := private.send_heartbeat(v_unhealthy = 0 and not v_reports);
  insert into private.job_runs as j (job, last_run_at, last_count, last_failed, runs)
  values ('heartbeat', now(), v_unhealthy, case when v_sent then 0 else 1 end, 1)
  on conflict (job) do update
  set last_run_at = excluded.last_run_at,
      last_count = excluded.last_count,
      last_failed = excluded.last_failed,
      runs = j.runs + 1;
end;
$$;
comment on function private.run_heartbeat_job() is
  'Una pasada del vigilante: mira los jobs que van mal y si hay denuncias por atender, manda la señal a Sentry y pone al día su fila de private.job_runs. La programa pg_cron.';

-- 5. Cuánto se guardan ------------------------------------------------------------------------------------------------------------------------------------
-- La misma de la 043, con las denuncias cerradas hace más de 12 meses. Una abierta no caduca.
create or replace function private.purge_expired_data(p_now timestamptz default now()) returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with logs as (
    delete from public.access_logs l where l.at < p_now - interval '12 months' returning 1
  ), reports as (
    delete from private.content_reports r where r.resolved_at < p_now - interval '12 months' returning 1
  ), notices as (
    delete from public.notifications n
    where n.created_at < p_now - interval '90 days'
      or (n.payload ? 'client_id' and not exists (select 1 from public.profiles p where p.id = (n.payload ->> 'client_id')::uuid))
    returning 1
  ), exports as (
    delete from public.data_exports e where e.requested_at < p_now - interval '7 days' returning 1
  ), unanswered as (
    delete from public.checkins c where c.status = 'pending' and c.due_on < p_now::date - 28 returning 1
  ), auth_log as (
    -- La persona es quien lo hizo o, si lo hizo el servidor (con el id a ceros), a quien se lo hizo.
    delete from auth.audit_log_entries a
    where a.created_at < p_now - interval '90 days'
      or not exists (
        select 1
        from auth.users u
        where u.id::text = coalesce(nullif(a.payload ->> 'actor_id', '00000000-0000-0000-0000-000000000000'), a.payload #>> '{traits,user_id}')
      )
    returning 1
  ), cron_history as (
    -- Por el número de pasada: una que no llegó a empezar no tiene hora.
    delete from cron.job_run_details d
    where d.runid <= (select max(old.runid) from cron.job_run_details old where old.start_time < p_now - interval '7 days')
  )
  select ((select count(*) from logs) + (select count(*) from notices) + (select count(*) from exports) + (select count(*) from unanswered)
    + (select count(*) from auth_log) + (select count(*) from reports))::integer;
$$;

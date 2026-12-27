-- T9.11 · Migración 043: el registro de Auth también caduca (ADR 0093).
--
-- Auth anota en `auth.audit_log_entries` cada alta, entrada y borrado, con el correo y el id de la persona. No cuelga del usuario: al borrar una cuenta se
-- quedaba ahí, y el propio borrado añadía otra línea con su correo. Lo encontró el recorrido con Auth de verdad (`npm run test:account`).
--
-- El job de retención (042) borra ahora esas líneas en su siguiente pasada si la persona ya no tiene cuenta, y todas a los 90 días. En un proyecto alojado,
-- escribir ahí es opcional (panel, Authentication → Audit Logs); en staging la tabla está vacía.
--
-- Solo cambia lo de `auth_log`; el resto es la función de la 042, sin tocar.

create or replace function private.purge_expired_data(p_now timestamptz default now()) returns integer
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
    + (select count(*) from auth_log))::integer;
$$;

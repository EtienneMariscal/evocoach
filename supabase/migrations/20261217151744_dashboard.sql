-- T8.2 · Migración 029: el panel del profesional (get_dashboard).
--
-- UNA llamada devuelve, de todos los clientes con vínculo ACTIVO de quien llama, lo que la pantalla del panel (T8.3) necesita: cuándo
-- fue su última actividad, cuántos días lleva sin ella, su adherencia de los últimos siete días (la que deja calculada la 028), cuántos
-- check-ins tiene por revisar o sin contestar y unas banderas. Ya viene ORDENADA por riesgo. No lee ningún registro del cliente (comidas,
-- entrenos, medidas…): todo sale de `client_activity` (la 008, mantenida por triggers y por el job de la 028), `client_links`,
-- `profiles` y los check-ins abiertos, que es lo que permite contestar con 200 clientes en milisegundos (plan §8.1: «una llamada por pantalla»).
--
-- Patrón de las RPC anteriores (ADR 0012): `public.get_dashboard` SECURITY INVOKER de una sentencia con EXECUTE solo para
-- `authenticated`, y `private.get_dashboard` SECURITY DEFINER con `search_path` vacío que comprueba ella misma quién llama y filtra por
-- SU `auth.uid()`. El segundo argumento de la privada (`p_now`) existe para que las pruebas fijen la hora: la API solo expone `public`,
-- así que nadie lo puede pasar desde fuera.
--
-- Qué es cada columna:
--   client_id, full_name, link_started_at  el cliente y desde cuándo está vinculado (`full_name` puede ser nulo);
--   last_activity_at         `client_activity.last_activity_at`: nulo si aún no ha hecho nada;
--   days_inactive            días de calendario, en la zona horaria DEL CLIENTE, entre hoy y su última actividad; si no ha hecho nada
--                            todavía, desde que empezó el vínculo (un cliente nuevo no está «inactivo» el primer día). Nunca negativo;
--   adherence_7d             el porcentaje entero de los siete días completos que acaban ayer (ADR 0069); nulo = no había nada
--                            planificado (no es 0 %). `adherence_computed_at` dice cuándo se calculó (hasta 15 minutos de retraso);
--   last_checkin_at          el último check-in ENVIADO (`client_activity`);
--   checkins_to_review       check-ins enviados que este profesional aún no ha revisado;
--   checkins_overdue         check-ins pendientes cuyo día (`due_on`, del cliente) ya pasó: el cliente no los ha contestado;
--   flags                    banderas, en este orden y de este vocabulario cerrado:
--                              `inactive`           days_inactive >= el umbral;
--                              `low_adherence`      adherence_7d no nulo y menor que 50 (suposición [S], a validar con profesionales);
--                              `checkin_overdue`    checkins_overdue > 0;
--                              `checkin_to_review`  checkins_to_review > 0 (es trabajo del profesional, no riesgo del cliente).
--
-- El argumento `p_inactive_days` (el `days` del plan §6.1) es el umbral de inactividad, de 1 a 30 (el mismo rango que
-- `professional_profiles.inactivity_threshold_days`). Nulo = el del profesional, que es lo que cambiará T8.4.
--
-- Orden: primero los inactivos, luego los de adherencia baja, luego los que tienen un check-in sin contestar; dentro de cada grupo, más días
-- sin actividad primero, menor adherencia primero (sin dato, al final), el nombre sin distinguir mayúsculas (sin nombre, al final) y por
-- último el id, para que el orden sea siempre el mismo. Tope de 500 filas (el `CLIENT_LIST_LIMIT` de la lista de clientes, T3.4): lo que
-- se corta es lo de menos riesgo.
--
-- Errores estables (el mensaje es el código; el cliente los traduce con i18n):
--   `forbidden`  (42501) quien llama no es profesional;
--   `validation` (22023) `p_inactive_days` fuera de 1 a 30.
--
-- Índices: ninguno nuevo. Cada tabla se lee por un índice que ya existe (`client_links_professional_status_idx`, la clave primaria de
-- `profiles` y de `client_activity` y `checkins_professional_status_due_idx`, que deja fuera los check-ins revisados, que son casi todos y
-- no dejan de crecer). Con 200 clientes y dos años de check-ins lo mide la prueba 039 y se explica en el ADR 0070.
--
-- Fuera de esta migración, a propósito:
--   * Anotar en `access_logs` que el profesional abrió el panel (`view_client`): llega con el registro de accesos (T9.7);
--   * la pantalla y el repositorio con su esquema Zod (T8.3) y el ajuste del umbral (T8.4);
--   * los clientes con la cuenta en periodo de gracia de borrado se siguen viendo como el resto de la lista (T3.4): lo resuelve T9.4.

create function private.get_dashboard(p_inactive_days integer default null, p_now timestamptz default now())
returns table (
  client_id uuid,
  full_name text,
  link_started_at timestamptz,
  last_activity_at timestamptz,
  days_inactive integer,
  adherence_7d integer,
  adherence_computed_at timestamptz,
  last_checkin_at timestamptz,
  checkins_to_review integer,
  checkins_overdue integer,
  flags text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := coalesce(p_now, now());
  v_threshold integer;
  c_low_adherence constant integer := 50;
  c_limit constant integer := 500;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_inactive_days is not null and p_inactive_days not between 1 and 30 then
    raise exception 'validation' using errcode = '22023';
  end if;
  -- Sin argumento, el umbral del profesional (la fila la crea `complete_onboarding`; el 3 es el valor por defecto de la columna).
  v_threshold := coalesce(
    p_inactive_days,
    (select pp.inactivity_threshold_days from public.professional_profiles pp where pp.user_id = v_uid),
    3
  );

  return query
  with mine as (
    select
      l.client_id as cid,
      l.started_at as since,
      p.full_name as fname,
      p.timezone as tz,
      (v_now at time zone p.timezone)::date as today
    from public.client_links l
    join public.profiles p on p.id = l.client_id
    where l.professional_id = v_uid and l.status = 'active'
  ),
  open_checkins as (
    select
      m.cid,
      (count(*) filter (where c.status = 'submitted'))::integer as to_review,
      (count(*) filter (where c.status = 'pending' and c.due_on < m.today))::integer as overdue
    from mine m
    join public.checkins c
      on c.client_id = m.cid and c.professional_id = v_uid and c.status in ('submitted', 'pending')
    group by m.cid
  ),
  joined as (
    select
      m.cid,
      m.fname,
      m.since,
      a.last_activity_at as last_act,
      greatest(0, m.today - (coalesce(a.last_activity_at, m.since) at time zone m.tz)::date) as idle,
      round(a.adherence_7d)::integer as adh,
      a.adherence_computed_at as adh_at,
      a.last_checkin_at as last_ci,
      coalesce(o.to_review, 0) as to_review,
      coalesce(o.overdue, 0) as overdue
    from mine m
    left join public.client_activity a on a.client_id = m.cid
    left join open_checkins o on o.cid = m.cid
  ),
  flagged as (
    select
      j.*,
      j.idle >= v_threshold as f_inactive,
      coalesce(j.adh < c_low_adherence, false) as f_low,
      j.overdue > 0 as f_overdue,
      j.to_review > 0 as f_review
    from joined j
  )
  select
    f.cid,
    f.fname,
    f.since,
    f.last_act,
    f.idle,
    f.adh,
    f.adh_at,
    f.last_ci,
    f.to_review,
    f.overdue,
    array_remove(
      array[
        case when f.f_inactive then 'inactive' end,
        case when f.f_low then 'low_adherence' end,
        case when f.f_overdue then 'checkin_overdue' end,
        case when f.f_review then 'checkin_to_review' end
      ]::text[],
      null
    )
  from flagged f
  order by
    f.f_inactive desc,
    f.f_low desc,
    f.f_overdue desc,
    f.idle desc,
    f.adh asc nulls last,
    pg_catalog.lower(f.fname) asc nulls last,
    f.cid asc
  limit c_limit;
end;
$$;
revoke all on function private.get_dashboard(integer, timestamptz) from public, anon;
grant execute on function private.get_dashboard(integer, timestamptz) to authenticated;

create function public.get_dashboard(p_inactive_days integer default null)
returns table (
  client_id uuid,
  full_name text,
  link_started_at timestamptz,
  last_activity_at timestamptz,
  days_inactive integer,
  adherence_7d integer,
  adherence_computed_at timestamptz,
  last_checkin_at timestamptz,
  checkins_to_review integer,
  checkins_overdue integer,
  flags text[]
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.get_dashboard(p_inactive_days);
$$;
revoke all on function public.get_dashboard(integer) from public, anon;
grant execute on function public.get_dashboard(integer) to authenticated;
comment on function public.get_dashboard(integer) is
  'Panel del profesional: una fila por cliente con vínculo activo (actividad, días sin actividad, adherencia de 7 días, check-ins por revisar y sin contestar, banderas), ordenada por riesgo y con un tope de 500. El argumento es el umbral de inactividad (1 a 30; nulo = el del profesional). Errores: forbidden, validation.';

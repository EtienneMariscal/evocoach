-- T8.1 · Migración 028: la adherencia en SQL y el recálculo de `client_activity` (job de pg_cron).
--
-- Qué hace: (1) repite en SQL la cuenta de adherencia que el dominio de la app escribió en T5.11 (`computeAdherence`, ADR 0051 y 0056) para
-- que el panel del profesional (T8.2) lea `client_activity.adherence_7d` ya calculada, y (2) pone al día esa fila entera con un job, porque tres
-- de sus campos solo CRECÍAN (los triggers de la migración 008 usan `greatest`): borrar el último registro no bajaba `last_activity_at` ni
-- `last_weight_on`, y la adherencia no la calculaba nadie.
--
-- Contrato con el dominio: «datos de prueba iguales, cifra igual». Los casos viven en `supabase/tests/database/support/adherence_cases.psql` y los
-- leen DOS pruebas: la de Jest (`computeAdherence` da lo que dice el caso) y la de pgTAP (`private.adherence_counts` da lo mismo). Si alguien cambia
-- una de las dos cuentas sin la otra, una de ellas falla. La definición sigue siendo PROVISIONAL [S] (ADR 0051): cambiarla es tocar las dos y los casos.
--
-- Qué se calcula (las mismas reglas del dominio, una por una):
--   * Periodo: los 7 días COMPLETOS que acaban ayer, según la fecha local del cliente (`profiles.timezone`): es el mismo periodo que enseña la vista
--     semanal del cliente (T5.9), así que profesional y cliente ven la misma cifra. Hoy no cuenta: lo que aún no ha llegado a su hora no resta.
--   * Dieta y rutina VIGENTES: el plan `active` del cliente de cada tipo (el índice `plans_one_active_per_client_kind` garantiza una). Un borrador, un
--     archivado o una plantilla no cuentan.
--   * Qué día toca (`private.plan_schedule`): ninguno antes de la publicación (el día local del cliente en que se publicó) ni de `starts_on`; si algún
--     día fija `weekdays` manda el día de la semana (1 = lunes … 7 = domingo; sin coincidencia es descanso); si ninguno, los días rotan desde `starts_on`
--     o, sin él, desde la publicación, contando por el lugar en la lista (`position`) y no por su valor.
--   * Comidas: planificadas = las del día que toca; hechas = con un registro `done` de ESA comida ESE día (`skipped` es planificada y no hecha).
--   * Entrenos: con días de la semana fijados, UN entreno por día que toca, hecho si ese día hay algún entreno `completed` (de cualquier plan: el
--     dominio no filtra). Sin días fijados, CUOTA SEMANAL (ADR 0056): `round(días de la rutina × días que cuentan / 7)` planificados y hechos tantos
--     como días distintos con un entreno completado, sin pasar de lo planificado.
--   * `adherence_7d` es el porcentaje ENTERO del dominio (`percent`: la mitad hacia arriba, 12,5 → 13) y `null` sin nada planificado («sin datos» no es
--     0 %). No se guardan los dos decimales que cabrían en `numeric(5, 2)`: la cifra del panel y la del cliente son la misma y no hay doble redondeo.
--   * Un periodo de más de 366 días se queda con los últimos 366, como `MAX_PERIOD_DAYS` del dominio.
--
-- Cuándo se recalcula (job `refresh-client-activity`, cada 15 minutos, en los minutos 7, 22, 37 y 52 para no coincidir con el de check-ins):
--   * Cada cliente con vínculo ACTIVO una vez por día LOCAL suyo, en la primera pasada después de su medianoche (el periodo cambia con el día).
--   * Y, además, cuando ha escrito algo desde el último cálculo: `touch_client_activity` (la llaman los triggers de las migraciones 008 y 009 en cada
--     escritura del cliente) deja `adherence_computed_at` en nulo y eso marca la fila como pendiente. Así un registro que llega tarde (un cliente
--     que sincroniza el lunes lo que hizo el sábado sin cobertura) se refleja en minutos y no al día siguiente.
--   * Hasta 500 clientes por pasada (los pendientes primero, luego los más antiguos): el resto sigue en la pasada siguiente.
--   Un cliente con el vínculo terminado o con la cuenta marcada como borrada (`profiles.deleted_at`) no se recalcula.
--
-- El recálculo reescribe, además de la adherencia, los campos que solo crecían, mirando las tablas de las que salen: `last_activity_at` (el mayor
-- `client_updated_at` de comidas, entrenos, series y medidas, `created_at` de las fotos y `client_updated_at` de los check-ins enviados),
-- `last_weight_on` (el último día con un peso) y `last_checkin_at` (el último `submitted_at`). Borrar el último registro los baja, como pedía la 008.
--
-- Límites aceptados (los dos pueden hacer que el panel vaya un rato desfasado, ninguno falsea otro cliente):
--   * Un BORRADO no marca la fila como pendiente (no hay trigger de borrado, a propósito: el borrado en cascada de una cuenta, T9.4, lo dispararía por
--     cada fila): la adherencia y los campos que bajan se corrigen en el siguiente cálculo diario.
--   * Si un cliente escribe justo mientras se recalcula su fila, el recálculo puede dejar `last_activity_at` unos segundos por debajo y pisar la
--     marca de «pendiente» que dejó esa escritura, hasta su siguiente escritura o el cálculo del día siguiente.
--   * Una pasada del job es UNA transacción: la fila de cada cliente que recalcula queda bloqueada hasta que acaba, y una escritura suya espera lo que
--     dure la pasada (con el tamaño actual, menos de un segundo). Si creciera, se baja el tope por pasada o se pasa a un procedimiento que confirme por cliente.
--
-- Permisos: ninguna de las funciones nuevas la ejecuta un rol de la API (no hay RPC pública: la lee T8.2 de la tabla, y `client_activity` ya tiene su
-- RLS); las ejecuta `postgres`, que es su dueño y quien programa el job. Las de cálculo son SECURITY INVOKER (sin privilegios propios: bajo un rol de la
-- API no verían nada); las que escriben `client_activity` son SECURITY DEFINER con `search_path` vacío, como las demás de `private`.

-- 1. Qué día del plan toca en cada fecha del periodo ---------------------------------------------------------------------------
-- Una fila por cada día del periodo que CUENTA para el plan (no es anterior a la publicación ni a `starts_on` y el plan tiene días): es el
-- `isActiveOn` del dominio. `day_id` es el día del plan que toca (`scheduledDayOn`) y es nulo en un descanso. `fixed` dice si algún día del plan fija
-- días de la semana y `day_count` cuántos días tiene (la cuota semanal de una rutina sin días fijados).
create function private.plan_schedule(
  p_plan uuid,
  p_published_on date,
  p_starts_on date,
  p_from date,
  p_to date
) returns table (local_date date, day_id uuid, fixed boolean, day_count integer)
language sql
stable
set search_path = ''
as $$
  with days as (
    select
      d.id,
      d.weekdays,
      -- El lugar en la lista (empieza en 0): la rotación y «Día N» cuentan por él, no por el valor de `position`.
      row_number() over (order by d.position, d.id) - 1 as idx
    from public.plan_days d
    where d.plan_id = p_plan
  ),
  cfg as (
    select
      count(*)::integer as n,
      coalesce(bool_or(coalesce(cardinality(days.weekdays), 0) > 0), false) as fixed
    from days
  ),
  dates as (
    select p_from + g as d
    from generate_series(0, p_to - p_from) as g
    where p_from + g >= p_published_on
      and (p_starts_on is null or p_from + g >= p_starts_on)
  )
  select
    dt.d,
    case
      when cfg.fixed then (
        -- Manda el día de la semana: el primero cuyo `weekdays` incluya el de la fecha; si ninguno, descanso.
        select y.id
        from days y
        where extract(isodow from dt.d)::integer = any (y.weekdays)
        order by y.idx
        limit 1
      )
      else (
        -- Rotación desde el inicio (o, sin él, desde la publicación): ya se descartó lo anterior, el resto no es negativo.
        select y.id
        from days y
        where y.idx = (dt.d - coalesce(p_starts_on, p_published_on)) % cfg.n
      )
    end,
    cfg.fixed,
    cfg.n
  from dates dt
  cross join cfg
  where cfg.n > 0
  order by dt.d
$$;
revoke all on function private.plan_schedule(uuid, date, date, date, date) from public, anon, authenticated, service_role;
comment on function private.plan_schedule(uuid, date, date, date, date) is
  'Los días de un periodo que cuentan para un plan y el día del plan que toca en cada uno (nulo en un descanso). Repite scheduledDayOn e isActiveOn del dominio de adherencia.';

-- 2. La cuenta de la adherencia ---------------------------------------------------------------------------------------------
-- Comidas y entrenos planificados y hechos de un cliente entre `p_from` y `p_to` (los dos incluidos). Repite `computeAdherence` del dominio.
create function private.adherence_counts(
  p_client uuid,
  p_from date,
  p_to date,
  out meals_planned integer,
  out meals_done integer,
  out workouts_planned integer,
  out workouts_done integer
)
language plpgsql
stable
set search_path = ''
as $$
declare
  c_max_days constant integer := 366;
  c_days_per_week constant integer := 7;
  v_tz text;
  v_from date;
  v_plan record;
  v_fixed boolean;
  v_day_count integer;
  v_active integer;
  v_trained integer;
begin
  meals_planned := 0;
  meals_done := 0;
  workouts_planned := 0;
  workouts_done := 0;

  -- Un extremo que falta, que no es una fecha finita o un rango del revés es un periodo vacío; uno más largo de 366 días se queda con los últimos.
  if p_from is null or p_to is null or not isfinite(p_to) then
    return;
  end if;
  v_from := greatest(p_from, p_to - (c_max_days - 1));
  if v_from > p_to then
    return;
  end if;

  -- La publicación es un día LOCAL del cliente: el instante `published_at` se pasa a su zona.
  select pr.timezone into v_tz from public.profiles pr where pr.id = p_client;
  if not found then
    return;
  end if;

  -- Dieta vigente: comidas planificadas y las que tienen un registro `done` de esa comida ese día.
  select p.id, p.starts_on, (p.published_at at time zone v_tz)::date as published_on
  into v_plan
  from public.plans p
  where p.client_id = p_client and p.kind = 'diet' and p.status = 'active';
  if found then
    select
      count(m.id),
      count(m.id) filter (
        where exists (
          select 1
          from public.meal_completions mc
          where mc.client_id = p_client
            and mc.meal_id = m.id
            and mc.local_date = s.local_date
            and mc.status = 'done'
        )
      )
    into meals_planned, meals_done
    from private.plan_schedule(v_plan.id, v_plan.published_on, v_plan.starts_on, v_from, p_to) s
    join public.diet_meals m on m.plan_day_id = s.day_id;
  end if;

  -- Rutina vigente.
  select p.id, p.starts_on, (p.published_at at time zone v_tz)::date as published_on
  into v_plan
  from public.plans p
  where p.client_id = p_client and p.kind = 'routine' and p.status = 'active';
  if found then
    select
      coalesce(bool_or(s.fixed), false),
      coalesce(max(s.day_count), 0),
      -- Días que cuentan para la cuota y, de ellos, los que tienen un entreno completado.
      count(*),
      count(*) filter (where t.trained),
      -- Con días fijados: los días que tocan y, de ellos, los entrenados.
      count(*) filter (where s.day_id is not null),
      count(*) filter (where s.day_id is not null and t.trained)
    into v_fixed, v_day_count, v_active, v_trained, workouts_planned, workouts_done
    from private.plan_schedule(v_plan.id, v_plan.published_on, v_plan.starts_on, v_from, p_to) s
    cross join lateral (
      select exists (
        select 1
        from public.workout_logs w
        where w.client_id = p_client and w.local_date = s.local_date and w.status = 'completed'
      ) as trained
    ) t;

    if not v_fixed then
      -- Sin días de la semana fijados: cuota semanal prorrateada. El cociente es múltiplo de 1/7 y nunca cae en un .5, así que el redondeo no depende de cómo se redondee.
      workouts_planned := round((v_day_count * v_active)::numeric / c_days_per_week);
      workouts_done := least(v_trained, workouts_planned);
    end if;
  end if;
end;
$$;
revoke all on function private.adherence_counts(uuid, date, date) from public, anon, authenticated, service_role;
comment on function private.adherence_counts(uuid, date, date) is
  'Comidas y entrenos planificados y hechos de un cliente en un periodo, sobre sus planes vigentes. Repite computeAdherence del dominio.';

-- El porcentaje entero (0 a 100, la mitad hacia arriba) o nulo sin nada planificado: el `percent` del dominio. Con enteros, para que no dependa
-- de cómo se redondee un numérico: floor((200·hechos + planificados) / (2·planificados)).
create function private.adherence_percent(p_client uuid, p_from date, p_to date) returns integer
language sql
stable
set search_path = ''
as $$
  select
    case
      when c.meals_planned + c.workouts_planned = 0 then null
      else (
        (c.meals_done + c.workouts_done) * 200 + (c.meals_planned + c.workouts_planned)
      ) / ((c.meals_planned + c.workouts_planned) * 2)
    end
  from private.adherence_counts(p_client, p_from, p_to) c
$$;
revoke all on function private.adherence_percent(uuid, date, date) from public, anon, authenticated, service_role;
comment on function private.adherence_percent(uuid, date, date) is
  'La adherencia de un cliente en un periodo como porcentaje entero (el percent del dominio), o nula sin nada planificado.';

-- 3. Poner al día la fila de un cliente --------------------------------------------------------------------------------------
-- `p_now` es el instante que se evalúa (por defecto, ahora): las pruebas lo fijan para recorrer zonas horarias. Reescribe la fila entera desde las tablas
-- de origen, así que BAJA lo que se borró; crea la fila si no existía (un cliente que aún no ha escrito nada).
create function private.refresh_client_activity(p_client uuid, p_now timestamptz default now()) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_days constant integer := 7;
  v_tz text;
  v_today date;
  v_last_activity timestamptz;
  v_last_weight date;
  v_last_checkin timestamptz;
begin
  select pr.timezone into v_tz from public.profiles pr where pr.id = p_client;
  if not found then
    return;
  end if;
  v_today := (p_now at time zone v_tz)::date;

  -- Las mismas fuentes que los triggers que la anotan (008 y 009): comidas, entrenos, series, medidas, fotos y check-ins enviados.
  select max(t.ts) into v_last_activity
  from (
    select max(client_updated_at) as ts from public.meal_completions where client_id = p_client
    union all
    select max(client_updated_at) from public.workout_logs where client_id = p_client
    union all
    select max(client_updated_at) from public.workout_set_logs where client_id = p_client
    union all
    select max(client_updated_at) from public.body_measurements where client_id = p_client
    union all
    select max(created_at) from public.progress_photos where client_id = p_client
    union all
    select max(client_updated_at) from public.checkins where client_id = p_client and status in ('submitted', 'reviewed')
  ) t;

  select max(local_date) into v_last_weight
  from public.body_measurements
  where client_id = p_client and type = 'weight';

  select max(submitted_at) into v_last_checkin
  from public.checkins
  where client_id = p_client and status in ('submitted', 'reviewed');

  insert into public.client_activity as a (
    client_id, last_activity_at, last_weight_on, last_checkin_at, adherence_7d, adherence_computed_at
  )
  values (
    p_client,
    v_last_activity,
    v_last_weight,
    v_last_checkin,
    -- Los siete días completos que acaban ayer.
    private.adherence_percent(p_client, v_today - c_days, v_today - 1),
    p_now
  )
  on conflict (client_id) do update
  set last_activity_at = excluded.last_activity_at,
      last_weight_on = excluded.last_weight_on,
      last_checkin_at = excluded.last_checkin_at,
      adherence_7d = excluded.adherence_7d,
      adherence_computed_at = excluded.adherence_computed_at;
end;
$$;
revoke all on function private.refresh_client_activity(uuid, timestamptz) from public, anon, authenticated, service_role;
comment on function private.refresh_client_activity(uuid, timestamptz) is
  'Reescribe la fila de client_activity de un cliente desde las tablas de origen: última actividad, último peso, último check-in y adherencia de los siete días que acaban ayer.';

-- 4. Marcar la fila como pendiente cuando el cliente escribe ---------------------------------------------------------------------
-- Es la función de la migración 008, con una línea más: cualquier escritura del cliente deja `adherence_computed_at` en nulo, que es lo que el job
-- entiende por «hay cambios sin recalcular». El resto no cambia (los campos que solo crecen siguen usando `greatest`; los baja el recálculo).
create or replace function private.touch_client_activity(p_client uuid, p_at timestamptz, p_weight_on date default null) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.client_activity as a (client_id, last_activity_at, last_weight_on)
  values (p_client, p_at, p_weight_on)
  on conflict (client_id) do update
  set last_activity_at = greatest(a.last_activity_at, excluded.last_activity_at),
      last_weight_on = greatest(a.last_weight_on, excluded.last_weight_on),
      adherence_computed_at = null;
end;
$$;

-- 5. Las filas que toca recalcular -----------------------------------------------------------------------------------------------
-- Clientes con vínculo activo cuya fila falta, está pendiente (`adherence_computed_at` nulo) o se calculó un día local anterior al de ahora (según la
-- zona de cada uno). Los pendientes primero y luego los más antiguos. Cada cliente va en su propio bloque con `exception`: uno roto no bloquea a los
-- demás; los que fallan se cuentan y solo se escribe el SQLSTATE (nunca un dato del cliente). Devuelve cuántos recalculó y cuántos falló.
create function private.refresh_stale_client_activity(
  p_now timestamptz default now(),
  p_limit integer default 500,
  out refreshed integer,
  out failed integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  refreshed := 0;
  failed := 0;
  for r in
    select l.client_id
    from public.client_links l
    join public.profiles pr on pr.id = l.client_id
    left join public.client_activity a on a.client_id = l.client_id
    where l.status = 'active'
      and pr.deleted_at is null
      and (
        a.client_id is null
        or a.adherence_computed_at is null
        or (a.adherence_computed_at at time zone pr.timezone)::date < (p_now at time zone pr.timezone)::date
      )
    order by a.adherence_computed_at nulls first, l.client_id
    limit p_limit
  loop
    begin
      perform private.refresh_client_activity(r.client_id, p_now);
      refreshed := refreshed + 1;
    exception
      when others then
        failed := failed + 1;
        raise warning 'refresh_stale_client_activity: a row failed (SQLSTATE %)', sqlstate;
    end;
  end loop;
end;
$$;
revoke all on function private.refresh_stale_client_activity(timestamptz, integer) from public, anon, authenticated, service_role;
comment on function private.refresh_stale_client_activity(timestamptz, integer) is
  'Recalcula la fila de client_activity de los clientes con vínculo activo cuya fila falta, está pendiente o es de un día local anterior. Solo la ejecuta el job.';

-- 6. La pasada del job: recalcular y dejar el latido ---------------------------------------------------------------------------
-- Usa `private.job_runs`, el latido de la migración 026.
create function private.run_client_activity_job() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refreshed integer;
  v_failed integer;
begin
  select c.refreshed, c.failed into v_refreshed, v_failed from private.refresh_stale_client_activity() c;
  insert into private.job_runs as j (job, last_run_at, last_count, last_failed, runs)
  values ('refresh_client_activity', now(), v_refreshed, v_failed, 1)
  on conflict (job) do update
  set last_run_at = excluded.last_run_at,
      last_count = excluded.last_count,
      last_failed = excluded.last_failed,
      runs = j.runs + 1;
end;
$$;
revoke all on function private.run_client_activity_job() from public, anon, authenticated, service_role;
comment on function private.run_client_activity_job() is
  'Una pasada del job de client_activity: recalcula las filas pendientes y pone al día su fila de private.job_runs. La programa pg_cron.';

-- 7. Programarlo: cada 15 minutos ----------------------------------------------------------------------------------------------
-- En los minutos 7, 22, 37 y 52 para no coincidir con el de check-ins (0, 15, 30, 45). Con el mismo nombre se reemplaza, no se duplica.
select cron.schedule('refresh-client-activity', '7,22,37,52 * * * *', $job$select private.run_client_activity_job()$job$);

-- T10.6 · Migración 048: las métricas de producto y la salud de los jobs, para mirarlas una vez por semana (plan §2.3 y §12, ADR 0100).
--
--   private.beta_goals()       los objetivos de la beta: cuánto, cuánto se quería y si se llega
--   private.weekly_metrics(12) lo mismo semana a semana, para ver si mejora
--   private.job_health()       los jobs de pg_cron: cuál no corre o falla
--
-- Se ejecutan a mano en el editor SQL del panel de Supabase, como `postgres` (docs/runbooks/metricas.md). Ningún rol de la API puede llamarlas.
--
-- Solo salen RECUENTOS: ni ids, ni nombres, ni valores de salud. La adherencia media no se da con menos de 5 clientes, porque sería la de alguien. Quien ha
-- retirado el permiso de sus datos de salud, o está borrando su cuenta, no cuenta en nada.
--
-- Son funciones y no vistas para poder pasarles el instante que se evalúa (`p_now`): sin eso, las pruebas dependerían del día en que se ejecutan.

-- 1. Semana a semana ------------------------------------------------------------------------------------------------------------------------
-- Una fila por semana COMPLETA (de lunes a domingo, hora peninsular), la última primero. Un nulo es «aún no se puede saber», que no es un cero:
--   * quien llegó hace tres días todavía puede publicar en sus 7 días, así que su semana no se cuenta hasta que se cierra el plazo de todos;
--   * los check-ins sin contestar se borran a los 28 días (042): en una semana más antigua solo quedan los contestados y siempre daría el 100 %.
-- Cuenta como registro una comida, un entreno, un peso o medida y una foto, por la hora en que llegó al servidor, y un check-in, por la de su envío.
create function private.weekly_metrics(p_weeks integer default 12, p_now timestamptz default now())
returns table (
  week date,
  linked_clients integer,
  active_clients integer,
  active_professionals integer,
  new_professionals integer,
  published_in_7_days integer,
  new_clients integer,
  recorded_in_48_hours integer,
  recorded_in_week_4 integer,
  checkins_due integer,
  checkins_answered integer
)
language sql
stable
set search_path = ''
as $$
  with weeks as (
    select w.monday, w.monday::timestamp at time zone 'Europe/Madrid' as starts_at, (w.monday + 7)::timestamp at time zone 'Europe/Madrid' as ends_at
    from generate_series(1, p_weeks) as n
    cross join lateral (select date_trunc('week', p_now at time zone 'Europe/Madrid')::date - 7 * n as monday) as w
  ),
  people as materialized (
    select p.id, p.role, p.onboarding_completed_at as joined_at
    from public.profiles p
    where p.deleted_at is null and (p.role = 'professional' or (p.role = 'client' and private.health_consent_given(p.id)))
  ),
  links as materialized (
    select l.professional_id, l.client_id, l.started_at, coalesce(l.ended_at, 'infinity') as ended_at
    from public.client_links l
    join people p on p.id = l.client_id
    where l.started_at is not null
  ),
  records as materialized (
    select r.client_id, r.at
    from (
      select client_id, created_at as at from public.meal_completions
      union all
      select client_id, created_at from public.workout_logs
      union all
      select client_id, created_at from public.body_measurements
      union all
      select client_id, created_at from public.progress_photos
      union all
      select client_id, submitted_at from public.checkins where submitted_at is not null
    ) r
    join people p on p.id = r.client_id
  ),
  -- Un profesional está activo si hace algo él o si registra algo un cliente que tiene en ese momento.
  acts as materialized (
    select a.professional_id, a.at
    from (
      select professional_id, created_at as at from public.plans
      union all
      select professional_id, published_at from public.plans
      union all
      select professional_id, reviewed_at from public.checkins
      union all
      select professional_id, created_at from public.invitations
      union all
      select l.professional_id, r.at from links l join records r on r.client_id = l.client_id and r.at >= l.started_at and r.at < l.ended_at
    ) a
    join people p on p.id = a.professional_id
  ),
  new_pros as materialized (
    select p.joined_at, exists (
      select 1 from public.plans pl where pl.professional_id = p.id and pl.published_at < p.joined_at + interval '7 days'
    ) as published
    from people p
    where p.role = 'professional'
  ),
  -- Por su PRIMER vínculo: quien cambia de profesional no es un cliente nuevo.
  first_links as (
    select l.client_id, min(l.started_at) as joined_at from links l group by l.client_id
  ),
  new_clients as materialized (
    -- Agrupando, y no con un `exists` por cliente: así los registros se recorren una sola vez.
    select
      f.joined_at,
      bool_or(r.at >= f.joined_at and r.at < f.joined_at + interval '48 hours') as in_48_hours,
      bool_or(r.at >= f.joined_at + interval '21 days' and r.at < f.joined_at + interval '28 days') as in_week_4
    from first_links f
    left join records r on r.client_id = f.client_id
    group by f.client_id, f.joined_at
  )
  select
    w.monday,
    (select count(*) from links l where l.started_at < w.ends_at and l.ended_at >= w.ends_at)::integer,
    (select count(distinct r.client_id) from records r where r.at >= w.starts_at and r.at < w.ends_at)::integer,
    (select count(distinct a.professional_id) from acts a where a.at >= w.starts_at and a.at < w.ends_at)::integer,
    pros.total,
    case when w.ends_at + interval '7 days' <= p_now then pros.published end,
    clients.total,
    case when w.ends_at + interval '48 hours' <= p_now then clients.in_48_hours end,
    case when w.ends_at + interval '28 days' <= p_now then clients.in_week_4 end,
    checkins.due,
    checkins.answered
  from weeks w
  cross join lateral (
    select count(*)::integer as total, (count(*) filter (where n.published))::integer as published
    from new_pros n
    where n.joined_at >= w.starts_at and n.joined_at < w.ends_at
  ) as pros
  cross join lateral (
    select
      count(*)::integer as total,
      (count(*) filter (where n.in_48_hours))::integer as in_48_hours,
      (count(*) filter (where n.in_week_4))::integer as in_week_4
    from new_clients n
    where n.joined_at >= w.starts_at and n.joined_at < w.ends_at
  ) as clients
  left join lateral (
    select count(*)::integer as due, (count(*) filter (where c.status <> 'pending'))::integer as answered
    from public.checkins c
    join people p on p.id = c.client_id
    where c.due_on >= w.monday and c.due_on < w.monday + 7
  ) as checkins on w.monday >= (p_now at time zone 'Europe/Madrid')::date - 28
  order by w.monday desc
$$;
revoke all on function private.weekly_metrics(integer, timestamptz) from public, anon, authenticated, service_role;
comment on function private.weekly_metrics(integer, timestamptz) is
  'Uso de la app por semanas completas, la última primero: solo recuentos. Un nulo es que aún no se puede saber. Se ejecuta a mano (ADR 0100).';

-- 2. Los objetivos --------------------------------------------------------------------------------------------------------------------------------------
-- Los de la tabla del plan §2.3 que salen de la base. Los porcentajes, de las 12 últimas semanas (los check-ins, de las 3 o 4 que se conservan enteras); los
-- recuentos, de la última; la adherencia, la de hoy, sin objetivo. `met` es nulo si no hay dato.
create function private.beta_goals(p_now timestamptz default now())
returns table (goal text, value numeric, target integer, met boolean, reached integer, total integer)
language sql
stable
set search_path = ''
as $$
  with weeks as materialized (
    select * from private.weekly_metrics(12, p_now)
  ),
  rates as (
    select 1 as place, 'professionals_publishing_in_7_days' as goal, 70 as target, sum(w.published_in_7_days) as reached,
      sum(w.new_professionals) filter (where w.published_in_7_days is not null) as total
    from weeks w
    union all
    select 2, 'clients_recording_in_48_hours', 60, sum(w.recorded_in_48_hours), sum(w.new_clients) filter (where w.recorded_in_48_hours is not null)
    from weeks w
    union all
    select 3, 'clients_recording_in_week_4', 60, sum(w.recorded_in_week_4), sum(w.new_clients) filter (where w.recorded_in_week_4 is not null)
    from weeks w
    union all
    select 4, 'checkins_answered', 60, sum(w.checkins_answered), sum(w.checkins_due)
    from weeks w
  ),
  adherence as (
    select avg(a.adherence_7d) as average, count(*) as clients
    from public.client_activity a
    join public.client_links l on l.client_id = a.client_id and l.status = 'active'
    join public.profiles p on p.id = a.client_id and p.deleted_at is null
    where a.adherence_7d is not null and private.health_consent_given(a.client_id)
  ),
  latest as (
    select w.active_professionals, w.linked_clients from weeks w order by w.week desc limit 1
  ),
  goals as (
    select r.place, r.goal, round(100.0 * r.reached / nullif(r.total, 0), 1) as value, r.target, r.reached * 100 >= r.target * nullif(r.total, 0) as met,
      r.reached::integer as reached, r.total::integer as total
    from rates r
    union all
    select 5, 'active_professionals', l.active_professionals, 5, l.active_professionals >= 5, null, null from latest l
    union all
    select 6, 'linked_clients', l.linked_clients, 25, l.linked_clients >= 25, null, null from latest l
    union all
    select 7, 'average_adherence', case when a.clients >= 5 then round(a.average, 1) end, null, null, null, a.clients::integer from adherence a
  )
  select g.goal, g.value, g.target, g.met, g.reached, g.total from goals g order by g.place
$$;
revoke all on function private.beta_goals(timestamptz) from public, anon, authenticated, service_role;
comment on function private.beta_goals(timestamptz) is
  'Los objetivos de la beta (plan §2.3) que salen de la base: valor, objetivo y si se llega. Solo recuentos. Se ejecuta a mano (ADR 0100).';

-- 3. Los jobs ---------------------------------------------------------------------------------------------------------------------------------------------
-- Sale de `cron.job`, no de una lista: un job nuevo aparece solo, si su latido se llama como él con guiones bajos (lo exige la prueba 058).
--   ok        corrió cuando tocaba                    never    nunca ha corrido (normal el primer día de uno diario)
--   late      lleva callado más de lo que debería     off      está desactivado
--   failing   corrió, pero algo le falló
create function private.job_health(p_now timestamptz default now())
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
      when r.last_run_at is null then 'never'
      -- Con hora fija corre una vez al día; si no, al menos una vez por hora.
      when r.last_run_at < p_now - case split_part(j.schedule, ' ', 2) when '*' then interval '2 hours' else interval '26 hours' end then 'late'
      when r.last_failed > 0 then 'failing'
      else 'ok'
    end
  from cron.job j
  left join private.job_runs r on r.job = replace(j.jobname, '-', '_')
  order by j.jobname
$$;
revoke all on function private.job_health(timestamptz) from public, anon, authenticated, service_role;
comment on function private.job_health(timestamptz) is
  'Cada job de pg_cron con su última pasada y su estado: ok, late, failing, never u off. Se ejecuta a mano (ADR 0100).';

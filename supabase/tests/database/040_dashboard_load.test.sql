-- Migración 029 (T8.2): el panel con carga, la aceptación de la tarea: «p95 < 300 ms» con 200 clientes.
--
-- Actores y fixture común: support/harness.psql (T1.14). El profesional es `pro_sin_vinculo` (sin clientes en el arnés) y se le montan, como
-- postgres y dentro de la transacción (todo se deshace al final), clientes con datos de un uso de verdad:
--   * zonas horarias distintas (Madrid, Canarias, México y Buenos Aires);
--   * `client_activity` de cada uno: cada cuarto cliente (n % 4 = 0) lleva cinco días sin actividad (inactivo con el umbral de fábrica, 3); el resto,
--     entre 0 y 47 horas; la adherencia es (n · 7) % 101 y, cuando n % 9 = 0, nula;
--   * dos años de check-ins semanales YA REVISADOS (104 por cliente, que son los que más crecen y los que el panel no debe leer), uno sin contestar de
--     hace dos días cada séptimo cliente (n % 7 = 0) y dos enviados por revisar cada décimo (n % 10 = 0).
-- Las cuentas esperadas salen de esas FÓRMULAS (no de la propia función), con `generate_series`.
--
-- Cómo se mide: 60 llamadas seguidas a `public.get_dashboard()` como `authenticated` (la primera, en frío, entra en la muestra) con
-- `clock_timestamp()`, y el percentil 95 de esos tiempos. Es el tiempo DENTRO de la base de datos (sin red ni PostgREST); el ADR 0070 recoge además
-- la medida de punta a punta por PostgREST. El corte (300 ms) es el de la tarea y lo normal es que salga uno o dos órdenes de magnitud por debajo:
-- si esta prueba falla, la RPC se ha vuelto lenta de verdad, no es ruido.
--
-- Después se añaden hasta 501 clientes, con los mismos datos, para fijar el tope de 500 filas: lo que se corta es lo de menos riesgo (los 125
-- inactivos siguen todos dentro).
begin;

\ir support/harness.psql

select plan(19);

select pg_temp.setup_actors();

insert into public.checkin_templates (id, professional_id, name)
values ('da000000-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'Semanal');

create function pg_temp.lid(p_n integer) returns uuid
language sql immutable as $f$
  select ('e1000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid
$f$;

-- Da de alta a los clientes de la n a la m del profesional `pro_sin_vinculo`, con los datos descritos arriba
create function pg_temp.bulk_clients(p_from integer, p_to integer) returns void
language plpgsql as $f$
declare
  c_pro constant uuid := '33333333-3333-4333-8333-333333333333';
  c_template constant uuid := 'da000000-0000-4000-8000-000000000001';
begin
  -- El trigger que valida la zona horaria busca en pg_timezone_names (unos 30 ms por fila): las zonas de aquí son todas válidas
  alter table public.profiles disable trigger profiles_validate_timezone;
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  )
  select
    '00000000-0000-0000-0000-000000000000', pg_temp.lid(g), 'authenticated', 'authenticated',
    'u' || replace(pg_temp.lid(g)::text, '-', '') || '@evocoach.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
  from generate_series(p_from, p_to) g;

  update public.profiles p
  set role = 'client',
      full_name = 'Cliente ' || lpad(g.n::text, 3, '0'),
      timezone = (array['Europe/Madrid', 'Atlantic/Canary', 'America/Mexico_City', 'America/Argentina/Buenos_Aires'])[1 + g.n % 4]
  from (select n from generate_series(p_from, p_to) n) g
  where p.id = pg_temp.lid(g.n);
  alter table public.profiles enable trigger profiles_validate_timezone;

  perform pg_temp.give_health_consent(variadic array(select pg_temp.lid(g) from generate_series(p_from, p_to) g));
  insert into public.client_links (professional_id, client_id, status, started_at)
  select c_pro, pg_temp.lid(g), 'active', now() - make_interval(days => 30 + g % 300)
  from generate_series(p_from, p_to) g;

  insert into public.client_activity (client_id, last_activity_at, adherence_7d, adherence_computed_at, last_checkin_at)
  select
    pg_temp.lid(g),
    now() - make_interval(hours => case when g % 4 = 0 then 120 else (g * 13) % 48 end),
    case when g % 9 = 0 then null else (g * 7) % 101 end,
    now(),
    now() - interval '3 days'
  from generate_series(p_from, p_to) g;

  -- Los check-ins se insertan ya en su estado final: los triggers que los hacen nacer pendientes se apagan solo mientras dura la carga
  alter table public.checkins disable trigger checkins_prepare;
  insert into public.checkins (client_id, professional_id, template_id, due_on, status, submitted_at, reviewed_at)
  select
    pg_temp.lid(g), c_pro, c_template, current_date - 3 - 7 * k, 'reviewed',
    now() - make_interval(days => 3 + 7 * k), now() - make_interval(days => 2 + 7 * k)
  from generate_series(p_from, p_to) g, generate_series(1, 104) k;
  insert into public.checkins (client_id, professional_id, template_id, due_on, status)
  select pg_temp.lid(g), c_pro, c_template, current_date - 2, 'pending'
  from generate_series(p_from, p_to) g where g % 7 = 0;
  insert into public.checkins (client_id, professional_id, template_id, due_on, status, submitted_at)
  select pg_temp.lid(g), c_pro, c_template, current_date - d, 'submitted', now() - make_interval(days => d - 1)
  from generate_series(p_from, p_to) g, (values (8), (15)) as v(d) where g % 10 = 0;
  alter table public.checkins enable trigger checkins_prepare;
end;
$f$;

select pg_temp.bulk_clients(1, 200);
-- Como en producción, donde el autovacuum ya ha mirado las tablas
analyze public.profiles, public.client_links, public.client_activity, public.checkins;

-- Los datos son los que se dijeron (si no, la medida no mide lo que dice)
select is((select count(*) from public.client_links where professional_id = '33333333-3333-4333-8333-333333333333' and status = 'active'), 200::bigint, '200 clientes vinculados');
select is((select count(*) from public.checkins where professional_id = '33333333-3333-4333-8333-333333333333'), (200 * 104 + 28 + 40)::bigint, '20 800 check-ins revisados, 28 sin contestar y 40 por revisar');

-- La medida ---------------------------------------------------------------------------------------------------
create temp table dash_timings (run integer, ms double precision);
grant all on dash_timings to public;
select pg_temp.act_as('pro_sin_vinculo');
do $t$
declare
  t0 timestamptz;
begin
  for i in 1..60 loop
    t0 := clock_timestamp();
    perform count(*) from public.get_dashboard();
    insert into dash_timings values (i, extract(epoch from clock_timestamp() - t0) * 1000);
  end loop;
end;
$t$;
select pg_temp.act_reset();

select ok(
  (select percentile_disc(0.95) within group (order by ms) from dash_timings) < 300,
  'con 200 clientes el p95 de get_dashboard es menor de 300 ms'
);
select diag(format(
  'get_dashboard con 200 clientes, 60 llamadas: primera %s ms, mediana %s ms, p95 %s ms, máximo %s ms',
  (select round(ms::numeric, 1) from dash_timings where run = 1),
  (select round((percentile_cont(0.5) within group (order by ms))::numeric, 1) from dash_timings),
  (select round((percentile_disc(0.95) within group (order by ms))::numeric, 1) from dash_timings),
  (select round(max(ms)::numeric, 1) from dash_timings)
));

-- Lo que devuelve con 200 clientes -------------------------------------------------------------------------------
select pg_temp.act_as('pro_sin_vinculo');
create temp table dash_out on commit drop as select row_number() over () as rn, d.* from public.get_dashboard() d;
select pg_temp.act_reset();

select is((select count(*) from dash_out), 200::bigint, 'salen los 200 clientes');
select is(
  (select count(*) from dash_out where 'inactive' = any(flags)),
  (select count(*) from generate_series(1, 200) n where n % 4 = 0),
  'los inactivos son los de cinco días sin actividad (cada cuarto cliente)'
);
select is(
  (select count(*) from dash_out where 'low_adherence' = any(flags)),
  (select count(*) from generate_series(1, 200) n where n % 9 <> 0 and (n * 7) % 101 < 50),
  'adherencia baja: la de menos de 50 y con dato'
);
select is(
  (select count(*) from dash_out where adherence_7d is null),
  (select count(*) from generate_series(1, 200) n where n % 9 = 0),
  'sin adherencia: los que no tenían nada planificado'
);
select is(
  (select count(*) from dash_out where 'checkin_overdue' = any(flags)),
  (select count(*) from generate_series(1, 200) n where n % 7 = 0),
  'check-ins sin contestar: los de cada séptimo cliente'
);
select is(
  (select coalesce(sum(checkins_to_review), 0) from dash_out),
  (select count(*) * 2 from generate_series(1, 200) n where n % 10 = 0),
  'check-ins por revisar: dos por cada décimo cliente'
);
select is(
  (select count(*) from dash_out where checkins_overdue + checkins_to_review > 0 and not (checkins_overdue <= 1 and checkins_to_review in (0, 2))),
  0::bigint,
  'ningún cliente cuenta de más: los revisados (2 años) no entran en ninguna cuenta'
);
select ok(
  (select max(rn) filter (where 'inactive' = any(flags)) < min(rn) filter (where not 'inactive' = any(flags)) from dash_out),
  'todos los inactivos van delante de los que no lo están'
);
select ok(
  (select max(rn) filter (where 'low_adherence' = any(flags) and not 'inactive' = any(flags))
        < min(rn) filter (where not 'low_adherence' = any(flags) and not 'inactive' = any(flags)) from dash_out),
  'entre los activos, los de adherencia baja van delante'
);
select ok(
  (select bool_and(a.idle_non_increasing)
   from (
     select days_inactive <= lag(days_inactive) over (order by rn) as idle_non_increasing
     from dash_out
     where 'inactive' = any(flags) and not 'low_adherence' = any(flags) and not 'checkin_overdue' = any(flags)
   ) a
   where a.idle_non_increasing is not null),
  'dentro de un mismo grupo, primero los que más días llevan sin actividad'
);
select is((select count(*) from dash_out where array_length(flags, 1) is null and (checkins_to_review > 0)), 0::bigint, 'quien tiene un check-in por revisar lo lleva en las banderas');

-- Con 500 clientes ----------------------------------------------------------------------------------------------
select pg_temp.bulk_clients(201, 501);
analyze public.profiles, public.client_links, public.client_activity, public.checkins;

select pg_temp.act_as('pro_sin_vinculo');
delete from dash_timings;
do $t$
declare
  t0 timestamptz;
begin
  for i in 1..60 loop
    t0 := clock_timestamp();
    perform count(*) from public.get_dashboard();
    insert into dash_timings values (i, extract(epoch from clock_timestamp() - t0) * 1000);
  end loop;
end;
$t$;
select pg_temp.act_reset();
select ok(
  (select percentile_disc(0.95) within group (order by ms) from dash_timings) < 300,
  'con 501 clientes (el tope de la lista) el p95 sigue por debajo de 300 ms'
);
select diag(format(
  'get_dashboard con 501 clientes, 60 llamadas: primera %s ms, mediana %s ms, p95 %s ms, máximo %s ms',
  (select round(ms::numeric, 1) from dash_timings where run = 1),
  (select round((percentile_cont(0.5) within group (order by ms))::numeric, 1) from dash_timings),
  (select round((percentile_disc(0.95) within group (order by ms))::numeric, 1) from dash_timings),
  (select round(max(ms)::numeric, 1) from dash_timings)
));

select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.get_dashboard()), 500::bigint, 'con 501 clientes salen 500: el tope');
select is(
  (select count(*) from public.get_dashboard() where 'inactive' = any(flags)),
  (select count(*) from generate_series(1, 501) n where n % 4 = 0),
  'y lo que se corta es de lo de menos riesgo: están los 125 inactivos');
select is(
  (select count(*) from public.get_dashboard() where 'checkin_overdue' = any(flags) and not 'inactive' = any(flags)),
  (select count(*) from generate_series(1, 501) n where n % 7 = 0 and n % 4 <> 0),
  'y todos los que tienen un check-in sin contestar (si no son inactivos)'
);
select is(
  (select count(distinct client_id) from public.get_dashboard()), 500::bigint, 'ningún cliente sale repetido'
);

select * from finish();
rollback;

-- Migración 048 (T10.6, ADR 0100): las métricas de producto y la salud de los jobs.
--
-- Todo pasa en la primavera de 2019, con la hora fijada (`p_now`): ni la semilla ni el día en que se ejecuta cambian nada. «Hoy» es el miércoles 12 de junio;
-- la última semana completa empieza el lunes 3. Madrid va 2 h por delante de UTC (1 h hasta el 31 de marzo). Todo se deshace al final.
begin;

\ir support/harness.psql
\ir support/pair_data.psql

select plan(26);

select pg_temp.setup_actors();
delete from public.client_links;
create function pg_temp.at_now() returns timestamptz language sql immutable as $f$ select timestamptz '2019-06-12 10:00:00+00' $f$;
-- c3 retira su permiso, c4 borra su cuenta, c5 cambia de profesional, c6 tiene un registro de cada tipo, c7 acaba de llegar; ed es un profesional que se va y ee, uno que acaba de llegar.
create function pg_temp.person(p_n text) returns uuid language sql immutable as $f$ select ('e0000000-0000-4000-8000-0000000000' || p_n)::uuid $f$;
select pg_temp.new_user(pg_temp.person(n)) from unnest(array['c3', 'c4', 'c5', 'c6', 'c7', 'ed', 'ee']) as n;
update public.profiles set role = 'client' where id in (select pg_temp.person(n) from unnest(array['c3', 'c4', 'c5', 'c6', 'c7']) as n);
update public.profiles set role = 'professional', onboarding_completed_at = '2019-05-28 10:00+00', deleted_at = now() where id = pg_temp.person('ed');
update public.profiles set role = 'professional', onboarding_completed_at = '2019-06-04 10:00+00' where id = pg_temp.person('ee');
insert into public.professional_profiles (user_id, specialties) values (pg_temp.person('ed'), array['nutrition']::public.specialty[]);
select pg_temp.give_health_consent(pg_temp.person(n)) from unnest(array['c3', 'c4', 'c5', 'c6', 'c7']) as n;

-- Un peso que llega al servidor a esa hora.
create sequence pg_temp.days;
create function pg_temp.weighs(p_client uuid, variadic p_at timestamptz[]) returns void language sql as $f$
  insert into public.body_measurements (id, client_id, local_date, type, value, created_at)
  select gen_random_uuid(), p_client, date '2021-01-01' + nextval('pg_temp.days')::integer, 'weight', 70, at from unnest(p_at) as at
$f$;
create function pg_temp.answers(p_client uuid, p_due date, p_submitted timestamptz, p_reviewed timestamptz default null) returns void language plpgsql as $f$
begin
  update public.checkins set status = 'submitted', submitted_at = p_submitted where client_id = p_client and due_on = p_due;
  if p_reviewed is not null then
    update public.checkins set status = 'reviewed', reviewed_at = p_reviewed where client_id = p_client and due_on = p_due;
  end if;
end
$f$;

-- 1. Permisos ----------------------------------------------------------------------------------------------------------------------------------
create temp table metrics as
select p.oid, p.pronamespace, p.prosecdef, p.proconfig from pg_proc p where p.proname in ('weekly_metrics', 'beta_goals', 'job_health');
select is(
  (select count(*) from metrics where pronamespace = 'private'::regnamespace and not prosecdef and proconfig = array['search_path=""']), 3::bigint,
  'las tres están en private, sin privilegios propios y con search_path vacío'
);
select is(
  (select count(*) from metrics m cross join unnest(array['anon', 'authenticated', 'service_role']) as r where has_function_privilege(r, m.oid, 'execute')),
  0::bigint, 'ningún rol de la API las ejecuta'
);

-- 2. Lo que pasa esa primavera ------------------------------------------------------------------------------------------------------------------
-- Pro A llega justo al empezar la semana del 27 de mayo (medianoche en Madrid) y Pro B un segundo antes de que acabe.
update public.profiles set onboarding_completed_at = '2019-05-26 22:00:00+00' where id = pg_temp.actor('pro_a');
update public.profiles set onboarding_completed_at = '2019-06-02 21:59:59+00' where id = pg_temp.actor('pro_b');
update public.profiles set onboarding_completed_at = '2019-03-18 09:00:00+00' where id = pg_temp.actor('pro_sin_vinculo');
update public.profiles set onboarding_completed_at = '2019-05-06 09:00:00+00' where id = pg_temp.actor('cli_a');

insert into public.client_links (professional_id, client_id, status, started_at, ended_at) values
  (pg_temp.actor('pro_sin_vinculo'), pg_temp.person('c5'), 'ended', '2019-04-30 10:00+00', '2019-05-05 22:00:00+00'),
  (pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'active', '2019-05-06 10:00+00', null),
  (pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'active', '2019-05-06 10:00+00', null),
  (pg_temp.actor('pro_a'), pg_temp.person('c3'), 'active', '2019-05-06 10:00+00', null),
  (pg_temp.actor('pro_a'), pg_temp.person('c4'), 'active', '2019-05-06 10:00+00', null),
  (pg_temp.actor('pro_b'), pg_temp.person('c5'), 'active', '2019-05-14 10:00+00', null),
  (pg_temp.actor('pro_sin_vinculo'), pg_temp.person('c6'), 'active', '2019-03-18 10:00+00', null),
  (pg_temp.actor('pro_b'), pg_temp.person('c7'), 'active', '2019-06-04 10:00+00', null);

-- c6: un registro de cada tipo, cada uno en una semana; el entreno y la foto llegan justo al empezar la suya, antes y después del cambio de hora.
select pg_temp.seed_pair(1, pg_temp.actor('pro_sin_vinculo'), pg_temp.person('c6'));
update public.profiles set deleted_at = null where id in (pg_temp.actor('pro_sin_vinculo'), pg_temp.person('c6'));
update public.meal_completions set created_at = '2019-03-19 10:00+00' where id = pg_temp.id('b2', 1);
update public.workout_logs set created_at = '2019-03-24 23:00+00' where id = pg_temp.id('b3', 1);
update public.progress_photos set created_at = '2019-03-31 22:00+00' where id = pg_temp.id('c0', 1);
update public.body_measurements set created_at = '2019-04-10 10:00+00' where id = pg_temp.id('b5', 1);

insert into public.checkin_templates (id, professional_id, name)
values (pg_temp.id('f1', 1), pg_temp.actor('pro_a'), 'A'), (pg_temp.id('f1', 2), pg_temp.actor('pro_b'), 'B'), (pg_temp.id('f1', 3), pg_temp.actor('pro_sin_vinculo'), 'C');
insert into public.checkins (client_id, professional_id, template_id, due_on)
select l.client_id, l.professional_id, t.id, d.due_on
from (values
  (pg_temp.person('c6'), date '2019-04-16'), (pg_temp.actor('cli_b'), '2019-05-10'), (pg_temp.actor('cli_a'), '2019-05-19'), (pg_temp.actor('cli_a'), '2019-05-20'),
  (pg_temp.actor('cli_a'), '2019-06-03'), (pg_temp.actor('cli_b'), '2019-06-09'), (pg_temp.actor('cli_a'), '2019-06-10'), (pg_temp.person('c4'), '2019-06-04')
) as d (client_id, due_on)
join public.client_links l on l.client_id = d.client_id and l.status = 'active'
join public.checkin_templates t on t.professional_id = l.professional_id and t.id::text like 'f1%';
select pg_temp.answers(pg_temp.person('c6'), '2019-04-16', '2019-04-16 10:00+00');
select pg_temp.answers(pg_temp.actor('cli_b'), '2019-05-10', '2019-05-10 10:00+00', '2019-05-15 10:00+00');
select pg_temp.answers(pg_temp.actor('cli_a'), '2019-05-20', '2019-05-21 10:00+00', '2019-05-21 11:00+00');
select pg_temp.answers(pg_temp.actor('cli_a'), '2019-06-03', '2019-06-05 10:00+00');

-- cli-a registra en el último segundo de sus 48 horas y en el primero de su cuarta semana; cli-b, siempre un instante fuera.
select pg_temp.weighs(pg_temp.actor('cli_a'), '2019-05-08 09:59:59+00', '2019-05-27 10:00:00+00');
select pg_temp.weighs(pg_temp.actor('cli_b'), '2019-05-06 09:59:59+00', '2019-05-08 10:00:00+00', '2019-05-27 09:59:59+00', '2019-06-03 10:00:00+00');
select pg_temp.weighs(pg_temp.person(n), '2019-04-23 10:00+00', '2019-05-07 10:00+00', '2019-05-28 10:00+00') from unnest(array['c3', 'c4']) as n;
-- c5, antes de tener profesional, en sus dos primeros días y cuando ya no lo tiene; c7 no registra nada nunca.
select pg_temp.weighs(pg_temp.person('c5'), '2019-04-23 10:00+00', '2019-05-01 10:00+00', '2019-05-06 12:00+00');

-- Lo que hacen los profesionales: crear un plan, publicarlo (Pro A, un segundo antes de sus 7 días; Pro B, justo al cumplirlos) e invitar.
insert into public.plans (professional_id, client_id, kind, name, status, created_at, published_at) values
  (pg_temp.actor('pro_a'), null, 'diet', 'Plantilla', 'draft', '2019-04-23 10:00+00', null),
  (pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'diet', 'A', 'active', '2019-01-01', '2019-06-02 21:59:58+00'),
  (pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'diet', 'B', 'active', '2019-01-01', '2019-06-09 21:59:59+00'),
  (pg_temp.actor('pro_sin_vinculo'), pg_temp.person('c6'), 'diet', 'C', 'archived', '2019-01-01', '2019-05-22 10:00+00'),
  (pg_temp.person('ed'), null, 'diet', 'Plantilla', 'draft', '2019-04-23 10:00+00', null);
insert into public.invitations (professional_id, code, created_at, expires_at)
values (pg_temp.actor('pro_b'), 'MNPQ2345', '2019-05-02 10:00+00', '2019-05-09 10:00+00');

insert into public.consents (user_id, purpose, granted, policy_version, source) values (pg_temp.person('c3'), 'health_data', false, '0.1', 'settings');
update public.profiles set deleted_at = now() where id = pg_temp.person('c4');

-- 3. Semana a semana ------------------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select * from private.weekly_metrics(12, pg_temp.at_now()) $$,
  $$ values
    --     semana    vincul. activos  pros  llegan publican llegan 48 h  sem. 4 tocan contestan
    (date '2019-06-03',    5,      2,    2,     1,    null,     1,    0,   null,    2,    1),
    (date '2019-05-27',    4,      2,    2,     2,       1,     0,    0,   null,    0,    0),
    (date '2019-05-20',    4,      1,    2,     0,       0,     0,    0,   null,    1,    1),
    (date '2019-05-13',    4,      0,    1,     0,       0,     0,    0,   null, null, null),
    (date '2019-05-06',    3,      3,    2,     0,       0,     2,    1,      1, null, null),
    (date '2019-04-29',    2,      1,    2,     0,       0,     1,    1,      0, null, null),
    (date '2019-04-22',    1,      1,    1,     0,       0,     0,    0,      0, null, null),
    (date '2019-04-15',    1,      1,    1,     0,       0,     0,    0,      0, null, null),
    (date '2019-04-08',    1,      1,    1,     0,       0,     0,    0,      0, null, null),
    (date '2019-04-01',    1,      1,    1,     0,       0,     0,    0,      0, null, null),
    (date '2019-03-25',    1,      1,    1,     0,       0,     0,    0,      0, null, null),
    (date '2019-03-18',    1,      1,    1,     1,       0,     1,    1,      1, null, null) $$,
  'cada semana cuenta lo suyo, sin quien retiró su permiso ni quien se está yendo'
);
create function pg_temp.first_week(p_now timestamptz) returns date language sql as $f$ select max(week) from private.weekly_metrics(12, p_now) $f$;
select is(pg_temp.first_week('2019-06-09 21:59:59+00'), date '2019-05-27', 'el domingo a las 23:59 en Madrid, la semana en curso aún no sale');
select is(pg_temp.first_week('2019-06-09 22:00:00+00'), date '2019-06-03', 'el lunes a las 0:00, sí');
select is((select count(*) from private.weekly_metrics(3, pg_temp.at_now())), 3::bigint, 'salen las semanas que se piden');
select is((select count(*) from private.weekly_metrics(p_now => pg_temp.at_now())), 12::bigint, 'y doce si no se dice');

-- Un plazo que aún corre para alguien de la semana es un nulo, no un cero.
create function pg_temp.of_week(p_week date, p_now timestamptz) returns setof integer language sql as $f$
  select unnest(array[w.published_in_7_days, w.recorded_in_48_hours, w.recorded_in_week_4]) from private.weekly_metrics(12, p_now) w where w.week = p_week
$f$;
select results_eq($$ select pg_temp.of_week('2019-06-03', '2019-06-11 21:59:59+00') $$, $$ values (null::integer), (null), (null) $$, 'las 48 horas de la última semana aún corren');
select results_eq($$ select pg_temp.of_week('2019-06-03', '2019-06-11 22:00:00+00') $$, $$ values (null::integer), (0), (null) $$, 'y se cierran a los dos días');
select results_eq($$ select pg_temp.of_week('2019-05-27', '2019-06-09 22:00:00+00') $$, $$ values (1), (0), (null) $$, 'los 7 días para publicar, a la semana');
select results_eq($$ select pg_temp.of_week('2019-05-06', '2019-06-09 21:59:59+00') $$, $$ values (0), (1), (null) $$, 'y la cuarta semana, a los 28 días: un segundo antes');
select results_eq($$ select pg_temp.of_week('2019-05-06', '2019-06-09 22:00:00+00') $$, $$ values (0), (1), (1) $$, 'y en punto');

-- Los check-ins sin contestar se borran a los 28 días: una semana se cuenta mientras no haya podido perder ninguno.
select results_eq(
  $$ select week, checkins_due, checkins_answered from private.weekly_metrics(5, '2019-06-10 08:00+00') $$,
  $$ values (date '2019-06-03', 2, 1), ('2019-05-27', 0, 0), ('2019-05-20', 1, 1), ('2019-05-13', 1, 0), ('2019-05-06', null, null) $$,
  'un lunes caben cuatro semanas'
);

-- 4. Los objetivos ------------------------------------------------------------------------------------------------------------------------------------
update public.client_activity set adherence_7d = null;
insert into public.client_activity as a (client_id, adherence_7d)
values (pg_temp.actor('cli_a'), 80), (pg_temp.actor('cli_b'), 60), (pg_temp.person('c5'), 50), (pg_temp.person('c6'), 71), (pg_temp.person('c3'), 0), (pg_temp.person('c4'), 0), (pg_temp.person('c7'), null)
on conflict (client_id) do update set adherence_7d = excluded.adherence_7d;
select results_eq(
  $$ select * from private.beta_goals(pg_temp.at_now()) $$,
  $$ values
    ('professionals_publishing_in_7_days', 33.3, 70, false, 1, 3),
    ('clients_recording_in_48_hours', 60.0, 60, true, 3, 5),
    ('clients_recording_in_week_4', 50.0, 60, false, 2, 4),
    ('checkins_answered', 66.7, 60, true, 2, 3),
    ('active_professionals', 2, 5, false, null, null),
    ('linked_clients', 5, 25, false, null, null),
    ('average_adherence', null, null, null, null, 4) $$,
  'cada objetivo con lo conseguido; la adherencia, no: con cuatro clientes sería casi la de cada uno'
);
select results_eq(
  $$ select reached, total from private.beta_goals('2019-06-10 08:00+00') where goal = 'clients_recording_in_48_hours' $$, $$ values (3, 4) $$,
  'quien aún está en plazo no baja el porcentaje'
);
insert into public.client_activity as a (client_id, adherence_7d) values (pg_temp.person('c7'), 0) on conflict (client_id) do update set adherence_7d = 0;
select results_eq(
  $$ select value, total from private.beta_goals(pg_temp.at_now()) where goal = 'average_adherence' $$, $$ values (52.2, 5) $$, 'con cinco, la media, sin quien no cuenta'
);
update public.client_links set status = 'ended', ended_at = '2019-06-11' where client_id = pg_temp.person('c7') and status = 'active';
select results_eq(
  $$ select value, total from private.beta_goals(pg_temp.at_now()) where goal = 'average_adherence' $$, $$ values (null::numeric, 4) $$, 'ni quien ya no tiene profesional'
);
select results_eq(
  $$ select goal, value, met, total from private.beta_goals('2024-01-10 10:00+00') where goal not in ('linked_clients', 'average_adherence') $$,
  $$ values
    ('professionals_publishing_in_7_days', null::numeric, null::boolean, 0), ('clients_recording_in_48_hours', null, null, 0),
    ('clients_recording_in_week_4', null, null, 0), ('checkins_answered', null, null, 0), ('active_professionals', 0, false, null) $$,
  'sin nadie nuevo no hay porcentaje, y no es un cero'
);

-- 5. Los jobs ---------------------------------------------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(j.jobname, ', ' order by j.jobname), '') from cron.job j
   left join pg_proc p on p.pronamespace = 'private'::regnamespace and p.proname = substring(j.command from 'private\.(\w+)\(')
   where p.prosrc is null or strpos(p.prosrc, '''' || replace(j.jobname, '-', '_') || '''') = 0),
  '', 'el latido de cada job se llama como él: si no, job_health diría siempre «never»'
);
select is((select count(*) from private.job_health()), (select count(*) from cron.job), 'salen todos los jobs');

delete from private.job_runs;
create function pg_temp.beats(p_job text, p_ago interval, p_failed integer default 0) returns void language sql as $f$
  insert into private.job_runs (job, last_run_at, last_count, last_failed, runs) values (p_job, pg_temp.at_now() - p_ago, 0, p_failed, 1)
  on conflict (job) do update set last_run_at = excluded.last_run_at, last_failed = excluded.last_failed
$f$;
create function pg_temp.health(p_job text) returns text language sql as $f$ select status from private.job_health(pg_temp.at_now()) where job = p_job $f$;
select is(pg_temp.health('retention'), 'never', 'uno que nunca ha corrido');
select pg_temp.beats('send_push', '2 hours');
select pg_temp.beats('delete_account', '2 hours 1 second');
select pg_temp.beats('retention', '26 hours');
select pg_temp.beats('purge_orphans', '26 hours 1 second');
select is(pg_temp.health('send-push') || ' ' || pg_temp.health('delete-account'), 'ok late', 'los de cada hora o menos pueden callar dos horas');
select is(pg_temp.health('retention') || ' ' || pg_temp.health('purge-orphans'), 'ok late', 'y los diarios, veintiséis');
select pg_temp.beats('retention', '1 hour', 1);
select pg_temp.beats('purge_orphans', '3 days', 1);
select is(pg_temp.health('retention') || ' ' || pg_temp.health('purge-orphans'), 'failing late', 'uno que falla se distingue de uno que calla');
select cron.alter_job((select jobid from cron.job where jobname = 'purge-orphans'), active := false);
select is(pg_temp.health('purge-orphans'), 'off', 'y de uno desactivado');
select results_eq(
  $$ select schedule, last_run_at from private.job_health(pg_temp.at_now()) where job = 'retention' $$, $$ values ('23 4 * * *', timestamptz '2019-06-12 09:00+00') $$,
  'con su horario y su última pasada'
);

select * from finish();
rollback;

-- Migración 026 (T7.8): el job de pg_cron que crea cada semana el check-in de cada cliente y encola su aviso.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta prueba se monta
-- aquí (como postgres) y todo se deshace al final de la transacción. El job se prueba llamando a `private.create_due_checkins(p_now)` con un
-- instante fijo (y no esperando al reloj): cada caso dice la hora local que representa.
--   plantillas: c4…01 'Semanal' de pro-a (una pregunta vigente y una archivada) · c4…02 de pro-a SIN preguntas · c4…03 de pro-a con una
--               pregunta ARCHIVADA nada más · c4…04 de pro-b (una pregunta vigente)
-- Calendario de referencia: 2026-12-14 es lunes.
begin;

\ir support/harness.psql

select plan(63);

select pg_temp.setup_actors();

insert into public.checkin_templates (id, professional_id, name)
values
  ('c4000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Semanal'),
  ('c4000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Sin preguntas'),
  ('c4000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'Solo archivadas'),
  ('c4000000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', 'De pro-b');

insert into public.checkin_questions (id, template_id, position, type, label, help, required, config, archived_at)
values
  ('c5000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000001', 0, 'scale', '¿Cómo te sientes?', null, true, '{}', null),
  ('c5000000-0000-4000-8000-000000000002', 'c4000000-0000-4000-8000-000000000001', 1, 'text', 'Pregunta antigua', null, false, '{}', now()),
  ('c5000000-0000-4000-8000-000000000003', 'c4000000-0000-4000-8000-000000000003', 0, 'text', 'Archivada', null, false, '{}', now()),
  ('c5000000-0000-4000-8000-000000000004', 'c4000000-0000-4000-8000-000000000004', 0, 'yes_no', '¿Has entrenado?', null, false, '{}', null);

-- Una pasada del job a una hora dada: «creados/fallidos»
create function pg_temp.pass(p_now timestamptz) returns text
language sql as $f$
  select c.created || '/' || c.failed from private.create_due_checkins(p_now) c
$f$;

-- Asigna (o, con plantilla nula, quita) el check-in de un cliente: como los escribe la RPC de T7.7, pero sin pasar por ella
create function pg_temp.assign(p_client text, p_template uuid, p_weekday smallint) returns void
language sql as $f$
  update public.client_links
  set checkin_template_id = p_template, checkin_weekday = p_weekday
  where client_id = pg_temp.actor(p_client)
$f$;

create function pg_temp.set_tz(p_client text, p_tz text) returns void
language sql as $f$
  update public.profiles set timezone = p_tz where id = pg_temp.actor(p_client)
$f$;

-- Los días de los check-ins de un cliente, «2026-12-14,2026-12-21»
create function pg_temp.due_days(p_client text) returns text
language sql stable as $f$
  select coalesce(string_agg(due_on::text, ',' order by due_on), '')
  from public.checkins where client_id = pg_temp.actor(p_client)
$f$;

-- Nadie tiene nada asignado salvo lo que cada caso monta
select pg_temp.assign('cli_a', null, null);
select pg_temp.assign('cli_b', null, null);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('private', 'create_due_checkins', array['timestamp with time zone'], 'existe private.create_due_checkins');
select has_function('private', 'run_checkin_job', array[]::text[], 'existe private.run_checkin_job');
select has_table('private', 'job_runs', 'existe private.job_runs');
select has_extension('pg_cron', 'pg_cron está instalado');

-- EXECUTE: nadie de la API (el job lo ejecuta postgres, su dueño)
select results_eq(
  $$
    select p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname in ('create_due_checkins', 'run_checkin_job')
    order by 1
  $$,
  $$
    values
      ('create_due_checkins', false, false, false),
      ('run_checkin_job', false, false, false)
  $$,
  'create_due_checkins y run_checkin_job no las ejecuta ningún rol de la API'
);

select is(
  (select relrowsecurity from pg_class where oid = 'private.job_runs'::regclass),
  true,
  'private.job_runs tiene RLS activado'
);
select is(
  (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) as r
   where has_table_privilege(r, 'private.job_runs', 'select,insert,update,delete')),
  0::bigint,
  'private.job_runs no la toca ningún rol de la API'
);

-- Programado cada 15 minutos con el nombre acordado, activo y a nombre de postgres
select results_eq(
  $$ select schedule::text collate "default", command::text collate "default", active, username::text collate "default"
     from cron.job where jobname = 'create-due-checkins' $$,
  $$ values ('*/15 * * * *', 'select private.run_checkin_job()', true, 'postgres') $$,
  'el job create-due-checkins corre cada 15 minutos'
);

select pg_temp.act_as('cli_a');
select throws_ok($$select private.create_due_checkins()$$, '42501', null, 'un usuario autenticado no ejecuta create_due_checkins');
select throws_ok($$select private.run_checkin_job()$$, '42501', null, 'un usuario autenticado no ejecuta run_checkin_job');
select pg_temp.act_as('service_role');
select throws_ok($$select private.create_due_checkins()$$, '42501', null, 'service_role no ejecuta create_due_checkins');
select pg_temp.act_as('anon');
select throws_ok($$select private.run_checkin_job()$$, '42501', null, 'anon no ejecuta run_checkin_job');
select pg_temp.act_reset();

-- La hora: desde las 08:00 locales del cliente ------------------------------------------------------------------------
-- cli-a, lunes, Madrid (invierno: UTC+1)
select pg_temp.assign('cli_a', 'c4000000-0000-4000-8000-000000000001', 1::smallint);

select is(pg_temp.pass('2026-12-14 06:59:00+00'), '0/0', 'Madrid, lunes 07:59 locales: todavía no toca');
select is(pg_temp.pass('2026-12-14 07:00:00+00'), '1/0', 'Madrid, lunes 08:00 locales: se crea');

select results_eq(
  $$ select client_id::text collate "default", professional_id::text collate "default", template_id::text collate "default",
            due_on::text collate "default", status::text collate "default"
     from public.checkins where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111',
             'c4000000-0000-4000-8000-000000000001', '2026-12-14', 'pending') $$,
  'el check-in es del cliente, de su profesional y de su plantilla, del día local y pendiente'
);

select results_eq(
  $$ select n.kind::text collate "default", n.payload, n.dedupe_key collate "default", n.scheduled_for, n.status::text collate "default"
     from public.notifications n where n.user_id = '44444444-4444-4444-8444-444444444444' and n.kind = 'checkin_due' $$,
  $$ select 'checkin_due', jsonb_build_object('checkin_id', c.id), 'checkin_due:' || c.id::text,
            timestamptz '2026-12-14 07:00:00+00', 'queued'
     from public.checkins c where c.client_id = '44444444-4444-4444-8444-444444444444' $$,
  'el aviso checkin_due va al cliente, solo con el id del check-in, en cola y con su clave de deduplicación'
);

-- Quién lo ve (la RLS de siempre): el cliente su check-in y su aviso; su profesional el check-in; nadie más
select pg_temp.act_as('cli_a');
select is((select count(*) from public.checkins), 1::bigint, 'el cliente ve su check-in');
select is(
  (select count(*) from public.notifications where kind = 'checkin_due'),
  1::bigint,
  'el cliente ve su aviso de check-in'
);
select pg_temp.act_as('pro_a');
select is((select count(*) from public.checkins), 1::bigint, 'su profesional ve el check-in');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.checkins), 0::bigint, 'otro profesional no ve nada');
select pg_temp.act_reset();

select is(pg_temp.pass('2026-12-14 07:15:00+00'), '0/0', 'otra pasada 15 minutos después no duplica');
select is(pg_temp.pass('2026-12-14 22:59:00+00'), '0/0', 'ni a las 23:59 locales del mismo día');
select is(
  (select count(*) from public.checkins where client_id = pg_temp.actor('cli_a'))::text
    || '/' || (select count(*) from public.notifications where user_id = pg_temp.actor('cli_a'))::text,
  '1/1',
  'un solo check-in y un solo aviso tras varias pasadas'
);
select is(pg_temp.pass('2026-12-15 07:00:00+00'), '0/0', 'el martes (otro día de la semana) no se crea');
select is(pg_temp.pass('2026-12-13 07:00:00+00'), '0/0', 'el domingo tampoco');

-- Una pasada perdida se recupera el mismo día: lunes 21 a las 23:59 locales todavía se crea; a las 00:00 del martes, ya no
select is(pg_temp.pass('2026-12-21 22:59:00+00'), '1/0', 'si no se creó antes, se crea hasta el final del día local');
select is(pg_temp.pass('2026-12-21 23:00:00+00'), '0/0', 'a las 00:00 del martes local ya no es lunes');

-- Cambios de hora de Madrid: el desfase es el de ESE día (CEST = UTC+2, CET = UTC+1)
select is(pg_temp.pass('2026-07-06 05:59:00+00'), '0/0', 'Madrid en verano, lunes 07:59 locales: todavía no');
select is(pg_temp.pass('2026-07-06 06:00:00+00'), '1/0', 'Madrid en verano, lunes 08:00 locales (06:00 UTC): se crea');
select pg_temp.assign('cli_a', 'c4000000-0000-4000-8000-000000000001', 7::smallint);
select is(pg_temp.pass('2026-03-29 05:59:00+00'), '0/0', 'domingo del cambio a verano, 07:59 locales: todavía no');
select is(pg_temp.pass('2026-03-29 06:00:00+00'), '1/0', 'domingo del cambio a verano, 08:00 locales ya con UTC+2: se crea');
select is(pg_temp.pass('2026-10-25 06:59:00+00'), '0/0', 'domingo del cambio a invierno, 07:59 locales: todavía no');
select is(pg_temp.pass('2026-10-25 07:00:00+00'), '1/0', 'domingo del cambio a invierno, 08:00 locales ya con UTC+1: se crea');

-- Otras zonas: el día y la hora son los del cliente, no los de UTC ------------------------------------------------------
select pg_temp.assign('cli_a', null, null);
select pg_temp.assign('cli_b', 'c4000000-0000-4000-8000-000000000004', 1::smallint);
select pg_temp.set_tz('cli_b', 'Pacific/Auckland');

-- Auckland en diciembre es UTC+13: el lunes 14 a las 08:00 locales es el domingo 13 a las 19:00 UTC
select is(pg_temp.pass('2026-12-13 18:59:00+00'), '0/0', 'Auckland, lunes 07:59 locales (aún domingo en UTC): todavía no');
select is(pg_temp.pass('2026-12-13 19:00:00+00'), '1/0', 'Auckland, lunes 08:00 locales (domingo en UTC): se crea');
select results_eq(
  $$ select due_on::text collate "default", professional_id::text collate "default", template_id::text collate "default"
     from public.checkins where client_id = '55555555-5555-4555-8555-555555555555' $$,
  $$ values ('2026-12-14', '22222222-2222-4222-8222-222222222222', 'c4000000-0000-4000-8000-000000000004') $$,
  'el día del check-in es el local (lunes 14), aunque en UTC fuera domingo 13'
);

-- Calcuta es UTC+5:30: el lunes 28 a las 08:00 locales son las 02:30 UTC; la rejilla del job es de 15 minutos
select pg_temp.set_tz('cli_b', 'Asia/Kolkata');
select is(pg_temp.pass('2026-12-28 02:29:00+00'), '0/0', 'Calcuta, lunes 07:59 locales: todavía no');
select is(pg_temp.pass('2026-12-28 02:45:00+00'), '1/0', 'Calcuta, lunes 08:15 locales (primera pasada desde las 08:00): se crea');

-- Quién no recibe nada --------------------------------------------------------------------------------------------------
-- Siempre el mismo instante: lunes 2027-01-04, 08:00 en Madrid. El caso base (cli-a, plantilla con preguntas) se crea; cada caso cambia UNA cosa.
select pg_temp.assign('cli_b', null, null);
select pg_temp.set_tz('cli_a', 'Europe/Madrid');

select pg_temp.assign('cli_a', 'c4000000-0000-4000-8000-000000000002', 1::smallint);
select is(pg_temp.pass('2027-01-04 07:00:00+00'), '0/0', 'una plantilla sin preguntas no envía un formulario vacío');
select pg_temp.assign('cli_a', 'c4000000-0000-4000-8000-000000000003', 1::smallint);
select is(pg_temp.pass('2027-01-04 07:00:00+00'), '0/0', 'una plantilla con solo preguntas archivadas tampoco');

-- Una plantilla archivada con la asignación aún puesta (el trigger de la 025 la suelta; aquí se apaga para probar la defensa del job)
select pg_temp.assign('cli_a', 'c4000000-0000-4000-8000-000000000001', 1::smallint);
alter table public.checkin_templates disable trigger checkin_templates_release_assignments;
update public.checkin_templates set archived_at = now() where id = 'c4000000-0000-4000-8000-000000000001';
select is(pg_temp.pass('2027-01-04 07:00:00+00'), '0/0', 'una plantilla archivada, aunque siga asignada, no crea nada');
update public.checkin_templates set archived_at = null where id = 'c4000000-0000-4000-8000-000000000001';
alter table public.checkin_templates enable trigger checkin_templates_release_assignments;

update public.profiles set deleted_at = now() where id = pg_temp.actor('cli_a');
select is(pg_temp.pass('2027-01-04 07:00:00+00'), '0/0', 'un cliente con la cuenta marcada como borrada no recibe nada');
update public.profiles set deleted_at = null where id = pg_temp.actor('cli_a');

update public.client_links set checkin_weekday = null where client_id = pg_temp.actor('cli_a');
select is(pg_temp.pass('2027-01-04 07:00:00+00'), '0/0', 'una plantilla sin día no crea nada');
select pg_temp.assign('cli_a', null, 1::smallint);
select is(pg_temp.pass('2027-01-04 07:00:00+00'), '0/0', 'un día sin plantilla no crea nada');
select pg_temp.assign('cli_a', null, null);
select is(pg_temp.pass('2027-01-04 07:00:00+00'), '0/0', 'sin nada asignado no se crea nada');

-- Control: con todo restaurado, el caso base sí se crea (los ceros de arriba son por cada condición, no por un resto del fixture)
select pg_temp.assign('cli_a', 'c4000000-0000-4000-8000-000000000001', 1::smallint);
select is(pg_temp.pass('2027-01-04 07:00:00+00'), '1/0', 'restaurado todo, el caso base se crea');

-- Una fila rota no bloquea a las demás --------------------------------------------------------------------------------------
-- Los dos clientes (de profesionales distintos) con lunes a las 08:00 de Madrid. Un disparador de prueba hace fallar SOLO la fila de cli-a.
select pg_temp.set_tz('cli_b', 'Europe/Madrid');
select pg_temp.assign('cli_a', 'c4000000-0000-4000-8000-000000000001', 1::smallint);
select pg_temp.assign('cli_b', 'c4000000-0000-4000-8000-000000000004', 1::smallint);

create function pg_temp.boom_for_cli_a() returns trigger
language plpgsql as $f$
begin
  if coalesce(to_jsonb(new) ->> 'client_id', to_jsonb(new) ->> 'user_id')::uuid = pg_temp.actor('cli_a') then
    raise exception 'boom' using errcode = 'P0001';
  end if;
  return new;
end;
$f$;

create trigger zz_boom before insert on public.checkins
for each row execute function pg_temp.boom_for_cli_a();
select is(
  pg_temp.pass('2027-01-18 07:00:00+00'), '1/1',
  'si falla la fila de un cliente, la del otro se crea y el fallo se cuenta'
);
select is(
  (select count(*) from public.checkins where client_id = pg_temp.actor('cli_a') and due_on = date '2027-01-18'),
  0::bigint,
  'la fila que falló no deja nada a medias'
);
select is(pg_temp.due_days('cli_b'), '2026-12-14,2026-12-28,2027-01-18', 'la otra sí tiene su check-in');
drop trigger zz_boom on public.checkins;
select is(pg_temp.pass('2027-01-18 07:00:00+00'), '1/0', 'en la pasada siguiente se recupera la que había fallado');

-- Si falla el aviso, el check-in de esa fila se deshace con él: no hay check-in sin aviso
create trigger zz_boom before insert on public.notifications
for each row execute function pg_temp.boom_for_cli_a();
select is(pg_temp.pass('2027-01-25 07:00:00+00'), '1/1', 'si falla el aviso de un cliente, el del otro se crea y el fallo se cuenta');
select is(
  (select count(*) from public.checkins where client_id = pg_temp.actor('cli_a') and due_on = date '2027-01-25'),
  0::bigint,
  'sin aviso no queda el check-in de esa fila (van en la misma transacción)'
);
drop trigger zz_boom on public.notifications;
select is(pg_temp.pass('2027-01-25 07:00:00+00'), '1/0', 'y en la pasada siguiente se crea con su aviso');
select is(
  (select count(*) from public.notifications n
   join public.checkins c on n.dedupe_key = 'checkin_due:' || c.id::text and n.user_id = c.client_id
   where n.kind = 'checkin_due' and c.client_id in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'))),
  (select count(*) from public.checkins where client_id in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'))),
  'cada check-in tiene su aviso'
);
select is(
  (select count(*) from public.notifications where kind = 'checkin_due' and user_id in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'))),
  (select count(*) from public.checkins where client_id in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'))),
  'y ningún aviso de más'
);

-- El latido ------------------------------------------------------------------------------------------------------------------
-- Una pasada con el reloj real. El job de verdad (cada 15 minutos) ya pudo dejar su fila en esta base: se parte de cero para probar los dos
-- caminos, el de la primera pasada (inserta) y el de las siguientes (actualiza).
delete from private.job_runs where job = 'create_due_checkins';
select pg_temp.assign('cli_a', null, null);
select pg_temp.assign('cli_b', null, null);

select private.run_checkin_job();
select results_eq(
  $$ select last_count, last_failed, last_run_at = now(), runs from private.job_runs where job = 'create_due_checkins' $$,
  $$ values (0, 0, true, 1::bigint) $$,
  'la primera pasada crea su fila: sin nada que crear, ceros, la hora de ahora y una pasada'
);

update private.job_runs
set last_run_at = now() - interval '1 day', last_count = 5, last_failed = 5, runs = 7
where job = 'create_due_checkins';
select private.run_checkin_job();
select results_eq(
  $$ select last_count, last_failed, last_run_at = now(), runs from private.job_runs where job = 'create_due_checkins' $$,
  $$ values (0, 0, true, 8::bigint) $$,
  'las siguientes pasadas actualizan la fila: nuevas cuentas, la hora de ahora y una pasada más'
);

-- Una zona en la que ahora son las 12 y el día de la semana de allí
create function pg_temp.eligible_now(p_client text, p_template uuid) returns void
language plpgsql as $f$
declare
  v_shift integer := 12 - extract(hour from (now() at time zone 'UTC'))::integer;
  v_tz text := case when v_shift = 0 then 'Etc/GMT'
                    else 'Etc/GMT' || case when v_shift > 0 then '-' else '+' end || abs(v_shift)::text end;
begin
  update public.profiles set timezone = v_tz where id = pg_temp.actor(p_client);
  update public.client_links
  set checkin_template_id = p_template,
      checkin_weekday = extract(isodow from (now() at time zone v_tz))::smallint
  where client_id = pg_temp.actor(p_client);
end;
$f$;

delete from public.checkins where client_id = pg_temp.actor('cli_a');
select pg_temp.eligible_now('cli_a', 'c4000000-0000-4000-8000-000000000001');
select private.run_checkin_job();
select results_eq(
  $$ select last_count, last_failed, runs from private.job_runs where job = 'create_due_checkins' $$,
  $$ values (1, 0, 9::bigint) $$,
  'una pasada con un check-in creado lo cuenta y suma otra pasada'
);
select is(
  (select count(*) from public.checkins c join public.profiles p on p.id = c.client_id
   where c.client_id = pg_temp.actor('cli_a') and c.due_on = (now() at time zone p.timezone)::date),
  1::bigint,
  'con el reloj real, el check-in es del día local del cliente'
);

select throws_ok(
  $$ insert into private.job_runs (job, last_run_at) values ('Mal Nombre', now()) $$,
  '23514', null, 'el nombre de un job es un identificador en minúsculas'
);
select throws_ok(
  $$ insert into private.job_runs (job, last_run_at, last_count) values ('otro_job', now(), -1) $$,
  '23514', null, 'las cuentas del latido no son negativas'
);

-- Un vínculo terminado ya no recibe check-ins (con la asignación todavía puesta: `end_link` no la quita) --------------------
select pg_temp.set_tz('cli_a', 'Europe/Madrid');
select pg_temp.assign('cli_a', 'c4000000-0000-4000-8000-000000000001', 1::smallint);
update public.client_links
set status = 'ended', ended_at = now(), ended_by = client_id
where client_id = pg_temp.actor('cli_a');
select is(
  (select checkin_template_id::text from public.client_links where client_id = pg_temp.actor('cli_a')),
  'c4000000-0000-4000-8000-000000000001',
  'el vínculo terminado conserva su asignación'
);
select is(pg_temp.pass('2027-02-01 07:00:00+00'), '0/0', 'con el vínculo terminado no se crea nada');

select * from finish();

rollback;

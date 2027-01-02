-- Migración 050 (T9.1, ADR 0113): denunciar a la otra persona del vínculo, atender las denuncias y que se sepa que hay una.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo se deshace al final.
begin;

\ir support/harness.psql

select plan(44);

select pg_temp.setup_actors();
delete from private.content_reports;
-- Lo que hay, con los nombres de la prueba: de quién, a quién, por qué, qué dice y con qué foto.
create function pg_temp.reports() returns table (who text, whom text, reason text, details text, photo text) language sql as $f$
  select a.full_name, b.full_name, r.reason::text, r.details, left(r.photo_id::text, 2)
  from private.content_reports r join public.profiles a on a.id = r.reporter_id join public.profiles b on b.id = r.reported_id
$f$;
create function pg_temp.cli_a() returns uuid language sql immutable as $f$ select '44444444-4444-4444-8444-444444444444'::uuid $f$;
grant execute on function pg_temp.cli_a() to public;

-- 1. Permisos -------------------------------------------------------------------------------------------------------------------------------------
select is(pg_temp.cli_a(), pg_temp.actor('cli_a'), '(el id de cli-a)');
select is(
  (select string_agg(r || ':' || p.pronamespace::regnamespace || '.' || p.proname, ', ' order by r, p.pronamespace::regnamespace::text, p.proname)
   from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) as r
   where p.proname in ('report_content', 'open_reports', 'resolve_report') and has_function_privilege(r, p.oid, 'execute')),
  'authenticated:private.report_content, authenticated:public.report_content', 'la API solo puede denunciar: ni leer ni cerrar'
);
select is(
  (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) as r
   where has_table_privilege(r, 'private.content_reports', 'select, insert, update, delete, truncate, references, trigger')),
  0::bigint, 'y nadie llega a la tabla'
);
select is(
  (select array_agg(p.prosecdef order by p.pronamespace::regnamespace::text) from pg_proc p where p.proname = 'report_content' and p.proconfig = array['search_path=""']),
  array[true, false], 'la privada es DEFINER y la pública INVOKER, con search_path vacío'
);
select pg_temp.act_as('anon');
select throws_ok($$ select public.report_content('other', 'x') $$, '42501', 'permission denied for function report_content', 'sin sesión no se denuncia');
select pg_temp.act_as('99999999-9999-4999-8999-999999999999');
select throws_ok($$ select public.report_content('other', 'x') $$, '42501', 'forbidden', 'ni con la de una cuenta que ya no existe');
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok($$ select public.report_content('other', 'x') $$, '42501', 'forbidden', 'ni sin vínculo');
select throws_ok($$ select public.report_content('other', 'x', pg_temp.cli_a()) $$, '42501', 'forbidden', 'ni al cliente de otro');
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.report_content('other', 'x', pg_temp.cli_a()) $$, '42501', 'forbidden', 'tampoco teniendo los suyos');
select throws_ok($$ select public.report_content('other', 'x') $$, '42501', 'forbidden', 'un profesional tiene que decir a quién');
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.report_content('other', 'x', pg_temp.cli_a()) $$, '42501', 'forbidden', 'nadie se denuncia a sí mismo');
select pg_temp.act_as('cli_b');
select throws_ok($$ select public.report_content('other', 'x', pg_temp.cli_a()) $$, '42501', 'forbidden', 'ni un cliente a otro');
select pg_temp.act_reset();
select is((select count(*) from private.content_reports), 0::bigint, 'y no ha quedado ninguna');

-- 2. Qué vale --------------------------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.report_content(null, 'x') $$, '22023', 'validation', 'hace falta un motivo');
select throws_ok($$ select public.report_content('other') $$, '22023', 'validation', 'y decir qué es');
select throws_ok($$ select public.report_content('other', E' \n\t ') $$, '22023', 'validation', 'que no sea un hueco');
select throws_ok($$ select public.report_content('other', U&'\200B\200B') $$, '22023', 'validation', 'ni algo que no se ve');
select throws_ok($$ select public.report_content('other', repeat('a', 2001)) $$, '22023', 'validation', 'ni más de 2000 caracteres');
select lives_ok($$ select public.report_content('danger', E'  Me dice que no coma. \n') $$, 'el cliente denuncia a su profesional sin decir quién es');
select lives_ok($$ select public.report_content('danger', repeat('ñ', 2000)) $$, 'con 2000 caracteres');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.report_content('minor', null, pg_temp.cli_a(), 'c0000000-0000-4000-8000-000000000001') $$, 'y el profesional, una foto, sin escribir nada');
select pg_temp.act_reset();
select results_eq(
  $$ select who, whom, reason, left(details, 20), photo from pg_temp.reports() order by reason desc, details $$,
  $$ values ('Pro A', 'Cli A', 'minor', null, 'c0'), ('Cli A', 'Pro A', 'danger', 'Me dice que no coma.', null), ('Cli A', 'Pro A', 'danger', repeat('ñ', 20), null) $$,
  'cada una dice de quién es y a quién, con el texto sin los bordes'
);

-- 3. Repetir, y cuántas ----------------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.report_content('danger', 'Me dice que no coma.') $$, 'repetir la misma no da error');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.report_content('minor', null, pg_temp.cli_a(), 'c0000000-0000-4000-8000-000000000001') $$, 'tampoco la de una foto');
select pg_temp.act_reset();
select is((select count(*) from private.content_reports), 3::bigint, 'ni abre otra');
select pg_temp.act_as('cli_b');
select lives_ok($$ select public.report_content('other', 'Número ' || g) from generate_series(1, 20) g $$, '20 al día');
select throws_ok($$ select public.report_content('other', 'Número 21') $$, 'P0001', 'rate_limited', 'y ninguna más');
select pg_temp.act_reset();
delete from private.content_reports r where r.reporter_id = pg_temp.actor('cli_b');

-- 4. Con el vínculo terminado ----------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select public.end_link('dddddddd-dddd-4ddd-8ddd-ddddddddddd1');
select lives_ok($$ select public.report_content('harassment', 'Después', '55555555-5555-4555-8555-555555555555') $$, 'terminar el vínculo no impide denunciar');
select pg_temp.act_reset();
-- Y un cliente que ha cambiado de profesional denuncia al de ahora.
insert into public.client_links (professional_id, client_id, status, started_at, ended_at, ended_by)
values (pg_temp.actor('pro_b'), pg_temp.actor('cli_a'), 'ended', now() - interval '1 year', now() - interval '6 months', pg_temp.actor('cli_a')),
  (pg_temp.actor('pro_sin_vinculo'), pg_temp.actor('cli_b'), 'pending', null, null, null);
select pg_temp.act_as('cli_a');
select public.report_content('privacy', 'Al de ahora');
select pg_temp.act_reset();
select is((select whom from pg_temp.reports() where details = 'Al de ahora'), 'Pro A', 'es el del último vínculo');
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok($$ select public.report_content('other', 'x', '55555555-5555-4555-8555-555555555555') $$, '42501', 'forbidden', 'un vínculo que no ha empezado no cuenta');
select pg_temp.act_reset();

-- 5. Atenderlas ------------------------------------------------------------------------------------------------------------------------------------
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
select id::uuid, pg_temp.actor(who), current_date, 'front', pg_temp.actor(who) || '/' || id || '.jpg', 1200, 1600, 1000
from (values ('c0000000-0000-4000-8000-000000000001', 'cli_a'), ('c1000000-0000-4000-8000-000000000001', 'cli_b')) as v (id, who);
select results_eq(
  $$ select reporter_name, reporter_email, reported_role::text, reported_name, reported_email, reported_id, photo_path from private.open_reports() where reason = 'minor' $$,
  $$ select 'Pro A', a.email::text, 'client', 'Cli A', b.email::text, b.id, b.id || '/c0000000-0000-4000-8000-000000000001.jpg'
     from auth.users a, auth.users b where a.id = pg_temp.actor('pro_a') and b.id = pg_temp.actor('cli_a') $$,
  'dice quiénes son, cómo escribirles y dónde está la foto'
);
update private.content_reports set photo_id = 'c1000000-0000-4000-8000-000000000001' where reason = 'minor';
select is((select photo_path from private.open_reports() where reason = 'minor'), null, 'una foto que no es de quien se denuncia no sale');
select is((select count(*) from private.open_reports()), 5::bigint, 'salen todas las abiertas');
select throws_ok($$ select private.resolve_report((select id from private.open_reports() limit 1), ' ') $$, 'P0001', 'say what was done', 'cerrar una pide decir qué se ha hecho');
select lives_ok($$ select private.resolve_report((select id from private.open_reports() where reason = 'minor'), 'Foto borrada') $$, 'y con eso se cierra');
select is((select count(*) from private.open_reports()), 4::bigint, 'ya no sale');
select throws_ok(
  $$ select private.resolve_report((select id from private.content_reports where reason = 'minor'), 'Otra vez') $$, 'P0001', 'no open report with that id', 'no se cierra dos veces'
);
select pg_temp.act_as('pro_a');
select public.report_content('minor', null, pg_temp.cli_a(), 'c1000000-0000-4000-8000-000000000001');
select pg_temp.act_reset();
select is((select count(*) from private.content_reports where reason = 'minor'), 2::bigint, 'volver a denunciar algo ya cerrado sí abre otra');

-- 6. El vigilante ------------------------------------------------------------------------------------------------------------------------------------
delete from vault.secrets where name in ('sentry_dsn', 'sentry_environment');
select vault.create_secret('https://0123abcd@o4500.ingest.de.sentry.io/4501', 'sentry_dsn');
select vault.create_secret('staging', 'sentry_environment');
delete from private.job_runs;
delete from cron.job_run_details;
create function pg_temp.beat() returns text language plpgsql as $f$
declare
  v_result text;
begin
  delete from net.http_request_queue;
  perform private.run_heartbeat_job();
  select convert_from(q.body, 'utf8') into v_result from net.http_request_queue q;
  return v_result;
end
$f$;
select is(pg_temp.beat()::jsonb ->> 'status', 'error', 'con una denuncia abierta da «mal», aunque los jobs vayan bien');
select ok(pg_temp.beat() !~* 'report|denuncia|minor|cli|44444444', 'sin decir por qué ni de quién');
select is((select last_count from private.job_runs where job = 'heartbeat'), 0, 'y sin contarla como un job');
select private.resolve_report(id, 'Revisada') from private.open_reports();
select is(pg_temp.beat()::jsonb ->> 'status', 'ok', 'al cerrarlas todas vuelve a «bien»');

-- 7. Con la cuenta se van ------------------------------------------------------------------------------------------------------------------------------
select isnt((select count(*) from private.content_reports where pg_temp.actor('cli_a') in (reporter_id, reported_id)), 0::bigint, 'hay de cli-a, puestas y recibidas');
delete from auth.users where id = pg_temp.actor('cli_a');
select is((select string_agg(who || ' → ' || whom, ', ') from pg_temp.reports()), 'Pro B → Cli B', 'y se van con su cuenta, las dos clases');

select * from finish();
rollback;

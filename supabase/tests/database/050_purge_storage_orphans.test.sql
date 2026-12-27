-- Migración 038 (T9.5, ADR 0085): qué archivos de Storage se han quedado sin su fila, y el job que manda borrarlos.
--
-- Actores y fixture común: support/harness.psql (T1.14). Todo se deshace al final. Las filas de `storage.objects` se escriben a mano (no hay archivo
-- detrás): borrar uno de verdad por la API de Storage lo prueba `index_test.ts` contra un servidor falso.
begin;

\ir support/harness.psql

select plan(32);

select pg_temp.setup_actors();
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects;

-- Los nombres dicen lo que son: …01 es de una foto guardada; …02 a …05, no.
create function pg_temp.photo(p_client text, p_number integer) returns text language sql stable as $f$
  select pg_temp.actor(p_client)::text || '/c0000000-0000-4000-8000-0000000000' || lpad(p_number::text, 2, '0') || '.jpg'
$f$;
grant execute on function pg_temp.photo(text, integer) to public;
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
values ('c0000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), current_date, 'front', pg_temp.photo('cli_a', 1), 1200, 1600, 300000);
insert into public.data_exports (id, user_id, requested_at, ready_at, storage_path, expires_at)
values ('d0000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), now() - interval '3 days', now() - interval '3 days',
  -- Vale aún: caducada, su archivo también sobra (040, prueba 052).
  pg_temp.actor('cli_a')::text || '/d0000000-0000-4000-8000-000000000001.zip', now() + interval '2 days');
insert into storage.objects (bucket_id, name, created_at) values
  ('progress-photos', pg_temp.photo('cli_a', 1), now() - interval '30 days'),
  ('progress-photos', pg_temp.photo('cli_a', 2), now() - interval '24 hours'),
  ('progress-photos', pg_temp.photo('cli_a', 3), now() - interval '24 hours' + interval '1 second'),
  ('progress-photos', pg_temp.photo('cli_b', 4), now() - interval '2 days'),
  -- La ruta de la foto guardada de cli-a, en la carpeta de cli-b: la fila respalda SU ruta, no el id de la foto.
  ('progress-photos', pg_temp.photo('cli_b', 1), now() - interval '3 days'),
  ('exports', pg_temp.actor('cli_a')::text || '/d0000000-0000-4000-8000-000000000001.zip', now() - interval '3 days'),
  ('exports', pg_temp.actor('cli_a')::text || '/d0000000-0000-4000-8000-000000000002.zip', now() - interval '4 days'),
  -- La ruta de una foto guardada, en el bucket de las copias: cada bucket mira su tabla.
  ('exports', pg_temp.photo('cli_a', 1), now() - interval '5 days');

-- 1. Permisos -------------------------------------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(r.role || ':' || n.nspname || '.' || p.proname, ', ' order by r.role, n.nspname, p.proname)
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   cross join (values ('anon'), ('authenticated'), ('service_role')) as r (role)
   where p.proname in ('orphan_storage_objects', 'invoke_purge_orphans', 'run_purge_orphans_job')
     and has_function_privilege(r.role, p.oid, 'execute')),
  'service_role:private.orphan_storage_objects, service_role:public.orphan_storage_objects',
  'solo service_role ve la lista, y nadie de la API lanza el job'
);
select pg_temp.act_as('cli_a');
select throws_ok($$ select * from public.orphan_storage_objects() $$, '42501', 'permission denied for function orphan_storage_objects', 'una persona no la puede pedir');
select pg_temp.act_reset();
select pg_temp.act_as('pro_a');
select throws_ok($$ select * from public.orphan_storage_objects() $$, '42501', 'permission denied for function orphan_storage_objects', 'su profesional tampoco');
select pg_temp.act_reset();
select pg_temp.act_as('anon');
select throws_ok($$ select * from public.orphan_storage_objects() $$, '42501', null, 'ni nadie sin sesión');
select pg_temp.act_reset();

-- 2. Qué sale en la lista -------------------------------------------------------------------------------------------------------------------------
set local role service_role;
select results_eq(
  $$ select bucket_id, name from public.orphan_storage_objects() $$,
  $$ values
    ('exports', pg_temp.photo('cli_a', 1)),
    ('exports', pg_temp.actor('cli_a')::text || '/d0000000-0000-4000-8000-000000000002.zip'),
    ('progress-photos', pg_temp.photo('cli_b', 1)),
    ('progress-photos', pg_temp.photo('cli_b', 4)),
    ('progress-photos', pg_temp.photo('cli_a', 2)) $$,
  'los que no tienen fila en la tabla de su bucket y llevan 24 horas, los más antiguos primero'
);
select results_eq(
  $$ select name from public.orphan_storage_objects(1) $$, $$ values (pg_temp.photo('cli_a', 1)) $$, 'de tantos en tantos'
);
select throws_ok($$ select * from public.orphan_storage_objects(0) $$, '22023', 'validation', 'el tope va de 1');
select throws_ok($$ select * from public.orphan_storage_objects(1001) $$, '22023', 'validation', 'a 1000');
select throws_ok($$ select * from public.orphan_storage_objects(null) $$, '22023', 'validation', 'y es obligatorio');
select lives_ok($$ select * from public.orphan_storage_objects(1000) $$, '1000 vale');
reset role;
select is(
  (select count(*) from private.orphan_storage_objects(100, now() + interval '1 second') where name = pg_temp.photo('cli_a', 3)), 1::bigint,
  'la que se acaba de subir sale en cuanto cumple las 24 horas'
);
select is(
  (select count(*) from private.orphan_storage_objects(100, now() + interval '10 years') where name = pg_temp.photo('cli_a', 1) and bucket_id = 'progress-photos'),
  0::bigint, 'una foto guardada no sale nunca, por vieja que sea'
);

-- 3. Una foto deja de tener fila ------------------------------------------------------------------------------------------------------------------
savepoint before_rows;
delete from public.progress_photos where id = 'c0000000-0000-4000-8000-000000000001';
select is(
  (select count(*) from private.orphan_storage_objects() where bucket_id = 'progress-photos' and name = pg_temp.photo('cli_a', 1)), 1::bigint,
  'si se borra su fila y el archivo se queda, sale'
);
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
values ('c0000000-0000-4000-8000-000000000002', pg_temp.actor('cli_a'), current_date, 'front', pg_temp.photo('cli_a', 2), 1200, 1600, 300000);
select is(
  (select count(*) from private.orphan_storage_objects() where name = pg_temp.photo('cli_a', 2)), 0::bigint,
  'y si la fila llega tarde (un reintento), deja de salir'
);
rollback to savepoint before_rows;

-- 4. No quedan objetos de una cuenta borrada (la aceptación) ---------------------------------------------------------------------------------------
savepoint before_delete;
delete from auth.users where id = pg_temp.actor('cli_a');
select is(
  (select count(*) from storage.objects where name like pg_temp.actor('cli_a')::text || '/%'), 6::bigint,
  'borrar la cuenta (por ejemplo, desde el panel de Supabase) deja sus archivos'
);
select results_eq(
  $$ select bucket_id, name from private.orphan_storage_objects(100, now() + interval '1 day')
     where name like pg_temp.actor('cli_a')::text || '/%' order by 1, 2 $$,
  $$ select bucket_id, name from storage.objects where name like pg_temp.actor('cli_a')::text || '/%' order by 1, 2 $$,
  'y todos salen en la lista, en los dos buckets, como mucho un día después'
);
rollback to savepoint before_delete;

-- 5. Un bucket sin tabla no se toca -----------------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(id, ', ' order by id) from storage.buckets), 'exports, progress-photos',
  'estos son todos los buckets: si añades uno, añade también a private.orphan_storage_objects la tabla que manda en él'
);
insert into storage.buckets (id, name) values ('otro', 'otro');
insert into storage.objects (bucket_id, name, created_at) values ('otro', pg_temp.photo('cli_a', 9), now() - interval '30 days');
select is((select count(*) from private.orphan_storage_objects() where bucket_id = 'otro'), 0::bigint, 'sin saber qué tabla manda en él, no se borra nada suyo');

-- 6. El job ----------------------------------------------------------------------------------------------------------------------------------------
delete from net.http_request_queue;
select is(private.invoke_purge_orphans(), false, 'sin los secretos de Vault no llama a nada');
select vault.create_secret('http://kong:8000', 'project_url');
select is(private.invoke_purge_orphans(), false, 'con solo la dirección tampoco');
select lives_ok($$ select private.run_purge_orphans_job() $$, 'una pasada sin poder llamar');
select results_eq(
  $$ select last_run_at = now(), last_count, last_failed from private.job_runs where job = 'purge_orphans' $$,
  $$ values (true, 5, 5) $$, 'deja dicho cuántos hay y que se quedan'
);
select vault.create_secret('secreto-de-prueba', 'purge_orphans_secret');
select vault.update_secret((select id from vault.secrets where name = 'project_url'), new_name => 'otro_nombre');
select is(private.invoke_purge_orphans(), false, 'ni con solo el secreto');
select vault.update_secret((select id from vault.secrets where name = 'otro_nombre'), new_name => 'project_url');
select is(private.invoke_purge_orphans(now() - interval '10 days'), false, 'sin ningún huérfano no llama');
select is((select count(*) from net.http_request_queue), 0::bigint, 'y no se ha encolado ninguna petición');
create temp table runs_before as select runs from private.job_runs where job = 'purge_orphans';
select private.run_purge_orphans_job();
select results_eq(
  $$ select url, headers ->> 'x-purge-orphans-secret', headers ->> 'Content-Type', method::text, encode(body, 'escape') from net.http_request_queue $$,
  $$ values ('http://kong:8000/functions/v1/purge-orphans', 'secreto-de-prueba', 'application/json', 'POST', '{}') $$,
  'con alguno llama una vez a la función, con el secreto en su cabecera y sin decirle qué borrar'
);
select results_eq(
  $$ select last_count, last_failed, runs - (select runs from runs_before) from private.job_runs where job = 'purge_orphans' $$,
  $$ values (5, 0, 1::bigint) $$, 'cuenta los que había y la pasada'
);
delete from storage.objects;
select private.run_purge_orphans_job();
select results_eq(
  $$ select last_count, last_failed from private.job_runs where job = 'purge_orphans' $$, $$ values (0, 0) $$, 'sin huérfanos, cero y cero'
);
select is((select count(*) from net.http_request_queue), 1::bigint, 'y no vuelve a llamar');
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'purge-orphans' $$,
  $$ values ('43 3 * * *', 'select private.run_purge_orphans_job()') $$, 'está programado una vez al día'
);

-- 7. Las funciones, blindadas -----------------------------------------------------------------------------------------------------------------------
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'private'::regnamespace
     and p.proname in ('orphan_storage_objects', 'invoke_purge_orphans', 'run_purge_orphans_job')
     and p.prosecdef and p.proconfig = array['search_path=""']), 3::bigint, 'las tres son DEFINER con search_path vacío'
);
select is(
  (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'orphan_storage_objects' and not p.prosecdef),
  1::bigint, 'y la envoltura pública, INVOKER'
);

select * from finish();
rollback;

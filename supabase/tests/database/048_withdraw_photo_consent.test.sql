-- T9.3: qué pasa al retirar el permiso de las fotos (migraciones 011, 023 y 036, ADR 0083). El profesional deja de verlas al instante por todos los
-- caminos (la lista, la petición del archivo y Storage) y no se guarda ninguna más, desde ningún móvil. El cliente conserva las suyas y todo lo demás
-- sigue igual: el vínculo, el plan y el resto del registro. Volver a darlo las enseña todas otra vez.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b, que es el control.
--   fotos de cli-a: 84…01 a 84…04; de cli-b: 84…0b. Todo se deshace al final de la transacción.
begin;

\ir support/harness.psql

select plan(43);

select pg_temp.setup_actors();
-- Storage prohíbe borrar con SQL directo salvo que la API active este ajuste (storage.protect_delete).
select set_config('storage.allow_delete_query', 'true', true);

create function pg_temp.today() returns date language sql stable as $f$ select (now() at time zone 'utc')::date $f$;
grant execute on function pg_temp.today() to public;

create function pg_temp.path_of(p_photo uuid) returns text language sql stable as $f$ select (select auth.uid()) || '/' || p_photo || '.jpg' $f$;
-- Los dos pasos de la app al guardar una foto, por separado: el archivo y la fila
create function pg_temp.upload(p_photo uuid) returns void language sql as $f$
  insert into storage.objects (bucket_id, name) values ('progress-photos', pg_temp.path_of(p_photo))
$f$;
create function pg_temp.save(p_photo uuid) returns void language sql as $f$
  insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
  values (p_photo, (select auth.uid()), pg_temp.today(), 'front', pg_temp.path_of(p_photo), 1200, 1600, 400000)
$f$;
create function pg_temp.say(p_purpose text, p_granted boolean) returns boolean language sql as $f$
  select granted from public.record_consent(p_purpose::public.consent_purpose, p_granted, '0.1', null, 'settings')
$f$;
-- Lo que ve quien tenga la sesión: «filas de fotos/objetos de Storage»
create function pg_temp.sees() returns text language sql stable as $f$
  select (select count(*) from public.progress_photos) || '/' || (select count(*) from storage.objects where bucket_id = 'progress-photos')
$f$;
grant execute on function pg_temp.path_of(uuid), pg_temp.upload(uuid), pg_temp.save(uuid), pg_temp.say(text, boolean), pg_temp.sees() to public;

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values ('85000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'diet', 'Dieta', 'active', now());

-- 1. Con el permiso dado ----------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select pg_temp.upload('84000000-0000-4000-8000-000000000001'), pg_temp.save('84000000-0000-4000-8000-000000000001') $$, 'sin haber respondido, cli-a guarda una foto (decisión abierta de la 011)');
select is(pg_temp.say('progress_photos', true), true, 'cli-a da el permiso de las fotos');
select lives_ok($$ select pg_temp.upload('84000000-0000-4000-8000-000000000002'), pg_temp.save('84000000-0000-4000-8000-000000000002') $$, 'y guarda otra');
select pg_temp.act_as('cli_b');
select is(pg_temp.say('progress_photos', true), true, 'cli-b también da el suyo');
select lives_ok($$ select pg_temp.upload('84000000-0000-4000-8000-00000000000b'), pg_temp.save('84000000-0000-4000-8000-00000000000b') $$, 'y guarda la suya');
select pg_temp.act_as('pro_a');
select is(pg_temp.sees(), '2/0', 'pro-a lee las dos filas de cli-a (los archivos, nunca)');
select lives_ok($$ select public.request_photo_access('84000000-0000-4000-8000-000000000001') $$, 'y abre una');

-- 2. Retirarlo se nota al instante ----------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(pg_temp.say('progress_photos', false), false, 'cli-a retira el permiso');
select pg_temp.act_as('pro_a');
select is(pg_temp.sees(), '0/0', 'pro-a ya no lee ninguna fila');
select throws_ok($$ select public.request_photo_access('84000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'ni abre la que ya había abierto');
select throws_ok($$ select public.request_photo_access('84000000-0000-4000-8000-000000000002') $$, '42501', 'forbidden', 'ni la otra');
select is((select count(*) from public.profiles where id = pg_temp.actor('cli_a')), 1::bigint, 'pero cli-a sigue siendo su cliente');
select is((select status::text from public.plans where id = '85000000-0000-4000-8000-000000000001'), 'active', 'con su plan activo');
select pg_temp.act_as('pro_b');
select is(pg_temp.sees(), '1/0', 'pro-b sigue viendo la de cli-b: la retirada es de cli-a');
select lives_ok($$ select public.request_photo_access('84000000-0000-4000-8000-00000000000b') $$, 'y la abre');
select pg_temp.act_reset();
select is((select count(*) from public.access_logs where subject_id = pg_temp.actor('cli_a')), 1::bigint, 'los intentos rechazados no dejan un acceso que no hubo');

-- 3. No se guarda ninguna más ----------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select pg_temp.upload('84000000-0000-4000-8000-000000000003') $$, 'el archivo llega a su carpeta (la app lo sube antes que la fila)');
select throws_ok($$ select pg_temp.save('84000000-0000-4000-8000-000000000003') $$, 'P0001', 'consent_missing', 'pero la foto no se guarda');
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
     select g.id, (select auth.uid()), pg_temp.today(), 'side', pg_temp.path_of(g.id), 1200, 1600, 1000
     from (values ('84000000-0000-4000-8000-000000000003'::uuid), ('84000000-0000-4000-8000-000000000004'::uuid)) as g (id) $$,
  'P0001', 'consent_missing', 'ni varias de golpe'
);
select is(pg_temp.sees(), '2/3', 'cli-a conserva sus dos fotos');
select lives_ok($$ delete from storage.objects where name = pg_temp.path_of('84000000-0000-4000-8000-000000000003') $$, 'y puede retirar el archivo que se quedó sin fila (lo hace la app)');
select lives_ok(
  $$ select public.upsert_measurement('86000000-0000-4000-8000-000000000001', 'weight', pg_temp.today(), 70, now()) $$,
  'el resto del registro sigue: el peso se guarda'
);
select is((select count(*) from public.client_links where status = 'active'), 1::bigint, 'y su vínculo no cambia');
select lives_ok(
  $$ delete from public.progress_photos where id = '84000000-0000-4000-8000-000000000002' $$,
  'también puede borrar una foto con el permiso retirado'
);
select is(pg_temp.sees(), '1/2', 'y queda la otra');
select pg_temp.act_as('cli_b');
select lives_ok($$ select pg_temp.save('84000000-0000-4000-8000-0000000000bb') $$, 'cli-b sigue guardando: su permiso es el suyo');

-- 4. Volver a darlo ---------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(pg_temp.say('analytics', true), true, 'dar otro permiso');
select throws_ok($$ select pg_temp.save('84000000-0000-4000-8000-000000000003') $$, 'P0001', 'consent_missing', 'no devuelve el de las fotos');
select is(pg_temp.say('progress_photos', true), true, 'cli-a vuelve a dar el de las fotos');
select is(pg_temp.say('analytics', false), false, 'y retirar otro');
select lives_ok($$ select pg_temp.save('84000000-0000-4000-8000-000000000003') $$, 'no se lo quita: la foto se guarda');
select pg_temp.act_as('pro_a');
select is(pg_temp.sees(), '2/0', 'pro-a vuelve a verlas todas, también la de antes de la retirada');
select lives_ok($$ select public.request_photo_access('84000000-0000-4000-8000-000000000001') $$, 'y a abrirlas');

-- 5. Los dos permisos van por separado ---------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select is(pg_temp.say('health_data', false), false, 'cli-b retira el de los datos de salud, con el de las fotos dado');
select throws_ok($$ select pg_temp.save('84000000-0000-4000-8000-0000000000bc') $$, 'P0001', 'consent_missing', 'y tampoco guarda fotos: también son datos de salud');
select is(pg_temp.say('health_data', true), true, 'lo vuelve a dar');
select is(pg_temp.say('progress_photos', false), false, 'y retira el de las fotos');
select throws_ok($$ select pg_temp.save('84000000-0000-4000-8000-0000000000bc') $$, 'P0001', 'consent_missing', 'tampoco: hacen falta los dos');
select is(pg_temp.say('progress_photos', true), true, 'con los dos');
select lives_ok($$ select pg_temp.save('84000000-0000-4000-8000-0000000000bc') $$, 'se guarda');
select pg_temp.act_reset();

-- 6. La función del trigger no se llama por la API ------------------------------------------------------------------------------------------
select is(
  (select array_agg(r.role || ':' || has_function_privilege(r.role, 'private.require_photo_consent()', 'execute') order by r.role)
   from (values ('anon'), ('authenticated'), ('service_role')) as r (role)),
  array['anon:false', 'authenticated:false', 'service_role:false'],
  'nadie ejecuta la función del trigger'
);
select is(
  (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_catalog.pg_proc p where p.oid = 'private.require_photo_consent()'::regprocedure),
  true,
  'es SECURITY DEFINER con search_path vacío'
);
select trigger_is('public', 'progress_photos', 'progress_photos_photo_consent', 'private', 'require_photo_consent', 'y su trigger está en progress_photos');

select * from finish();
rollback;

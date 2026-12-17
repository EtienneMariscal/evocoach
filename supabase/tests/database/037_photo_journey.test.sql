-- T7.11: el ciclo de vida de una foto de progreso, de la subida al borrado, con el acceso del profesional y su registro.
--
-- 013 prueba Storage, 031 `request_photo_access` y 081 la matriz de RLS de `progress_photos`; esta recorre lo que las junta como lo hace la
-- app: el cliente sube el objeto y registra la fila, el profesional pide verla (con y sin consentimiento), el cliente la borra (fila y objeto)
-- y la vuelve a subir, retira el consentimiento y termina el vínculo. Lo que se comprueba es lo que ninguna prueba suelta ve: que borrar una
-- foto NO borra el rastro de quién la vio (el cliente sigue leyéndolo) y que cada cambio de consentimiento o de vínculo se nota al instante.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a (`cccccccc-…-ccc1`) y pro-b ↔ cli-b. Todo se deshace
-- al final de la transacción.
--   fotos de cli-a: 83…01 (frontal) y 83…02 (lateral), con sus objetos en `progress-photos/{cliente}/{foto}.jpg`
begin;

\ir support/harness.psql

select plan(37);

select pg_temp.setup_actors();
-- Storage prohíbe borrar con SQL directo salvo que la API active este ajuste (storage.protect_delete): se activa para probar la política
-- de DELETE y no el disparador.
select set_config('storage.allow_delete_query', 'true', true);

create function pg_temp.today() returns date language sql stable as $f$ select (now() at time zone 'utc')::date $f$;
grant execute on function pg_temp.today() to public;

-- Filas afectadas por una sentencia (para un DELETE que la RLS deja sin efecto, sin error)
create function pg_temp.affected(p_sql text) returns bigint language plpgsql as $f$
declare
  n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end;
$f$;
grant execute on function pg_temp.affected(text) to public;

-- Lo que hace la app al guardar una foto: sube el objeto a la carpeta del cliente y registra la fila (como el cliente, bajo RLS)
create function pg_temp.upload(p_photo uuid, p_pose text) returns void language plpgsql as $f$
declare
  v_path text := pg_temp.actor('cli_a')::text || '/' || p_photo::text || '.jpg';
begin
  insert into storage.objects (bucket_id, name) values ('progress-photos', v_path);
  insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
  values (p_photo, pg_temp.actor('cli_a'), pg_temp.today(), p_pose::public.photo_pose, v_path, 1200, 1600, 400000);
end;
$f$;
grant execute on function pg_temp.upload(uuid, text) to public;

-- Lo que hace al borrarla: el objeto y la fila
create function pg_temp.remove(p_photo uuid) returns void language plpgsql as $f$
begin
  delete from storage.objects where bucket_id = 'progress-photos' and name = pg_temp.actor('cli_a')::text || '/' || p_photo::text || '.jpg';
  delete from public.progress_photos where id = p_photo;
end;
$f$;
grant execute on function pg_temp.remove(uuid) to public;

-- 1. El cliente sube dos fotos ---------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select pg_temp.upload('83000000-0000-4000-8000-000000000001', 'front') $$, 'cli-a sube y registra la foto frontal');
select lives_ok($$ select pg_temp.upload('83000000-0000-4000-8000-000000000002', 'side') $$, 'y la lateral');
select is((select count(*) from public.progress_photos), 2::bigint, 'cli-a ve sus dos filas');
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 2::bigint, 'y sus dos objetos');
select pg_temp.act_reset();

-- 2. Sin consentimiento, el profesional no ve nada -----------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.request_photo_access('83000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden',
  'pro-a no pide la foto mientras cli-a no haya dado el consentimiento de fotos'
);
select is((select count(*) from public.progress_photos), 0::bigint, 'ni lee sus filas');
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 0::bigint, 'ni sus objetos (nunca los lee: solo los firma la función)');

-- 3. Con consentimiento, la ve y deja rastro ----------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.record_consent('progress_photos', true, '1.0') $$, 'cli-a concede el consentimiento de fotos');
select pg_temp.act_as('pro_a');
select is(
  public.request_photo_access('83000000-0000-4000-8000-000000000001'),
  '44444444-4444-4444-8444-444444444444/83000000-0000-4000-8000-000000000001.jpg',
  'pro-a pide la frontal y recibe su ruta'
);
select lives_ok($$ select public.request_photo_access('83000000-0000-4000-8000-000000000002') $$, 'y la lateral');
select is((select count(*) from public.progress_photos), 2::bigint, 'y lee las dos filas');
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 0::bigint, 'pero sigue sin poder leer ningún objeto');
select pg_temp.act_as('pro_b');
select throws_ok(
  $$ select public.request_photo_access('83000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden',
  'pro-b, sin vínculo con cli-a, no pide nada'
);
select pg_temp.act_reset();
select is((select count(*) from public.access_logs where subject_id = pg_temp.actor('cli_a')), 2::bigint, 'quedan dos accesos registrados, ninguno de pro-b');

-- 4. Borrar una foto borra el objeto y la fila, pero no el rastro --------------------------------------------------------
select pg_temp.act_as('pro_a');
select is(pg_temp.affected($$ delete from public.progress_photos where id = '83000000-0000-4000-8000-000000000001' $$), 0::bigint, 'pro-a no borra la fila de su cliente');
select pg_temp.act_as('cli_b');
select is(pg_temp.affected($$ delete from public.progress_photos where id = '83000000-0000-4000-8000-000000000001' $$), 0::bigint, 'ni cli-b');
select is(
  pg_temp.affected($$ delete from storage.objects where bucket_id = 'progress-photos' and name like '44444444%' $$),
  0::bigint,
  'ni cli-b borra sus objetos'
);
select pg_temp.act_as('cli_a');
select lives_ok($$ select pg_temp.remove('83000000-0000-4000-8000-000000000001') $$, 'cli-a borra la frontal (objeto y fila)');
select is((select count(*) from public.progress_photos), 1::bigint, 'le queda una fila');
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 1::bigint, 'y un objeto');
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.request_photo_access('83000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden',
  'pro-a ya no puede pedir la foto borrada'
);
select is((select count(*) from public.progress_photos), 1::bigint, 'y solo lee la fila que queda');
select pg_temp.act_as('cli_a');
select is(
  (select count(*) from public.access_logs where resource_id = '83000000-0000-4000-8000-000000000001'),
  1::bigint,
  'pero el rastro de quién vio la foto borrada sigue ahí, y cli-a lo lee'
);
select pg_temp.act_as('pro_a');
select is((select count(*) from public.access_logs), 0::bigint, 'pro-a no lee el registro, ni el de lo que ya no existe');
select pg_temp.act_reset();

-- 5. Volver a subir la misma foto -----------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ select pg_temp.upload('83000000-0000-4000-8000-000000000001', 'front') $$,
  'cli-a vuelve a subir la frontal (la ruta del objeto borrado queda libre)'
);
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.request_photo_access('83000000-0000-4000-8000-000000000001') $$, 'pro-a la vuelve a pedir');
select pg_temp.act_reset();
select is((select count(*) from public.access_logs where resource_id = '83000000-0000-4000-8000-000000000001'), 2::bigint, 'y el registro suma otro acceso');

-- 6. Retirar el consentimiento y terminar el vínculo se nota al instante ---------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.record_consent('progress_photos', false, '1.0') $$, 'cli-a retira el consentimiento de fotos');
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.request_photo_access('83000000-0000-4000-8000-000000000002') $$,
  '42501', 'forbidden',
  'pro-a ya no puede pedir la lateral'
);
select is((select count(*) from public.progress_photos), 0::bigint, 'ni lee las filas');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.progress_photos), 2::bigint, 'cli-a conserva sus dos fotos');
select is((select count(*) from public.access_logs), 3::bigint, 'y los tres accesos registrados');
select lives_ok($$ select public.record_consent('progress_photos', true, '1.1') $$, 'cli-a vuelve a consentir');
select lives_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, 'y termina su vínculo con pro-a');
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.request_photo_access('83000000-0000-4000-8000-000000000002') $$,
  '42501', 'forbidden',
  'con el vínculo terminado, el consentimiento ya no le vale a pro-a'
);
select pg_temp.act_as('cli_a');
select is((select count(*) from public.progress_photos), 2::bigint, 'cli-a sigue con sus dos fotos');
select is((select count(*) from public.access_logs), 3::bigint, 'y con su registro de accesos');
select pg_temp.act_reset();

select * from finish();
rollback;

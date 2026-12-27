-- Migración 013 (T1.13): buckets y políticas de Storage (progress-photos, exports).
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo se deshace al
-- final de la transacción.
--   rutas de fotos: {cliente}/{foto}.jpg — A1 y A2 de cli-a, B1 de cli-b
--   rutas de exportación: {usuario}/{export}.zip
begin;

\ir support/harness.psql

select plan(59);

select pg_temp.setup_actors();
-- Storage prohíbe borrar con SQL directo salvo que la API active este ajuste (storage.protect_delete): se activa para probar la política
-- de DELETE y no el disparador.
select set_config('storage.allow_delete_query', 'true', true);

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

-- Estructura -------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select id::text collate "default", public, file_size_limit, allowed_mime_types from storage.buckets where id in ('progress-photos', 'exports') order by id $$,
  $$ values ('exports'::text, false, null::bigint, array['application/zip']::text[]),
            ('progress-photos'::text, false, 3145728::bigint, array['image/jpeg']::text[]) $$,
  'los dos buckets, privados: fotos de hasta 3 MiB en JPEG y exportaciones en zip'
);
select is((select count(*) from storage.buckets where public), 0::bigint, 'ningún bucket es público');
select is(
  (select count(*) from pg_class where oid in ('storage.objects'::regclass, 'storage.buckets'::regclass) and relrowsecurity),
  2::bigint,
  'RLS activado en storage.objects y en storage.buckets'
);
select policies_are(
  'storage', 'objects',
  array['progress_photos_objects_insert_own', 'progress_photos_objects_quota', 'progress_photos_objects_select_own', 'progress_photos_objects_delete_own'],
  'políticas de storage.objects: las tres de las fotos y su tope (sin UPDATE y ninguna para exports ni para el profesional)'
);
select policies_are('storage', 'buckets', array[]::name[], 'storage.buckets sin políticas: la API no ve ni toca los buckets');
select results_eq(
  $$ select policyname::text collate "default", cmd::text collate "default", roles::text collate "default", permissive::text collate "default"
     from pg_policies where schemaname = 'storage' and tablename = 'objects' order by policyname $$,
  $$ values ('progress_photos_objects_delete_own'::text, 'DELETE'::text, '{authenticated}'::text, 'PERMISSIVE'::text),
            ('progress_photos_objects_insert_own'::text, 'INSERT'::text, '{authenticated}'::text, 'PERMISSIVE'::text),
            ('progress_photos_objects_quota'::text, 'INSERT'::text, '{authenticated}'::text, 'RESTRICTIVE'::text),
            ('progress_photos_objects_select_own'::text, 'SELECT'::text, '{authenticated}'::text, 'PERMISSIVE'::text) $$,
  'cada política, para su operación y solo para authenticated; la del tope solo resta (restrictiva)'
);

-- Montaje: un objeto de cli-b y otro en exports, escritos con privilegios ---------------------------------------------
insert into storage.objects (bucket_id, name)
values
  ('progress-photos', '55555555-5555-4555-8555-555555555555/b0000000-0000-4000-8000-000000000001.jpg'),
  ('exports', '44444444-4444-4444-8444-444444444444/e0000000-0000-4000-8000-000000000001.zip');

-- cli-a: sube, lee y borra lo suyo ---------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000001.jpg') $$,
  'cli-a sube una foto a su carpeta'
);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000002.jpg') $$,
  'y otra'
);
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 2::bigint, 've sus dos fotos y no la de cli-b');
select is((select count(*) from storage.objects where bucket_id = 'exports'), 0::bigint, 'no ve su exportación: la descarga es por URL firmada');
-- Lo que no puede subir
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '55555555-5555-4555-8555-555555555555/a0000000-0000-4000-8000-000000000003.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'no sube a la carpeta de cli-b'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/sub/a0000000-0000-4000-8000-000000000003.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni en una subcarpeta'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', 'a0000000-0000-4000-8000-000000000003.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni en la raíz del bucket'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/../55555555-5555-4555-8555-555555555555/a0000000-0000-4000-8000-000000000003.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni con un .. para salir de su carpeta'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '/44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000003.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni con una barra delante'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', null) $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni sin nombre'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000003.png') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni con otra extensión'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/foto.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni con un nombre que no es un UUID'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/A0000000-0000-4000-8000-000000000003.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni con el UUID en mayúsculas'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000003.jpg.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni con doble extensión'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000003.jpg
') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni con un salto de línea al final'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('exports', '44444444-4444-4444-8444-444444444444/e0000000-0000-4000-8000-000000000002.zip') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni escribe en exports, ni en su propia carpeta'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('exports', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000003.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni una foto con nombre de foto a exports'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('avatars', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000003.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni a un bucket que no es el suyo'
);
-- Reemplazar o mover: no hay política de UPDATE
select is(
  pg_temp.affected($$ update storage.objects set name = '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000009.jpg'
                      where name = '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000001.jpg' $$),
  0::bigint,
  'cli-a no renombra una foto: no hay política de UPDATE (no hay reemplazo)'
);
select is(
  pg_temp.affected($$ update storage.objects set metadata = '{"x": 1}'::jsonb where bucket_id = 'progress-photos' $$),
  0::bigint,
  'ni edita sus metadatos'
);
select is(pg_temp.affected($$ delete from storage.objects where bucket_id = 'exports' $$), 0::bigint, 'ni borra de exports');
select is(
  pg_temp.affected($$ delete from storage.objects where name = '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000002.jpg' $$),
  1::bigint,
  'cli-a borra una foto suya'
);
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 1::bigint, 'y le queda una');

-- cli-b: no toca lo de cli-a ------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 1::bigint, 'cli-b solo ve la suya');
select is(
  (select count(*) from storage.objects where name like '44444444-4444-4444-8444-444444444444/%'),
  0::bigint,
  'ninguna de la carpeta de cli-a'
);
select is(pg_temp.affected($$ delete from storage.objects where name like '44444444-4444-4444-8444-444444444444/%' $$), 0::bigint, 'no borra las de cli-a');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/b0000000-0000-4000-8000-000000000002.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'no sube a la carpeta de cli-a'
);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '55555555-5555-4555-8555-555555555555/b0000000-0000-4000-8000-000000000002.jpg') $$,
  'cli-b sube a la suya'
);

-- El profesional: ni leer, ni subir, ni borrar ---------------------------------------------------------------------------------
-- (con vínculo activo y con el consentimiento de fotos de cli-a concedido: lo que ve de las fotos son los metadatos)
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.record_consent('progress_photos', true, '1.0') $$, 'cli-a concede el consentimiento de fotos');
select pg_temp.act_as('pro_a');
select is((select count(*) from storage.objects), 0::bigint, 'pro-a, vinculado y con consentimiento, no lee ningún objeto');
select is(
  (select count(*) from storage.objects where name like '44444444-4444-4444-8444-444444444444/%'),
  0::bigint,
  'ni los de su cliente'
);
select is(pg_temp.affected($$ delete from storage.objects $$), 0::bigint, 'no borra nada, tampoco sin condición');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000004.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'no sube a la carpeta de su cliente'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '11111111-1111-4111-8111-111111111111/a0000000-0000-4000-8000-000000000004.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'ni a la suya: solo los clientes suben fotos'
);

-- Sin alta, sin vínculo y anon -------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_sin_rol');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '66666666-6666-4666-8666-666666666666/a0000000-0000-4000-8000-000000000005.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'quien no ha completado el alta no sube fotos'
);
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from storage.objects), 0::bigint, 'un profesional sin clientes no ve nada');
select pg_temp.act_as('anon');
select is((select count(*) from storage.objects), 0::bigint, 'anon no lee ningún objeto');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/a0000000-0000-4000-8000-000000000006.jpg') $$,
  '42501', 'new row violates row-level security policy for table "objects"', 'anon no sube'
);
select is(pg_temp.affected($$ delete from storage.objects $$), 0::bigint, 'anon no borra');
select is(pg_temp.affected($$ update storage.objects set name = name $$), 0::bigint, 'ni edita');

-- Buckets: la API no los ve ni los toca -------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is((select count(*) from storage.buckets), 0::bigint, 'cli-a no ve los buckets');
select is(pg_temp.affected($$ update storage.buckets set public = true $$), 0::bigint, 'no vuelve público ninguno');
select is(pg_temp.affected($$ delete from storage.buckets $$), 0::bigint, 'ni los borra');
select throws_ok(
  $$ insert into storage.buckets (id, name, public) values ('mio', 'mio', true) $$,
  '42501', 'new row violates row-level security policy for table "buckets"', 'ni crea uno'
);
select pg_temp.act_as('anon');
select is((select count(*) from storage.buckets), 0::bigint, 'anon tampoco ve los buckets');
select is(pg_temp.affected($$ update storage.buckets set public = true $$), 0::bigint, 'ni vuelve público ninguno');
select throws_ok(
  $$ insert into storage.buckets (id, name, public) values ('mio', 'mio', true) $$,
  '42501', 'new row violates row-level security policy for table "buckets"', 'ni crea uno'
);

-- service_role (la Edge Function photo-access y los jobs): se salta RLS ----------------------------------------------------------
select pg_temp.act_as('service_role');
select is(
  (select count(*) from storage.objects where bucket_id = 'progress-photos' and name like '44444444-4444-4444-8444-444444444444/%'),
  1::bigint,
  'service_role lee las fotos de un cliente (para firmar la URL de photo-access)'
);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('exports', '44444444-4444-4444-8444-444444444444/e0000000-0000-4000-8000-000000000002.zip') $$,
  'y escribe en exports'
);
select is((select count(*) from storage.objects where bucket_id = 'exports'), 2::bigint, 'y las lee');

-- Un borrado sin condición solo alcanza lo que la política de DELETE deja (sin WHERE no entra en juego la de SELECT)
select pg_temp.act_as('cli_a');
select is(
  pg_temp.affected($$ delete from storage.objects $$),
  1::bigint,
  'cli-a, sin condición, borra solo su foto: ni la de cli-b ni su exportación'
);
select pg_temp.act_as('service_role');
select is((select count(*) from storage.objects where bucket_id = 'exports'), 2::bigint, 'y las exportaciones siguen ahí');
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 2::bigint, 'y las fotos de cli-b también');

select * from finish();
rollback;

-- T1.13 · Migración 013: buckets y políticas de Storage.
--
-- Dos buckets, los dos privados (nunca URLs públicas, regla 5 de CLAUDE.md):
--
--   * `progress-photos`: las fotos de progreso del cliente. Un archivo JPEG de hasta 3 MiB por foto, en la ruta
--     `{client_id}/{photo_id}.jpg` (la misma que obliga `progress_photos.storage_path`, 008). Solo el DUEÑO de la carpeta sube,
--     lee y borra. No hay política de UPDATE: cada foto lleva su id y no se reemplaza. El PROFESIONAL NO TIENE NINGUNA política:
--     lo único que lee un profesional son los metadatos de `progress_photos` (con vínculo y consentimiento, 011) y el archivo
--     solo se lo sirve la Edge Function `photo-access` (T7.3), que verifica vínculo y consentimiento, registra el acceso y firma
--     una URL de 60 s con `service_role` (que se salta RLS). El cliente ve sus propias fotos con su sesión o por URL firmada propia.
--   * `exports`: las exportaciones de datos (T9.6, zip). Solo `service_role` escribe y firma la descarga (24 h): no hay política
--     para `authenticated`, de modo que ni el propio usuario lee el archivo por la API de Storage.
--
-- La RLS de `storage.objects` y `storage.buckets` la activa Supabase y las tablas son de `supabase_storage_admin`: aquí solo se
-- crean los buckets y las políticas. `anon` no recibe ninguna (los permisos por defecto de esas tablas no valen sin política) y
-- `authenticated` no puede tocar `storage.buckets`.
--
-- Lo que NO impone la base de datos: el tamaño y el tipo MIME de un archivo los comprueba la API de Storage (415 si no es JPEG,
-- rechazo si pasa de 3 MiB; el MIME va por la cabecera, no por los bytes), no SQL; un INSERT directo en `storage.objects` los
-- salta, y tampoco hay tope de objetos. Solo es alcanzable con SQL sobre `storage`, que la API REST no expone (solo `public`).
-- Subir una foto tampoco exige el consentimiento de fotos (lo exige la pantalla; el consentimiento gobierna lo que lee el
-- profesional, como en la 011) y no hay tope de fotos por cliente (T10.5).
--
-- Pendiente en otras tareas (decisiones de producto y RGPD anotadas por la revisión de seguridad):
--   * T9.4/T9.5/T9.6: `storage.objects` no está enlazada con `auth.users`: al borrar una cuenta las filas de `progress_photos` se
--     borran en cascada y los archivos quedan. El borrado tiene que hacerse por la API de Storage con `service_role` (quitar todo
--     `{user_id}/` de los dos buckets) ANTES de borrar al usuario, y comprobar que queda vacío: un `delete` por SQL borra la fila y
--     deja el archivo (por eso Storage lo prohíbe salvo que la API active `storage.allow_delete_query`). También barre los
--     huérfanos (subidos sin fila en `progress_photos`). Mantener `versioning_status = DISABLED` en los dos buckets.
--   * T9.6: la URL firmada de 24 h de `exports` es una credencial al portador con todos los datos de salud del usuario: valorar
--     15–60 minutos, o que la app autenticada pida cada vez una URL corta a la Edge Function. T9.9 tiene que borrar el archivo al
--     llegar a `expires_at` (caducar la URL no lo borra). Sin `file_size_limit` en `exports` vale el global de Storage (50 MiB;
--     un zip con más de ~16 fotos de 3 MiB no cabe): trocear o usar subida resumable. La función debe subir con
--     `contentType: 'application/zip'` o el bucket lo rechaza.
--   * T7.3: `photo-access` debe sacar la ruta solo de `progress_photos.storage_path` (la CHECK de la 008 la ata a
--     `client_id/id.jpg`), nunca de un parámetro del profesional, y volver a comprobar vínculo y consentimiento en cada firma.
--     Sin política de UPDATE no hay `upsert` ni mover: reintentar una subida ya hecha da duplicado y la outbox debe tratarlo
--     como éxito. HEIC en iOS (M12): el bucket solo admite `image/jpeg`, hay que convertir antes de subir; los metadatos EXIF y
--     GPS se quitan en el cliente.
--   * No crear claves de acceso S3 en el panel de Supabase: el protocolo S3 se salta la RLS.

-- 1. Buckets -----------------------------------------------------------------------------------------------------
-- Si un bucket con ese id ya existiera (creado a mano desde el panel, quizá público) se corrige en vez de fallar o dejarlo como esté.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('progress-photos', 'progress-photos', false, 3145728, array['image/jpeg']),
  ('exports', 'exports', false, null, array['application/zip'])
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 2. progress-photos: solo el dueño de la carpeta ---------------------------------------------------------------------
-- Ruta exacta: `{uuid del cliente}/{uuid de la foto}.jpg`, sin subcarpetas.
create policy progress_photos_objects_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'progress-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    and (select private.my_role()) = 'client'
  );

create policy progress_photos_objects_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'progress-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy progress_photos_objects_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'progress-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

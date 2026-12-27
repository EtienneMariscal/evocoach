# Exportar los datos: desplegar y vigilar `export-my-data`

La app deja pedir una copia de los datos de la cuenta (ADR 0091). Hasta completar estos pasos, «Preparar mi copia» da error. Necesita permiso expreso: toca el proyecto alojado.

## 1. Desplegar

1. Aplica la migración 040 (`npx supabase db push --remote=<ref>`, primero con `--dry-run`).
2. Despliega la función (`verify_jwt` sale de `supabase/config.jsonc`, activado). No necesita ningún secreto propio:

   ```powershell
   npx supabase functions deploy export-my-data --project-ref <ref>
   ```

3. Comprueba que `purge-orphans` está en marcha (`docs/runbooks/purge-orphans.md`): es quien borra los archivos caducados.

## 2. Comprobar

Con una cuenta de prueba que tenga fotos: Ajustes → Privacidad → «Preparar mi copia». Al terminar, descarga cada archivo y ábrelo. El de datos debe traer `LEEME.txt`, `datos.json` y la carpeta `csv`.

## 3. Vigilar

```sql
-- Copias a medias desde hace más de una hora: alguien la dejó sin terminar, o falla.
select id, requested_at, files from public.data_exports where ready_at is null and requested_at < now() - interval '1 hour';
-- Archivos de copias caducadas que siguen guardados: debe dar 0 al día siguiente.
select count(*) from private.orphan_storage_objects(1000) where bucket_id = 'exports';
```

- Los registros de la función solo dicen `export_my_data.prepare_failed` o `export_my_data.download_failed` y un código.
- `server` siempre en la misma copia: suele ser una foto que Storage no deja leer. Si el archivo ya no existe, borra su fila de `progress_photos` y pide que lo intente otra vez.
- Un proceso cortado por CPU o memoria sale en el panel como `CPU time exceeded` o `Memory limit exceeded`: baja los 25 MiB por archivo de `private.data_export_photos` con una migración nueva.
- `rate_limited`: más de 10 lecturas de datos o 120 archivos de fotos en una hora.

# Barrido de Storage: desplegar y vigilar `purge-orphans`

Borra cada día los archivos de Storage que se han quedado sin su fila (ADR 0085). Hasta completar estos pasos no se borra ninguno. Necesita permiso expreso: toca el proyecto alojado.

## 1. Desplegar

1. Aplica la migración 038 (`npx supabase db push --remote=<ref>`, primero con `--dry-run`).
2. Mira qué borraría, antes de darle permiso para hacerlo:

   ```sql
   select o.bucket_id, o.name, s.created_at
   from private.orphan_storage_objects(1000) o join storage.objects s using (bucket_id, name);
   ```

3. Despliega la función (`verify_jwt` sale de `supabase/config.jsonc`, desactivado a propósito):

   ```powershell
   npx supabase functions deploy purge-orphans --project-ref <ref>
   ```

4. Genera un secreto propio y dáselo a la función. No lo pegues en el chat ni lo commitees:

   ```powershell
   $secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
   npx supabase secrets set "PURGE_ORPHANS_SECRET=$secret" --project-ref <ref>
   ```

5. En el editor SQL del proyecto, guarda el MISMO secreto en Vault. `project_url` es común con las demás funciones que llama un job: créalo solo si aún no está.

   ```sql
   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
   select vault.create_secret('<el secreto>', 'purge_orphans_secret');
   ```

## 2. Vigilar

El job corre a las 03:43 UTC. Para no esperar: `select private.run_purge_orphans_job();`

```sql
select last_run_at, last_count, last_failed from private.job_runs where job = 'purge_orphans';
select status_code, content, created from net._http_response order by created desc limit 5;
```

- `last_count` son los huérfanos que había al empezar. Unos pocos es normal; si no baja de un día para otro, la función está fallando.
- `last_failed` mayor que 0: no se pudo llamar a la función porque falta algo en Vault.
- Respuesta 401: el secreto de Vault y el de la función no coinciden. 500: mira los registros de la función (`purge_orphans.list_failed` es la base; `purge_orphans.remove_failed`, Storage).

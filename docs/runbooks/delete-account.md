# Borrado de cuentas: desplegar y vigilar `delete-account`

La app deja pedir el borrado de la cuenta y lo hace efectivo a los 14 días (ADR 0084). Hasta completar estos pasos, las cuentas que lo pidan quedan en pausa pero **no se borran**. Necesita permiso
expreso: toca el proyecto alojado.

## 1. Desplegar

1. Aplica la migración 037 (`npx supabase db push --remote=<ref>`, primero con `--dry-run`).
2. Despliega la función (`verify_jwt` sale de `supabase/config.jsonc`, desactivado a propósito):

   ```powershell
   npx supabase functions deploy delete-account --remote=<ref>
   ```

3. Genera un secreto y dáselo a la función. No lo pegues en el chat ni lo commitees, y no uses el de `send-push`:

   ```powershell
   $secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
   npx supabase secrets set "DELETE_ACCOUNT_SECRET=$secret" --remote=<ref>
   ```

4. En el editor SQL del proyecto, guarda el MISMO secreto en Vault. `project_url` es común con `send-push`: créalo solo si aún no está.

   ```sql
   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
   select vault.create_secret('<el secreto>', 'delete_account_secret');
   ```

## 2. Comprobar

Con una cuenta de prueba, pide el borrado en la app y adelanta su plazo:

```sql
update public.deletion_requests
set requested_at = now() - interval '15 days', execute_after = now() - interval '1 minute'
where user_id = '<id de la cuenta de prueba>' and cancelled_at is null;
```

El job corre en el minuto 17 de cada hora. Después, la cuenta no debe existir en Auth ni tener archivos en Storage.

En local, `npm run test:account` hace el recorrido entero (alta, fotos, copia de los datos y borrado) con las funciones de verdad. También corre en el CI (`account-check`, ADR 0094).

## 3. Vigilar

```sql
select last_run_at, last_count, last_failed from private.job_runs where job = 'delete_account';
select status_code, content, created from net._http_response order by created desc limit 5;
```

- `last_failed` mayor que 0: hay cuentas vencidas desde hace más de un día. Hay que resolverlo: el plazo se le ha prometido a la persona.
- Respuesta 401: el secreto de Vault y el de la función no coinciden. 500 con `server`: falta `DELETE_ACCOUNT_SECRET`.
- 500 con `failed` mayor que 0: mira los registros de la función. `delete_account.storage_failed` es Storage; `delete_account.user_failed`, Auth. Se repite solo en la siguiente pasada.

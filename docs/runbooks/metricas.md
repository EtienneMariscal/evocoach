# Métricas, jobs y alertas: qué mirar cada semana

Todo se ejecuta en el editor SQL del panel de Supabase, en el proyecto que quieras mirar. Solo lee. Por qué es así: ADR 0100.

## 1. Los objetivos de la beta

```sql
select * from private.beta_goals();
```

| `goal` | Qué dice | Objetivo |
| --- | --- | --- |
| `professionals_publishing_in_7_days` | De los profesionales nuevos, cuántos publican un plan en sus primeros 7 días (%) | 70 |
| `clients_recording_in_48_hours` | De los clientes nuevos, cuántos registran algo en las 48 h siguientes a vincularse (%) | 60 |
| `clients_recording_in_week_4` | Cuántos siguen registrando en su cuarta semana (%) | 60 |
| `checkins_answered` | Check-ins contestados, de los que tocaban (%) | 60 |
| `active_professionals` | Profesionales activos la última semana | 5 |
| `linked_clients` | Clientes con profesional al acabar la última semana | 25 |
| `average_adherence` | Adherencia media de los últimos 7 días (%); vacía con menos de 5 clientes | — |

`met` dice si se llega. `reached` y `total` son los dos números del porcentaje: con 2 de 3, un 66,7 % no significa mucho. Los porcentajes salen de las 12 últimas semanas; los check-ins, de las 3 o 4 últimas.

## 2. Si mejora o empeora

```sql
select * from private.weekly_metrics();
```

Una fila por semana completa, la última primero. Un hueco vacío quiere decir «aún no se puede saber», no cero. Para ver más semanas: `private.weekly_metrics(26)`.

## 3. Los jobs

```sql
select * from private.job_health();
```

| `status` | Qué hacer |
| --- | --- |
| `ok` | Nada |
| `never` | Nada si se acaba de crear y es de los diarios. Si no, como `late` |
| `late` | No corre o falla entero. Mira por qué con la consulta de abajo |
| `failing` | Corrió, pero algo no salió. Mira los registros de su Edge Function, si llama a una. En `heartbeat`, falta activarlo (apartado 5) |
| `off` | Alguien lo ha desactivado |

```sql
select d.start_time, d.status, d.return_message
from cron.job_run_details d join cron.job j using (jobid)
where j.jobname = '<el job>'
order by d.runid desc limit 10;
```

## 4. La alerta de errores de Sentry

Creada el 28 de diciembre de 2026, con el correo de prueba recibido. Avisa de todo lo que entra en el proyecto `evocoach-app`: un error nuevo, uno que empeora y uno que vuelve. Para verla o cambiarla: **Monitors → Alerts**.
El botón **Send Test Notification** de la edición comprueba que el correo sigue llegando.

## 5. El aviso de jobs parados

Cada hora, el job `heartbeat` le dice a Sentry si los demás van bien (ADR 0101) y si no queda ninguna denuncia por atender (ADR 0113). Llega un correo si algo va mal o si la señal deja de llegar.

Activo en staging desde el 28 de diciembre de 2026, con el correo de prueba recibido. En producción se activa al montarla ([`montar-produccion.md`](montar-produccion.md) §7).

### Activarlo (una vez por proyecto)

Necesita permiso expreso: la base empieza a llamar a un servicio externo. En Sentry no hay que crear nada.

1. Aplica la migración 049.
2. Copia el DSN en Sentry: **Settings → Projects → evocoach-app → Client Keys (DSN)**. Es el mismo que lleva la app.
3. En el editor SQL, guárdalo en Vault junto con el nombre del entorno (`staging` o `production`):

   ```sql
   select vault.create_secret('<el DSN>', 'sentry_dsn');
   select vault.create_secret('staging', 'sentry_environment');
   ```

4. Manda la primera señal, espera unos segundos y mira la respuesta. Tiene que haber un `202`:

   ```sql
   select private.run_heartbeat_job();
   ```

   ```sql
   select status_code, error_msg, created from net._http_response order by id desc limit 5;
   ```

5. Comprueba que en Sentry ha aparecido el vigilante `evocoach-jobs`, con el entorno en verde.
6. Prueba el correo: manda dos señales malas seguidas y, cuando llegue, una buena para cerrarlo.

   ```sql
   select private.send_heartbeat(false);
   ```

   ```sql
   select private.send_heartbeat(true);
   ```

### Cuando llega el correo

Puede ser un job o una denuncia, y el correo no dice cuál. Ejecuta `select * from private.open_reports();` y, si sale alguna, sigue [`denuncias.md`](denuncias.md). Ejecuta también `select * from private.job_health();` y sigue la tabla del apartado 3. Si la consulta no responde, el problema es la base: mira si Supabase ha pausado el proyecto.

### Apagarlo

Borra los dos secretos (`delete from vault.secrets where name in ('sentry_dsn', 'sentry_environment');`) y quita el entorno en Sentry. Si no, avisará de que la señal ha dejado de llegar.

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
| `failing` | Corrió, pero algo no salió. Mira los registros de su Edge Function, si llama a una |
| `off` | Alguien lo ha desactivado |

```sql
select d.start_time, d.status, d.return_message
from cron.job_run_details d join cron.job j using (jobid)
where j.jobname = '<el job>'
order by d.runid desc limit 10;
```

## 4. La alerta de Sentry (se crea una vez)

Hace falta tu cuenta. Los nombres son los de la documentación de Sentry a 28 de diciembre de 2026; no se ha probado en la cuenta del proyecto.

1. Entra en la organización `evocoach` y ve a **Monitors → Alerts → Create Alert**.
2. **Source**: «Alert on all issues in selected projects», y elige `evocoach-app`.
3. **Environment**: déjalo en «All Environments».
4. **When**: añade «A new issue is created», «An issue escalates» y «A resolved issue regresses».
5. **If**: nada. Sin filtros avisa de todo, que es lo que interesa con pocos usuarios.
6. **Then**: «Notify on preferred channel» → **Member** → tú.
7. Pulsa **Send Test Notification** y comprueba que llega el correo. **Eso es lo que da T10.6 por comprobada.**
8. Ponle nombre y guárdala.

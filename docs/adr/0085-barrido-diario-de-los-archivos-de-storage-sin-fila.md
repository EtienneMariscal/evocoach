# 0085 · Barrido diario de los archivos de Storage sin fila

- **Estado**: Aceptada
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T9.5 («Purga de Storage + _cron_ de huérfanos», aceptación: «No quedan objetos»). Migración 038 y función `purge-orphans`, sin cambios en la app. **La función no
  está desplegada.**

## Contexto

Un archivo y su fila se escriben en dos pasos, y borrar una fila no borra su archivo. Así quedan fotos que nadie ve ni puede borrar desde la app: una subida a medias (ADR 0059), algo subido por fuera
de la app, o las de una cuenta borrada desde el panel de Supabase. Borrar una cuenta desde la app ya vacía su carpeta antes (T9.4, ADR 0084); esto es la red que recoge lo demás.

## Decisión

**1. Manda la fila.** `orphan_storage_objects()` da los archivos sin fila en la tabla de su bucket: `progress_photos` para `progress-photos` y `data_exports` para `exports` (T9.6). Se compara la ruta
entera, no el id. De una cuenta borrada caen las filas en cascada, así que sus archivos salen aquí sin tratarla aparte.

**2. 24 horas de margen desde que se subió.** Guardar una foto son segundos; con un día no se borra una que se está guardando. A cambio, un archivo sin dueño puede vivir hasta dos días.

**3. Los borra una Edge Function por la API de Storage**, porque un `delete` por SQL quitaría el registro y dejaría el archivo. `purge-orphans` va por tandas de 100 y vuelve a listar hasta que no sale
ninguno, con un tope de 1000 por llamada. No admite parámetros: qué borrar lo dice solo la base.

**4. Un job diario** (03:43 UTC), con el mismo patrón que `send-push` (ADR 0076): secreto propio, y no llama a nada si no hay huérfanos o faltan los secretos en Vault.

**5. Un bucket nuevo no se barre solo.** Sin saber qué tabla manda en él, todo parecería huérfano. La prueba `050_purge_storage_orphans` falla al añadir un bucket y dice qué hay que tocar.

## Consecuencias y límites

- **Hasta desplegar la función no se borra nada.** Se ve en `private.job_runs`: `last_failed` cuenta los huérfanos que se quedan porque no se pudo llamar. Si la función está desplegada pero falla, lo que
  se nota es que `last_count` no baja de un día para otro. Pasos en `docs/runbooks/purge-orphans.md`.
- Si alguien deja una foto a medio guardar más de 24 horas y pulsa «Reintentar» en el mismo instante en que corre el job, podría quedar una fila sin archivo. Se asume.
- No mira lo contrario (filas sin archivo): la app dice que no ha podido cargar esa foto y deja borrarla.
- Solo ve lo que Storage tiene registrado en `storage.objects`. Un archivo que esté en el almacén sin registro no sale.
- Los archivos de una exportación caducada también se borran aquí, aunque su fila siga (migración 040, ADR 0091). La fila la quitará T9.9.

## Alternativas consideradas

| Alternativa                                        | Por qué no                                                                                      |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Trigger que borre el archivo al borrar la fila     | Storage no deja borrar por SQL, y no cubre lo que nunca tuvo fila                               |
| Guardar primero la fila y después el archivo       | La galería enseñaría fotos que no existen cada vez que fallara una subida                       |
| Hacerlo dentro de `delete-account`                 | Son dos permisos distintos: aquella borra personas; esta no debería poder                       |
| Cada hora                                          | Con 24 horas de margen no aporta nada                                                           |

## Verificación

- pgTAP `050_purge_storage_orphans` (32 pruebas) y 36 mutantes SQL; Jest, 15 mutantes de la función. Todos detectados.
- `index_test.ts` arranca la función de verdad contra un servidor falso; en esta máquina se ha ejecutado con un sustituto de Deno, y con Deno lo ejecuta el CI.
- Contra el Supabase local, con tres fotos subidas a Storage: se borra la que no tiene fila y lleva dos días, también del disco; se quedan la guardada y la recién subida.

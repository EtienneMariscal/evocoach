# 0041 · Control de concurrencia optimista: `updated_at` como versión de lo que se edita en un plan

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.14 (plan §13, M4: «Autoguardado + borradores + control de concurrencia (`updated_at`)»; aceptación: «Dos
  pestañas no se pisan en silencio»). Cierra el «gana el último» que los ADR 0038, 0039 y 0040 dejaron anotado como límite.

## Contexto

Hasta ahora, editar algo de un plan (la cantidad de un alimento, el nombre de un día, las series de un ejercicio, los objetivos) era
un `update … where id = x`: si el profesional lo hacía a la vez en dos dispositivos (o en la app y en una pestaña del futuro panel
web), el segundo guardado pisaba el primero sin avisar ni a uno ni al otro. Reordenar y duplicar ya estaban a salvo (la RPC recibe
la lista completa y responde `conflict` si ya no es la de la base), y añadir o quitar no pisa nada; lo que faltaba eran las cinco
ediciones «en su sitio».

## Decisión

1. **Versión de fila = su `updated_at`.** El cliente manda la marca que leyó y la escritura solo se hace si sigue siendo esa:
   `update … where id = x and updated_at = <marca leída>`. En READ COMMITTED la comprobación es atómica: una escritura que espera el
   bloqueo de otra vuelve a evaluar el filtro con la fila ya cambiada y no toca nada. Con PostgREST basta un filtro más (`.eq(
   'updated_at', marca)` y `.select('id')` para saber cuántas filas se tocaron): no hace falta RPC ni columna `version`.
2. **Migración 019**: `plan_days`, `diet_meals`, `diet_meal_items` y `routine_exercises` ganan `updated_at timestamptz not null default
   now()` (`plans` ya la tenía desde la 001). Sin tablas nuevas: no hay RLS ni `GRANT` que añadir (el `SELECT` ya es de toda la tabla,
   y las columnas nuevas NO entran en el `GRANT` de `update`: el cliente no puede escribirlas, `42501`).
3. **La marca solo se mueve cuando cambia el contenido, no la posición.** El trigger `private.set_content_updated_at()` (before
   update, uno por tabla) compara la fila nueva y la vieja SIN `position` ni `updated_at` (`to_jsonb(new) - … is distinct from
   to_jsonb(old) - …`) y solo entonces pone `clock_timestamp()`; si no, conserva la de antes. Así reordenar o desplazar posiciones
   (las RPC de la 017 y la 018) no invalida la edición que alguien tiene a medias de OTRA comida o ejercicio, y reescribir los mismos
   valores tampoco la mueve. Se usa `clock_timestamp()` y no `now()` para que dos escrituras de una misma transacción tengan marcas
   distintas (y se puedan probar). Los triggers van después de los de snapshot (`…_3_…` en alimentos y ejercicios) para ver la fila
   completa. `plans` conserva su propio trigger de la 001 (`now()`): cualquier cambio del plan, incluso renombrarlo o cambiar su
   estado, invalida un formulario de objetivos abierto, que es lo prudente.
4. **La marca viaja como texto.** El dominio guarda `updatedAt: string` tal como lo devuelve la base (`…10:00:00.123456+00:00`):
   convertirla en `Date` perdería los microsegundos y la comparación fallaría siempre. supabase-js la codifica bien en la URL (`+`
   → `%2B`; comprobado contra el cliente, no contra un PostgREST real).
5. **Sin filas tocadas ≠ siempre el mismo error.** El repositorio hace una segunda consulta (`whyNoRows`: `select id … maybeSingle()`):
   si la fila sigue ahí → `AppError('conflict')` («otro cambió esto antes», o el plan se archivó entretanto); si ya no existe (o no
   es suya, la RLS no distingue) → `not_found`. Son dos consultas sin atomicidad entre ellas: si borran la fila justo en medio sale
   `conflict` en vez de `not_found`, y da igual porque en los dos casos la pantalla vuelve a leer.
6. **La pantalla actúa sobre el conflicto.** `isStaleEdit(error)` (dominio) reconoce el `conflict`; las cinco pantallas de edición
   (alimento, ejercicio, día, comida, objetivos) cierran el formulario para que se vea lo que hay ahora y avisan con el texto de
   siempre (`errors:conflict`, «Esto ya ha cambiado. Actualiza e inténtalo de nuevo.»), sin «Reintentar»: repetir lo mismo con la
   marca vieja volvería a chocar. Los demás fallos (red, 5xx) conservan el formulario y reintentan como antes.
7. **Una edición no termina hasta que se ha vuelto a leer.** `useStructureMutation` devuelve la promesa de `invalidateQueries` en
   `onSettled`: la mutación sigue «en curso» (botón con progreso, desactivado) hasta que llega la lectura nueva con la marca nueva.
   Sin esto, volver a editar enseguida mandaría la marca de ANTES de guardar y chocaría con el propio cambio.
8. **Autoguardado y borradores: no se añade nada.** Cada pieza del plan se guarda en el momento (T4.8–T4.13) y el plan sigue en
   estado `draft` hasta publicarlo (T4.17): ese es el borrador, y no hay un documento entero pendiente de guardar. No hay borrador
   local de un formulario a medias (cerrar la app con un campo escrito sin guardar lo pierde). El plan (§3.4) mencionaba borradores
   locales «en el constructor»; se aplaza a si los probadores pierden trabajo, porque exige una cola local por usuario.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack) ni contra el PostgREST de staging, y no hay E2E (Maestro no se ha podido
  ejecutar aquí). Sí se probaron: la migración y su comportamiento en pgTAP (53 casos: marca que sube con el contenido y no con la
  posición, escritura condicionada con la marca buena y la vieja en las cinco tablas, otro profesional, plan archivado, reordenar y
  duplicar sin invalidar marcas), el repositorio, los hooks y las cinco pantallas con el cliente simulado.
- **Borrar y añadir no llevan marca**: quitar un alimento que otro acaba de cambiar lo quita igualmente; editar uno que otro quitó
  sale como `not_found`. No pisa datos (borrar es explícito), pero tampoco avisa de que el otro había cambiado la fila.
- **Los dos dispositivos comparten la marca solo si leyeron lo mismo**: la pantalla no se refresca sola cuando otro guarda (sin
  Realtime hasta la fase 2), así que el conflicto se descubre al guardar, no antes.
- Un plan archivado que se edita con la pantalla vieja abierta sale como `conflict` («Esto ya ha cambiado»); la lectura siguiente
  muestra el plan archivado, ya de solo lectura.
- Editar un plan ACTIVO cambia lo que ve el cliente y no sube `plans.version` (llega con T4.17).
- La migración 019 está aplicada en la base local y se aplica a staging con el permiso vigente, tras `--dry-run`.

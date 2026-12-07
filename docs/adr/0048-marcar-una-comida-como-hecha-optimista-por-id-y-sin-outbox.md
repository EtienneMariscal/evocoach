# 0048 · Marcar una comida como hecha: escritura optimista por `id`, una a una y sin outbox todavía

- **Estado**: Aceptada
- **Fecha**: 2026-12-07
- **Tarea relacionada**: T5.2 (plan §13, M5). Depende de T5.1 (ADR 0045) y de la migración 008 (`meal_completions`). **Sin migración.**

## Contexto

«Hoy» del cliente (T5.1) enseña las comidas del día pero no deja marcar lo que se ha comido. La tabla ya existe desde la
migración 008: una fila por `(client_id, meal_id, local_date)`, con `id` **generado por el dispositivo** (UUIDv7, sin valor por
defecto en la base), estado `done` | `skipped` y un trigger que solo deja crear la marca si la comida es del plan del cliente.
La RLS exige además que el plan esté ACTIVO. La outbox (T6.2–T6.6) llega después: aquí la escritura es directa y el aplazamiento
está declarado en la propia migración («el upsert directo por la clave natural … lo resolverán las RPC de T6.5»).

Hay una trampa en esa tabla: un `upsert` de PostgREST por la **clave natural** sobre una fila que ya existe con OTRO `id` intenta
cambiar el `id`, y el trigger lo rechaza con `meal completion key is immutable` (`42501`), que la app traduciría como «sesión caducada».

## Decisión

1. **Marcar es un upsert por `id`, no por la clave natural.** `mealCompletionsRepository.markDone` manda las siete columnas con
   `onConflict: 'id'`. El id es el de la marca que la pantalla ya conoce (p. ej. una `skipped` que pasa a `done`) o un UUIDv7 nuevo
   (`core/utils/uuid.ts`, bytes de `expo-crypto`: Hermes no trae `crypto.getRandomValues`). Repetir la misma escritura es inocua
   (reintentos) y otro dispositivo con otro id para la misma comida y día da `23505` → `conflict`, que la pantalla deshace y relee.
2. **Desmarcar es borrar la fila por su id** (`unmark`). Es idempotente: si ya no está, no es un error. La base permite borrar
   aunque el plan se haya archivado (el borrado no depende del plan). `skipped` («omitida») existe en la base pero esta tarea no la
   crea: una marca `skipped` se enseña como no hecha y marcarla la pasa a `done` reutilizando su id.
3. **Actualización optimista** (`useSetMealDone`): la casilla cambia al tocar y la escritura va detrás.
   - Si falla, se **deshace SOLO esa comida** (`withCompletion` / `withoutCompletion` sobre la entrada de esa comida), no se
     restaura la lista entera: eso pisaría lo marcado mientras tanto. Sale el aviso con el texto de su código y «Reintentar» si
     repetir puede arreglarlo; el reintento repite EXACTAMENTE lo mismo (mismo id, misma `client_updated_at`).
   - Un fallo que repetir no arregla (permiso, la comida ya no es del plan) relee también la dieta: lo más probable es que el
     profesional la haya cambiado.
   - Las escrituras van **de una en una** (`scope` de la mutación): marcar y desmarcar la misma comida seguidas llega en orden y el
     borrado usa el id que generó el alta.
   - Se **relee lo marcado solo al terminar la última** escritura en curso o en cola (`isMutating === 1`): leer a mitad pisaría la
     casilla de las que aún no han llegado. Una lectura en curso al tocar se cancela por el mismo motivo.
4. **Sin red la escritura falla enseguida** (`networkMode: 'always'`, fijado en la propia mutación y no solo en el valor por
   defecto de la app, ADR 0023): sin outbox nada la guardaría, así que no se deja una casilla marcada en pausa. Sale el aviso de
   red con «Reintentar».
5. **Las casillas esperan a saber qué hay marcado.** Mientras se leen las marcas del día (o si no se pueden leer: aviso con
   «Reintentar») están desactivadas: marcar a ciegas duplicaría o pisaría. Las marcas cuelgan de la clave `['today', cuenta,
   'meal-completions', día]`: al cambiar el día del dispositivo (`useLocalToday`) se lee otro y lo de ayer no cuenta hoy. Se
   releen al recuperar el foco de la pestaña, como la dieta.
6. **Vive en `features/today`** (`domain/meal-completions.ts`, `data/meal-completions-repository.ts`,
   `hooks/use-meal-completions.ts`). Cuando T5.9 (vista semanal y adherencia propia) y T6.6 (outbox) las necesiten, se exportan
   por el `index.ts` o se mueven a una feature de registro; hoy solo las usa «Hoy».

## Consecuencias

- **Un `42501` lanzado por un trigger de la 008 (`meal not available`) se traduce hoy como `auth` («tu sesión ha caducado»)**: el
  traductor general solo reconoce como `forbidden` el mensaje de la RLS. Pasa si el profesional borra una comida del plan vigente
  mientras el cliente mira la lista vieja. No se arregla aquí (es `core/errors`, ADR 0018, y afecta también al constructor del
  profesional); mientras tanto la dieta se relee sola tras ese fallo. Queda como seguimiento.
- Dos dispositivos del mismo cliente que marcan la misma comida a la vez: gana el primero y el segundo ve un `conflict` y la relectura;
  el estado final es el mismo. T6.5 lo resolverá en el servidor (LWW).
- **T6.6 (outbox) tiene que decidir cómo se encola «desmarcar»**: un borrado no se puede ordenar por `client_updated_at` (LWW) sin
  una lápida. Opciones: una RPC `set_meal_completion(…, done boolean)` que borra o escribe según el último, o tratar «no hecha»
  como una fila `skipped`. No se anticipa aquí.
- La prueba pgTAP `024_meal_completion_marks.test.sql` comprueba con las mismas sentencias que genera PostgREST: alta, reintento,
  segundo dispositivo, desmarcar y volver a marcar con otro id, omitida → hecha, comida ajena o borrada, día imposible y plan
  archivado. **No se ha probado contra el PostgREST real ni en un móvil**: el mapeo `onConflict: 'id'` → `ON CONFLICT (id) DO UPDATE`
  es el estándar de la librería, pero queda por ver en staging.

## Alternativas descartadas

| Opción                                                              | Por qué no                                                                                                                    |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Upsert por la clave natural `(client_id, meal_id, local_date)`      | Con una fila existente de otro id intenta cambiar el `id` y el trigger lo rechaza (`key is immutable`).                       |
| `onConflict: 'client_id,meal_id,local_date'` + `ignoreDuplicates`   | Descarta en silencio una marca `skipped` que debía pasar a `done` y no deja actualizar `client_updated_at`.                   |
| Restaurar la lista entera si falla una escritura                    | Pisa lo marcado mientras tanto en otras comidas (la caché es compartida por todas las casillas del día).                      |
| Invalidar y releer tras CADA escritura                              | La lectura a mitad de una ráfaga pisa la casilla de las escrituras que aún no han llegado y parpadea.                         |
| Dejar la escritura en pausa sin red (`networkMode: 'online'`)       | La casilla quedaría marcada sin que nada la guarde hasta que vuelva la red, y se perdería si se cierra la app.                |
| Guardar en una RPC nueva `mark_meal` (migración)                    | No hace falta: la 008 ya da los permisos y el trigger; la RPC de sincronización con LWW es T6.5 y la resolverá de una vez.     |
| Casillas activas mientras se leen las marcas                        | Marcar a ciegas crearía una fila con otro id para una comida que ya estaba marcada.                                           |

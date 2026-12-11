# 0050 · Peso del cliente: registro de un valor por día, historial y gráfica

- **Estado**: Aceptada
- **Fecha**: 2026-12-07
- **Tarea relacionada**: T5.6 (plan §13, M5: «Peso: registrar, historial y gráfica SVG»; aceptación: «Un valor por día (upsert)»). Sin
  migración.

## Contexto

El peso es una fila de `body_measurements` (migración 008) de tipo `weight`: `value numeric(6, 2)` entre 20 y 500, `local_date` entre
2000-01-01 y 2100-12-31 (y, al insertar, no más de un día por delante del día UTC: `private.check_log_date`) y la clave natural
`unique (client_id, local_date, type)`: un valor por día. El trigger `prepare_body_measurement` hace inmutables `id`, `client_id`,
`local_date` y `type` (un `UPDATE` que los cambie da `42501`, «measurement key is immutable») y acota `client_updated_at` a «ahora». La
RLS deja al cliente leer, insertar, actualizar y borrar lo suyo, y al profesional vinculado solo leer. Un peso también anota
`client_activity.last_weight_on` (lo usará el panel, T8.x).

Eso condiciona cómo se escribe «un valor por día»: un upsert por la clave natural (`on conflict (client_id, local_date, type)`) intentaría
cambiar el `id` de la fila que ya existe y el trigger lo rechaza.

## Decisión

1. **Feature `tracking`** (`domain` → `data` → `hooks` → `ui`): aquí crecerán las medidas (T5.7), las pestañas de Progreso (T5.8) y las
   fotos (T7.x). La pestaña «Progreso» de la zona del cliente pasa de ser un marcador a `ProgressScreen` (que por ahora es solo el
   peso); el texto del marcador (`navigation:client.progress.empty`) se borra.
2. **Repositorio** `bodyMeasurementsRepository` (consultas directas bajo RLS, sin RPC; todo lanza `AppError`):
   - `weightHistory(userId)`: los pesos del cliente (`client_id` explícito: la RLS también deja leer al profesional), del día más reciente
     al más antiguo, hasta `WEIGHT_HISTORY_LIMIT = 400` (más de un año de pesos diarios).
   - `saveWeight(input)`: **busca la fila de ese cliente, tipo y día y hace un upsert POR ID** (el de esa fila si existe; si no, un UUIDv7
     que genera el dispositivo, `core/utils/uuid`). Corregir el peso de un día es así un `UPDATE` de su fila, y repetir la misma escritura
     (un reintento tras perder la respuesta) es inocuo. Si otro dispositivo crea ese día entre la búsqueda y la escritura, sale el `23505`
     de la clave natural como `conflict`. La búsqueda se hace en la propia escritura y no con lo que hay en la caché: el historial está
     acotado y un día antiguo podría no estar en él. T6.5/T6.6 lo sustituirán por el upsert por clave natural del servidor (migración 012).
3. **Sin actualización optimista**: es un formulario que se cierra al guardar. `useSaveWeight` es una mutación `networkMode: 'always'`
   (sin red falla enseguida, ADR 0023; no queda en pausa con el botón girando mientras no haya outbox) y devuelve `save`, que **lanza**
   el `AppError` (se usa `mutateAsync`: los callbacks de `mutate` no corren si la pantalla se desmonta antes de acabar). Al terminar,
   con éxito o no, relee el historial **antes de resolver**: al volver atrás ya está el peso nuevo, y un `conflict` deja la lista al día.
4. **Dominio** (`weight.ts`, `weight-form.ts`, TS puro): límites (los de la base), orden (`sortWeightEntries`), el
   resumen (último, anterior y cambio, restado en **centésimas enteras**: `72,4 − 72,1` es `0,3`) y la geometría de la gráfica
   (`buildWeightChart`). El formulario valida en este orden y con códigos (no textos): peso obligatorio, número (coma o punto, sin
   signo), **rango sobre el valor ya redondeado a centésimas** (como `numeric(6, 2)`: `19,995` vale 20), día `dd/mm/aaaa` que exista,
   no anterior a 2000 y **no posterior a hoy** (el del dispositivo, calculado al validar y no al abrir la pantalla).
5. **Gráfica** con `react-native-svg` (**dependencia nativa nueva**, 15.16.0 con `npx expo install`; ver «Consecuencias»): una línea con el
   CALENDARIO en el eje horizontal (un hueco de dos semanas se ve como hueco, no como dos puntos juntos) y el rango de lo dibujado en el
   vertical, de los últimos 90 registros (`CHART_MAX_POINTS`). Con menos de dos registros no hay gráfica; con todos los pesos iguales la
   línea va por el medio. Se pinta un punto por registro (hasta 31) y el último, más grande. El ancho se mide con `onLayout`. Para el
   lector de pantalla es **una imagen** con una frase («de 73 kg a 72 kg, con un mínimo de… y un máximo de…») y lo que se ve (rango y
   fechas de los extremos) va también en texto: el estado nunca va solo en el dibujo. Línea con `brand.accent` (solo gráficos).
6. **Pantallas**: `ProgressScreen` → `WeightPanel` (una `FlashList`: son hasta 400 filas; la cabecera lleva «Registrar peso», el último
   peso, el cambio desde el anterior —en palabras: «Has bajado 0,6 kg desde el…»—, la gráfica y el título del historial) y
   `NewWeightScreen` en la ruta `client/weight/new` (peso con coma o punto y día con «Hoy»; si ese día ya tiene peso, el campo del día
   avisa de que se sustituirá). Al guardar vuelve atrás (`router.back()`; sin pantalla anterior, `router.replace('/client/progress')`); si
   falla, aviso con el texto de su código y «Reintentar», y el formulario conserva lo escrito. El peso **no se colorea por dirección** ni
   se compara con ningún objetivo (riesgo R11 del plan: sin objetivos automáticos de peso).
7. **Estados de lectura** como «Hoy»: cargando, fallo con el texto de su código y «Reintentar» (sin red, «sin conexión», nunca «cargando»,
   ADR 0023) y, con el historial ya leído, un refresco que falla deja la lista y avisa. Se relee al recuperar el foco
   (`useRefreshWeightOnFocus`, sin reiniciar una lectura en curso): las pestañas siguen montadas y, como el prefetch de T6.8 NO siembra el peso (trae 30 días y el historial es completo), solo
   esto mantiene la lista al día frente a otro dispositivo.
8. **Piezas compartidas que salen de esta tarea**: `core/utils/day-input.ts` (`parseDayInput`, `formatDayInput`: el `dd/mm/aaaa` ↔
   `YYYY-MM-DD` que ya tenía el formulario de asignar plantilla, T4.16, que ahora delega en él) y `core/utils/uuid.ts` (UUIDv7 del
   dispositivo; **copia idéntica** de la de T5.2, ADR 0048: el que se fusione segundo no tendrá conflicto). Y `createTestQueryClient`
   fija `gcTime: Infinity` también en las mutaciones: por defecto programan un temporizador de 5 minutos al quedarse sin observadores y
   Jest no termina al ejecutar un solo fichero hasta que vence.
9. **pgTAP** (`026_weight.test.sql`): las dos consultas de la app como SQL bajo RLS: guardar y corregir un día (misma fila), reintento,
   otro id para el mismo día (`23505`), por qué hay que escribir por id (el upsert por clave natural y mover una fila de día dan «key is
   immutable»), los límites (20 y 500 sí; 19,99 y 500,01 no; mañana UTC sí, pasado mañana y 1999 no), el historial ordenado, y quién ve y
   quién escribe (otro cliente, el profesional vinculado, otro profesional y el vínculo terminado).

## Consecuencias y límites

- **`react-native-svg` es código nativo: hace falta un cliente de desarrollo nuevo** (`eas build`, que consume cuota, ADR 0013) para
  verla en el móvil; con el que hay instalado la pestaña «Progreso» fallaría al pintarse. No se ha lanzado ninguna build.
- No se puede **borrar** un peso (no está en T5.6): se corrige volviendo a registrar ese día. Un peso puesto en un día equivocado se
  queda hasta que haya borrado (la RLS ya lo permite).
- La columna `note` no se escribe ni se enseña.
- Sin conexión no se puede guardar (falla con el aviso de red): la escritura por la outbox llega con T6.6 y la caché del historial en
  disco con T6.7.
- Los pesos más antiguos que los 400 últimos no salen en el historial (pero sí cuentan para «un valor por día»: la búsqueda de
  `saveWeight` va a la base). La gráfica dibuja los últimos 90.
- El día es el del dispositivo (`local_date`); entre medianoche UTC y la hora local de una zona por detrás de UTC la base admite hasta
  «mañana UTC», y la pantalla no deja pasar de «hoy» local.
- No se ha probado en un móvil (fuente grande, TalkBack con la gráfica, contraste de la línea sobre el fondo) ni contra el PostgREST de
  staging: las consultas son estándar de la librería y su SQL equivalente está en pgTAP.

## Actualización (T6.6b)

Guardar el peso pasa por la outbox (ADR 0002, «Actualización (T6.6b)»): `saveWeight`/`saveMeasurement` encolan un `SyncWrite` `measurement`
y la RPC `upsert_measurement` (por clave natural) sustituye la búsqueda previa y el upsert por id de esta decisión; ya no hay `conflict`
entre dispositivos. El historial se actualiza al instante (optimista) en vez de releerse al guardar, y sin conexión SÍ se puede guardar:
queda en la cola y sale al volver la red. Lo demás de este ADR sigue igual.

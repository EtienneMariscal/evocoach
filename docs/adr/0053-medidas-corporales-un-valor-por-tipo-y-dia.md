# 0053 · Medidas corporales del cliente: un valor por tipo y día, historial por tipo

- **Estado**: Aceptada
- **Fecha**: 2026-12-08
- **Tarea relacionada**: T5.7 (plan §13, M5: «Medidas: tipos, formulario, historial»; aceptación: «Validación por tipo»). Sin migración.

## Contexto

Las medidas son filas de `body_measurements` (migración 008), la misma tabla que el peso (ADR 0050), de los otros seis valores del enum
`measure_type`: `waist`, `hip`, `chest`, `arm`, `thigh` y `body_fat_pct`. `value numeric(6, 2)` con un RANGO por tipo
(`body_measurements_value_range`): cintura, cadera y pecho 20–300 cm; brazo 5–100 cm; muslo 10–150 cm; grasa 1–75 %. La clave natural es
`unique (client_id, local_date, type)`: un valor por TIPO y día. El trigger `prepare_body_measurement` hace inmutables `id`, `client_id`,
`local_date` y `type` (un `UPDATE` que cambie uno da `42501`, «measurement key is immutable») y acota `client_updated_at` a «ahora»;
la RLS deja al cliente leer, insertar, actualizar y borrar lo suyo y al profesional vinculado solo leer. Una medida que no es el peso
anota `client_activity.last_activity_at` pero no `last_weight_on`.

Todo lo que condicionó el peso vale igual: un upsert por la clave natural intentaría cambiar el `id` de la fila que ya existe y el
trigger lo rechaza.

## Decisión

1. **Mismo patrón que el peso, dentro de la feature `tracking`.** `bodyMeasurementsRepository` gana `measurementHistory(userId, type)` y
   `saveMeasurement(input)`. Las dos mitades que ya existían para el peso (leer un tipo del cliente, ordenado y con tope; buscar la
   fila de ese tipo y día y hacer upsert POR ID) pasan a ser funciones internas parametrizadas por tipo (`readHistory`, `saveForDay`),
   así que `weightHistory` y `saveWeight` hacen exactamente las mismas consultas que antes (sus pruebas no cambian).
2. **El historial se lee de UN tipo cada vez** (`measurementHistory(userId, type)`, tope `MEASUREMENT_HISTORY_LIMIT = 400` por tipo), no
   todos mezclados: con seis tipos medidos a diario un tope común se agotaría en dos meses y los tipos poco frecuentes (la grasa, una vez
   al mes) quedarían fuera. Las claves son `['tracking', cuenta, 'measurements', tipo]`: guardar un tipo invalida solo ese; al recuperar el
   foco se invalida la familia `measurements`, pero TanStack solo relee lo que está en pantalla.
3. **Dominio** (`domain/measurements.ts`, TS puro): `MEASUREMENT_TYPES` (el orden en que se enseñan), `MEASUREMENT_UNITS` (cm o
   porcentaje), `MEASUREMENT_RANGES` (los de la base; una prueba los fija para que un cambio en la migración no pase desapercibido),
   `summarizeMeasurement(entries, type)` (última, anterior y cambio, restado en **centésimas enteras** e ignorando los otros tipos) y
   `measurementOn`. `MeasurementEntry` lleva su `type`.
4. **Formulario** (`domain/measurement-form.ts`): `{ type, value, date }`. Valida el valor (obligatorio, número con coma o punto, **rango
   del tipo sobre el valor ya redondeado a centésimas**) y el día con los mismos códigos que el peso. El error de rango dice el nombre del
   tipo y SUS límites («“Brazo” debe estar entre 5 cm y 100 cm.»): el mismo número vale para el muslo y no para el brazo. El campo del día
   (existir, no anterior a 2000, no posterior a hoy) sale a `domain/day-field.ts` y lo usan el peso y las medidas.
5. **Pantallas.** La pestaña «Progreso» (`ProgressScreen`) gana un selector **Peso | Medidas** fijo arriba (un botón por sección; el
   seleccionado va relleno Y dice «seleccionado» en su nombre accesible; solo se monta la sección que se ve). `MeasurementsPanel` es UNA
   `FlashList` en todos los estados (cargando, fallo con «Reintentar», vacío, con datos): arriba el botón «Registrar medida» y el
   selector de tipo (seis botones en fila que se parten en varias, con el mismo patrón: el seleccionado va relleno y su nombre dice «medida seleccionada»); debajo, del tipo elegido, la
   última medida con su unidad, lo que ha cambiado y el historial. Cambiar de tipo no vuelve a montar el selector (no se pierde el foco
   del lector de pantalla) ni espera a la lectura del tipo anterior. `NewMeasurementScreen` es la ruta `client/measurements/new` con
   `?type=` opcional (el que se estaba viendo; un valor que no es un tipo —ni el peso— abre con la cintura): el tipo es un `radiogroup`
   de `RadioOption`, el valor lleva la unidad en su etiqueta («Valor (cm)») y, si ese tipo ya tiene medida ese día, el campo del día avisa
   de que se sustituirá. Al cambiar de tipo se limpia el error de rango del anterior. Guardar, avisar al fallar y volver siguen
   exactamente el ADR 0050.
6. **Textos.** Los nombres de tipo y la unidad se escriben con una clave entera cada uno (`useMeasurementText`: nada de plantillas, así
   que el comprobador de i18n las ve). El cambio de la grasa va en **puntos** («Ha bajado 0,5 puntos desde…»), no en «%» de un «%»; el
   resto en centímetros. `tracking:measurements.validation.` se declara como prefijo dinámico en `scripts/check-i18n.cjs`.
7. **pgTAP** (`028_measurements.test.sql`, 58 comprobaciones): las consultas de la app como SQL bajo RLS: guardar los seis tipos el mismo
   día (conviven), corregir, reintentar, otro id para el mismo tipo y día (`23505`), la clave natural y el cambio de tipo (`42501`),
   **el rango de cada uno de los seis tipos** (los dos extremos valen y un paso por fuera no, 24 comprobaciones) y el redondeo
   (4,995 de brazo vale 5,00; 4,994 no), los días (mañana UTC sí, pasado mañana y 1999 no), el historial de un tipo (sin el peso ni los
   otros), `last_weight_on` (las medidas no lo mueven) y quién ve y quién escribe (otro cliente, el profesional vinculado, otro
   profesional y el vínculo terminado).

## Consecuencias y límites

- **El brazo y el muslo no distinguen lado**: el enum tiene un solo `arm` y un solo `thigh`. Apuntar los dos lados exigiría un valor
  nuevo del enum y su rango (migración); hasta entonces es una sola medida por día y lo decide la persona.
- No se puede **borrar** una medida (no está en T5.7): se corrige volviendo a registrar ese tipo y día. La RLS ya lo permite.
- La columna `note` no se escribe ni se enseña. Sin **gráfica**: la de T5.6 es del peso (`buildWeightChart`) y las gráficas de medidas
  llegan con la ficha del profesional (T5.10).
- El selector Peso | Medidas es el mínimo para llegar a las medidas: T5.8 («Progreso con pestañas») lo amplía (fotos, entrenos) o lo
  sustituye por pestañas de verdad; la pantalla del peso no cambia.
- Sin conexión no se puede guardar (falla con el aviso de red): la escritura por la outbox llega con T6.6 y la caché del historial en
  disco con T6.7. Sin objetivos ni colores por dirección (riesgo R11 del plan).
- El tope de 400 por tipo deja fuera las medidas más antiguas (que sí cuentan para «un valor por tipo y día»: la búsqueda de
  `saveMeasurement` va a la base).
- **No probado en un móvil** (seis botones de tipo con fuente grande, el `radiogroup` con TalkBack, el teclado sobre los campos) ni
  contra el PostgREST de staging: las consultas son estándar de la librería y su SQL equivalente está en pgTAP.

## Actualización (T6.6b)

Guardar las medidas pasa por la outbox (ADR 0002, «Actualización (T6.6b)»): `saveWeight`/`saveMeasurement` encolan un `SyncWrite` `measurement`
y la RPC `upsert_measurement` (por clave natural) sustituye la búsqueda previa y el upsert por id de esta decisión; ya no hay `conflict`
entre dispositivos. El historial se actualiza al instante (optimista) en vez de releerse al guardar, y sin conexión SÍ se puede guardar:
queda en la cola y sale al volver la red. Lo demás de este ADR sigue igual.

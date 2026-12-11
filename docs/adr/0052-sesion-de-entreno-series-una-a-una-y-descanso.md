# 0052 · Sesión de entreno: empezar, registrar las series una a una y descansar

- **Estado**: Aceptada
- **Fecha**: 2026-12-08
- **Tarea relacionada**: T5.4 (plan §13, M5: «Sesión de entreno: series (kg/reps/RPE) + temporizador de descanso»; aceptación: «Registro
  guardado por serie»). Depende de T5.3 (ADR 0049) y de la migración 008 (`workout_logs`, `workout_set_logs`). **Sin migración.**

## Contexto

El cliente ya ve su rutina y la ficha de cada ejercicio (T5.3), pero no puede registrar lo que hace. Las tablas existen desde la
migración 008: un entreno (`workout_logs`: día de la rutina, día del calendario, estado `in_progress | completed | skipped`) y sus series
(`workout_set_logs`: ejercicio de la rutina, número de serie, repeticiones, carga y RPE). Ambas llevan el `id` **generado por el dispositivo**
(UUIDv7, la clave de idempotencia de la futura cola, T6.6), y los triggers comprueban que el día es de una rutina ACTIVA del cliente y que
el ejercicio es del día del entreno, y copian el plan y el nombre del ejercicio (el cliente no los manda: no están en el `GRANT`).

Dos trampas, las mismas que en T5.2 (ADR 0048): un `upsert` por la clave natural sobre una fila que ya existe con OTRO `id` intenta cambiar
el `id` y el trigger lo rechaza con `42501` («key is immutable»), que la app traduciría como «sesión caducada»; y sin red nada guarda lo
escrito hasta que exista la outbox.

## Decisión

1. **Empezar es un upsert por `id`** (`workoutSessionsRepository.start`, `onConflict: 'id'`): crea el entreno `in_progress` con la fecha
   del dispositivo (`toLocalDate()`) y la hora actual. Un reintento repite EXACTAMENTE lo mismo (`useStartSession` guarda el intento: mismo
   id, mismo día y misma hora hasta que sale bien), así que si la primera escritura sí llegó y solo se perdió la respuesta no hay dos
   entrenos. Al salir bien el intento se olvida: el siguiente entreno es otro id.
2. **«Empezar entreno» / «Continuar entreno»** en la pantalla de un día de la rutina (`StartWorkout`, solo si el día tiene ejercicios). Hasta
   saber si hay un entreno EN CURSO de ese día de la rutina y de HOY (`openFor`: el más reciente) no ofrece nada (cargando, o el error con
   «Reintentar»): ofrecer empezar a ciegas crearía un segundo entreno que se llevaría las series por su lado. Con uno en curso solo ofrece
   continuar.
   El día del calendario se mira en CADA pintado, no solo al abrir la pantalla: quien la abre antes de medianoche y empieza después crea
   un entreno con la fecha nueva, y «continuar» tiene que buscarlo con esa.
3. **La sesión** (`client/workout/session/[logId]`, el id del ENTRENO) lee en UNA consulta el entreno con sus series embebidas
   (`workout_set_logs(...)`, por la clave foránea compuesta `(workout_log_id, client_id)`), pidiendo el cliente de forma explícita (la RLS
   también deja leer al profesional vinculado), y la rutina vigente (la misma consulta que «Hoy»). Enseña los ejercicios del día del
   entreno con una fila por serie. Si el entreno no existe, o su día ya no está en la rutina (otra versión), lo dice y deja volver a «Hoy».
4. **Cada serie se guarda por separado**, al pulsar su botón: nada espera al final del entreno. `saveSet` es un upsert por `id`
   (el de la serie que ya estaba registrada o un UUIDv7 nuevo que la fila conserva entre reintentos) con SOLO las columnas del `GRANT`: sin
   `plan_id` ni `exercise_name`, que copia el trigger (el tipo generado los exige: `@ts-expect-error` con motivo, como en el constructor).
   Corregir una serie es guardarla otra vez con su id (`UPDATE`); otro dispositivo con otro id para la misma serie da `conflict` y se relee.
5. **Sin actualización optimista**: la fila pasa a «Guardada» (texto, no solo color) cuando la base de datos lo ha confirmado, y la serie
   se pone en la caché del entreno al salir bien; se relee al terminar la ÚLTIMA escritura en curso (leer a mitad pisaría las series de las
   que aún no han llegado) y también al fallar. Si falla, el aviso lleva el texto de su código y «Reintentar», y la fila conserva lo escrito.
   Lo que se ve guardado lo está.
6. **Borrar una serie** pide confirmación (`Alert`, botón `destructive`, con el nombre del ejercicio) y es borrar la fila por su id:
   idempotente (si ya no está no es un error) y permitido aunque la rutina se haya archivado (el borrado no depende del plan). La fila
   vuelve a quedar vacía.
7. **Formulario de la serie** (`domain/set-form.ts`, Zod con códigos de error traducidos): repeticiones OBLIGATORIAS y enteras de 0 a 500
   (cero es una serie fallida), carga opcional de 0 a 1000 kg con dos decimales (vacía = sin carga: peso corporal) y RPE opcional de 1 a 10
   con un decimal; coma o punto (`parseDecimal`), y se mira con el valor ya redondeado como la base. Los campos enseñan lo guardado con
   coma y sin separador de miles. El placeholder de las repeticiones es el rango del profesional. **No hay valores sugeridos** (la última vez
   es T5.5). Cada ejercicio enseña las series que tocan y «Añadir una serie» (hasta la 50, el tope de la base); una serie registrada con
   un número mayor que las planificadas se enseña igual (`rowCount`).
8. **Descanso** (`domain/rest-timer.ts`, `useRestTimer`): se guarda el INSTANTE en que acaba y lo que queda se calcula contra el reloj cada
   segundo, así que al volver de segundo plano marca lo que de verdad queda. Empieza al guardar una serie NUEVA de un ejercicio con
   `rest_seconds` mayor que 0 (no al corregir una, ni si el profesional no lo fijó o lo dejó en 0 s: no se inventa un descanso, y un reloj en
   «0:00» nada espera), con «Sumar 15 s» y «Saltar descanso».
   Al llegar a cero dice «Descanso terminado» y se queda. Va fijo encima de la lista (la lista se desplaza debajo). La región viva solo
   cubre el TEXTO de estado (se anuncia una vez al terminar), no el reloj: anunciar cada segundo sería inaguantable.
9. **Sin red la escritura falla enseguida** (`networkMode: 'always'` en cada mutación, ADR 0023): sin outbox nada la guardaría, así que no
   se deja una fila «guardada» en pausa. Sale el aviso de red con «Reintentar».
10. **Accesibilidad**: los botones de cada serie llevan el nombre del ejercicio en su nombre accesible («Guardar serie 2 de Press banca»),
    porque el texto visible («Guardar serie 2») se repite en cada ejercicio; el encabezado de cada tarjeta se lee de una vez (nombre,
    series, descanso, RPE).
11. **pgTAP** (`027_workout_session_writes.test.sql`, 36 comprobaciones): las mismas sentencias que genera PostgREST (upsert por id,
    serie sin plan ni nombre, borrado), el reintento, la corrección, la serie sin carga, la consulta de «continuar», la clave natural
    (`23505`), un ejercicio de otro día o de otro cliente, un entreno inexistente, otro cliente, días y valores fuera de rango, el profesional
    (lee, no escribe) y la rutina archivada (no se registra ni se empieza, sí se borra).

## Consecuencias y límites

- **No se puede terminar el entreno** (T5.5): queda `in_progress`. Mientras tanto no cuenta como hecho en la adherencia (ADR 0051 solo cuenta
  `completed`). Un entreno en curso de un día ANTERIOR se queda así y ya no se ofrece como «continuar» (solo el de hoy); T5.5 tiene que
  decidir qué hacer con los viejos (la base no deja terminar uno de más de 24 horas: `workout_logs_duration`).
- **Dos entrenos en curso del mismo día** (otro dispositivo, o una respuesta perdida con otro id) no se evitan en la base; «continuar»
  abre el más reciente. El otro queda como histórico en curso.
- Sin red no se registra nada (T6.6); un entreno empezado sin red no existe. El descanso no avisa con la app en segundo plano ni con la
  pantalla apagada: no hay vibración, sonido ni notificación (serían un módulo nativo y un permiso nuevos).
- La rutina que ve la sesión es la de la última lectura: si el profesional añade un ejercicio durante el entreno, aparece al releerla
  («Hoy» la relee al recuperar el foco).
- **No se ha probado en un móvil**: fuente grande (tres campos en una fila), el teclado sobre los campos, TalkBack, ni contra el
  PostgREST real (el embebido por clave foránea compuesta y `numeric` como número son lo estándar de la librería; el SQL equivalente está
  en pgTAP).
- Una pantalla con muchos ejercicios monta todas las filas (`ScrollView`): una rutina típica son decenas de filas, no cientos.

## Alternativas descartadas

| Opción                                                             | Por qué no                                                                                                                       |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Upsert por la clave natural `(workout_log_id, ejercicio, serie)`   | Con una serie que ya existe con otro id intenta cambiar su `id` y el trigger lo rechaza («key is immutable»).                    |
| Guardar todas las series al final del entreno                      | Un cierre de la app o un fallo perdería todo; el criterio de la tarea es «guardado por serie».                                   |
| Marcar la serie como guardada antes de que llegue (optimista)      | Sin outbox nada la reintentaría: la persona vería «Guardada» algo que no está. Por serie el coste de esperar es de décimas.      |
| Empezar siempre un entreno nuevo                                   | Cerrar y reabrir la app dejaría un segundo entreno en curso con las series repartidas entre los dos.                             |
| Arrancar el descanso al pulsar, aunque no se guarde                | Un descanso sin serie registrada confunde; y corregir una serie vieja no debe empezar otro.                                      |
| Descanso por defecto de 90 s si el profesional no lo fijó          | Inventa una pauta de entrenamiento: sin `rest_seconds` no hay temporizador.                                                      |
| Contar los segundos con un contador en vez de contra el reloj      | En segundo plano se pierden ticks y al volver el reloj marcaría de más.                                                          |
| Anunciar el reloj cada segundo con una región viva                 | Inaguantable con un lector de pantalla; basta anunciar «Descanso terminado».                                                     |
| Nueva RPC de sincronización para series                            | No hace falta: la 008 ya da permisos y triggers; la RPC con último-escritor-gana es T6.5 y la resolverá de una vez.              |

## Actualización (T6.6c)

Empezar el entreno, guardar y borrar series pasa por la outbox (ADR 0002, «Actualización (T6.6c)»): `start`/`saveSet`/`removeSet` ENCOLAN
`SyncWrite` `workout` y `workout_set`, y las RPC `upsert_workout_log`, `upsert_set_logs` y `delete_set_log` (por clave natural) sustituyen
los upserts por id de esta decisión: ya no se manda el plan (lo saca la RPC del día) ni hay `conflict` entre dispositivos. «Guardada» es ahora
guardada en el dispositivo, las cachés se actualizan al instante (sin relecturas hasta que la cola se vacía) y las lecturas del entreno y
del «en curso» devuelven lo local mientras quede algo sin enviar. Sin red SÍ se puede empezar y registrar. Lo demás sigue igual.

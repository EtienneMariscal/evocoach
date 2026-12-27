# 0002 · Offline con outbox propia

- **Estado**: Aceptada
- **Fecha**: 2026-11-24
- **Tarea relacionada**: T6.1–T6.12

## Contexto

El cliente debe consultar su plan y registrar comidas, entrenos, peso, medidas y check-ins sin conexión, y
sincronizar después. Los planes los edita solo el profesional, así que el cliente no genera conflictos de edición
sobre el plan: solo añade registros.

## Decisión

Caché de lectura persistida de TanStack Query + **outbox propia** en `expo-sqlite` para las escrituras del cliente:
registros idempotentes con UUIDv7 generado en el dispositivo y `client_updated_at`; el servidor resuelve con
último-escritor-gana (`ON CONFLICT … DO UPDATE … WHERE excluded.client_updated_at > …`). Un único procesador
single-flight, con orden garantizado por entidad. Una base SQLite por usuario para la cola (y, desde T6.7, otra para la caché de
consultas: ver su actualización). Fotos y edición de planes: solo online.
El acceso a datos va tras repositorios intercambiables.

## Alternativas descartadas

| Opción | Por qué no |
| ------ | ---------- |
| PowerSync | Añade un subencargado más que trata datos de salud, coste y dependencia; su estado en 2026 no está verificado. Sigue siendo el plan B gracias a los repositorios. |
| WatermelonDB | Hay que escribir la capa de sincronización a mano y la integración con Expo tiene fricción. |

## Consecuencias

Menos dependencias y control total, a cambio de mantener la sincronización propia: se cubre con pruebas de caos
(duplicados, reordenación, cierre de app). Dos dispositivos del mismo cliente escribiendo a la vez la misma
comida: gana el último (riesgo bajo, aceptado).

## Actualización (T6.1): la máquina de estados de la outbox

El dominio puro vive en `src/core/offline/domain/` (sin Expo, SQLite, Supabase ni reloj: el tiempo y el azar entran por
parámetro; la regla `offline-domain-pure` de `npm run deps` lo vigila y `jest.config.js` exige ≥ 90 % de cobertura).
Lo que se decidió, para que T6.2 (SQLite) y T6.3 (motor) lo implementen sin reinterpretarlo:

**Estados.** Una fila está `pending` (espera su turno), `sending` (la ha cogido el procesador) o `failed` (definitiva, a la
vista de la persona). No existe «hecha»: una escritura que llega se BORRA. Nada sale de la cola sin motivo: la acepta el
servidor (o ya la tenía), la descarta la persona o caduca una definitiva (30 días).

**Hechos y transiciones** (`transition(fila, hecho, { now, random })`, pura; un hecho que no vale en ese estado da `invalid`
y no toca nada):

| Estado \ hecho | claim                       | succeed | fail           | recover   | wake               | retry     | discard |
| -------------- | --------------------------- | ------- | -------------- | --------- | ------------------ | --------- | ------- |
| `pending`      | `sending` (solo si ya toca) | —       | —              | —         | adelanta la espera | —         | borrada |
| `sending`      | —                           | borrada | según el fallo | `pending` | —                  | —         | —       |
| `failed`       | —                           | —       | —              | —         | —                  | `pending` | borrada |

- `recover` es lo que se hace al arrancar con filas en `sending`: la app se cerró enviando y no se sabe si llegó. Se
  vuelven a enviar sin gastar un intento; es seguro porque cada escritura lleva el UUID del registro (upsert idempotente).
- `wake` (red recuperada, «Sincronizar ahora») adelanta la espera de una `pending` hasta ahora; nunca la retrasa.
- `retry` deja una definitiva como nueva (0 intentos, sin error); `discard` no vale con una fila `sending`.

**Clasificación del fallo** (`classifyFailure`, a partir del `AppError` que da `mapSupabaseError`; manda el código de la
base de datos sobre el tipo, que a veces engaña):

| Fallo                                                                | Clase       | Qué pasa con la fila                                                     |
| -------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------ |
| `23505`, 409 sin código, `already_submitted`                         | `duplicate` | Éxito idempotente: se borra.                                             |
| red, 5xx, límite de peticiones                                       | `retry`     | `pending`, +1 intento, espera con _backoff_ y _jitter_.                  |
| sesión caducada (`auth`; `42501` con un 401)                         | `auth`      | `pending` ya enviable y SIN gastar intento; nunca `failed`.              |
| permisos, no encontrada, conflicto (`23503`), dato inválido, `42501` | `permanent` | `failed` con su código y la hora; se queda a la vista 30 días.           |
| desconocido                                                          | `uncertain` | Como `retry` dos veces; a la tercera (`MAX_UNKNOWN_ATTEMPTS`), `failed`. |

El motor (T6.3) es quien, ante un `auth`, intenta renovar la sesión y, si no puede, PAUSA la cola entera y pide iniciar
sesión: la fila no se descarta nunca por eso. `42501` sin 401 es definitivo aunque `mapSupabaseError` lo llame `auth`
(un trigger propio rechaza la fila): tratarlo como sesión caducada la repetiría para siempre.

**Espera entre intentos.** `backoffDelayMs(intentos)`: el tope es `2 s · 2^(intentos − 1)` con techo de 5 minutos, y la
espera real es un valor al azar entre la mitad del tope y el tope (_jitter_ «equal»: nunca 0, sin avalancha al volver la
red).

**Orden y single-flight** (`selectNext`, `nextDueAt`). El orden está garantizado por `entityKey`, no global: solo puede
salir la PRIMERA fila de cada clave, y solo si está `pending` y ya toca; de las que pueden, la más antigua (creación y,
a igualdad, id). Una definitiva, o una que espera su turno, bloquea las posteriores de SU clave (no se envía una serie
antes que su entreno) y no las de las demás: un mensaje envenenado no frena al resto. Mientras haya una `sending` no sale
ninguna. `nextDueAt` dice cuándo despertar al procesador; `expiredFailedIds`, qué definitivas llevan 30 días.

**`lastError` guarda solo un código del catálogo** (`errors:<código>`), nunca el mensaje del servidor: puede repetir datos
de salud (regla 4 de `CLAUDE.md`).

Sigue pendiente, por orden: T6.2 (SQLite por usuario y `OutboxRepository`, con `expo-sqlite`, módulo nativo: pide una
build nueva), T6.3 (el motor que usa este dominio) y T6.4–T6.12.

## Actualización (T6.2): la outbox en disco

`src/core/offline/` guarda la cola en la base SQLite cifrada de cada usuario (ADR 0009) y la deja lista para el motor (T6.3):

- **Un solo camino para cambiar un estado.** `OutboxRepository.apply(id, hecho, ctx)` lee la fila, deja decidir a `transition` y
  escribe el resultado (cambio, borrado o nada) en UNA transacción; da `updated`, `removed`, `invalid` (con su motivo) o `missing`.
  Solo cambian el estado, los intentos, la espera, el error y la fecha de fallo: la identidad de la fila no se toca nunca.
- **Todo serializado.** Las operaciones del repositorio, lecturas incluidas, se ejecutan una tras otra: comparten conexión y una
  lectura lanzada en medio de una transacción vería lo que aún no se ha confirmado. `recoverInterrupted` (al arrancar: `sending` →
  `pending`), `wakeAll` (red recuperada o «Sincronizar ahora»), `purgeExpired` (definitivas de 30 días), `counts` (para la insignia),
  `clear` y `close` completan lo que pide T6.3.
- **Se valida lo que se lee y lo que se encola.** Una fila que no cumpla el esquema (Zod) se descarta y se registra solo CUÁNTAS
  (`outbox.rows_invalid`), nunca su contenido; un `last_error` de una versión que no existe se lee como `unknown`. Al encolar se
  rechaza lo que luego no se podría leer (cadenas vacías, instantes con decimales) y lo que es de otra cuenta, para no perder una
  escritura sin avisar.
- **Esquema por versiones** en `PRAGMA user_version`, solo hacia delante; una base más nueva que la app no se toca. Los `CHECK` de
  la tabla repiten lo que el dominio da por hecho (tres estados, intentos sin signo, fecha de fallo si y solo si es definitiva).
- **Lo nativo, en un solo fichero.** `native.ts` es el único que importa `expo-sqlite`, `expo-secure-store` y `expo-crypto`; el resto
  recibe lo que necesita y se prueba en Jest con SQL real (`node:sqlite`, ya en Node 24 del CI) y un SQLCipher simulado.

**No verificado en un móvil.** Jest no ejecuta código nativo. Falta comprobar en un dispositivo, con una build que lleve este código
(el módulo nativo ya está en las builds desde T0.13, hace falta JS nuevo), que `PRAGMA cipher_version` devuelve fila, que la base
persiste tras matar la app (la aceptación de la tarea) y que la clave sobrevive; y medir las escrituras por lotes que pedía el ADR 0009.

## Actualización (T6.3): el motor de sincronización

`createSyncEngine` (`src/core/offline/sync-engine.ts`) une el dominio (T6.1) y el repositorio (T6.2): coge la fila que toca
(`selectNext`), la envía, y deja que `transition` decida qué le pasa. No sabe qué se envía: recibe `send(fila, { signal })`
(T6.6) y `refreshSession()` (T6.10), así que se prueba entero con SQL real y sin red.

- **Un solo envío a la vez y un solo motor por cuenta.** `run()` es single-flight: una llamada a mitad de tanda se une a ella y,
  al acabar, se mira otra vez (una escritura encolada justo entonces no espera al siguiente disparador). Al empezar cada tanda las
  filas `sending` vuelven a la cola (`recoverInterrupted`) y caducan las definitivas de 30 días; por eso no puede haber dos motores.
- **Qué corta la tanda.** Un fallo de red o el límite de peticiones (`isGlobalFailure`, dominio) dice algo de TODOS los envíos:
  se corta y se espera con una espera GLOBAL creciente (2 s, 4 s… tope 5 min, con «jitter»; se reinicia al salir bien un envío y
  con `wake`). Un 5xx puede ser de una sola fila: esa espera con su «backoff» y las demás salen, igual que una rechazada para
  siempre (`failed`), que solo bloquea a las posteriores de SU clave. Es lo que pide la aceptación: un mensaje envenenado no
  bloquea a los demás.
- **Sesión caducada.** Un 401 llama a `refreshSession()`: `renewed` reenvía ya (sin gastar intento, T6.1), `offline` espera como
  una falta de red y `expired` PAUSA la cola hasta `resume()`. Un segundo 401 tras renovar, sin que nada saliera bien entre
  medias, también pausa: renovar no basta y repetir daría vueltas para siempre sin gastar intentos. Pausar nunca descarta nada.
- **Un envío no puede colgarse.** Pasados `SEND_TIMEOUT_MS` (30 s) se aborta la señal y cuenta como fallo de red: una conexión rota
  al cambiar de wifi a datos no puede parar la cola. Reenviar es seguro porque el servidor hace un upsert por el UUID del registro.
- **Parar.** `stop()` aborta el envío en curso y la fila vuelve a `pending` con `recover` (no es culpa de la fila: no gasta
  intento). No espera a un envío que ignora la señal: aunque acabe bien justo entonces, el servidor ya la tiene y el reenvío
  (idempotente) la borrará como duplicada.
- **Coste.** Cada vuelta de la tanda relee la cola (`list`), así que una tanda de n filas lee O(n²) filas. Con las decenas de
  escrituras que se acumulan sin red es irrelevante; si algún día no lo fuera, el motor llevaría la lista en memoria.
- **Los temporizadores pueden saltar antes de tiempo** para el reloj (no miden igual): si al despertar sigue vigente la espera
  global, el motor la vuelve a armar en vez de quedarse parado hasta el siguiente disparador.
- **Qué se registra.** Solo código, tipo, intento y recuentos (`sync.send_failed`, `sync.paused`, `sync.run_finished`…): nunca el
  mensaje del servidor ni el contenido de la fila.
- **Lo que NO hace** (siguientes tareas): los disparadores (NetInfo, primer plano, tras encolar, botón: T6.4), los adaptadores que
  llaman al servidor (T6.5 y T6.6), la insignia y la pantalla de pendientes (T6.9: `getState()`/`subscribe()` ya dan la fase) y
  el cableado de la sesión (T6.10: `refreshSession`, `resume` tras iniciar sesión, `stop` y `deleteOutbox` al cerrarla).

## Actualización (T6.4): los disparadores y la sesión de sincronización

El motor (T6.3) solo envía cuando alguien lo despierta. `startSyncTriggers` (`sync-triggers.ts`) lo despierta en cuatro momentos
(no hay sincronización en segundo plano en el MVP) y `startSyncSession` (`sync-session.ts`) une todo lo de UNA cuenta.

| Disparador | Qué hace | Por qué así |
| ---------- | -------- | ----------- |
| Arranque (inicio de sesión o de la app) | `wake()` una vez | Lo que quedó de la vez anterior sale ya, aunque esperara un «backoff». |
| Vuelve la red | `wake()`, sin freno | Quita la espera global y adelanta las filas que esperaban: es la aceptación de la tarea («reconectar vacía la cola»). |
| Se pierde la red | Nada | El primer envío que falle lo detecta y el motor espera solo; no hace falta fiarse de un aviso del sistema que a veces miente. |
| Vuelve a primer plano | `wake()`, como mucho cada 10 s | Sin el freno, quien salta entre aplicaciones reenviaría en cada salto una fila rechazada a medias (5xx), saltándose su «backoff». |
| Tras encolar | `run()` | Respeta las esperas: una escritura nueva no quita la espera por falta de red. |
| «Sincronizar ahora» | `wake()` | La persona manda: quita la espera y envía. |

- **La red** sale de `expo-network` (la misma fuente que el `onlineManager` de las consultas, ADR 0023): con red es `true` o
  `undefined` (no se sabe) y solo `false` es «sin red». No se usa `isInternetReachable` (en Android es `false` en redes que el
  sistema no ha validado aunque nuestro servidor conteste).
- **Un solo motor por cuenta.** El motor devuelve a la cola lo que quedó `sending` al empezar cada tanda, y eso solo es seguro con un
  único procesador. `startSyncSession` lo garantiza: arrancar otra vez la misma cuenta da la sesión que ya corre, y si esa cuenta se
  está cerrando espera a que acabe (la base y su clave no se pueden abrir a la vez que se cierran) y abre una nueva.
- **Un solo camino para escribir en la cola desde la app:** `session.enqueue(entrada)` guarda con el reloj de la sesión y manda
  enviar. `session.repository` es para leer y para la pantalla de pendientes (T6.9).
- **Ningún aviso rompe nada.** Los avisos no lanzan ni dejan promesas sueltas; una fuente que no se puede escuchar (módulo nativo
  ausente) se registra y las demás siguen funcionando (el motor también se despierta con sus propios temporizadores).
- **Lo nativo** (`expo-network`, `AppState` y `native.ts`) vive en `runtime.ts`, fuera del índice: `startRuntimeSyncSession(userId,
  { send, refreshSession })` es lo que monta la app.

**Lo que NO hace** (siguientes tareas): montar la sesión en la app y los adaptadores `send` por `entity`/`op` (T6.6, tras las RPC de
T6.5), `refreshSession` con Supabase, `resume()` tras iniciar sesión y el cierre de sesión con pendientes (T6.10). **No probado en un
móvil:** que `expo-network` avise de verdad al volver la red y que `AppState` pase a `active` se ha probado con fuentes de mentira.

## Actualización (T6.5): las RPC de sincronización (migración 022)

La cola (T6.1 a T6.4) reenvía: lo mismo puede llegar dos veces, tarde y desordenado respecto de otro dispositivo del mismo cliente. La
migración 022 es el lado del servidor de ese contrato: ocho RPC que cumplen lo que se prometió arriba («upsert por el UUID del registro,
último escritor gana»). El cliente que las llama (el `send` por `entity`/`op`) es T6.6.

| RPC | Clave de idempotencia (y de conflicto) | Devuelve |
| --- | -------------------------------------- | -------- |
| `upsert_meal_completion(id, meal_id, local_date, status, client_updated_at)` | `(client_id, meal_id, local_date)` | la fila que quedó |
| `delete_meal_completion(meal_id, local_date, client_updated_at)` | la misma | nada |
| `upsert_workout_log(id, plan_day_id, local_date, status, started_at, finished_at, client_updated_at, notes?)` | `id` | la fila |
| `upsert_set_logs(sets)` (lote de 1 a 200) | `(workout_log_id, routine_exercise_id, set_index)` | las filas |
| `delete_set_log(workout_log_id, routine_exercise_id, set_index, client_updated_at)` | la misma | nada |
| `upsert_measurement(id, type, local_date, value, client_updated_at, note?)` | `(client_id, local_date, type)` | la fila |
| `submit_checkin(checkin_id, answers, submitted_at?)` | `checkin_id` | el check-in |
| `get_client_snapshot(from, to)` | (solo lee) | JSON |

- **Estado completo, no parche.** Cada llamada lleva TODA la fila (terminar un entreno manda también `started_at`; omitirlo, el estado y
  los dos tiempos nulos). Así el último escritor gana sin tener que combinar columnas, y una escritura que llega sola (porque la anterior
  falló para siempre) sigue siendo válida. El plan sale de la comida o del día: no se manda (nada que falsificar).
- **Último escritor gana.** `on conflict … do update … where excluded.client_updated_at > actual`: con la MISMA hora o una más antigua no
  cambia nada y la RPC devuelve la fila que ganó (el cliente puede ver que perdió). La hora la acotan los triggers de la 008 a
  [2000-01-01, `now()`] ANTES de comparar (`excluded` ya sale de los triggers BEFORE): un reloj adelantado no gana siempre. Un empate lo
  gana el que llegó primero (determinista). Los borrados son LWW también: no borran una fila más nueva que su hora.
- **Clave natural, no `id`.** Dos dispositivos que crean la misma marca con ids distintos terminan en UNA fila que conserva el id que
  llegó primero; el `id` del cliente es solo la clave de idempotencia de SU cola. Resuelve lo que la 008 dejó anotado («otro dispositivo
  con otro id da `key is immutable`»). Un `id` que ya es de otra marca, o de otro cliente, es `conflict` o `forbidden`: no se pisa.
  Un lote con la misma serie dos veces deja la de hora más nueva (un `insert … on conflict` no puede tocar dos veces la misma fila).
- **Quitar sin lápida.** `delete_*` borra por clave natural y es idempotente. No hay tombstone: una marca que otro dispositivo escribió
  con una hora ANTERIOR al borrado y sincroniza DESPUÉS reaparece. Es el «fallo aceptado de diseño» del plan §3.5 (dos dispositivos del
  mismo cliente a la vez). Con la MISMA hora gana el borrado (borra con `<=`, escribe con `>`). Descartar un entreno en curso sigue
  siendo un `DELETE` por `id` (no tiene clave natural), sin RPC: el upsert de INICIO que llegue tarde, después del descarte, lo
  recrea como `in_progress` (T6.6 mete el descarte en la cola, en orden por clave; solo se cruza una petición que expiró a los 30 s
  y llegó después). Si en la práctica pasara, la salida es una tabla de lápidas, no más RPC.
- **Errores estables, del catálogo (ADR 0018), y sin DETAIL.** `forbidden`, `plan_archived`, `validation`, `conflict`,
  `already_submitted`, `not_linked`. El DETAIL de un CHECK trae la fila entera con sus notas (datos de salud) cuando corre el dueño de
  la tabla (`submit_checkin`, DEFINER; con RLS Postgres ya la omite para `authenticated`, comprobado en `030`): cada RPC captura el
  error y relanza solo el código (`private.rethrow_sync_error`). Cómo debe tratarlos T6.6: `already_submitted` es ÉXITO (el reintento
  tras perder la respuesta); `forbidden`, `validation`, `conflict` y `plan_archived` son PERMANENTES (`failed`, el registro va a la
  pantalla de pendientes); un `40xxx` o `XX` llega como `server` y se reintenta con espera creciente.
- **Un plan archivado no admite escrituras** (`plan_archived`): el profesional publicó otro mientras el cliente estaba sin red. Es
  permanente (repetir no sirve) y no se silencia. Quitar marcas y series sigue funcionando: el borrado nunca ha dependido del plan.
- **Sin interbloqueos entre las llamadas de un cliente.** Cada una pide primero un bloqueo de transacción por cliente
  (`pg_advisory_xact_lock`): las de un mismo cliente van una detrás de otra y las de clientes distintos no se esperan (cada escritura
  toca su fila de `client_activity`, y dos llamadas que piden las mismas filas en orden contrario se bloqueaban mutuamente). Un lote
  además va ordenado por su clave. No cubre un cruce con una escritura DIRECTA de la API (las pantallas de T5.x hasta T6.6); ese
  `40P01` es de clase 40, `server`, y la cola lo reintenta. No se reintenta dentro de la función: tras un interbloqueo la transacción
  ya no es de fiar.
- **`submit_checkin`** guarda las respuestas y pasa el check-in a `submitted` en UNA transacción (todo o nada). `answers` es
  `[{question_id, value}]` (256 KB como mucho, como un lote de series): `value` es un número (escala y número), un booleano (sí/no), un texto (opción única y texto) o una lista de
  textos (opción múltiple); una pregunta sin responder no va. Exige un vínculo activo con el profesional del check-in (`not_linked`:
  pendiente de la 009) y bloquea la fila: dos envíos a la vez van uno detrás de otro. Bloquea también (`for share`) el vínculo que
  comprueba: un `end_link` que se cruza espera o hace fallar el envío con `not_linked`, nunca deja un check-in enviado sobre un
  vínculo terminado. `submitted_at` es cuándo lo envió el dispositivo
  (acotado), no cuándo se sincronizó. Ya enviado da `already_submitted` y no toca nada.
- **`get_client_snapshot(from, to)`** (ventana de 63 días como mucho; la app pide hoy ± 7) lee bajo la RLS del cliente en UNA llamada:
  `plans` (la dieta y la rutina ACTIVAS con `version`, `days` → `meals` → `items` o `exercises`, sin referencias al catálogo),
  `meal_completions` y `workouts` (con sus `sets`) de la ventana, MÁS los 5 últimos entrenos terminados de cada día de la rutina (la
  «última vez»), `measurements` de los 30 días hasta `to` y `checkin` (el pendiente más reciente con sus preguntas vigentes, o
  `null`; solo con el vínculo activo con su profesional: si no, el cliente vería uno que `submit_checkin` rechazaría para siempre).
  Las fechas infinitas son `validation`. No pide el bloqueo del cliente: leer no compite con escribir. Lo consume el prefetch de T6.8.
- **Límites conocidos** (revisados en T10.5, ADR 0097: 20 entrenos por cliente y día; sin límite de llamadas, se acepta para la beta). Ni un lote de series ni unas respuestas pasan de 256 KB, pero no hay cuota de llamadas por
  cliente: quien lance muchas a la vez las serializa por su propio bloqueo y cada una ocupa una conexión de la API hasta que el
  `statement_timeout` de `authenticated` (8 s) la corta. No bloquea a otros clientes, pero gasta pool: la defensa es un límite de
  peticiones por usuario en la pasarela, que Supabase no ofrece.

- **El contrato vive en `shared/contracts/sync.ts`** (ADR 0007): un esquema Zod por RPC con las claves de sus argumentos sin el
  `p_` (lo que valida el `payload` de la cola y lo que T6.6 envía) y `clientSnapshotSchema` para lo que devuelve
  `get_client_snapshot`. No son estrictos (una clave nueva del servidor no rompe a una app vieja) y repiten los límites de la base.
  Su prueba valida una instantánea REAL sacada de la base local con el fixture de `030` (`__tests__/fixtures/client-snapshot.json`):
  si la RPC cambia de forma, hay que volver a sacarla.

**Lo que NO hace** (siguientes tareas): el cliente que las llama y los adaptadores `entity`/`op` → RPC (T6.6), la caché persistida
(T6.7), el prefetch del snapshot (T6.8), cancelar los check-ins pendientes al desvincular (`end_link`, T9.4) y `review_checkin`
(T7.10). **No probado contra PostgREST real ni en un móvil:** `030_sync_rpcs.test.sql` (155 pruebas) llama a las funciones con el rol
`authenticated` simulado; que PostgREST las exponga con los nombres de parámetro y los tipos generados está por comprobar en staging.

## Actualización (T6.6a): la cola se monta en la app y las comidas escriben por ella

T6.6 («adaptadores de mutación vía outbox») se parte en tres PR independientes desde `main`, para no apilar ni pasar de ~400 líneas:
**T6.6a** (esta: la infraestructura y las comidas), **T6.6b** (peso y medidas) y **T6.6c** (entrenos y series). Cada una añade su
entidad al MISMO registro; la infraestructura no cambia.

- **Un solo registro de escrituras** (`core/offline/sync-writes.ts`): la unión `SyncWrite` (`entity` + `op` + `payload` con la forma del
  contrato de `shared/contracts/sync.ts`) es la ÚNICA fuente de verdad. `toNewEntry(userId, write, id)` la convierte en la fila de la
  cola y `parseSyncWrite(fila)` la lee de vuelta (la usa el emisor): los dos pasan por el mismo esquema Zod, así que lo que se guarda es
  siempre lo que el contrato acepta y lo que no encaja es `validation` antes de tocar el disco. En la cola solo viaja el contrato
  (ni plan, ni cliente: la RPC los saca de la comida y de la sesión). La clave de orden (`entityKey`) es la clave NATURAL del registro
  (`meal_completion:<comida>:<día>`): marcar, desmarcar y volver a marcar la misma comida van en orden, y un rechazo permanente de una
  comida no frena las demás. Para entrenos (T6.6c) la clave será UNA por entreno (`workout:<id>`), de modo que alta, series, cierre y
  descarte vayan en orden.
- **El emisor** (`core/offline/rpc-sender.ts`): `createRpcSender(client)` devuelve el `OutboxSender` del motor. `RpcClient` tiene un
  método por RPC, tipado con los argumentos GENERADOS de la base (`database.types.ts`: si una RPC cambia, deja de compilar). Cada
  llamada recibe la `AbortSignal` del motor (el tiempo máximo de un envío sigue siendo suyo) y pasa por `execute`: el error de Supabase
  sale como `AppError` con su código y el motor decide con él (red/5xx se reintentan; `forbidden`, `plan_archived`… son permanentes).
  `runtime.ts` monta el cliente real (`supabaseRpcClient`) y `startAppSyncSession(userId)` lo junta con la renovación de sesión.
- **Escribir desde un repositorio** (`core/offline/sync-writer.ts`): los repositorios son módulos sin React, como `getSupabase()`, así
  que escriben con `enqueueSyncWrite(userId, write)`, que usa la sesión de sincronización ACTIVA (`setActiveSyncSession`). Sin sesión
  activa, o con la de OTRA cuenta (cambio de cuenta a medias), no escribe en ninguna cola ajena: lanza `local_storage`. Si la sesión
  aún se está ABRIENDO la escritura ESPERA a que termine (hasta `SESSION_OPEN_WAIT_MS`, 5 s: una apertura colgada no cuelga la
  escritura) y, si la apertura había FALLADO, la REINTENTA: lo hace el «abridor» que registra `SyncHost` (`setSyncSessionOpener`;
  `open()` comparte la apertura en curso, y el de otra cuenta no se usa). Un fallo del disco también sale como `local_storage` (código nuevo del catálogo, `unknown`, reintentable: el aviso ofrece «Reintentar»), con la
  causa en el registro y sin datos de salud. `clearActiveSyncSession(sesión)` solo retira la que sigue siendo la activa.
- **`SyncHost`** (`features/sync`, montado en el `_layout` de la zona del cliente; el profesional edita siempre con conexión y no tiene
  cola): mientras haya cuenta abre su sesión de sincronización, la deja activa para los repositorios y, al irse la cuenta o
  desmontarse, la retira y la cierra. Lo pendiente se conserva en el disco hasta que esa cuenta vuelva a iniciar sesión. Si la base no
  se pudo abrir, lo registra (la pantalla no se rompe) y la siguiente escritura reintenta la apertura; si el reintento también falla,
  esa escritura da `local_storage`. Una sesión que termina de abrirse DESPUÉS de desmontarse se para sin llegar a activarse.
- **Cuándo se vuelve a leer del servidor.** Con una cola, releer justo al guardar trae el estado del servidor SIN la escritura, que
  todavía no ha salido, y pisa la casilla que la persona acaba de tocar. Por eso los hooks que escriben por la cola ya NO invalidan
  al terminar (se quitó el `onSettled` de «marcar comida»). La relectura es de `SyncHost` (`reconcileWhenDrained`): cuando el motor
  termina un envío (sale de `syncing`) y la cola no tiene filas `pending` ni `sending`, invalida todas las consultas de la cuenta
  (`queryKey[1] === userId`). Las filas `failed` no cuentan: lo que enseñe el servidor manda y la fila queda en la pantalla de
  pendientes (T6.9). Un fallo al contar se registra y no relee. Al marcar o desmarcar, `useSetMealDone` actualiza además al instante
  las marcas de PERIODO que incluyen ese día (vista semanal y adherencia, `useMealMarks`; solo las que ya tienen datos, y cancela su
  lectura en curso como la de la casilla) y las deshace si falla.
- **Pruebas**: cada pieza tiene la suya y `sync-flow.test.ts` repite el criterio de aceptación de punta a punta con la outbox SQL REAL
  (SQLite de Node), el motor y el emisor reales y un cliente de RPC de mentira que aplica la misma regla LWW: sin red se guarda, al
  volver la red llega UNA vez y la cola queda vacía; una respuesta perdida se reenvía idéntica; marcar/desmarcar/marcar llega en orden;
  un `plan_archived` deja UNA fila `failed` sin frenar otra comida (pero sí un borrado posterior de la misma). En Jest,
  `src/testing/jest-setup.ts` sustituye `@/core/offline/runtime` (necesita módulos nativos) y `runtime.test.ts` lo restaura.

**Límites conocidos (hasta que lleguen sus tareas):**
- **Las lecturas aún no mezclan lo pendiente de la cola.** Si la persona toca una casilla y, antes de que salga, otra consulta
  vuelve a leer ESA fila (otra pantalla, otro refresco), verá lo del servidor sin su toque. Lo resuelven la caché persistida (T6.7) y
  el prefetch (T6.8: no siembra registros mientras quede algo sin enviar).
- **La cola puede seguir sin abrirse.** Una escritura espera hasta 5 s a que la sesión se abra y reintenta una apertura fallida, pero
  si la base no se abre da `local_storage` cada vez. *(T6.10: la sesión se reintenta sola al volver a primer plano y se avisa.)*
- **Un rechazo permanente no avisa** hasta la pantalla de pendientes (T6.9): la casilla vuelve a lo del servidor al vaciarse la cola y
  la fila queda `failed`.
- **`refreshSession` es mínimo**: renueva con Supabase y distingue sesión caducada de sin red. *(T6.10: el cierre de sesión con
  pendientes, la reanudación al volver a iniciar sesión y el aviso ya están.)*
- **No probado en un móvil ni contra PostgREST real**: la prueba de punta a punta usa la base de Node y un cliente de RPC simulado.

## Actualización (T6.6b): el peso y las medidas escriben por la cola

Segunda de las tres partes de T6.6 (T6.6c: entrenos y series). Sin migración ni dependencias nuevas: usa `upsert_measurement` de la 022.

- **Una entidad, `measurement`** (`core/offline/sync-writes.ts`): el peso es la medida `type: 'weight'`, así que peso y medidas comparten
  variante, clave de orden y RPC. La clave de orden es la natural, `measurement:<tipo>:<día>`: corregir el mismo tipo y día va EN ORDEN y
  otro tipo u otro día no se espera. No hay `delete`: la app no quita medidas, y una fila `delete` de medida sería un rechazo definitivo
  (`validation`). El emisor manda `p_id`, `p_type`, `p_local_date`, `p_value` y `p_client_updated_at`, y `p_note` solo si la nota existe
  (la app aún no la pide). `supabaseRpcClient` añade `upsert_measurement`.
- **Ya no se busca antes la fila del día** (`saveForDay` desaparece): la RPC es por clave natural y, si otro dispositivo creó la misma
  medida con otro id, queda UNA fila con el primer id, así que tampoco hay `conflict` entre dispositivos. El `id` que viaja es el de un
  UUIDv7 nuevo; el hook conserva en la caché el id de la fila que ya había ese día.
- **Actualización optimista** (`useSaveWeight`, `useSaveMeasurement`): al guardar, el historial (el de ESE tipo) ya lleva el valor nuevo
  (sustituye el de ese día; `withWeight` y `withMeasurement` lo dejan ordenado) cuando la promesa termina, sin esperar al servidor, y si no
  se pudo guardar (`local_storage`) vuelve a lo que tenía ese día. Solo se toca el historial si ya estaba leído: cancelar una primera lectura
  en curso lo dejaría sin datos, y deshacer sobre una caché que no se tocó podría quitar un valor del servidor. Se cancela la lectura en
  curso del historial (traería el servidor sin el valor). Ya NO se relee al terminar (se quitó el `onSettled`): lo hace `SyncHost` al
  vaciarse la cola.
- **Recargar al recuperar el foco, solo sin pendientes.** Al guardar, el formulario vuelve a «Progreso», cuyo `useFocusEffect` releía el
  historial: esa lectura puede llegar ANTES de que la cola mande el valor y lo pisaría (el peso desaparecería un instante hasta que la cola
  se vacía). `hasPendingSyncWrites(userId)` (`core/offline/sync-writer.ts`: filas `pending` o `sending` de la sesión activa de esa cuenta;
  sin sesión o si no se puede contar, `false`) hace que `useRefreshWeightOnFocus` y `useRefreshMeasurementsOnFocus` no relean mientras quede
  algo por enviar; al vaciarse, `SyncHost` ya relee todo. Las filas `failed` no cuentan.

- **Los ids de fila de la cola crecen dentro del mismo milisegundo** (`core/offline/entry-id.ts`, `nextEntryId`). El orden de la cola desempata
  por `id` cuando dos filas tienen la misma milésima de creación y daba por hecho que un UUIDv7 ordena por creación, pero `uuidv7` rellena
  el resto con azar: en el CI, tres escrituras seguidas de la misma comida (marcar, desmarcar, marcar) salieron `upsert, upsert, delete`.
  Ahora cada id de fila es mayor que el anterior del proceso (si el azar da uno menor o igual, se usa el anterior más uno, RFC 9562) aunque
  el reloj retroceda. Solo afecta al id de la FILA; el `id` del registro (`p_id`) sigue siendo un `uuidv7` normal.

**Límites conocidos:** los de T6.6a siguen (las lecturas no mezclan lo pendiente: solo se evita la del foco; el «Reintentar» de un error de
lectura o una lectura de otra pantalla pueden traer el servidor sin el valor hasta que se vacíe la cola, T6.7/T6.8; un rechazo permanente
no avisa hasta T6.9). Además, un valor guardado con el historial aún SIN leer no sale hasta que la cola se vacía. **No probado en un móvil.**

## Actualización (T6.6c): los entrenos y las series escriben por la cola

Última de las tres partes de T6.6 (con ella, T6.6 queda completa). Sin migración ni dependencias nuevas: usa `upsert_workout_log`,
`upsert_set_logs` y `delete_set_log` de la 022.

- **Dos entidades, `workout` y `workout_set`, con UNA sola clave de orden por entreno**: `workout:<id>` para el entreno y
  `workout:<workout_log_id>` para todas sus series. La RPC de series exige que el entreno exista (si no, `forbidden`), así que el alta, las
  series, sus correcciones, terminar y descartar de un MISMO entreno salen EN ORDEN; otro entreno no espera. Un rechazo permanente (p. ej.
  `plan_archived` al empezar, porque el profesional archivó la rutina) bloquea solo las filas posteriores de ESE entreno.
- **Empezar y terminar son la misma RPC con el estado completo**: `upsert_workout_log` recibe `p_id`, `p_plan_day_id`, `p_local_date`,
  `p_status`, `p_started_at`, `p_finished_at` y `p_client_updated_at` (y `p_notes` solo si hay). Empezar manda `in_progress` sin hora de fin
  y terminar `completed` con el mismo día, fecha e inicio y la hora de fin acotada (`finishTime`). La RPC es por id y último escritor gana,
  así que repetirlo es inocuo. El plan ya no viaja: la RPC lo saca del día de la rutina (por eso desaparece `planId` del repositorio y de
  `StartWorkout`). Si el entreno se hubiera borrado desde otro dispositivo, terminar lo vuelve a crear en lugar de dar `not_found`.
- **Series**: `upsert_set_logs` por lote, pero cada fila de la cola es un lote de UNA (una serie mala no tira las demás). Va por la clave
  natural `(entreno, ejercicio, nº de serie)`: dos dispositivos que registren la misma serie con ids distintos terminan en UNA fila y ya
  no hay `conflict`. Borrar es `workout_set/delete` por esa clave natural, sin id (`delete_set_log`; si ya no está no es un error).
- **Descartar no es una RPC**: no hay RPC que borre un entreno. La fila `workout/delete` (contrato `deleteWorkoutLogSchema`,
  `{id, client_updated_at}`) la envía `supabaseRpcClient.delete_workout_log` como un `DELETE` directo de `workout_logs` con
  `.eq('id').eq('status', 'in_progress')` bajo RLS (en cascada se van sus series; uno ya terminado o ya borrado no toca nada y no es un error,
  y la rutina archivada no lo impide). Como comparte la clave de orden del entreno, sale DETRÁS de lo que ese entreno tenga pendiente:
  sin red, empezar, registrar series y descartar quedan en la cola y se envían en orden (se crea y se borra, sin efecto neto). El
  `RpcClient` lleva un tipo propio (`SyncRpcArgs`) porque `upsert_workout_log` admite `null` en las dos horas aunque el generador no lo
  marque, y `delete_workout_log` no existe en el esquema generado.
- **Optimista** (`useStartSession`, `useSaveSet`, `useFinishSession`, `useDiscardSession`): cuando la escritura está GUARDADA en el
  dispositivo, las cachés ya lo reflejan, y antes se cancela la lectura en curso que corresponda (traería el servidor sin esta escritura).
  Empezar siembra el entreno (sin series) y «el entreno en curso de hoy»; guardar o borrar una serie la pone o la quita en el entreno;
  terminar lo pasa a `completed` y deja «el entreno en curso» de ese día en `null`; descartar deja «el entreno en curso» en `null` y NO
  toca el propio entreno (la pantalla sale de él y se vería «no encontramos este entreno» un instante). Se quitaron todas las relecturas
  (series, entreno, en curso, recientes, historial y días entrenados): la hace `SyncHost` cuando la cola se vacía.
- **Las lecturas respetan lo local mientras haya algo sin enviar** (`readUnlessPending`, en `use-workout-session.ts`): el servidor aún
  no tiene el entreno recién empezado (o lo tiene sin las últimas series) y `useWorkoutSession`/`useOpenSession` se vuelven a leer
  al montar (`staleTime` 0), así que traerían «no existe» («no encontramos este entreno», «Empezar entreno» otra vez) o pisarían las
  series. Con `hasPendingSyncWrites(userId)` verdadero y un valor ya en la caché, la lectura devuelve ese valor (también un `null` de
  «ya no hay entreno en curso»); si la caché no lo tiene, lee del servidor como siempre.
- **«Guardada» pasa a significar guardada en el dispositivo** (antes, «la base lo ha confirmado»). Los fallos que enseña la fila son
  `local_storage` (no se pudo escribir en la cola), ya no `network`/`conflict`; sin red se puede empezar, registrar y terminar.

**Límites conocidos** (los de T6.6a/b siguen):

- ~~No hay caché en disco hasta T6.7~~ (resuelto por T6.7, con los límites de su actualización): tras reiniciar la app con escrituras sin
  enviar, un entreno que aún no llegó al servidor sigue en la caché y se ofrece «Continuar entreno».
- Un rechazo permanente del alta (o de una serie; p. ej. `plan_archived`: el profesional archivó la rutina) deja la fila `failed` y
  bloquea las posteriores de ESE entreno (series, terminar, descartar); no hay aviso hasta T6.9 (pantalla de pendientes con
  reintentar/descartar). Como las filas `failed` no cuentan como pendientes, en la siguiente relectura de `SyncHost` el entreno deja de
  verse («no encontramos este entreno») aunque sus series sigan guardadas en el dispositivo (antes el error salía al empezar).
- El historial, los recientes («última vez»), los días entrenados y la semana van por detrás del último entreno hasta que la cola se
  vacía y `SyncHost` relee; el profesional no ve el entreno hasta entonces.
- Hay una ventana de milisegundos entre guardar en la cola y poner el valor en la caché en la que una lectura lanzada justo antes
  (que no vio la fila pendiente) puede dejar la serie sin pintar hasta la siguiente relectura (la misma que en T6.6b).
- La guarda de lectura es global a la cola (no por entreno): una escritura de otro tipo atascada en reintento mantiene la caché local
  de estas dos lecturas, que es lo correcto, pero también retrasa la relectura de un entreno ya sincronizado.
- **No probado en un móvil** ni contra PostgREST real (el vuelo de punta a punta usa la SQLite de Node y un cliente de RPC falso; las
  tres RPC ya están probadas en pgTAP y en staging desde T6.5).

## Actualización (T6.7): la caché de consultas persistida en SQLite

Sin migración de Supabase ni dependencias nuevas (no se instala `@tanstack/react-query-persist-client`: se usan solo `setQueryData`
y los eventos de la caché de TanStack Query; ver «Por qué no `dehydrate`»). Criterio de aceptación del plan: **«Hoy» abre en modo avión**.

- **Un fichero de caché por usuario, aparte de la cola** (`evocoach-cache.<id>.db`, con su propia clave `evocoach.dbkey.cache.<id>`).
  `openEncryptedDatabase` / `deleteEncryptedDatabase` / `databaseName` / `keyName` reciben un `DatabaseKind` (`'outbox'` por defecto,
  `'cache'`). Lo valioso (lo no enviado) y lo desechable (lo que se puede volver a leer) no comparten fichero, clave ni conexión: una
  caché corrupta o una clave perdida empieza una caché nueva SIN avisar de nada (a diferencia de la cola, que sí avisa con `recreated`),
  un volcado de 2 MB no hace esperar a la cola ni al revés, y al irse la cuenta se borra el fichero entero sin tocar la cola. El nombre lleva
  un `.` tras `cache` que un id de usuario no puede tener (`USER_ID_PATTERN`): ningún usuario puede hacer que su base de la cola se llame
  como la caché de otro. Su esquema (`CACHE_DATABASE_MIGRATIONS`, tabla `query_cache` de UNA fila) está en `query-cache-store.ts` y es
  independiente del de la cola; `native.ts` sigue siendo el único que importa módulos nativos (`openQueryCacheStore`,
  `deleteQueryCacheStore`; abrir y borrar de un usuario van en una cola por usuario, así borrar al cerrar sesión y abrir al iniciarla no
  se pisan).
- **Qué se guarda** (`core/query/query-cache-persistence.ts`, TS puro y sin hora ni almacén propios): UN texto JSON con
  `{ v, userId, buster, savedAt, queries: [{ key, data, updatedAt }] }`. Entran las consultas con datos de ESA cuenta
  (`queryKey[1] === userId`, la convención de ADR 0023), también las que tienen datos y fallaron en su última lectura (siguen valiendo lo
  último bien leído); no entran las que aún no cargaron nada ni las de otra cuenta. Lo más reciente primero y hasta
  `QUERY_CACHE_MAX_CHARS` (2 millones de caracteres ≈ 2 MB, plan §8.1): una consulta que no cabe se descarta y se sigue con las más
  pequeñas que vienen detrás; el volcado siempre es JSON válido y solo se registra CUÁNTAS se dejaron fuera.
- **Cuándo se guarda** (`startQueryCachePersistence`): se escucha la caché de consultas y solo cuentan `success` (una lectura nueva o un
  `setQueryData`, que incluye todos los cambios optimistas) y `removed` de consultas de la cuenta; abrir una pantalla, invalidar o un fallo
  no cambian lo guardado. Como mucho UNA escritura por segundo (la ráfaga se junta; el intervalo corre desde el primer cambio), una tras
  otra, y un fallo del disco se registra y no para las siguientes. Hay una primera escritura al empezar aunque nada cambie (lo leído
  mientras se restauraba no estaba en el disco y lo descartado debe salir de él). Al pasar la app a segundo plano se escribe ya
  (`flush`): es lo que cubre que el sistema mate la app.
- **Cuándo se restaura y qué se hace con lo restaurado** (`PersistedQueryCache`, en `features/sync`, montada en `_layout.tsx` entre
  `SessionGate` y `AppNavigator` para AMBOS roles: el profesional no tiene cola pero sí caché). Si la app arranca CON cuenta, no
  pinta nada hasta restaurar (tope de 3 s; el disco no debe dejar la pantalla en blanco: pasado el tiempo se pinta sin ella y, si la caché
  llega después, se restaura igualmente y nunca pisa un dato más reciente). Iniciar sesión DESPUÉS no oculta nada (la caché de una cuenta
  que acaba de entrar está vacía) y la navegación no se reinicia. Cada consulta se restaura con SU `updatedAt` y queda **invalidada**:
  se vuelve a pedir en cuanto una pantalla la abre aunque su `staleTime` sea infinito (el estado del alta lo es: sin esto un rol cambiado
  desde otro dispositivo no se enteraría nunca) y, mientras llega la respuesta o si no hay red, la pantalla enseña lo guardado. Con esto
  `useOnboardingState` ya sabe la zona en un arranque en frío sin red (era el límite de ADR 0017).
- **Buster**: `queryCacheBuster(readAppVersion())` = `<versión de la app>/<QUERY_CACHE_VERSION>`. Un volcado hecho con otro buster se
  descarta entero. Cada actualización de la app parte de cero (la versión viene de `expo.version`), y **quien cambie la FORMA de lo
  que devuelve un repositorio o la de una clave de consulta sin subir la versión de la app debe subir `QUERY_CACHE_VERSION`**: si no,
  una app actualizada por OTA pintaría con la forma vieja. También se descarta un volcado de otra cuenta, de otro formato o ilegible, y
  una consulta de más de `QUERY_CACHE_MAX_AGE_MS` (14 días). Descartar nunca es un error.
- **Memoria**: `gcTime` por defecto del cliente = `QUERY_CACHE_MAX_AGE_MS` (era 5 minutos). Lo restaurado no tiene observadores y,
  con 5 minutos, se borraba de la memoria (y del siguiente volcado) antes de que la persona volviera a esa pantalla. Cabe en un
  `setTimeout` (24,8 días).
- **Al irse la cuenta** (cerrar sesión, caducar, pasar de una cuenta a otra; no al entrar): se deja de guardar, se espera a la escritura
  en curso y se BORRA el fichero de caché con su clave (`deleteQueryCacheStore`), igual que `useClearQueriesOnAccountChange` vacía la
  memoria. Si la cuenta se va mientras se lee el disco, lo leído NO se vuelca en la memoria (`isCancelled`): serían datos de salud de la
  persona anterior en el cliente de la siguiente. El fichero NO se cierra al desmontarse la puerta sin irse la cuenta: la apertura
  es una sola por usuario y cerrarlo en la limpieza de un efecto podía cerrar la base que acaba de abrir el siguiente montaje.
- **Por qué no `dehydrate`/`persistQueryClient`**: guardar `{ key, data, updatedAt }` y restaurar con `setQueryData` no depende de la
  forma interna del estado de la librería (subir de versión no invalida lo guardado), deja el tope de tamaño, el filtro por cuenta, el
  `updatedAt` y el buster en manos de funciones pequeñas y probadas, y evita una dependencia más. A cambio, lo que devuelve una
  consulta debe sobrevivir a `JSON.stringify` (texto, números, listas y objetos; nada de `Date`, `Map` ni un `undefined` con
  significado): los repositorios ya devuelven JSON, y un dato que no se puede escribir solo hace perder esa consulta (se cuenta).
- **Privacidad**: lo guardado puede ser un dato de salud (plan, peso, entrenos) y va SOLO en el fichero cifrado del usuario (ADR 0009: SQLCipher,
  clave en `expo-secure-store` solo de este dispositivo). El `logger` recibe únicamente cuántas consultas se restauraron, se dejaron fuera o
  por qué se descartó un volcado (`query_cache.restored | discarded | truncated | load_failed | save_failed | start_failed | delete_failed`),
  nunca su contenido ni la cuenta.

**Límites conocidos**:

- **Ventana de pérdida**: si el sistema mata la app dentro del segundo siguiente a un cambio sin que pase por segundo plano (batería,
  fallo del proceso), ese cambio no llegó al disco. Lo ya guardado en la COLA no se pierde (es otra base); lo que se pierde es solo
  su reflejo optimista en la caché, hasta que la cola lo envíe y `SyncHost` relea.
- Una fila de la cola `failed` no cuenta como pendiente (límite de T6.6c): la caché restaurada la ignora igual que antes.
- La caché es de lectura: no es una fuente de verdad. Un dato restaurado se enseña tal cual hasta que se vuelve a leer; sin red, ese
  «hasta» puede ser hasta 14 días. T6.8 (snapshot de ±7 días) y T6.9 (indicador de «última sincronización») lo acotarán para el usuario.
- Un volcado se escribe entero (hasta 2 MB) en la hebra de JS cada vez que se escribe: una ráfaga de lecturas de muchas pantallas es una
  sola escritura por segundo, pero no es incremental. El tope cuenta CARACTERES del texto JSON, no bytes: con muchas tildes o emojis
  ocupa algo más en disco (es una aproximación de los ~2 MB del plan §8.1).
- **Fichero huérfano**: el borrado de la caché de una cuenta solo se pide cuando la app VE que la cuenta se va. Si el proceso muere antes
  de que acabe (o la cuenta se va con la app parada), el fichero cifrado y su clave quedan en el dispositivo hasta la próxima vez que esa
  cuenta salga; al arrancar sin sesión no se barre nada (no hay forma de listar los ficheros de usuario). Sigue cifrado con una clave que
  solo está en este dispositivo, pero incumple lo ideal de «al irse la cuenta no queda nada suyo». *(T6.10: lo barre un índice de ficheros al arrancar.)*
- **Consultas por texto libre** (las búsquedas de alimentos y ejercicios, una por texto escrito): con el `gcTime` de 14 días viven en
  memoria y, por ser recientes, entran las primeras en el volcado; una sesión de muchísimas búsquedas puede dejar fuera del volcado
  consultas más viejas y más valiosas (la lista de clientes, el perfil). Hoy solo afecta al profesional (sin requisito offline en el
  MVP); si se nota, se excluyen sus claves del volcado o se les baja el `gcTime`.
- `PersistedQueryCache` no se prueba montada en el `_layout.tsx` real (ninguna prueba lo monta: arranca Sentry, la pantalla de carga, etc.);
  sí la misma composición con `renderApp(url, { persistedCache: true })` y una prueba estática de su orden en el raíz.
- **No probado en un móvil**: el cifrado (SQLCipher) y el vuelo de la caché por `expo-sqlite` real; en Jest se usa la SQLite de Node y un
  `expo-sqlite` simulado. «Hoy» en modo avión en el dispositivo falta por comprobar.

## Actualización (T6.8): el prefetch del snapshot y la invalidación por versión del plan

`SyncHost` (zona del cliente) deja ahora la caché de la cuenta lista para abrir sin red. `useSnapshotPrefetch` (`features/sync/hooks`)
llama a `prefetchSnapshot` al montarse, cuando la app vuelve a primer plano y cuando vuelve la red, y pide `get_client_snapshot` (T6.5)
de **hoy ± 7 días del DISPOSITIVO** (`snapshotWindow`: 15 días con los dos extremos; las fechas se calculan con `addDays`, nuevo en
`core/utils/local-date`). Sin migración ni dependencias nuevas.

**Decisiones**:

- **Los planes se releen por sus repositorios; no se siembran desde el snapshot.** El snapshot trae la estructura del plan pero NO la ficha
  del catálogo (grupo muscular, material, instrucciones, vídeo) que la pantalla de entreno enseña (`info` de `activeRoutine`): sembrarlo la
  dejaría sin ella. El snapshot solo dice QUÉ versión hay y, si cambió, `prefetchTodayPlan` / `prefetchActiveRoutine` (`today` / `workouts`,
  exportados por su índice; `fetchQuery` con `staleTime: 0`, así que releen aunque lo guardado sea reciente, y con `retry: false`: el
  cliente es `offlineFirst` y un reintento sin red se quedaría en pausa con todo el prefetch colgado; si falla, el siguiente aviso lo
  repite) vuelven a leer ESE plan como siempre. Un plan que desaparece se queda como `null`, no como «sin leer».
- **Invalidación por versión.** Lo último que se leyó se apunta en una consulta más, `['sync', cuenta, 'snapshot']` (`SnapshotMeta`:
  `fetchedAt`, `from`, `to` y el sello `{ id, version }` de la dieta y de la rutina, `null` si no hay). Cuelga de la cuenta, así que la
  caché persistida de T6.7 la guarda y la restaura con lo demás (tras reiniciar sin red se sabe qué versión hay guardada); no cambia la
  forma de nada ya guardado, así que `QUERY_CACHE_VERSION` sigue en 1. Un plan cambió si su `id` o su `version` no coinciden con el apunte
  (publicar sube `version`; un plan nuevo trae otro id). Un plan SIN cambio de versión pero sin dato en la caché (el tope de 2 MB del
  volcado o su antigüedad se llevaron el plan y dejaron el apunte) también se lee (`'if-missing'`). Sin apunte (primera vez, o uno que no se entiende) se leen los dos planes: sin red,
  «Hoy» enseña «Aún no tienes plan» en vez de un fallo. Si la lectura de un plan falla NO se apunta nada y la próxima vez se repite
  (`complete: false`); el otro plan ya leído queda en la caché. `fetchedAt` es también el dato de «Última sincronización» de T6.9.
- **Registros que sí se siembran** (los que el snapshot trae completos): las marcas de comidas de CADA día de la ventana (una lista vacía
  si el día no tiene ninguna: es lo que permite marcar sin red, `useSetMealDone` no hace nada si las marcas del día no están en la caché) y,
  por cada día de la rutina, los últimos `RECENT_WORKOUTS_LIMIT` entrenos TERMINADOS (de ahí sale la «última vez» de cada ejercicio). Cada
  feature siembra lo suyo (`seedMealCompletions`, `seedRecentWorkouts`: conocen sus claves y la forma de lo que guardan);
  `features/sync` solo orquesta. Los días son los que dice el snapshot (`from`/`to` de la respuesta), no los pedidos, y
  `daysOfWindow` no acepta un rango de más de `MAX_SNAPSHOT_SPAN_DAYS` (lo que el servidor deja pedir).
- **Nunca pisar lo local.** Los registros se siembran SOLO si la cola no tiene nada sin enviar, y se mira DOS veces: ANTES de pedir el
  snapshot (lo enviado antes de ese momento ya está en el servidor cuando lo genere; mirar solo después dejaba una rendija: un envío
  confirmado mientras llegaba no estaría en él y, sin nada ya pendiente, se sembraría el estado viejo encima de lo que la persona hizo) y
  DESPUÉS de recibirlo. La primera mirada espera a la sesión de sincronización (hasta 5 s si no termina de abrirse) antes de pedir.
  `mayHavePendingSyncWrites` (nueva en `core/offline`) es `hasPendingSyncWrites` pero espera a que la sesión se abra (como una escritura) y, ante la duda (sin sesión de la
  cuenta, o sin poder contar las filas), dice que SÍ: lo optimista restaurado del disco puede ser de una escritura aún no enviada y el
  servidor no la tiene. Cuando la cola se vacía, `SyncHost` ya relee todo, así que lo omitido se recupera. Además, no se pisa una consulta
  leída desde que se empezó a pedir el snapshot (`dataUpdatedAt >= startedAt`: una lectura de una pantalla puede traer algo más reciente) y,
  si la cuenta se va durante una espera (`isCancelled`, tras la red, tras los planes y tras la cola), no se toca ni se apunta nada.
- **El historial de «Progreso»** (peso, cada medida y entrenos) no viene entero en el snapshot: si la caché no lo tiene, se lee con su repositorio
  al final (`prefetchIfMissing`, añadido el 2026-12-24). Antes, abrir esa pestaña por primera vez sin red solo decía que no había conexión.
- **Disparadores**: montaje, primer plano y red de vuelta; una petición a la vez (single-flight); al menos 60 s entre intentos
  (`shouldFetchSnapshot`), salvo tras un fallo por falta de red, que se repite en cuanto vuelva. NO se dispara al vaciarse la cola (eso ya
  relee todo). Los fallos se registran (`snapshot.refreshed | offline | failed | plan_failed | plan_offline`: solo códigos y cuántos
  días, nunca contenido) y no tocan la caché.
- **Jest**: `src/testing/jest-setup.ts` sustituye `snapshotRepository` por uno que responde «sin red» (el prefetch lo monta `SyncHost` y
  no hay servidor) y `mayHavePendingSyncWrites` por un «sí» inmediato (la sesión de sincronización no arranca en Jest: sin esto cada
  montaje de la zona del cliente dejaría un temporizador de 5 s); las pruebas del repositorio lo restauran con `jest.unmock` y las del
  prefetch lo cambian por el suyo.

**Límites conocidos**:

- **No se siembran** desde el snapshot el peso ni las medidas (trae 30 días y esas consultas son el historial completo: sembrarlas lo
  recortaría; desde el 2026-12-24 se leen aparte si faltan, ver arriba), ni los entrenos en curso, ni las marcas de periodo de la vista semanal (T5.9; sí las de cada día), ni el check-in (T7.x).
  Siguen dependiendo de la caché persistida de T6.7.
- La ventana es la de cuando se pidió: con la app abierta varios días, «hoy ± 7» se queda atrás hasta el siguiente primer plano o red de
  vuelta (al menos 60 s después). Fuera de la ventana no hay marcas sembradas: esos días se leen del servidor o fallan sin red.
- Un cambio de versión se detecta al montar, al volver a primer plano y al volver la red; con la app abierta y sin salir de ella lo sigue
  cubriendo `useRefreshTodayOnFocus` / `useRefreshRoutineOnFocus` (al cambiar de pestaña). No hay aviso en tiempo real (T8.7).
- Las lecturas de plan necesitan red: si el snapshot llega pero la relectura falla a medias, se enseña lo que había hasta el siguiente intento
  (y, como el fallo de una relectura no levanta el intervalo mínimo de 60 s, la red de vuelta dentro de ese minuto no lo repite).
- La mirada previa a la cola espera a la sesión de sincronización (hasta 5 s si no termina de abrirse) antes de pedir el snapshot, y
  `mayHavePendingSyncWrites` reutiliza `sessionFor`, que reintenta una apertura fallida: una comprobación de lectura tiene ese efecto.
- **No probado en un móvil ni contra PostgREST real**: la RPC se prueba con una instantánea real guardada en el contrato (T6.5) y los
  repositorios de `today`/`workouts` con los de siempre simulados. Falta comprobar «Hoy» y el entreno en modo avión tras cerrar la app.

## Actualización (T6.9): la insignia de sincronización y la pantalla de pendientes

La persona ve ya cómo va su cola. Sin migración ni dependencias nuevas (ni módulos nativos: no hace falta una build nueva). Tres
piezas en `features/sync` (`SyncBadge`, `PendingSyncScreen`, hooks) y tres APIs nuevas en `core/offline` para que las lean sin
tocar el motor.

**Qué se ve**:

- **Insignia** en la cabecera de TODAS las pestañas del cliente (`SyncBadge`): «✓ Sincronizado», «↻ Sincronizando», «… 3 pendientes»,
  «… 2 en espera», «! Sesión caducada» o «! 1 con error». Al pulsarla abre `/client/pending-sync`. No se pinta hasta saber el estado
  (la sesión de sincronización se abre al entrar en la zona). El estado nunca va solo por color: lleva signo y texto, y el lector de
  pantalla oye «Sincronización: 3 pendientes» (no el signo) con la pista «Abre la lista de registros pendientes de sincronizar».
- **Pantalla «Pendiente de sincronizar»** (`PendingSyncScreen`, ruta de pila `src/app/client/pending-sync.tsx`): el estado con su
  explicación (región viva `polite`), la «Última sincronización», «Sincronizar ahora» y la lista de filas de la cola: tipo de registro
  (Peso, Comida marcada, Serie…), el día al que se refiere (o el día en que se guardó), en qué punto va (En cola, Enviándose,
  Reintentando, Rechazado) y, si la hay, la causa con el texto de su código de error.
- **Reintentar y descartar solo en las filas rechazadas** (`failed`): las demás (`pending`) salen solas, y descartar a mano una que la
  persona cree guardada sería perder un registro sin que lo sepa; una `sending` ya va de camino y el dominio de la cola no deja
  descartarla. Descartar pide confirmación (`Alert`, botón destructivo) y avisa de que NO llegará al servidor; reintentar la devuelve a
  la cola como nueva (0 intentos, sin error) y manda enviar.

**Decisiones**:

- **Un solo estado**: `syncStatus(fase, cuentas)` (dominio, `sync-status.ts`) resume la fase del motor y cuántas filas hay en cada
  estado en UNA etiqueta, por prioridad: sesión caducada CON filas por enviar → hay rechazadas → sin red CON filas → enviando →
  pendientes → al día. Una sesión pausada con la cola vacía no se enseña (no hay qué enviar); `pending` + `sending` cuentan como «por
  enviar» y `failed` aparte (no son «pendientes»: no saldrán solas).
- **Leer la cola sin hacer sondeo**: `OutboxRepository.subscribe(oyente)` avisa tras cada cambio CONFIRMADO (encolar, cambio de estado,
  borrado, `clear`; no si el evento no cambió nada) y `engine.subscribe` avisa de la fase. `useQueueValue` (hook genérico) vuelve a leer
  con cada aviso; si una lectura llega después de otra más reciente, se descarta; un fallo se registra (`sync.queue_read_failed`) y deja
  lo último enseñado. Lo leído se guarda JUNTO a la sesión de la que salió, así que con otra sesión (otra cuenta, o la misma ya cerrada)
  nunca se enseña. `useSyncStatus` (insignia) cuenta; `useQueueEntries` (pantalla) lista y deriva el estado de la misma lista.
- **La sesión activa se puede seguir**: `getActiveSyncSession(userId)` (solo la de ESA cuenta) y `subscribeActiveSyncSession` en
  `sync-writer.ts` (la sesión se abre sin esperar a nadie y la insignia no tiene otra forma de saberlo). `setActiveSyncSession` avisa
  solo si cambia la sesión. `useSyncExternalStore` (con la sesión como instantánea) en vez de `useEffect` + `setState`: la regla de
  React Compiler `react-hooks/set-state-in-effect` prohíbe lo segundo y además daría un pintado con la sesión vieja.
- **`SyncSession.retry(id)` y `discard(id)`** (en `core/offline`, no en la UI): aplican `retry`/`discard` del dominio con el reloj de la
  sesión y devuelven su `ApplyResult` (`invalid` si la fila no estaba en `failed` / era una `sending`, `missing` si ya no existe).
  `retry` manda enviar solo si cambió algo.
- **«Última sincronización» = `SnapshotMeta.fetchedAt`** de T6.8: el instante de la última lectura COMPLETA del servidor (planes al día
  y registros de ±7 días), no el del último envío ni el de cualquier consulta. Sale de la consulta persistida
  `['sync', cuenta, 'snapshot']` (sobrevive a cerrar la app; `useLastSynced` solo la lee: `queryFn: skipToken`, así que invalidar las de
  la cuenta no la intenta pedir). Sin lectura, «Todavía no se ha sincronizado». El día y la hora se enseñan con `formatLongDate` y el
  nuevo `formatTime` (`core/utils/format-date`).
- **Descartar relee lo que se enseñaba como guardado**: tras descartar (`removed`) se llama a `invalidateWhenDrained` (extraída de
  `reconcileWhenDrained`, la misma comprobación: solo si ya no queda nada `pending`/`sending`; si queda algo, lo hará `SyncHost` al
  vaciarse la cola). Así la casilla marcada o el peso de una fila descartada vuelven a lo del servidor.
- **Solo una acción a la vez** (`busy`: `'sync'` o el id de la fila, `useRef` como cerrojo): el resto de botones se desactivan. Un fallo
  se avisa con el texto de su código (`held` → `network`, error de la cola → `local_storage`), nunca el mensaje del servidor ni el
  contenido de la fila; se registra como `sync.pending_action_failed`.
- **La pantalla nunca enseña el contenido de una fila** (regla 4 de `CLAUDE.md`): `describeEntry` solo lee de la carga el tipo de
  medida (peso u otra) y el `local_date`; una fila de otra versión o con la carga dañada es «Registro» y se puede descartar. Nada de
  esto llega a los logs.
- **Composición de rutas**: `ClientTabs` (`features/navigation`) recibe `headerRight` desde `src/app/client/(tabs)/_layout.tsx`, que
  importa `SyncBadge` de `features/sync`: `navigation` no importa `sync` y las reglas de capas se cumplen sin excepciones.

**Límites conocidos**:

- **Sesión caducada**: la insignia dice «Sesión caducada» y la pantalla explica que los registros siguen guardados, pero NO hay todavía
  forma de iniciar sesión de nuevo desde ahí. *(T6.10: al volver a iniciar sesión la cola se reanuda sola.)*
- La insignia no anuncia los cambios al lector de pantalla (evita parloteo en cada envío); la pantalla de pendientes sí (región viva
  `polite` en el resumen y en «Cargando…»).
- «Cargando…» no distingue «la sesión aún se abre» de «la sesión no pudo abrirse» (no hay señal de fallo para leer): si la base local no
  abre, la pantalla se queda cargando y «Sincronizar ahora»/reintentar avisan con `local_storage` (el mismo aviso que el resto de la app).
  *(T10.3, ADR 0095: ya lo distinguen la pantalla y la insignia.)*
- Solo la zona del cliente tiene cola (el profesional no escribe por la outbox), así que solo ella lleva insignia.
- **No probado en un móvil**: ni TalkBack ni fuente grande con la insignia en la cabecera (que además ya lleva el título de la pestaña),
  ni el aspecto de los estados reales; solo pruebas con la aplicación real, una sesión de sincronización real sobre SQL en memoria y el
  envío simulado.


## Actualización (T6.10): sesión offline, expiración sin perder la cola y cierre de sesión con pendientes

T6.4 dejó el motor con `resume()` y T6.9 enseñaba «Sesión caducada», pero nada reanudaba la cola ni protegía lo pendiente al irse la
cuenta. T6.10 cierra ese ciclo SIN migración, SIN dependencias y SIN módulos nativos nuevos.

**La sesión caducada no pierde nada, y se reanuda sola.**

- Caducar la sesión pausa el motor (`paused`, T6.3) y NO toca la base: las filas siguen en el dispositivo. `runtime.ts` añade la fuente
  `subscribeSessionRenewed` a los disparadores (`onAuthStateChange`: `SIGNED_IN` o `TOKEN_REFRESHED` con sesión no nula; devuelve el id de
  la cuenta). `startSyncTriggers` recibe el `userId` de su sesión y, si la renovación es de ESA cuenta, llama a `engine.resume()`
  (quitar la pausa + `wake()`); la de otra cuenta se ignora. «Sincronizar ahora» (`syncNow`) también pasa a `resume()`, así que una cola
  pausada se puede reanudar a mano.
- El callback de `onAuthStateChange` corre DENTRO del cerrojo de autenticación de `supabase-js`: no espera ninguna llamada a Supabase
  (`fire(() => engine.resume())` sin `await`; un error se registra).
- Un 401 con red sigue siendo «renovar y reintentar una vez» (T6.3); el refresco diferido sin red se queda en `held` (espera la red,
  no pausa), y solo `expired` o un segundo 401 pausan.

**Cerrar sesión con pendientes** (`features/sync`: `useGuardedSignOut`, `domain/sign-out.ts`).

- `planSignOut(fase, cuentas, { syncTried })` (dominio puro) decide: cola vacía → cerrar sin preguntar; con filas (`pending` + `sending` +
  `failed`) → preguntar. La opción principal depende del motor: en `paused` (no se puede enviar) es «Cerrar sesión y conservar»; si no,
  «Enviar y cerrar sesión» (solo si hay algo por enviar y aún no se intentó; con solo rechazadas no hay nada que enviar). Siempre se
  puede «Cancelar» (o tocar fuera) y «Descartar y cerrar sesión» (destructiva).
- «Enviar y cerrar sesión» llama a `syncNow()` y vuelve a medir: si el motor se queda `held` (sin red) avisa con `network`; si falla la
  cola, con `local_storage`; si quedan filas (rechazadas) vuelve a preguntar sin ofrecer enviar. Nunca cierra la sesión dejando filas sin
  que la persona lo haya elegido.
- Cerrar sesión sigue necesitando red (`signOut()` global falla sin ella, como hasta ahora: aviso con «Reintentar»). Solo tras cerrar
  bien se borra la cola local de la cuenta (`discardLocalQueue(userId)`: para su sesión de sincronización, la retira del registro
  activo y borra base y clave), y SOLO si la persona descartó o no había nada. «Conservar» deja la base intacta: al volver a entrar con la
  misma cuenta se reabre y se envía. `useSignOutAction.run({ afterSignOut })` ejecuta ese borrado tras cerrar la sesión; un fallo suyo se
  registra (`auth.after_sign_out_failed`) y no deshace el cierre.
- `SettingsScreen` usa `useGuardedSignOut`: sin sesión de sincronización activa (profesional) cierra tal cual; si no se puede leer la
  cola (`sync.count_failed`), cierra sin borrar nada (se prefiere conservar a perder).

**Barrido de ficheros huérfanos** (`local-data.ts`, cierra el límite de T6.7).

- `expo-sqlite` y `expo-secure-store` no listan ficheros ni claves, así que `native.ts` apunta cada fichero cifrado en un ÍNDICE en
  `expo-secure-store` (`evocoach.dbindex`: JSON con fichas `outbox:<id>` / `cache:<id>`, validado con Zod, máx. 40; sin tokens ni datos
  de salud). Se apunta ANTES de abrir (una caída entre medias deja el fichero apuntado, no huérfano sin rastro) y se quita al borrar.
  Todo acceso al índice va en serie (cola de promesas); un índice dañado se ignora (`local_data.index_invalid`) y se rehace.
- `sweepOrphanedLocalData(() => cuentaActual)`, una vez al arrancar (`useSweepOrphanedLocalData`, montado en `PersistedQueryCache` en cuanto
  se sabe si hay sesión; no bloquea nada): borra las cachés de las cuentas que NO tienen sesión (son desechables) y las colas de esas
  cuentas SOLO si están vacías (tras purgar las rechazadas de más de 30 días). Una cola con registros se CONSERVA: son de la persona y se
  enviarán cuando vuelva a entrar con esa cuenta. Se pregunta la cuenta con sesión antes de CADA fichero, y no se toca nada que ya esté
  abierto (una sesión nueva lo usa). Un fichero que falla se registra (`local_data.sweep_failed`, sin cuenta) y no impide los demás.

**La sesión de sincronización se recupera y avisa** (`useSyncSession`).

- Si la base no abre: se registra y se AVISA (toast `local_storage` con «Reintentar»), y se reintenta sola cuando la app vuelve a primer
  plano (`AppState` `active`), con «Reintentar» o con la siguiente escritura. `open()` es idempotente (una sola apertura en vuelo). Los
  intentos automáticos solo avisan la primera vez por montaje; si falla un «Reintentar» pulsado a mano, se avisa siempre (la persona
  espera una respuesta).
- Si la base se abrió pero hubo que empezar una nueva porque no se podía leer (`recreated`: clave perdida), se avisa con el código nuevo
  `local_data_reset` (sin «Reintentar»: repetir no recupera lo perdido).

**Límites conocidos**:

- **Cerrar sesión sin red no es posible** (necesita `signOut()` global): la persona sin red no puede ni descartar ni conservar; el aviso
  de red permite reintentar.
- Una cola con registros de una cuenta que no vuelve a entrar se conserva indefinidamente (cifrada, solo en este dispositivo): no hay
  caducidad de la cola de una cuenta ausente. Las filas `failed` de más de 30 días sí se purgan al abrirla.
- El índice de ficheros admite 40 fichas; con más cuentas distintas en un mismo dispositivo las más antiguas dejan de poder barrerse.
- Las pantallas de fallo de acceso (`AccessAnchor`) y de elección de rol cierran sesión SIN la guarda (`features/navigation` y
  `features/onboarding` no importan `sync`): no se pierde nada (la cola no se borra y el barrido conserva las colas con filas), pero no
  se pregunta.
- «Cargando…» en la pantalla de pendientes sigue sin distinguir «aún abre» de «no pudo abrir» (no hay señal de fallo de apertura que
  leer); el aviso de `useSyncSession` cubre el caso en la app. *(T10.3, ADR 0095: resuelto.)*
- **No probado en un móvil**: ni el borrado real de ficheros SQLCipher ni de claves de `expo-secure-store`, ni `onAuthStateChange` con un
  token real que se renueva, ni el aviso con TalkBack/fuente grande; solo pruebas con SQL real en memoria (Node), el almacén de claves
  simulado y Supabase simulado.

## Actualización (T6.11): las pruebas de caos

La aceptación de T6.11 es «sin pérdidas ni duplicados» cuando todo sale mal. `src/core/offline/__tests__/sync-chaos.test.ts` usa la outbox
(SQL real), el motor, los disparadores y el emisor REALES contra un servidor de mentira (`src/testing/chaos-sync.ts`) que repite la
semántica de la migración 022: último escritor gana por clave natural, borrados con `<=` y sin lápida, series que exigen su entreno y
`plan_archived` como rechazo definitivo. Con temporizadores falsos de Jest y un azar con semilla, así que una historia que falla se
repite con su número.

- **Qué se le estropea al servidor** (`WEATHER`): sin red, petición perdida antes de llegar, respuesta perdida DESPUÉS de aplicarse
  (el cliente no sabe que salió bien: el servidor recibe lo mismo otra vez), 5xx, 401, llamadas colgadas (antes o después de aplicar;
  el motor las da por perdidas a los 30 s) y, de forma fija, una comida y un entreno rechazados con `plan_archived`.
- **Cierre brusco de la app**: la conexión a la base deja de responder (sin cierre limpio, `sending` queda en el disco) y se vuelve a abrir
  sobre la MISMA base. Una escritura a medias de la transacción se pierde o se confirma, como al matar el proceso.
- **Escenarios con nombre** (duplicados, cierre con un envío en el aire, seis cierres seguidos, sin red al cerrar, reordenación,
  rechazos definitivos con reintento y descarte) y **24 simulaciones** de 90 pasos al azar (escribir, cambiar el tiempo, dejar pasar
  horas, «Sincronizar ahora», primer plano, renovar la sesión, cerrar la app) con la mitad de las semillas con rechazos definitivos.
- **Lo que se comprueba en CADA paso**: nada duplicado en la cola; nada se pierde (una escritura que no está en la cola ha llegado al
  servidor o la descartó la persona); y las llegadas al servidor de una misma clave nunca van hacia atrás. **Al final**, con buen
  tiempo: el estado del servidor es el de aplicar lo escrito EN ORDEN (menos lo que depende de lo rechazado y lo descartado); lo rechazado
  queda a la vista una vez por clave y lo posterior espera detrás sin que nada de ello se haya enviado; y, tras levantar el plan
  archivado y reintentar o descartar, la cola queda vacía y el servidor tiene todo.
- **Cómo se sabe que no pasan en vacío**: se mutó el código (17 cambios: sin `recoverInterrupted`, la cola eligiendo la fila más nueva
  de una clave, una rechazada que no bloquea a las de su clave, un rechazo definitivo reintentado, un 5xx tratado como definitivo, un
  campo del emisor mal copiado, sin tiempo máximo de envío, sin aviso al volver la red, una serie fuera de la cadena de su entreno…) y
  los 17 los detecta alguna prueba (uno solo por las pruebas unitarias del dominio: el «un solo envío a la vez» de `selectNext`, que
  el motor ya cumple por sí mismo).
- **Lo que NO cubre**: una petición expirada que llega al servidor DESPUÉS de otra posterior de su clave (la limitación de
  «Actualización (T6.5)»: sin lápidas); dos dispositivos de la misma cuenta; SQLCipher, la red y el servidor reales (eso es de
  `030_sync_rpcs.test.sql` y de un móvil); el reloj del móvil cambiando hacia atrás; ni `submit_checkin`, que aún no pasa por la cola
  (T7.9). **No probado en un móvil.**
- **Lo que se encontró**: nada que arreglar en el motor; las pruebas confirman el diseño. Un escenario propio pasaba en vacío (la
  escritura entraba antes de que el primer envío del arranque mirara la cola, así que no necesitaba el aviso «tras encolar»); lo
  detectó la mutación y ahora hay una prueba con el motor ya quieto.

## Actualización (T6.12): el recorrido sin conexión en un móvil

`e2e/offline-sync.yaml` (ADR 0025, «Actualización (T6.12)») recorre, con Maestro y la app instalada, lo que hasta ahora solo probaban Jest y
SQL en memoria: registrar sin red, la insignia «en espera», cerrar la app a lo bruto y abrirla otra vez con la cola intacta, volver la
red y que todo salga solo, y el profesional viendo el valor corregido. **No se ha ejecutado**: es el flujo que cierra T6.12 cuando se
lance en un móvil, y es donde se comprobarán por fin la persistencia real de la base cifrada tras matar la app (T6.2) y que el aviso
de red de `expo-network` despierta al motor (T6.4).

Para que sea una prueba de verdad hace falta que la app llegue a Supabase por la red y no por `adb reverse` (el modo avión no corta el
túnel USB): esa es la única diferencia de preparación con los otros flujos. Un hallazgo previsible a vigilar: si tras volver la red el
aviso no llega, la cola se vaciaría por la espera creciente del motor (hasta 5 minutos) y el flujo fallaría por tiempo; sería un fallo de
la sincronización, no del flujo.

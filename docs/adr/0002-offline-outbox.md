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
single-flight, con orden garantizado por entidad. Una base SQLite por usuario. Fotos y edición de planes: solo online.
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

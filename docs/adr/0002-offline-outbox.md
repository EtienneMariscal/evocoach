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

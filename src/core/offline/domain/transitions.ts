import { backoffDelayMs } from './backoff';
import { classifyFailure, type OutboxFailure } from './failure';
import type { OutboxEntry } from './outbox-entry';

/**
 * Los hechos que mueven una fila (T6.1, ADR 0002):
 *   claim    el procesador la coge para enviarla                                    pending → sending
 *   succeed  el servidor la aceptó                                                  sending → (borrada)
 *   fail     el envío falló: según el fallo, espera, éxito idempotente o definitiva  sending → pending | failed | (borrada)
 *   recover  la app se cerró enviándola: no se sabe si llegó; se vuelve a enviar    sending → pending
 *   wake     el móvil recupera la red o se pulsa «Sincronizar ahora»: sin esperar   pending → pending
 *   retry    la persona quiere reintentar una definitiva                            failed → pending
 *   discard  la persona la descarta                                                 pending | failed → (borrada)
 */
export type OutboxEvent =
  | { readonly type: 'claim' }
  | { readonly type: 'succeed' }
  | { readonly type: 'fail'; readonly failure: OutboxFailure }
  | { readonly type: 'recover' }
  | { readonly type: 'wake' }
  | { readonly type: 'retry' }
  | { readonly type: 'discard' };

export type OutboxEventType = OutboxEvent['type'];

/** Qué pasa con la fila: cambia, se borra, o el hecho no vale en su estado (un fallo de quien llama, no de los datos). */
export type Transition =
  | { readonly kind: 'update'; readonly entry: OutboxEntry }
  | { readonly kind: 'remove' }
  | { readonly kind: 'invalid'; readonly reason: 'wrong_status' | 'not_due' };

export type TransitionContext = {
  /** El instante, en milisegundos Unix. */
  readonly now: number;
  /** El azar del «jitter» de la espera (se inyecta en las pruebas). */
  readonly random?: (() => number) | undefined;
};

/** Tras cuántos fallos seguidos de algo que no se reconoce se da por definitivo. */
export const MAX_UNKNOWN_ATTEMPTS = 3;

const REMOVE: Transition = { kind: 'remove' };
const update = (entry: OutboxEntry): Transition => ({ kind: 'update', entry });
const wrongStatus: Transition = { kind: 'invalid', reason: 'wrong_status' };

function giveUp(
  entry: OutboxEntry,
  failure: OutboxFailure,
  attempts: number,
  ctx: TransitionContext,
): Transition {
  return update({
    ...entry,
    status: 'failed',
    attempts,
    lastError: failure.code,
    failedAt: ctx.now,
  });
}

function retryLater(
  entry: OutboxEntry,
  failure: OutboxFailure,
  attempts: number,
  ctx: TransitionContext,
): Transition {
  return update({
    ...entry,
    status: 'pending',
    attempts,
    lastError: failure.code,
    nextAttemptAt: ctx.now + backoffDelayMs(attempts, ctx.random),
  });
}

/** El envío de una fila en `sending` ha fallado: qué se hace depende de qué fallo fue (`classifyFailure`). */
function fail(entry: OutboxEntry, failure: OutboxFailure, ctx: TransitionContext): Transition {
  const attempts = entry.attempts + 1;
  switch (classifyFailure(failure)) {
    case 'duplicate':
      return REMOVE;
    case 'permanent':
      return giveUp(entry, failure, attempts, ctx);
    case 'auth':
      // La sesión caducada no es culpa de la fila: no cuenta como intento y se puede enviar ya, en cuanto el motor renueve la
      // sesión (si no puede, pausa la cola entera y pide iniciar sesión).
      return update({
        ...entry,
        status: 'pending',
        lastError: failure.code,
        nextAttemptAt: ctx.now,
      });
    case 'uncertain':
      return attempts >= MAX_UNKNOWN_ATTEMPTS
        ? giveUp(entry, failure, attempts, ctx)
        : retryLater(entry, failure, attempts, ctx);
    case 'retry':
      return retryLater(entry, failure, attempts, ctx);
  }
}

/**
 * La máquina de estados de una fila de la outbox: dado su estado y un hecho, qué le pasa. Pura: no cambia `entry` (devuelve la
 * fila nueva) ni mira el reloj ni el azar (van en `ctx`). Un hecho que no vale en ese estado da `invalid` y NO toca nada; el
 * motor lo trata como un error suyo, no de los datos.
 *
 *   estado \ hecho  claim      succeed  fail            recover  wake     retry    discard
 *   pending         sending*   —        —               —        pending  —        borrada
 *   sending         —          borrada  según el fallo  pending  —        —        —
 *   failed          —          —        —               —        —        pending  borrada
 *   (* solo si `nextAttemptAt` ya pasó; si no, `invalid` con `not_due`)
 *
 * Nada se descarta solo: una fila sale de la cola porque el servidor la aceptó (o ya la tenía), o porque la persona la
 * descarta, o porque una definitiva caducó (`expiredFailedIds`). Reenviar tras un `recover` es seguro porque cada escritura lleva
 * el UUID del registro: el servidor la trata como un upsert idempotente.
 */
export function transition(
  entry: OutboxEntry,
  event: OutboxEvent,
  ctx: TransitionContext,
): Transition {
  switch (event.type) {
    case 'claim':
      if (entry.status !== 'pending') {
        return wrongStatus;
      }
      return entry.nextAttemptAt > ctx.now
        ? { kind: 'invalid', reason: 'not_due' }
        : update({ ...entry, status: 'sending' });
    case 'succeed':
      return entry.status === 'sending' ? REMOVE : wrongStatus;
    case 'fail':
      return entry.status === 'sending' ? fail(entry, event.failure, ctx) : wrongStatus;
    case 'recover':
      return entry.status === 'sending'
        ? update({ ...entry, status: 'pending', nextAttemptAt: ctx.now })
        : wrongStatus;
    case 'wake':
      return entry.status === 'pending'
        ? update({ ...entry, nextAttemptAt: Math.min(entry.nextAttemptAt, ctx.now) })
        : wrongStatus;
    case 'retry':
      return entry.status === 'failed'
        ? update({
            ...entry,
            status: 'pending',
            attempts: 0,
            nextAttemptAt: ctx.now,
            lastError: null,
            failedAt: null,
          })
        : wrongStatus;
    case 'discard':
      return entry.status === 'sending' ? wrongStatus : REMOVE;
  }
}

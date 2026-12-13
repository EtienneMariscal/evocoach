import type { SyncPhaseName } from './sync-status';

/** Cuántas filas hay en la cola de la cuenta, por estado (`OutboxRepository.counts`). */
export type QueueCounts = {
  readonly pending: number;
  readonly sending: number;
  readonly failed: number;
};

/**
 * Lo que se le ofrece a quien cierra la sesión con registros guardados en el dispositivo (T6.10):
 *   sync  enviar ahora y cerrar la sesión si todo llega
 *   keep  cerrar la sesión y conservar los registros en el dispositivo (solo con la sesión caducada: no se pueden enviar)
 * Descartar y cancelar se ofrecen siempre.
 */
export type SignOutOffer = 'sync' | 'keep';

export type SignOutPlan =
  /** No hay nada guardado: se cierra la sesión sin preguntar. */
  | { readonly kind: 'clean' }
  /** Hay `count` registros que no están en el servidor (por enviar o rechazados): se pregunta qué hacer con ellos. */
  | { readonly kind: 'ask'; readonly count: number; readonly offer: SignOutOffer | null };

export type SignOutPlanOptions = {
  /** Ya se intentó enviar y quedan registros: ofrecer otra vez «enviar» no cambiaría nada. */
  readonly syncTried?: boolean;
};

/**
 * Qué hacer al cerrar la sesión (T6.10, plan §3.5: «el cierre de sesión con pendientes avisa y exige sincronizar o descartar»).
 * Cuentan TODAS las filas: las por enviar y las rechazadas por el servidor, porque cerrar la sesión descartando se las lleva todas.
 *
 *   - Sin filas: `clean`.
 *   - Con la sesión caducada (`paused`) no se pueden enviar: se ofrece conservarlas (`keep`) en vez de enviar. Es la única forma de
 *     cerrar sesión para volver a entrar sin perder nada.
 *   - Con filas por enviar y la sesión en pie: se ofrece enviar (`sync`), salvo que ya se haya intentado.
 *   - Solo con filas rechazadas: no hay nada que enviar; solo queda descartar o cancelar.
 */
export function planSignOut(
  phase: SyncPhaseName,
  counts: QueueCounts,
  options: SignOutPlanOptions = {},
): SignOutPlan {
  const unsent = counts.pending + counts.sending;
  const count = unsent + counts.failed;
  if (count === 0) {
    return { kind: 'clean' };
  }
  if (phase === 'paused') {
    return { kind: 'ask', count, offer: 'keep' };
  }
  return { kind: 'ask', count, offer: unsent > 0 && options.syncTried !== true ? 'sync' : null };
}

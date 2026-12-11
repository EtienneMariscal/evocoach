/**
 * El estado de la sincronización que se enseña a la persona (T6.9, ADR 0002 «Actualización (T6.9)»). TypeScript puro: de la fase
 * del motor y de cuántas filas hay en cada estado sale UNA etiqueta (`SyncStatusKind`), la que pinta la insignia y la cabecera de
 * la pantalla de pendientes. La cola y el motor viven en `core/offline`; aquí solo se interpreta lo que dicen.
 */

/** Las fases del motor (`SyncPhase` de `core/offline`: el dominio no lo importa, pero los valores son los mismos). */
export type SyncPhaseName = 'idle' | 'syncing' | 'held' | 'paused';

/** Cuántas filas hay en cada estado de la cola (`OutboxRepository.counts`). */
export type QueueCounts = {
  readonly pending: number;
  readonly sending: number;
  readonly failed: number;
};

/**
 *   synced   nada pendiente ni rechazado
 *   syncing  se está enviando
 *   pending  hay escrituras guardadas en el dispositivo que saldrán solas (esperan su turno)
 *   waiting  hay escrituras guardadas pero ahora no se puede llegar al servidor: esperan a que vuelva la conexión
 *   paused   hay escrituras guardadas y la sesión no vale: no saldrán hasta iniciar sesión de nuevo
 *   failed   el servidor ha rechazado alguna para siempre: hace falta que la persona decida (reintentar o descartar)
 */
export type SyncStatusKind = 'synced' | 'syncing' | 'pending' | 'waiting' | 'paused' | 'failed';

export type SyncStatus = {
  readonly kind: SyncStatusKind;
  /** Las que aún no han llegado y siguen su camino (`pending` y `sending`): lo que dice «n pendientes». */
  readonly unsent: number;
  /** Las que el servidor rechazó para siempre. */
  readonly failed: number;
};

/**
 * La etiqueta que manda cuando hay varias cosas a la vez, de la que más necesita a la persona a la que menos:
 * sesión caducada (nada sale) → rechazadas (hay que decidir) → sin conexión → enviando → pendientes → al día. Una sesión caducada con
 * la cola VACÍA no es nada que enseñar: no hay qué enviar.
 */
export function syncStatus(phase: SyncPhaseName, counts: QueueCounts): SyncStatus {
  const unsent = counts.pending + counts.sending;
  const { failed } = counts;
  return { kind: kindOf(phase, unsent, failed), unsent, failed };
}

function kindOf(phase: SyncPhaseName, unsent: number, failed: number): SyncStatusKind {
  if (phase === 'paused' && unsent > 0) {
    return 'paused';
  }
  if (failed > 0) {
    return 'failed';
  }
  if (phase === 'held' && unsent > 0) {
    return 'waiting';
  }
  if (phase === 'syncing') {
    return 'syncing';
  }
  return unsent > 0 ? 'pending' : 'synced';
}

/**
 * Cuántas filas dice el número de la insignia en cada etiqueta: las rechazadas con `failed`, las demás con las que faltan por
 * enviar. `synced` y `syncing` no llevan número.
 */
export function statusCount(status: SyncStatus): number | null {
  switch (status.kind) {
    case 'failed':
      return status.failed;
    case 'pending':
    case 'waiting':
    case 'paused':
      return status.unsent;
    case 'synced':
    case 'syncing':
      return null;
  }
}

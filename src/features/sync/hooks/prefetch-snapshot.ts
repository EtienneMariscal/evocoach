import type { QueryClient } from '@tanstack/react-query';

import { isAppError } from '@/core/errors';
import { logger } from '@/core/logging';
import { mayHavePendingSyncWrites } from '@/core/offline';
import { userQueryKeys } from '@/core/query';
import { toLocalDate } from '@/core/utils/local-date';
import { seedPendingCheckin } from '@/features/checkins';
import { prefetchTodayPlan, seedMealCompletions } from '@/features/today';
import { prefetchTracking } from '@/features/tracking';
import {
  prefetchActiveRoutine,
  prefetchWorkoutHistory,
  seedRecentWorkouts,
} from '@/features/workouts';

import { snapshotRepository } from '../data/snapshot-repository';
import {
  changedPlans,
  daysOfWindow,
  parseSnapshotMeta,
  planStamps,
  snapshotWindow,
  type SnapshotMeta,
} from '../domain/snapshot';

/** La familia de claves de la sincronización (ADR 0023): `['sync', cuenta, recurso, ...parámetros]`. */
export const syncKeys = userQueryKeys('sync');

/**
 * Lo apuntado de la última lectura del snapshot de la cuenta (`SnapshotMeta`). Cuelga de la cuenta, así que la caché persistida (T6.7)
 * la guarda y la restaura con lo demás: tras reiniciar sin red se sabe qué versión de cada plan hay guardada.
 */
export const snapshotMetaKey = (userId: string) => syncKeys.scoped(userId, 'snapshot');

export type SnapshotPrefetchOptions = {
  readonly now?: (() => number) | undefined;
  /**
   * Se pregunta tras cada espera (la red, la cola): si la cuenta se fue mientras tanto no se siembra nada ni se apunta nada, porque
   * lo del servidor es de la persona anterior (o de la misma, con la pantalla ya desmontada).
   */
  readonly isCancelled?: (() => boolean) | undefined;
};

export type SnapshotPrefetchResult = {
  /** Los planes cuya versión cambió y se volvieron a leer. */
  readonly plans: readonly ('diet' | 'routine')[];
  /** Cuántos días de marcas de comidas se sembraron (0 si había escrituras sin enviar o se canceló). */
  readonly days: number;
  /** Se dejaron sin sembrar los registros porque quedaban escrituras sin enviar (o no se pudo saber). */
  readonly recordsSkipped: boolean;
  /** Se leyeron los planes que tocaba y se apuntó la lectura; si no, la próxima vez se repite lo que faltó. */
  readonly complete: boolean;
  /** La cuenta se fue durante la lectura: no se tocó la caché. */
  readonly cancelled: boolean;
};

/** Un fallo por no tener red: es lo normal sin conexión y no merece un aviso en el registro. */
export function isOfflineError(error: unknown): boolean {
  return isAppError(error) && error.kind === 'network';
}

/** Lee una vez un plan y dice si salió bien: un fallo (sin red a medias) no tumba el resto, solo deja la lectura sin apuntar. */
async function readPlan(read: () => Promise<void>, name: 'diet' | 'routine'): Promise<boolean> {
  try {
    await read();
    return true;
  } catch (error) {
    if (isOfflineError(error)) {
      logger.debug('snapshot.plan_offline', { name });
    } else {
      logger.warn('snapshot.plan_failed', error, { name });
    }
    return false;
  }
}

/**
 * El historial de peso, medidas y entrenos, que el snapshot no trae entero: solo lo que nunca se ha leído, para que «Progreso» se abra
 * sin red aunque sea la primera vez. Un fallo no estropea lo demás: la próxima vez se vuelve a intentar.
 */
async function readMissingHistory(queryClient: QueryClient, userId: string): Promise<void> {
  const results = await Promise.allSettled([
    prefetchWorkoutHistory(queryClient, userId),
    prefetchTracking(queryClient, userId),
  ]);
  for (const result of results) {
    if (result.status === 'rejected' && !isOfflineError(result.reason)) {
      logger.warn('snapshot.history_failed', result.reason);
    }
  }
}

/**
 * El prefetch del snapshot del cliente (T6.8, ADR 0002 «Actualización (T6.8)»): pide `get_client_snapshot` de hoy ± 7 días y, con lo
 * que llega, deja la caché lista para abrir sin red.
 *   1. PLANES: si la dieta o la rutina tienen otro id o `version` que la última vez que se apuntaron (publicar sube la versión, y un
 *      plan nuevo trae otro id), vuelve a leer ESE plan con su repositorio de siempre (con el ejercicio del catálogo, que el snapshot
 *      no lleva). Si no cambió, no lo toca (salvo que la caché no tenga su dato: entonces lo lee igual). Un plan que desaparece pasa a
 *      `null`.
 *   2. REGISTROS (marcas de comidas de cada día de la ventana, los últimos entrenos terminados de cada día de la rutina y el check-in
 *      pendiente con sus preguntas, T7.9): se siembran
 *      SOLO si no queda nada sin enviar en la cola ni ANTES de pedir ni después de recibir. Si queda algo (o no se puede saber, p. ej.
 *      la cola aún se abre), lo local es más reciente que el servidor y sembrarlo lo pisaría; ya se releerá cuando la cola se vacíe
 *      (`SyncHost`). Nunca se pisa una consulta leída después de empezar.
 *   3. Se apunta lo leído (`snapshotMetaKey`) si los planes se leyeron bien.
 *   4. Con la cola vacía, se lee el historial de «Progreso» que la caché aún no tenga (`readMissingHistory`).
 * Lanza lo que lance la petición del snapshot (`AppError`); no escribe nada en ese caso.
 */
export async function prefetchSnapshot(
  queryClient: QueryClient,
  userId: string,
  options: SnapshotPrefetchOptions = {},
): Promise<SnapshotPrefetchResult> {
  const now = options.now ?? ((): number => Date.now());
  const isCancelled = options.isCancelled ?? ((): boolean => false);
  const cancelled: SnapshotPrefetchResult = {
    plans: [],
    days: 0,
    recordsSkipped: false,
    complete: false,
    cancelled: true,
  };

  const startedAt = now();
  const window = snapshotWindow(toLocalDate(new Date(startedAt)));
  if (window === null) {
    // El reloj del dispositivo no da una fecha: no hay ventana que pedir.
    return { ...cancelled, cancelled: false };
  }
  // ANTES de pedir: lo que se enviara antes de este momento ya está en el servidor cuando este genere el snapshot. Mirar la cola solo
  // después dejaría una rendija: un envío confirmado mientras llega el snapshot no estaría en él y, sin nada ya pendiente, se sembraría
  // el estado viejo encima de lo que la persona hizo. (Lo que se escriba después de `startedAt` lo protege la guarda de `readAfter`.)
  const pendingBefore = await mayHavePendingSyncWrites(userId);
  if (isCancelled()) {
    return cancelled;
  }
  const snapshot = await snapshotRepository.get(window.from, window.to);
  if (isCancelled()) {
    return cancelled;
  }

  const stamps = planStamps(snapshot);
  const previous = parseSnapshotMeta(queryClient.getQueryData(snapshotMetaKey(userId)));
  const changes = changedPlans(previous?.plans ?? null, stamps);
  // Un plan sin cambio de versión solo se lee si la caché no lo tiene (un volcado recortado pudo llevarse el plan y dejar su apunte).
  const [dietRead, routineRead] = await Promise.all([
    readPlan(
      () => prefetchTodayPlan(queryClient, userId, changes.diet ? 'refresh' : 'if-missing'),
      'diet',
    ),
    readPlan(
      () => prefetchActiveRoutine(queryClient, userId, changes.routine ? 'refresh' : 'if-missing'),
      'routine',
    ),
  ]);
  if (isCancelled()) {
    return cancelled;
  }

  const recordsSkipped = pendingBefore || (await mayHavePendingSyncWrites(userId));
  if (isCancelled()) {
    return cancelled;
  }
  let days = 0;
  if (!recordsSkipped) {
    days = seedMealCompletions(
      queryClient,
      userId,
      snapshot,
      daysOfWindow({ from: snapshot.from, to: snapshot.to }),
      startedAt,
    );
    seedRecentWorkouts(queryClient, userId, snapshot, startedAt);
    seedPendingCheckin(queryClient, userId, snapshot, startedAt);
  }

  const complete = dietRead && routineRead;
  if (complete) {
    queryClient.setQueryData<SnapshotMeta>(snapshotMetaKey(userId), {
      fetchedAt: new Date(now()).toISOString(),
      from: snapshot.from,
      to: snapshot.to,
      plans: stamps,
    });
  }
  if (!recordsSkipped) {
    await readMissingHistory(queryClient, userId);
  }
  return {
    plans: [
      ...(changes.diet ? (['diet'] as const) : []),
      ...(changes.routine ? (['routine'] as const) : []),
    ],
    days,
    recordsSkipped,
    complete,
    cancelled: false,
  };
}

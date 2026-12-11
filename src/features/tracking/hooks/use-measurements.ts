import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { AppError } from '@/core/errors';
import { hasPendingSyncWrites } from '@/core/offline';
import { uuidv7 } from '@/core/utils/uuid';
import { useSessionUser } from '@/features/auth';

import { bodyMeasurementsRepository } from '../data/body-measurements-repository';
import type { MeasurementInput } from '../domain/measurement-form';
import {
  measurementOn,
  withMeasurement,
  withoutMeasurement,
  type MeasurementEntry,
  type MeasurementType,
} from '../domain/measurements';
import { measurementHistoryKey, measurementsKey, saveMeasurementKey } from './tracking-keys';

/** El historial de UN tipo de medida del cliente (T5.7), del día más reciente al más antiguo. Sin sesión no hay consulta. */
export function useMeasurementHistory(type: MeasurementType) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: measurementHistoryKey(userId ?? '', type),
    queryFn:
      userId === undefined
        ? skipToken
        : () => bodyMeasurementsRepository.measurementHistory(userId, type),
  });
}

/**
 * Vuelve a leer las medidas que se ven cada vez que la pantalla recupera el foco (T5.7): las pestañas siguen montadas, así que sin
 * esto una medida guardada desde otro dispositivo no aparecería hasta cerrar la app. Solo se relee lo que está en pantalla (un
 * tipo). `cancelRefetch: false` no cancela una lectura ya en curso (la del primer montaje). El prefetch del snapshot (T6.8) NO siembra
 * las medidas (solo trae 30 días y esta consulta es el historial completo), así que esto es lo único que la mantiene al día. NO relee si queda algo por enviar en la cola (T6.6b): traería el servidor SIN la medida recién guardada y la pisaría;
 * cuando la cola se vacía, `SyncHost` ya relee todo.
 */
export function useRefreshMeasurementsOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void hasPendingSyncWrites(userId).then((pending) => {
          if (!pending) {
            void queryClient.invalidateQueries(
              { queryKey: measurementsKey(userId) },
              { cancelRefetch: false },
            );
          }
        });
      }
    }, [userId, queryClient]),
  );
}

type Variables = MeasurementInput & {
  readonly clientId: string;
  /** UUIDv7 nuevo: solo es el id de la fila si ese tipo aún no tiene medida ese día (si la tiene, el servidor conserva el primero). */
  readonly id: string;
  readonly clientUpdatedAt: string;
};

/** Lo que `onMutate` dejó hecho en la caché: si llegó a tocarla y qué medida tenía antes ese tipo y día (para deshacerlo). */
type Context = { readonly applied: boolean; readonly previous: MeasurementEntry | undefined };

/**
 * Guardar una medida de un día (T5.7, ADR 0053; por la outbox desde T6.6b, ADR 0002): UN valor por tipo y día, así que repetir un
 * día corrige el que había. Igual que `useSaveWeight`: actualización OPTIMISTA del historial de ESE tipo (solo si ya estaba
 * leído), la operación se GUARDA en la cola del dispositivo y NO se relee al terminar (se relee cuando la cola se vacía,
 * `SyncHost`). Si no se pudo guardar (`local_storage`), el historial de ese tipo vuelve a lo que tenía ese día.
 *
 * Devuelve `save`, que lanza el `AppError` del fallo, e `isPending`. Se usa `mutateAsync` y no los callbacks de `mutate` porque
 * estos no corren si la pantalla se desmonta antes de que acabe la escritura. Sin sesión lanza `auth`.
 */
export function useSaveMeasurement() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const mutation = useMutation<void, unknown, Variables, Context>({
    mutationKey: saveMeasurementKey(userId ?? ''),
    // Guardar en la cola es LOCAL: no necesita red y no debe quedar en pausa con el botón girando cuando no la hay.
    networkMode: 'always',
    mutationFn: (variables) => bodyMeasurementsRepository.saveMeasurement(variables),
    onMutate: async (variables) => {
      const queryKey = measurementHistoryKey(variables.clientId, variables.type);
      if (queryClient.getQueryData<readonly MeasurementEntry[]>(queryKey) === undefined) {
        return { applied: false, previous: undefined };
      }
      // Una lectura en curso traería el servidor sin esta medida y la pisaría.
      await queryClient.cancelQueries({ queryKey });
      const current = queryClient.getQueryData<readonly MeasurementEntry[]>(queryKey);
      if (current === undefined) {
        return { applied: false, previous: undefined };
      }
      const previous = measurementOn(current, variables.type, variables.localDate);
      queryClient.setQueryData<readonly MeasurementEntry[]>(queryKey, (old) =>
        old === undefined
          ? undefined
          : withMeasurement(old, {
              id: previous?.id ?? variables.id,
              type: variables.type,
              localDate: variables.localDate,
              value: variables.value,
            }),
      );
      return { applied: true, previous };
    },
    onError: (_error, variables, context) => {
      if (context?.applied !== true) {
        return;
      }
      const previous = context.previous;
      queryClient.setQueryData<readonly MeasurementEntry[]>(
        measurementHistoryKey(variables.clientId, variables.type),
        (old) =>
          old === undefined
            ? undefined
            : previous === undefined
              ? withoutMeasurement(old, variables.type, variables.localDate)
              : withMeasurement(old, previous),
      );
    },
  });
  const { mutateAsync, isPending } = mutation;

  const save = useCallback(
    async (input: MeasurementInput): Promise<void> => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      await mutateAsync({
        ...input,
        clientId: userId,
        id: uuidv7(),
        clientUpdatedAt: new Date().toISOString(),
      });
    },
    [userId, mutateAsync],
  );

  return { save, isPending };
}

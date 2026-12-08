import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { AppError } from '@/core/errors';
import { uuidv7 } from '@/core/utils/uuid';
import { useSessionUser } from '@/features/auth';

import { bodyMeasurementsRepository } from '../data/body-measurements-repository';
import type { MeasurementInput } from '../domain/measurement-form';
import type { MeasurementType } from '../domain/measurements';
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
 * tipo). `cancelRefetch: false` no cancela una lectura ya en curso (la del primer montaje). Hasta T6.8 es lo único que la mantiene
 * al día.
 */
export function useRefreshMeasurementsOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: measurementsKey(userId) },
          { cancelRefetch: false },
        );
      }
    }, [userId, queryClient]),
  );
}

type Variables = MeasurementInput & {
  readonly clientId: string;
  /** UUIDv7 nuevo: solo se usa si ese tipo aún no tiene medida ese día (si la tiene, se actualiza SU fila). */
  readonly id: string;
  readonly clientUpdatedAt: string;
};

/**
 * Guardar una medida de un día (T5.7, ADR 0053): UN valor por tipo y día, así que repetir un día corrige el que había. Igual que
 * `useSaveWeight` (ADR 0050): sin actualización optimista, `networkMode: 'always'` (sin red falla enseguida: aún no hay outbox,
 * T6.6) y el historial de ESE tipo se relee antes de que la promesa termine, también al fallar (un `conflict` deja la lista vieja).
 *
 * Devuelve `save`, que lanza el `AppError` del fallo, e `isPending`. Se usa `mutateAsync` y no los callbacks de `mutate` porque
 * estos no corren si la pantalla se desmonta antes de que acabe la escritura. Sin sesión lanza `auth`.
 */
export function useSaveMeasurement() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const mutation = useMutation<void, unknown, Variables>({
    mutationKey: saveMeasurementKey(userId ?? ''),
    networkMode: 'always',
    mutationFn: (variables) => bodyMeasurementsRepository.saveMeasurement(variables),
    onSettled: (_data, _error, variables) =>
      queryClient.invalidateQueries({
        queryKey: measurementHistoryKey(variables.clientId, variables.type),
      }),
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

import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { AppError } from '@/core/errors';
import { uuidv7 } from '@/core/utils/uuid';
import { useSessionUser } from '@/features/auth';

import { bodyMeasurementsRepository } from '../data/body-measurements-repository';
import type { WeightInput } from '../domain/weight-form';
import { saveWeightKey, weightHistoryKey } from './tracking-keys';

/** El historial de peso del cliente (T5.6), del día más reciente al más antiguo. Sin sesión no hay consulta. */
export function useWeightHistory() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: weightHistoryKey(userId ?? ''),
    queryFn:
      userId === undefined ? skipToken : () => bodyMeasurementsRepository.weightHistory(userId),
  });
}

/**
 * Vuelve a leer el historial de peso cada vez que la pantalla recupera el foco (T5.6): las pestañas siguen montadas, así que sin
 * esto un peso guardado desde otro dispositivo no aparecería hasta cerrar la app. `cancelRefetch: false` no cancela una lectura ya
 * en curso (la del primer montaje). Hasta T6.8 (la caché persistida y el prefetch) es lo único que la mantiene al día.
 */
export function useRefreshWeightOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: weightHistoryKey(userId) },
          { cancelRefetch: false },
        );
      }
    }, [userId, queryClient]),
  );
}

type Variables = WeightInput & {
  readonly clientId: string;
  /** UUIDv7 nuevo: solo se usa si ese día aún no tiene peso (si lo tiene, se actualiza SU fila). */
  readonly id: string;
  readonly clientUpdatedAt: string;
};

/**
 * Guardar el peso de un día (T5.6, ADR 0050): UN valor por día, así que repetir un día corrige el que había. Sin actualización
 * optimista: es un formulario que se cierra al guardar, y la lista se relee antes de que la promesa termine (así, al volver, ya
 * está el peso nuevo). Aún sin outbox (T6.6): sin red la escritura falla enseguida (ADR 0023). Se relee TAMBIÉN al fallar: un
 * `conflict` (otro dispositivo guardó ese día) deja la lista vieja.
 *
 * Devuelve `save`, que lanza el `AppError` del fallo (la pantalla enseña el aviso con el texto de su código y «Reintentar»), e
 * `isPending`. Se usa `mutateAsync` y no los callbacks de `mutate` porque estos no corren si la pantalla se desmonta antes de que
 * acabe la escritura. Sin sesión lanza `auth`.
 */
export function useSaveWeight() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const mutation = useMutation<void, unknown, Variables>({
    mutationKey: saveWeightKey(userId ?? ''),
    // Sin red FALLA enseguida en vez de quedar en pausa con el botón girando: hasta que haya outbox (T6.6) nada la guardaría.
    networkMode: 'always',
    mutationFn: (variables) => bodyMeasurementsRepository.saveWeight(variables),
    onSettled: (_data, _error, variables) =>
      queryClient.invalidateQueries({ queryKey: weightHistoryKey(variables.clientId) }),
  });
  const { mutateAsync, isPending } = mutation;

  const save = useCallback(
    async (input: WeightInput): Promise<void> => {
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

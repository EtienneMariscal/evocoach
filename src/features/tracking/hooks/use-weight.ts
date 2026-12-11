import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { AppError } from '@/core/errors';
import { hasPendingSyncWrites } from '@/core/offline';
import { uuidv7 } from '@/core/utils/uuid';
import { useSessionUser } from '@/features/auth';

import { bodyMeasurementsRepository } from '../data/body-measurements-repository';
import { weightOn, withWeight, withoutWeight, type WeightEntry } from '../domain/weight';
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
 * en curso (la del primer montaje). El prefetch del snapshot (T6.8) NO siembra el peso (solo trae 30 días y esta consulta es el historial completo): la caché persistida
 * (T6.7) y esto son lo que lo mantiene al día. NO relee si
 * queda algo por enviar en la cola (T6.6b): traería el servidor SIN el peso recién guardado y lo pisaría; cuando la cola se vacía,
 * `SyncHost` ya relee todo.
 */
export function useRefreshWeightOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void hasPendingSyncWrites(userId).then((pending) => {
          if (!pending) {
            void queryClient.invalidateQueries(
              { queryKey: weightHistoryKey(userId) },
              { cancelRefetch: false },
            );
          }
        });
      }
    }, [userId, queryClient]),
  );
}

type Variables = WeightInput & {
  readonly clientId: string;
  /** UUIDv7 nuevo: solo es el id de la fila si ese día aún no tiene peso (si lo tiene, el servidor conserva el primero). */
  readonly id: string;
  readonly clientUpdatedAt: string;
};

/** Lo que `onMutate` dejó hecho en la caché: si llegó a tocarla y qué peso tenía antes ese día (para deshacerlo). */
type Context = { readonly applied: boolean; readonly previous: WeightEntry | undefined };

/**
 * Guardar el peso de un día (T5.6, ADR 0050; por la outbox desde T6.6b, ADR 0002): UN valor por día, así que repetir un día
 * corrige el que había. Actualización OPTIMISTA: la operación se GUARDA en la cola del dispositivo (sin red, espera allí y sale al
 * volver la conexión) y el historial ya lleva el peso nuevo (sustituye el de ese día) cuando la promesa termina, sin esperar al
 * servidor. NO se relee al terminar: el servidor aún no lo tiene y pisaría el peso (se relee cuando la cola se vacía, `SyncHost`).
 * Solo se toca el historial si ya estaba leído (cancelar una primera lectura en curso lo dejaría sin datos); si no, el peso sale
 * cuando la cola se vacía. Si no se pudo guardar (`local_storage`), el historial vuelve a lo que tenía ese día.
 *
 * Devuelve `save`, que lanza el `AppError` del fallo (la pantalla enseña el aviso con el texto de su código y «Reintentar»), e
 * `isPending`. Se usa `mutateAsync` y no los callbacks de `mutate` porque estos no corren si la pantalla se desmonta antes de que
 * acabe la escritura. Sin sesión lanza `auth`.
 */
export function useSaveWeight() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const mutation = useMutation<void, unknown, Variables, Context>({
    mutationKey: saveWeightKey(userId ?? ''),
    // Guardar en la cola es LOCAL: no necesita red y no debe quedar en pausa con el botón girando cuando no la hay.
    networkMode: 'always',
    mutationFn: (variables) => bodyMeasurementsRepository.saveWeight(variables),
    onMutate: async (variables) => {
      const queryKey = weightHistoryKey(variables.clientId);
      if (queryClient.getQueryData<readonly WeightEntry[]>(queryKey) === undefined) {
        return { applied: false, previous: undefined };
      }
      // Una lectura en curso traería el servidor sin este peso y lo pisaría.
      await queryClient.cancelQueries({ queryKey });
      const current = queryClient.getQueryData<readonly WeightEntry[]>(queryKey);
      if (current === undefined) {
        return { applied: false, previous: undefined };
      }
      const previous = weightOn(current, variables.localDate);
      queryClient.setQueryData<readonly WeightEntry[]>(queryKey, (old) =>
        old === undefined
          ? undefined
          : withWeight(old, {
              id: previous?.id ?? variables.id,
              localDate: variables.localDate,
              valueKg: variables.valueKg,
            }),
      );
      return { applied: true, previous };
    },
    onError: (_error, variables, context) => {
      if (context?.applied !== true) {
        return;
      }
      const previous = context.previous;
      queryClient.setQueryData<readonly WeightEntry[]>(
        weightHistoryKey(variables.clientId),
        (old) =>
          old === undefined
            ? undefined
            : previous === undefined
              ? withoutWeight(old, variables.localDate)
              : withWeight(old, previous),
      );
    },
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

import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { uuidv7 } from '@/core/utils/uuid';
import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';

import { mealCompletionsRepository } from '../data/meal-completions-repository';
import {
  completionOf,
  withCompletion,
  withMark,
  withoutCompletion,
  withoutMark,
  type MealCompletion,
  type MealMark,
} from '../domain/meal-completions';
import { mealCompletionsKey, mealMarksCovering, mealMarksKey, setMealDoneKey } from './today-keys';

type Completions = readonly MealCompletion[];

/** Lo que el cliente marcó de las comidas de un día (T5.2): hecha u omitida, a lo sumo una marca por comida. */
export function useMealCompletions(localDate: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: mealCompletionsKey(userId ?? '', localDate),
    queryFn:
      userId === undefined ? skipToken : () => mealCompletionsRepository.forDate(userId, localDate),
  });
}

/**
 * Las marcas de comidas de los días `from` a `to` (T5.9), cada una con su día. Sin sesión no hay consulta.
 * Marcar o desmarcar una comida la actualiza al instante (`useSetMealDone`, como la casilla de «Hoy»), y se relee cuando la cola de
 * escrituras se vacía (`SyncHost` invalida las consultas de la cuenta, T6.6).
 */
export function useMealMarks(from: string, to: string) {
  const userId = useSessionUser()?.id;
  return useQuery<readonly MealMark[]>({
    queryKey: mealMarksKey(userId ?? '', from, to),
    queryFn:
      userId === undefined
        ? skipToken
        : () => mealCompletionsRepository.forPeriod(userId, from, to),
  });
}

/** Marcar una comida como hecha (`done`) o quitarle la marca (`!done`) en el día `localDate`. */
export type MealDoneChange = {
  readonly mealId: string;
  readonly localDate: string;
  readonly done: boolean;
};

/** Todo lo que necesita la escritura, fijado al tocar: un reintento repite EXACTAMENTE lo mismo (mismo id, misma hora). */
type Variables = MealDoneChange & {
  readonly clientId: string;
  /** El id de la marca que ya había, o uno nuevo (UUIDv7) si no la había. */
  readonly completionId: string;
  readonly clientUpdatedAt: string;
};

type Context = { readonly previous: MealCompletion | undefined };

/** Las escrituras de este grupo van de una en una: tocar dos veces la misma comida guarda el borrado DESPUÉS del alta, en orden. */
const SERIAL_SCOPE = { id: 'today-meal-completions' };

/**
 * Marcar una comida como hecha, o quitarle la marca, con actualización OPTIMISTA (T5.2, ADR 0048) y por la outbox (T6.6, ADR 0002):
 * la casilla cambia al tocar, la operación se GUARDA en la cola del dispositivo (sin red, espera allí) y sale hacia el servidor
 * detrás, sin que la pantalla espere.
 *   - Marcar: guarda un alta con el `id` de la marca que ya había, o con un UUIDv7 nuevo. Desmarcar: guarda un borrado por la clave
 *     natural (comida y día).
 *   - Solo falla lo LOCAL (`local_storage`: la cola aún no está abierta o la base falló): se deshace SOLO esa comida (no se restaura
 *     toda la lista, que pisaría lo marcado mientras tanto) y sale el aviso con el texto de su código y «Reintentar».
 *   - También se actualizan al instante las marcas de PERIODO que incluyen ese día (vista semanal y adherencia, T5.9) y se deshacen
 *     igual si falla.
 *   - NO se relee al terminar de guardar: el servidor aún no tiene la marca y pisaría la casilla. Se relee cuando la cola se vacía
 *     (`SyncHost`, `features/sync`). Un rechazo definitivo (`plan_archived`…) se ve entonces porque la casilla vuelve a lo del
 *     servidor, y la fila queda en la pantalla de pendientes (T6.9).
 * Devuelve la función que se llama al tocar la casilla. Sin sesión o sin lo marcado del día leído no hace nada (la casilla está
 * desactivada hasta entonces), y desmarcar una comida que no tiene marca tampoco.
 */
export function useSetMealDone(): (change: MealDoneChange) => void {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const { showError } = useToast();

  const mutation = useMutation<void, unknown, Variables, Context>({
    mutationKey: setMealDoneKey(userId ?? ''),
    scope: SERIAL_SCOPE,
    // Guardar en la cola es LOCAL: no necesita red y no debe quedar en pausa con la casilla ya marcada cuando no la hay.
    networkMode: 'always',
    mutationFn: async (variables) => {
      if (variables.done) {
        await mealCompletionsRepository.markDone({
          id: variables.completionId,
          clientId: variables.clientId,
          mealId: variables.mealId,
          localDate: variables.localDate,
          clientUpdatedAt: variables.clientUpdatedAt,
        });
      } else {
        await mealCompletionsRepository.unmark({
          clientId: variables.clientId,
          mealId: variables.mealId,
          localDate: variables.localDate,
          clientUpdatedAt: variables.clientUpdatedAt,
        });
      }
    },
    onMutate: async (variables) => {
      const queryKey = mealCompletionsKey(variables.clientId, variables.localDate);
      // Una lectura en curso (p. ej. la de recuperar el foco) traería lo anterior y pisaría la casilla.
      const periods = mealMarksCovering(variables.clientId, variables.localDate);
      await queryClient.cancelQueries({ queryKey });
      await queryClient.cancelQueries(periods);
      const current = queryClient.getQueryData<Completions>(queryKey);
      queryClient.setQueriesData<readonly MealMark[]>(periods, (old) =>
        old === undefined
          ? undefined
          : variables.done
            ? withMark(old, {
                mealId: variables.mealId,
                localDate: variables.localDate,
                status: 'done',
              })
            : withoutMark(old, variables.mealId, variables.localDate),
      );
      queryClient.setQueryData<Completions>(queryKey, (old) =>
        old === undefined
          ? undefined
          : variables.done
            ? withCompletion(old, {
                id: variables.completionId,
                mealId: variables.mealId,
                status: 'done',
              })
            : withoutCompletion(old, variables.mealId),
      );
      return {
        previous: current === undefined ? undefined : completionOf(current, variables.mealId),
      };
    },
    onError: (error, variables, context) => {
      const previous = context?.previous;
      queryClient.setQueryData<Completions>(
        mealCompletionsKey(variables.clientId, variables.localDate),
        (old) =>
          old === undefined
            ? undefined
            : previous === undefined
              ? withoutCompletion(old, variables.mealId)
              : withCompletion(old, previous),
      );
      queryClient.setQueriesData<readonly MealMark[]>(
        mealMarksCovering(variables.clientId, variables.localDate),
        (old) =>
          old === undefined
            ? undefined
            : previous === undefined
              ? withoutMark(old, variables.mealId, variables.localDate)
              : withMark(old, {
                  mealId: variables.mealId,
                  localDate: variables.localDate,
                  status: previous.status,
                }),
      );
      showError(error, {
        onRetry: () => {
          mutation.mutate(variables);
        },
      });
    },
  });
  const { mutate } = mutation;

  return useCallback(
    (change) => {
      if (userId === undefined) {
        return;
      }
      const completions = queryClient.getQueryData<Completions>(
        mealCompletionsKey(userId, change.localDate),
      );
      if (completions === undefined) {
        return;
      }
      const existing = completionOf(completions, change.mealId);
      if (!change.done && existing === undefined) {
        return;
      }
      mutate({
        ...change,
        clientId: userId,
        completionId: existing?.id ?? uuidv7(),
        clientUpdatedAt: new Date().toISOString(),
      });
    },
    [userId, queryClient, mutate],
  );
}

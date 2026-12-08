import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { toAppError } from '@/core/errors';
import { uuidv7 } from '@/core/utils/uuid';
import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';

import { mealCompletionsRepository } from '../data/meal-completions-repository';
import {
  completionOf,
  withCompletion,
  withoutCompletion,
  type MealCompletion,
  type MealMark,
} from '../domain/meal-completions';
import {
  allMealCompletionsKey,
  mealCompletionsKey,
  mealMarksKey,
  setMealDoneKey,
} from './today-keys';
import { todayPlanKey } from './use-today-plan';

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
 * Se relee cuando se marca o desmarca una comida (cuelga del prefijo de `allMealCompletionsKey`).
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
  readonly planId: string;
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

/** Las escrituras de este grupo van de una en una: tocar dos veces la misma comida no cruza el borrado con el alta. */
const SERIAL_SCOPE = { id: 'today-meal-completions' };

/**
 * Marcar una comida como hecha, o quitarle la marca, con actualización OPTIMISTA (T5.2, ADR 0048): la casilla cambia al tocar y
 * la escritura va detrás. Aún sin outbox (T6.6): sin red la escritura falla enseguida (ADR 0023) y se deshace.
 *   - Marcar: upsert por `id` (el de la marca que ya había, o un UUIDv7 nuevo). Desmarcar: borrar esa fila.
 *   - Si falla, se deshace SOLO esa comida (no se restaura toda la lista, que pisaría lo marcado mientras tanto) y sale el aviso
 *     con el texto de su código, con «Reintentar» si puede salir bien al repetir. Un fallo que repetir no arregla (permiso, la
 *     comida ya no es del plan) relee también la dieta: lo más probable es que haya cambiado.
 *   - Se relee lo marcado al terminar la ÚLTIMA escritura de las que hay en curso o en cola (no en cada una: leer a mitad
 *     pisaría la casilla de las que aún no han llegado).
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
    // Sin red la escritura FALLA enseguida (y se deshace con su aviso) en vez de quedar en pausa con la casilla ya marcada: hasta
    // que haya outbox (T6.6) nada la guardaría. Es lo mismo que el valor por defecto de la app (ADR 0023), fijado aquí para que
    // este comportamiento no dependa de él.
    networkMode: 'always',
    mutationFn: async (variables) => {
      if (variables.done) {
        await mealCompletionsRepository.markDone({
          id: variables.completionId,
          clientId: variables.clientId,
          planId: variables.planId,
          mealId: variables.mealId,
          localDate: variables.localDate,
          clientUpdatedAt: variables.clientUpdatedAt,
        });
      } else {
        await mealCompletionsRepository.unmark(variables.completionId);
      }
    },
    onMutate: async (variables) => {
      const queryKey = mealCompletionsKey(variables.clientId, variables.localDate);
      // Una lectura en curso (p. ej. la de recuperar el foco) traería lo anterior y pisaría la casilla.
      await queryClient.cancelQueries({ queryKey });
      const current = queryClient.getQueryData<Completions>(queryKey);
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
      showError(error, {
        onRetry: () => {
          mutation.mutate(variables);
        },
      });
      if (!toAppError(error).retryable) {
        void queryClient.invalidateQueries({ queryKey: todayPlanKey(variables.clientId) });
      }
    },
    onSettled: (_data, _error, variables) => {
      if (queryClient.isMutating({ mutationKey: setMealDoneKey(variables.clientId) }) === 1) {
        void queryClient.invalidateQueries({ queryKey: allMealCompletionsKey(variables.clientId) });
      }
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

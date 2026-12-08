import {
  skipToken,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useRef } from 'react';

import { AppError } from '@/core/errors';
import { toLocalDate } from '@/core/utils/local-date';
import { uuidv7 } from '@/core/utils/uuid';
import { useSessionUser } from '@/features/auth';

import {
  workoutSessionsRepository,
  type FinishSessionInput,
  type SaveSetInput,
  type StartSessionInput,
} from '../data/workout-sessions-repository';
import { finishTime } from '../domain/finish';
import { withoutSet, withSet, type WorkoutSession } from '../domain/session';
import {
  allCompletedDaysKey,
  allOpenSessionsKey,
  allRecentWorkoutsKey,
  discardSessionKey,
  finishSessionKey,
  openSessionKey,
  recentWorkoutsKey,
  saveSetKey,
  sessionKey,
  startSessionKey,
  workoutHistoryKey,
} from './workout-keys';

/** Un entreno del cliente con todas sus series (T5.4). `null` = no existe (o no es suyo). Sin sesión no hay consulta. */
export function useWorkoutSession(logId: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: sessionKey(userId ?? '', logId),
    queryFn: userId === undefined ? skipToken : () => workoutSessionsRepository.read(userId, logId),
  });
}

/**
 * El id del entreno EN CURSO de un día de la rutina y un día del calendario, o `null` si no hay: es lo que decide entre «Empezar
 * entreno» y «Continuar entreno» (T5.4). Sin sesión no hay consulta.
 */
export function useOpenSession(planDayId: string, localDate: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: openSessionKey(userId ?? '', planDayId, localDate),
    queryFn:
      userId === undefined
        ? skipToken
        : () => workoutSessionsRepository.openFor(userId, planDayId, localDate),
  });
}

/**
 * Los últimos entrenos TERMINADOS de un día de la rutina con sus series (T5.5, ADR 0054): de ahí sale la «última vez» de cada
 * ejercicio. Es un dato de apoyo: quien lo usa no debe esperar a que cargue ni enseñar su fallo. Sin sesión no hay consulta.
 */
export function useRecentWorkouts(planDayId: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: recentWorkoutsKey(userId ?? '', planDayId),
    queryFn:
      userId === undefined
        ? skipToken
        : () => workoutSessionsRepository.recentCompleted(userId, planDayId),
  });
}

/** Un entreno que se va a empezar: el día de la rutina que se entrena. */
export type StartSessionRequest = { readonly planId: string; readonly planDayId: string };

/**
 * Empezar un entreno (T5.4, ADR 0052): crea el registro EN CURSO del día de la rutina con el día y la hora del dispositivo.
 * Devuelve `start`, que resuelve con el id del entreno (la pantalla abre la sesión con él) y lanza el `AppError` del fallo (la
 * pantalla enseña el aviso con el texto de su código y «Reintentar»), e `isPending`. Se usa `mutateAsync` y no los callbacks de
 * `mutate` porque estos no corren si la pantalla se desmonta antes de que acabe la escritura.
 *
 * Un reintento repite EXACTAMENTE lo mismo (mismo id, mismo día y misma hora): si la primera escritura sí llegó y solo se perdió la
 * respuesta, el upsert por `id` no crea un segundo entreno. Al terminar bien se olvida: la siguiente vez es otro entreno.
 * Aún sin outbox (T6.6): sin red la escritura falla enseguida (ADR 0023). Sin sesión lanza `auth`.
 */
export function useStartSession() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const attempt = useRef<StartSessionInput | null>(null);

  const mutation = useMutation<void, unknown, StartSessionInput>({
    mutationKey: startSessionKey(userId ?? ''),
    // Sin red FALLA enseguida en vez de quedar en pausa con el botón girando: hasta que haya outbox (T6.6) nada la guardaría.
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.start(variables),
    onSettled: (_data, _error, variables) =>
      queryClient.invalidateQueries({ queryKey: allOpenSessionsKey(variables.clientId) }),
  });
  const { mutateAsync, isPending } = mutation;

  const start = useCallback(
    async (request: StartSessionRequest): Promise<string> => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      const previous = attempt.current;
      const now = new Date().toISOString();
      const variables: StartSessionInput =
        previous !== null &&
        previous.clientId === userId &&
        previous.planId === request.planId &&
        previous.planDayId === request.planDayId
          ? previous
          : {
              id: uuidv7(),
              clientId: userId,
              planId: request.planId,
              planDayId: request.planDayId,
              localDate: toLocalDate(),
              startedAt: now,
              clientUpdatedAt: now,
            };
      attempt.current = variables;
      await mutateAsync(variables);
      attempt.current = null;
      return variables.id;
    },
    [userId, mutateAsync],
  );

  return { start, isPending };
}

/**
 * Guardar una serie y borrarla (T5.4, ADR 0052). Sin actualización optimista: la fila cambia a «guardada» cuando la base de datos
 * lo ha confirmado, así que lo que se ve guardado lo está. Al guardar bien se pone la serie en la caché del entreno y se relee
 * al terminar la ÚLTIMA escritura en curso (leer a mitad pisaría las series de las que aún no han llegado); un fallo (p. ej. un
 * `conflict`: otro dispositivo registró esa serie) también relee. Aún sin outbox (T6.6): sin red la escritura falla enseguida.
 *
 * Devuelve `save` y `remove`, que lanzan el `AppError` del fallo (la fila enseña el aviso con el texto de su código y
 * «Reintentar», y conserva lo escrito), e `isPending`. Sin sesión lanzan `auth`.
 */
export function useSaveSet(logId: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const refreshWhenLast = useCallback(
    (clientId: string) => {
      if (queryClient.isMutating({ mutationKey: saveSetKey(clientId) }) === 1) {
        void queryClient.invalidateQueries({ queryKey: sessionKey(clientId, logId) });
      }
    },
    [queryClient, logId],
  );

  const saveMutation = useMutation<void, unknown, SaveSetInput>({
    mutationKey: saveSetKey(userId ?? ''),
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.saveSet(variables),
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<WorkoutSession | null>(
        sessionKey(variables.clientId, logId),
        (old) =>
          old === undefined || old === null
            ? old
            : {
                ...old,
                sets: withSet(old.sets, {
                  id: variables.id,
                  routineExerciseId: variables.routineExerciseId,
                  setIndex: variables.setIndex,
                  reps: variables.reps,
                  weightKg: variables.weightKg,
                  rpe: variables.rpe,
                }),
              },
      );
    },
    onSettled: (_data, _error, variables) => {
      refreshWhenLast(variables.clientId);
    },
  });

  const removeMutation = useMutation<
    void,
    unknown,
    { readonly id: string; readonly clientId: string }
  >({
    mutationKey: saveSetKey(userId ?? ''),
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.removeSet(variables.id),
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<WorkoutSession | null>(
        sessionKey(variables.clientId, logId),
        (old) =>
          old === undefined || old === null
            ? old
            : { ...old, sets: withoutSet(old.sets, variables.id) },
      );
    },
    onSettled: (_data, _error, variables) => {
      refreshWhenLast(variables.clientId);
    },
  });
  const { mutateAsync: saveAsync, isPending: isSaving } = saveMutation;
  const { mutateAsync: removeAsync, isPending: isRemoving } = removeMutation;

  const save = useCallback(
    async (input: Omit<SaveSetInput, 'clientId' | 'workoutLogId' | 'clientUpdatedAt'>) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      await saveAsync({
        ...input,
        clientId: userId,
        workoutLogId: logId,
        clientUpdatedAt: new Date().toISOString(),
      });
    },
    [userId, logId, saveAsync],
  );

  const remove = useCallback(
    async (id: string) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      await removeAsync({ id, clientId: userId });
    },
    [userId, removeAsync],
  );

  return { save, remove, isPending: isSaving || isRemoving };
}

/**
 * Terminar el entreno (T5.5, ADR 0054): pasa el entreno a `completed` con la hora del dispositivo, acotada a las 24 h que admite la
 * base (`finishTime`). Devuelve `finish(startedAt)`, que lanza el `AppError` del fallo (la pantalla enseña el aviso con el texto de
 * su código y «Reintentar») e `isPending`. A diferencia de empezar, repetirlo es inocuo (es un `UPDATE` del mismo entreno, no crea
 * nada), así que cada intento toma su hora: un reintento tardío no recorta la duración con la hora de un fallo antiguo.
 *
 * Al guardar bien, el entreno pasa a terminado en la caché (la pantalla enseña el resumen sin esperar) y, SIEMPRE, también si falla,
 * se vuelven a leer el entreno (puede que la primera escritura sí llegara), los entrenos en curso (ya no hay uno que continuar) y
 * los recientes (este ya cuenta para la «última vez») y el historial de Progreso. La mutación no termina hasta releer: el botón sigue ocupado hasta entonces.
 * Aún sin outbox (T6.6): sin red falla enseguida. Sin sesión lanza `auth`.
 */
export function useFinishSession(logId: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const mutation = useMutation<void, unknown, FinishSessionInput>({
    mutationKey: finishSessionKey(userId ?? ''),
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.finish(variables),
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<WorkoutSession | null>(
        sessionKey(variables.clientId, variables.id),
        (old) =>
          old === undefined || old === null
            ? old
            : { ...old, status: 'completed', finishedAt: variables.finishedAt },
      );
    },
    onSettled: (_data, _error, variables) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: sessionKey(variables.clientId, variables.id) }),
        queryClient.invalidateQueries({ queryKey: allOpenSessionsKey(variables.clientId) }),
        queryClient.invalidateQueries({ queryKey: allRecentWorkoutsKey(variables.clientId) }),
        // Y el historial de Progreso (T5.8): este entreno ya figura en él.
        queryClient.invalidateQueries({ queryKey: workoutHistoryKey(variables.clientId) }),
        // Y los días entrenados de la vista semanal y la adherencia (T5.9).
        queryClient.invalidateQueries({ queryKey: allCompletedDaysKey(variables.clientId) }),
      ]),
  });
  const { mutateAsync, isPending } = mutation;

  const finish = useCallback(
    async (startedAt: string | null) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      const now = new Date();
      await mutateAsync({
        id: logId,
        clientId: userId,
        finishedAt: finishTime(startedAt, now),
        clientUpdatedAt: now.toISOString(),
      });
    },
    [userId, logId, mutateAsync],
  );

  return { finish, isPending };
}

/**
 * Descartar el entreno (T5.5, ADR 0054): borra un entreno EN CURSO y sus series (el que no se va a terminar: empezado por error o sin
 * ninguna serie). Devuelve `discard`, que lanza el `AppError` del fallo, e `isPending`. Al terminar se relee qué entreno hay en curso
 * (ya no hay uno que continuar). NO se relee el propio entreno: ya no existe y la pantalla saldría de él enseñando «no encontramos
 * este entreno» un instante. Sin sesión lanza `auth`.
 */
export function useDiscardSession(logId: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const mutation = useMutation<void, unknown, { readonly id: string; readonly clientId: string }>({
    mutationKey: discardSessionKey(userId ?? ''),
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.discard(variables.id),
    onSettled: (_data, _error, variables) =>
      queryClient.invalidateQueries({ queryKey: allOpenSessionsKey(variables.clientId) }),
  });
  const { mutateAsync, isPending } = mutation;

  const discard = useCallback(async () => {
    if (userId === undefined) {
      throw new AppError('auth');
    }
    await mutateAsync({ id: logId, clientId: userId });
  }, [userId, logId, mutateAsync]);

  return { discard, isPending };
}

/** Si hay alguna serie guardándose o borrándose ahora mismo (en cualquier fila del entreno): terminar tiene que esperar a que acabe. */
export function useIsSavingSets(): boolean {
  const userId = useSessionUser()?.id;
  return useIsMutating({ mutationKey: saveSetKey(userId ?? '') }) > 0;
}

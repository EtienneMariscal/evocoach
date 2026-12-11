import {
  skipToken,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useCallback, useRef } from 'react';

import { AppError } from '@/core/errors';
import { hasPendingSyncWrites } from '@/core/offline';
import { toLocalDate } from '@/core/utils/local-date';
import { uuidv7 } from '@/core/utils/uuid';
import { useSessionUser } from '@/features/auth';

import {
  workoutSessionsRepository,
  type DiscardSessionInput,
  type FinishSessionInput,
  type RemoveSetInput,
  type SaveSetInput,
  type StartSessionInput,
} from '../data/workout-sessions-repository';
import { finishTime } from '../domain/finish';
import { withoutSet, withSet, type SetLog, type WorkoutSession } from '../domain/session';
import {
  discardSessionKey,
  finishSessionKey,
  openSessionKey,
  recentWorkoutsKey,
  saveSetKey,
  sessionKey,
  startSessionKey,
} from './workout-keys';

/**
 * Lo que dice el servidor, SALVO que la cola tenga algo sin enviar y la caché ya tenga el dato: entonces vale lo local (T6.6c, ADR
 * 0002). Un entreno recién empezado, o con series aún sin mandar, todavía no está en el servidor (o está a medias): leerlo traería
 * «no existe» (la pantalla diría «no encontramos este entreno») o pisaría las series que la persona acaba de guardar. Cuando la cola
 * se vacía, `SyncHost` relee todo y manda lo del servidor. La caché en disco (T6.7) guarda también lo optimista, así que tras reiniciar
 * sigue estando; lo que de verdad no está en la caché se lee del servidor aunque haya algo pendiente (el prefetch de T6.8 solo siembra la «última vez» de cada día de la rutina, no los entrenos en curso).
 */
async function readUnlessPending<Data>(
  queryClient: QueryClient,
  userId: string,
  queryKey: QueryKey,
  read: () => Promise<Data>,
): Promise<Data> {
  const cached = queryClient.getQueryData<Data>(queryKey);
  if (cached !== undefined && (await hasPendingSyncWrites(userId))) {
    return cached;
  }
  return read();
}

/**
 * Un entreno del cliente con todas sus series (T5.4). `null` = no existe (o no es suyo). Sin sesión no hay consulta. Mientras la cola
 * tenga algo sin enviar, un entreno que ya está en la caché no se vuelve a leer (ver `readUnlessPending`).
 */
export function useWorkoutSession(logId: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: sessionKey(userId ?? '', logId),
    queryFn:
      userId === undefined
        ? skipToken
        : () =>
            readUnlessPending(queryClient, userId, sessionKey(userId, logId), () =>
              workoutSessionsRepository.read(userId, logId),
            ),
  });
}

/**
 * El id del entreno EN CURSO de un día de la rutina y un día del calendario, o `null` si no hay: es lo que decide entre «Empezar
 * entreno» y «Continuar entreno» (T5.4). Sin sesión no hay consulta. Igual que el entreno, mientras haya algo sin enviar manda lo de
 * la caché: un entreno recién empezado aún no está en el servidor y volvería «Empezar» en lugar de «Continuar».
 */
export function useOpenSession(planDayId: string, localDate: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: openSessionKey(userId ?? '', planDayId, localDate),
    queryFn:
      userId === undefined
        ? skipToken
        : () =>
            readUnlessPending(
              queryClient,
              userId,
              openSessionKey(userId, planDayId, localDate),
              () => workoutSessionsRepository.openFor(userId, planDayId, localDate),
            ),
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
export type StartSessionRequest = { readonly planDayId: string };

/**
 * Empezar un entreno (T5.4, ADR 0052; por la outbox desde T6.6c, ADR 0002): ENCOLA el alta del entreno EN CURSO del día de la rutina con
 * el día y la hora del dispositivo. Sin red espera en el dispositivo y sale al volver la conexión. Devuelve `start`, que resuelve
 * con el id del entreno cuando está GUARDADO (la pantalla abre la sesión con él) y lanza el `AppError` del fallo (`local_storage`: la
 * pantalla enseña el aviso con el texto de su código y «Reintentar»), e `isPending`. Se usa `mutateAsync` y no los callbacks de
 * `mutate` porque estos no corren si la pantalla se desmonta antes de que acabe la escritura.
 *
 * El entreno todavía no está en el servidor: al guardarlo se pone en la caché (la sesión, vacía de series, y «este es el entreno en
 * curso de hoy»), que es de donde lee la pantalla (ver `readUnlessPending`). Se cancela antes una lectura en curso: traería «no hay
 * entreno» y lo pisaría. Un reintento repite EXACTAMENTE lo mismo (mismo id, mismo día y misma hora); al terminar bien se olvida: la
 * siguiente vez es otro entreno. Sin sesión lanza `auth`.
 */
export function useStartSession() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const attempt = useRef<StartSessionInput | null>(null);

  const mutation = useMutation<void, unknown, StartSessionInput>({
    mutationKey: startSessionKey(userId ?? ''),
    // Guardar en la cola es LOCAL: no necesita red y no debe quedar en pausa con el botón girando cuando no la hay.
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.start(variables),
    // Solo se cancela la lectura de «el entreno en curso» de hoy: el entreno es nuevo (id nuevo) y nadie lo está leyendo.
    onMutate: async (variables) => {
      await queryClient.cancelQueries({
        queryKey: openSessionKey(variables.clientId, variables.planDayId, variables.localDate),
      });
    },
    onSuccess: (_data, variables) => {
      const started: WorkoutSession = {
        id: variables.id,
        planDayId: variables.planDayId,
        localDate: variables.localDate,
        status: 'in_progress',
        startedAt: variables.startedAt,
        finishedAt: null,
        sets: [],
      };
      queryClient.setQueryData<WorkoutSession | null>(
        sessionKey(variables.clientId, variables.id),
        started,
      );
      queryClient.setQueryData<string | null>(
        openSessionKey(variables.clientId, variables.planDayId, variables.localDate),
        variables.id,
      );
    },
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
        previous.planDayId === request.planDayId
          ? previous
          : {
              id: uuidv7(),
              clientId: userId,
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

/** Quitar una serie: su clave natural para la cola y su `id` para quitarla de la caché. */
type RemoveSetVariables = RemoveSetInput & { readonly id: string };

/**
 * Guardar una serie y borrarla (T5.4, ADR 0052; por la outbox desde T6.6c, ADR 0002). Las dos ENCOLAN la operación y, cuando está
 * GUARDADA en el dispositivo, ponen (o quitan) la serie en la caché del entreno: lo que se ve guardado lo está, sin esperar al
 * servidor. Antes se cancela una lectura en curso del entreno (traería el servidor sin esta serie y la pisaría). NO se relee al
 * terminar: el servidor aún no la tiene; se relee cuando la cola se vacía (`SyncHost`).
 *
 * Devuelve `save` y `remove`, que lanzan el `AppError` del fallo (`local_storage`: la fila enseña el aviso con el texto de su código y
 * «Reintentar», y conserva lo escrito), e `isPending`. Sin sesión lanzan `auth`.
 */
export function useSaveSet(logId: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const saveMutation = useMutation<void, unknown, SaveSetInput>({
    mutationKey: saveSetKey(userId ?? ''),
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.saveSet(variables),
    onMutate: async (variables) => {
      await queryClient.cancelQueries({ queryKey: sessionKey(variables.clientId, logId) });
    },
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
  });

  const removeMutation = useMutation<void, unknown, RemoveSetVariables>({
    mutationKey: saveSetKey(userId ?? ''),
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.removeSet(variables),
    onMutate: async (variables) => {
      await queryClient.cancelQueries({ queryKey: sessionKey(variables.clientId, logId) });
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<WorkoutSession | null>(
        sessionKey(variables.clientId, logId),
        (old) =>
          old === undefined || old === null
            ? old
            : { ...old, sets: withoutSet(old.sets, variables.id) },
      );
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
    async (set: SetLog) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      await removeAsync({
        id: set.id,
        clientId: userId,
        workoutLogId: logId,
        routineExerciseId: set.routineExerciseId,
        setIndex: set.setIndex,
        clientUpdatedAt: new Date().toISOString(),
      });
    },
    [userId, logId, removeAsync],
  );

  return { save, remove, isPending: isSaving || isRemoving };
}

/**
 * Terminar el entreno (T5.5, ADR 0054; por la outbox desde T6.6c, ADR 0002): ENCOLA el estado completo del entreno ya `completed` con
 * la hora del dispositivo, acotada a las 24 h que admite la base (`finishTime`). Devuelve `finish(session)`, que lanza el `AppError`
 * del fallo (`local_storage`: la pantalla enseña el aviso con el texto de su código y «Reintentar») e `isPending`. Repetirlo es inocuo
 * (la RPC es por `id` y último escritor gana), así que cada intento toma su hora: un reintento tardío no recorta la duración con la
 * hora de un fallo antiguo.
 *
 * Cuando está GUARDADO, el entreno pasa a terminado en la caché (la pantalla enseña el resumen sin esperar al servidor) y ya no hay un
 * entreno en curso ese día. NO se releen los recientes, el historial ni los días entrenados: el servidor aún no tiene este entreno;
 * `SyncHost` los relee cuando la cola se vacía. Sin sesión lanza `auth`.
 */
export function useFinishSession() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const mutation = useMutation<void, unknown, FinishSessionInput>({
    mutationKey: finishSessionKey(userId ?? ''),
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.finish(variables),
    onMutate: async (variables) => {
      // Una lectura en curso (del entreno o de «el entreno en curso de hoy») traería el estado anterior y lo pisaría.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: sessionKey(variables.clientId, variables.id) }),
        queryClient.cancelQueries({
          queryKey: openSessionKey(variables.clientId, variables.planDayId, variables.localDate),
        }),
      ]);
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<WorkoutSession | null>(
        sessionKey(variables.clientId, variables.id),
        (old) =>
          old === undefined || old === null
            ? old
            : { ...old, status: 'completed', finishedAt: variables.finishedAt },
      );
      queryClient.setQueryData<string | null>(
        openSessionKey(variables.clientId, variables.planDayId, variables.localDate),
        null,
      );
    },
  });
  const { mutateAsync, isPending } = mutation;

  const finish = useCallback(
    async (session: WorkoutSession) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      const now = new Date();
      await mutateAsync({
        id: session.id,
        clientId: userId,
        planDayId: session.planDayId,
        localDate: session.localDate,
        startedAt: session.startedAt,
        finishedAt: finishTime(session.startedAt, now),
        clientUpdatedAt: now.toISOString(),
      });
    },
    [userId, mutateAsync],
  );

  return { finish, isPending };
}

/** Descartar un entreno: lo que pide la cola y el día de la rutina y del calendario, para limpiar «el entreno en curso» de ese día. */
type DiscardVariables = DiscardSessionInput & {
  readonly planDayId: string;
  readonly localDate: string;
};

/**
 * Descartar el entreno (T5.5, ADR 0054; por la outbox desde T6.6c, ADR 0002): ENCOLA el borrado de un entreno EN CURSO y, en cascada,
 * sus series (el que no se va a terminar: empezado por error o sin ninguna serie). Va detrás de lo que ese entreno tenga pendiente
 * (misma clave de orden), así que funciona igual sin red y no hay que sacar nada de la cola. Devuelve `discard(session)`, que lanza el
 * `AppError` del fallo e `isPending`. Cuando está guardado ya no hay un entreno en curso ese día (la caché lo dice). NO se toca el
 * propio entreno de la caché: ya no va a existir y la pantalla saldría de él enseñando «no encontramos este entreno» un instante.
 * Sin sesión lanza `auth`.
 */
export function useDiscardSession() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  const mutation = useMutation<void, unknown, DiscardVariables>({
    mutationKey: discardSessionKey(userId ?? ''),
    networkMode: 'always',
    mutationFn: (variables) => workoutSessionsRepository.discard(variables),
    onMutate: async (variables) => {
      await queryClient.cancelQueries({
        queryKey: openSessionKey(variables.clientId, variables.planDayId, variables.localDate),
      });
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<string | null>(
        openSessionKey(variables.clientId, variables.planDayId, variables.localDate),
        null,
      );
    },
  });
  const { mutateAsync, isPending } = mutation;

  const discard = useCallback(
    async (session: WorkoutSession) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      await mutateAsync({
        id: session.id,
        clientId: userId,
        planDayId: session.planDayId,
        localDate: session.localDate,
        clientUpdatedAt: new Date().toISOString(),
      });
    },
    [userId, mutateAsync],
  );

  return { discard, isPending };
}

/** Si hay alguna serie guardándose o borrándose ahora mismo (en cualquier fila del entreno): terminar tiene que esperar a que acabe. */
export function useIsSavingSets(): boolean {
  const userId = useSessionUser()?.id;
  return useIsMutating({ mutationKey: saveSetKey(userId ?? '') }) > 0;
}

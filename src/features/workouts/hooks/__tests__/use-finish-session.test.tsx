import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { hasPendingSyncWrites } from '@/core/offline';
import type * as OfflineModule from '@/core/offline';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { workoutSessionsRepository } from '../../data/workout-sessions-repository';
import type { PastWorkout } from '../../domain/last-time';
import type { WorkoutSession } from '../../domain/session';
import {
  useDiscardSession,
  useFinishSession,
  useIsSavingSets,
  useOpenSession,
  useRecentWorkouts,
  useSaveSet,
  useWorkoutSession,
} from '../use-workout-session';
import {
  completedDaysKey,
  discardSessionKey,
  finishSessionKey,
  openSessionKey,
  recentWorkoutsKey,
  sessionKey,
  workoutHistoryKey,
} from '../workout-keys';

// Lo único de la cola que usan las lecturas es saber si queda algo por enviar.
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<typeof OfflineModule>('@/core/offline'),
  hasPendingSyncWrites: jest.fn(),
}));

jest.mock('../../data/workout-sessions-repository', () => ({
  workoutSessionsRepository: {
    read: jest.fn(),
    openFor: jest.fn(),
    start: jest.fn(),
    saveSet: jest.fn(),
    removeSet: jest.fn(),
    finish: jest.fn(),
    discard: jest.fn(),
    recentCompleted: jest.fn(),
  },
}));

const repo = jest.mocked(workoutSessionsRepository);

let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const SESSION: WorkoutSession = {
  id: 'log-1',
  planDayId: 'day-1',
  localDate: '2026-12-09',
  status: 'in_progress',
  startedAt: '2026-12-09T10:30:00.000Z',
  finishedAt: null,
  sets: [{ id: 's1', routineExerciseId: 'e1', setIndex: 1, reps: 8, weightKg: 40, rpe: null }],
};

const HISTORY: readonly PastWorkout[] = [
  {
    id: 'old-1',
    localDate: '2026-12-07',
    sets: [{ routineExerciseId: 'e1', setIndex: 1, reps: 8, weightKg: 60 }],
  },
];

/** Una escritura que no termina hasta que se abre: para ver qué pasa MIENTRAS hay escrituras en curso. */
function gate() {
  let open: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open: () => open() };
}

/** Empezó hace `minutes` minutos (ISO): la duración no depende del reloj de quien ejecuta las pruebas. */
const startedAgo = (minutes: number) => new Date(Date.now() - minutes * MINUTE_MS).toISOString();

afterEach(() => {
  onlineManager.setOnline(true);
  jest.useRealTimers();
});

beforeEach(() => {
  client = createTestQueryClient();
  repo.read.mockReset();
  repo.openFor.mockReset();
  repo.saveSet.mockReset().mockResolvedValue(undefined);
  repo.finish.mockReset().mockResolvedValue(undefined);
  repo.discard.mockReset().mockResolvedValue(undefined);
  repo.recentCompleted.mockReset();
  jest.mocked(hasPendingSyncWrites).mockReset().mockResolvedValue(false);
  useSessionStore.setState(LOADING_SESSION);
});

describe('claves', () => {
  it('llevan la familia y la cuenta: dos cuentas no comparten consulta', () => {
    expect(recentWorkoutsKey('cli-1', 'day-1')).toEqual(['workouts', 'cli-1', 'recent', 'day-1']);
    expect(recentWorkoutsKey('cli-1', 'day-1')).not.toEqual(recentWorkoutsKey('cli-2', 'day-1'));
    expect(recentWorkoutsKey('cli-1', 'day-1')).not.toEqual(recentWorkoutsKey('cli-1', 'day-2'));
    expect(finishSessionKey('cli-1')).toEqual(['workouts', 'cli-1', 'finish-session']);
    expect(discardSessionKey('cli-1')).toEqual(['workouts', 'cli-1', 'discard-session']);
  });
});

describe('useRecentWorkouts', () => {
  it('pide los entrenos terminados de ese día de la rutina y de ESA cuenta, y los deja en su clave', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.recentCompleted.mockResolvedValue(HISTORY);

    const { result } = await renderHook(() => useRecentWorkouts('day-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(HISTORY);
    });
    expect(repo.recentCompleted).toHaveBeenCalledWith('cli-1', 'day-1');
    expect(client.getQueryData(recentWorkoutsKey('cli-1', 'day-1'))).toEqual(HISTORY);
  });

  it('cada día de la rutina tiene su propia consulta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.recentCompleted.mockResolvedValue([]);

    type Props = { day: string };
    const { result, rerender } = await renderHook((props: Props) => useRecentWorkouts(props.day), {
      wrapper,
      initialProps: { day: 'day-1' },
    });
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    await rerender({ day: 'day-2' });

    await waitFor(() => {
      expect(repo.recentCompleted).toHaveBeenCalledWith('cli-1', 'day-2');
    });
    expect(repo.recentCompleted).toHaveBeenCalledTimes(2);
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    await renderHook(() => useRecentWorkouts('day-1'), { wrapper });

    expect(repo.recentCompleted).not.toHaveBeenCalled();
  });
});

describe('useFinishSession', () => {
  /** El entreno en curso que se termina, empezado hace `minutes` minutos. */
  const sessionStartedAgo = (minutes: number): WorkoutSession => ({
    ...SESSION,
    startedAt: startedAgo(minutes),
  });
  const OPEN_KEY = openSessionKey('cli-1', 'day-1', '2026-12-09');

  it('encola el estado completo del entreno terminado: su día de la rutina, su fecha, su inicio y la hora de ahora', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const session = sessionStartedAgo(45);
    const { result } = await renderHook(() => useFinishSession(), { wrapper });
    const before = Date.now();

    await act(async () => {
      await result.current.finish(session);
    });

    expect(repo.finish).toHaveBeenCalledTimes(1);
    const sent = repo.finish.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      id: 'log-1',
      clientId: 'cli-1',
      planDayId: 'day-1',
      localDate: '2026-12-09',
      startedAt: session.startedAt,
    });
    const finishedAt = Date.parse(sent?.finishedAt ?? '');
    expect(finishedAt).toBeGreaterThanOrEqual(before);
    expect(finishedAt - before).toBeLessThan(5000);
    expect(sent?.finishedAt).toBe(sent?.clientUpdatedAt);
  });

  it('acota la hora de fin a las 24 h que admite la base cuando el entreno se abandonó', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const session = sessionStartedAgo(3 * 24 * 60);
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await result.current.finish(session);
    });

    expect(Date.parse(repo.finish.mock.calls[0]?.[0].finishedAt ?? '')).toBe(
      Date.parse(session.startedAt ?? '') + DAY_MS,
    );
    // La hora de la escritura sigue siendo la del dispositivo, no la acotada.
    expect(Date.parse(repo.finish.mock.calls[0]?.[0].clientUpdatedAt ?? '')).toBeGreaterThan(
      Date.parse(session.startedAt ?? '') + DAY_MS,
    );
  });

  it('nunca termina antes de empezar (un reloj atrasado): usa la hora de inicio', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const started = new Date(Date.now() + 60 * MINUTE_MS).toISOString();
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await result.current.finish({ ...SESSION, startedAt: started });
    });

    expect(repo.finish.mock.calls[0]?.[0].finishedAt).toBe(started);
  });

  it('sin hora de inicio termina con la de ahora y no se inventa un inicio', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useFinishSession(), { wrapper });
    const before = Date.now();

    await act(async () => {
      await result.current.finish({ ...SESSION, startedAt: null });
    });

    const sent = repo.finish.mock.calls[0]?.[0];
    const finishedAt = Date.parse(sent?.finishedAt ?? '');
    expect(finishedAt).toBeGreaterThanOrEqual(before);
    expect(finishedAt - before).toBeLessThan(5000);
    expect(sent?.startedAt).toBeNull();
  });

  it('un reintento toma SU hora: no repite la del intento que falló', async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-09T11:00:00.000Z'),
      // Solo el reloj de las fechas: los temporizadores de la consulta siguen siendo reales.
      doNotFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'setImmediate',
        'clearImmediate',
        'nextTick',
        'queueMicrotask',
        'performance',
      ],
    });
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.finish.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await renderHook(() => useFinishSession(), { wrapper });
    const session = { ...SESSION, startedAt: '2026-12-09T10:15:00.000Z' };

    await act(async () => {
      await expect(result.current.finish(session)).rejects.toMatchObject({
        code: 'local_storage',
      });
    });
    jest.setSystemTime(new Date('2026-12-09T11:20:00.000Z'));
    await act(async () => {
      await result.current.finish(session);
    });

    expect(repo.finish.mock.calls.map((call) => call[0].finishedAt)).toEqual([
      '2026-12-09T11:00:00.000Z',
      '2026-12-09T11:20:00.000Z',
    ]);
  });

  it('al guardar pone el entreno como terminado en la caché, sin esperar al servidor', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await result.current.finish(SESSION);
    });

    const cached = client.getQueryData<WorkoutSession>(sessionKey('cli-1', 'log-1'));
    expect(cached).toMatchObject({
      status: 'completed',
      finishedAt: repo.finish.mock.calls[0]?.[0].finishedAt,
    });
    // Lo demás del entreno queda como estaba.
    expect(cached?.sets).toEqual(SESSION.sets);
    expect(cached?.startedAt).toBe(SESSION.startedAt);
  });

  it('al guardar, ya no hay un entreno en curso ese día (la caché de «continuar» pasa a null)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(OPEN_KEY, 'log-1');
    // Otro día de la rutina y otro día del calendario no se tocan.
    const otherDay = openSessionKey('cli-1', 'day-2', '2026-12-09');
    const otherDate = openSessionKey('cli-1', 'day-1', '2026-12-10');
    client.setQueryData(otherDay, 'log-7');
    client.setQueryData(otherDate, 'log-8');
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await result.current.finish(SESSION);
    });

    expect(client.getQueryData(OPEN_KEY)).toBeNull();
    expect(client.getQueryData(otherDay)).toBe('log-7');
    expect(client.getQueryData(otherDate)).toBe('log-8');
  });

  it('si el entreno no está en la caché, no inventa uno', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await result.current.finish(sessionStartedAgo(45));
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toBeUndefined();
  });

  it('si el entreno que había en la caché era «no existe» (null), sigue siendo null', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), null);
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await result.current.finish(sessionStartedAgo(45));
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toBeNull();
  });

  it('NO relee nada al terminar: el servidor aún no tiene el entreno (SyncHost lo relee al vaciarse la cola)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const mine = completedDaysKey('cli-1', '2026-12-02', '2026-12-09');
    client.setQueryData(mine, ['2026-12-07']);
    client.setQueryData(workoutHistoryKey('cli-1'), []);
    client.setQueryData(recentWorkoutsKey('cli-1', 'day-1'), HISTORY);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await result.current.finish(sessionStartedAgo(45));
    });

    expect(invalidate).not.toHaveBeenCalled();
    expect(client.getQueryState(mine)?.isInvalidated).toBe(false);
    expect(client.getQueryState(workoutHistoryKey('cli-1'))?.isInvalidated).toBe(false);
    expect(client.getQueryState(recentWorkoutsKey('cli-1', 'day-1'))?.isInvalidated).toBe(false);
  });

  it('una lectura del entreno o del «en curso» lanzada antes no pisa el entreno ya terminado', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    client.setQueryData(OPEN_KEY, 'log-1');
    let releaseSession!: (value: WorkoutSession | null) => void;
    let releaseOpen!: (value: string | null) => void;
    repo.read.mockImplementationOnce(
      () =>
        new Promise<WorkoutSession | null>((resolve) => {
          releaseSession = resolve;
        }),
    );
    repo.openFor.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseOpen = resolve;
        }),
    );
    await renderHook(
      () => ({ session: useWorkoutSession('log-1'), open: useOpenSession('day-1', '2026-12-09') }),
      { wrapper },
    );
    await waitFor(() => {
      expect(repo.read).toHaveBeenCalledTimes(1);
      expect(repo.openFor).toHaveBeenCalledTimes(1);
    });
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await result.current.finish(SESSION);
    });
    // Llegan las lecturas viejas (el entreno aún en curso): no deben deshacer lo guardado.
    await act(async () => {
      releaseSession(SESSION);
      releaseOpen('log-1');
    });
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });

    // Se mira la caché y no `result.current`: este se actualiza con retraso y daría por buena una caché ya pisada.
    expect(client.getQueryData<WorkoutSession>(sessionKey('cli-1', 'log-1'))?.status).toBe(
      'completed',
    );
    expect(client.getQueryData(OPEN_KEY)).toBeNull();
  });

  it('un fallo lanza el AppError y deja las cachés como estaban', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    client.setQueryData(OPEN_KEY, 'log-1');
    repo.finish.mockRejectedValue(new AppError('local_storage'));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await expect(result.current.finish(SESSION)).rejects.toMatchObject({
        code: 'local_storage',
      });
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toEqual(SESSION);
    expect(client.getQueryData(OPEN_KEY)).toBe('log-1');
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('isPending se enciende mientras guarda y se apaga al terminar', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const writing = gate();
    repo.finish.mockReturnValueOnce(writing.promise);
    const { result } = await renderHook(() => useFinishSession(), { wrapper });
    expect(result.current.isPending).toBe(false);

    let finished: Promise<void> = Promise.resolve();
    await act(async () => {
      finished = result.current.finish(SESSION);
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    await act(async () => {
      writing.open();
      await finished;
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(false);
    });
  });

  it('sin red guarda igualmente (es local) y no se queda en pausa', async () => {
    onlineManager.setOnline(false);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await result.current.finish(SESSION);
    });

    expect(repo.finish).toHaveBeenCalledTimes(1);
    expect(client.getQueryData<WorkoutSession>(sessionKey('cli-1', 'log-1'))?.status).toBe(
      'completed',
    );
  });

  it('sin sesión lanza un error de autenticación y no escribe nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useFinishSession(), { wrapper });

    await act(async () => {
      await expect(result.current.finish(SESSION)).rejects.toMatchObject({ code: 'auth' });
    });
    expect(repo.finish).not.toHaveBeenCalled();
  });
});

describe('useDiscardSession', () => {
  const OPEN_KEY = openSessionKey('cli-1', 'day-1', '2026-12-09');

  it('encola el borrado del entreno por su id, con la cuenta y la hora de ahora', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useDiscardSession(), { wrapper });

    await act(async () => {
      await result.current.discard(SESSION);
    });

    expect(repo.discard).toHaveBeenCalledTimes(1);
    const sent = repo.discard.mock.calls[0]?.[0];
    expect(sent).toMatchObject({ id: 'log-1', clientId: 'cli-1' });
    expect(new Date(sent?.clientUpdatedAt ?? '').toISOString()).toBe(sent?.clientUpdatedAt);
    expect(Math.abs(Date.parse(sent?.clientUpdatedAt ?? '') - Date.now())).toBeLessThan(5000);
  });

  it('al guardar, ya no hay un entreno en curso ese día; el propio entreno de la caché NO se toca', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    client.setQueryData(OPEN_KEY, 'log-1');
    const otherDay = openSessionKey('cli-1', 'day-2', '2026-12-09');
    client.setQueryData(otherDay, 'log-7');
    const { result } = await renderHook(() => useDiscardSession(), { wrapper });

    await act(async () => {
      await result.current.discard(SESSION);
    });

    expect(client.getQueryData(OPEN_KEY)).toBeNull();
    expect(client.getQueryData(otherDay)).toBe('log-7');
    // La pantalla sale de él con `router.dismissTo`: dejarlo evita un «no encontramos este entreno» de un instante.
    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toEqual(SESSION);
  });

  it('NO relee nada al terminar: la cola envía el borrado después de lo que el entreno tenga pendiente', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useDiscardSession(), { wrapper });

    await act(async () => {
      await result.current.discard(SESSION);
    });

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('una lectura del «en curso» lanzada antes no lo vuelve a poner', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(OPEN_KEY, 'log-1');
    let release!: (value: string | null) => void;
    repo.openFor.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          release = resolve;
        }),
    );
    await renderHook(() => useOpenSession('day-1', '2026-12-09'), { wrapper });
    await waitFor(() => {
      expect(repo.openFor).toHaveBeenCalledTimes(1);
    });
    const { result } = await renderHook(() => useDiscardSession(), { wrapper });

    await act(async () => {
      await result.current.discard(SESSION);
    });
    await act(async () => {
      release('log-1');
    });
    await waitFor(() => {
      expect(client.isFetching({ queryKey: OPEN_KEY })).toBe(0);
    });

    // Se mira la caché y no `result.current`: este se actualiza con retraso y daría por buena una caché ya pisada.
    expect(client.getQueryData(OPEN_KEY)).toBeNull();
  });

  it('un fallo lanza el AppError y no toca las cachés', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(OPEN_KEY, 'log-1');
    repo.discard.mockRejectedValue(new AppError('local_storage'));
    const { result } = await renderHook(() => useDiscardSession(), { wrapper });

    await act(async () => {
      await expect(result.current.discard(SESSION)).rejects.toMatchObject({
        code: 'local_storage',
      });
    });

    expect(client.getQueryData(OPEN_KEY)).toBe('log-1');
  });

  it('isPending se enciende mientras guarda y se apaga al terminar', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const writing = gate();
    repo.discard.mockReturnValueOnce(writing.promise);
    const { result } = await renderHook(() => useDiscardSession(), { wrapper });
    expect(result.current.isPending).toBe(false);

    let discarded: Promise<void> = Promise.resolve();
    await act(async () => {
      discarded = result.current.discard(SESSION);
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    await act(async () => {
      writing.open();
      await discarded;
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(false);
    });
  });

  it('sin red guarda igualmente (es local) y no se queda en pausa', async () => {
    onlineManager.setOnline(false);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(OPEN_KEY, 'log-1');
    const { result } = await renderHook(() => useDiscardSession(), { wrapper });

    await act(async () => {
      await result.current.discard(SESSION);
    });

    expect(repo.discard).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(OPEN_KEY)).toBeNull();
  });

  it('sin sesión lanza un error de autenticación y no borra nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useDiscardSession(), { wrapper });

    await act(async () => {
      await expect(result.current.discard(SESSION)).rejects.toMatchObject({ code: 'auth' });
    });
    expect(repo.discard).not.toHaveBeenCalled();
  });
});

describe('useIsSavingSets', () => {
  const INPUT = { id: 's2', routineExerciseId: 'e1', setIndex: 2, reps: 6, weightKg: 45, rpe: 8 };
  const FIRST_SET = SESSION.sets[0] ?? { ...INPUT, id: 's1', setIndex: 1 };

  it('es false sin ninguna escritura de series en curso', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));

    const { result } = await renderHook(() => useIsSavingSets(), { wrapper });

    expect(result.current).toBe(false);
  });

  it('es true mientras se guarda una serie (desde cualquier fila) y false al terminar', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const writing = gate();
    repo.saveSet.mockReturnValueOnce(writing.promise);
    const { result } = await renderHook(
      () => ({ saving: useIsSavingSets(), sets: useSaveSet('log-1') }),
      { wrapper },
    );

    let saved: Promise<void> = Promise.resolve();
    await act(async () => {
      saved = result.current.sets.save(INPUT);
    });
    await waitFor(() => {
      expect(result.current.saving).toBe(true);
    });
    await act(async () => {
      writing.open();
      await saved;
    });
    await waitFor(() => {
      expect(result.current.saving).toBe(false);
    });
  });

  it('también es true mientras se borra una serie', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const removing = gate();
    repo.removeSet.mockReturnValueOnce(removing.promise);
    const { result } = await renderHook(
      () => ({ saving: useIsSavingSets(), sets: useSaveSet('log-1') }),
      { wrapper },
    );

    let removed: Promise<void> = Promise.resolve();
    await act(async () => {
      removed = result.current.sets.remove(FIRST_SET);
    });
    await waitFor(() => {
      expect(result.current.saving).toBe(true);
    });
    await act(async () => {
      removing.open();
      await removed;
    });
    await waitFor(() => {
      expect(result.current.saving).toBe(false);
    });
  });

  it('las series de OTRA cuenta no cuentan', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const writing = gate();
    repo.saveSet.mockReturnValueOnce(writing.promise);
    const { result } = await renderHook(() => useIsSavingSets(), { wrapper });

    void client
      .getMutationCache()
      .build(client, {
        mutationKey: ['workouts', 'cli-2', 'save-set'],
        mutationFn: () => writing.promise,
      })
      .execute(undefined);

    expect(result.current).toBe(false);
    writing.open();
  });
});

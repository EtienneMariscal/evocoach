import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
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
  useRecentWorkouts,
  useSaveSet,
  useWorkoutSession,
} from '../use-workout-session';
import {
  allCompletedDaysKey,
  allOpenSessionsKey,
  allRecentWorkoutsKey,
  completedDaysKey,
  discardSessionKey,
  finishSessionKey,
  recentWorkoutsKey,
  sessionKey,
  workoutHistoryKey,
} from '../workout-keys';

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
  repo.saveSet.mockReset().mockResolvedValue(undefined);
  repo.finish.mockReset().mockResolvedValue(undefined);
  repo.discard.mockReset().mockResolvedValue(undefined);
  repo.recentCompleted.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('claves', () => {
  it('llevan la familia y la cuenta: dos cuentas no comparten consulta', () => {
    expect(recentWorkoutsKey('cli-1', 'day-1')).toEqual(['workouts', 'cli-1', 'recent', 'day-1']);
    expect(recentWorkoutsKey('cli-1', 'day-1')).not.toEqual(recentWorkoutsKey('cli-2', 'day-1'));
    expect(recentWorkoutsKey('cli-1', 'day-1')).not.toEqual(recentWorkoutsKey('cli-1', 'day-2'));
    expect(allRecentWorkoutsKey('cli-1')).toEqual(['workouts', 'cli-1', 'recent']);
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
  it('termina el entreno con la cuenta y la hora de ahora', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });
    const before = Date.now();

    await act(async () => {
      await result.current.finish(startedAgo(45));
    });

    expect(repo.finish).toHaveBeenCalledTimes(1);
    const sent = repo.finish.mock.calls[0]?.[0];
    expect(sent).toMatchObject({ id: 'log-1', clientId: 'cli-1' });
    const finishedAt = Date.parse(sent?.finishedAt ?? '');
    expect(finishedAt).toBeGreaterThanOrEqual(before);
    expect(finishedAt - before).toBeLessThan(5000);
    expect(sent?.finishedAt).toBe(sent?.clientUpdatedAt);
  });

  it('acota la hora de fin a las 24 h que admite la base cuando el entreno se abandonó', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const started = startedAgo(3 * 24 * 60);
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await result.current.finish(started);
    });

    expect(Date.parse(repo.finish.mock.calls[0]?.[0].finishedAt ?? '')).toBe(
      Date.parse(started) + DAY_MS,
    );
    // La hora de la escritura sigue siendo la del dispositivo, no la acotada.
    expect(Date.parse(repo.finish.mock.calls[0]?.[0].clientUpdatedAt ?? '')).toBeGreaterThan(
      Date.parse(started) + DAY_MS,
    );
  });

  it('nunca termina antes de empezar (un reloj atrasado): usa la hora de inicio', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const started = new Date(Date.now() + 60 * MINUTE_MS).toISOString();
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await result.current.finish(started);
    });

    expect(repo.finish.mock.calls[0]?.[0].finishedAt).toBe(started);
  });

  it('sin hora de inicio termina con la de ahora', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });
    const before = Date.now();

    await act(async () => {
      await result.current.finish(null);
    });

    const finishedAt = Date.parse(repo.finish.mock.calls[0]?.[0].finishedAt ?? '');
    expect(finishedAt).toBeGreaterThanOrEqual(before);
    expect(finishedAt - before).toBeLessThan(5000);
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
    repo.finish.mockRejectedValueOnce(new AppError('network'));
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });
    const started = '2026-12-09T10:15:00.000Z';

    await act(async () => {
      await expect(result.current.finish(started)).rejects.toMatchObject({ code: 'network' });
    });
    jest.setSystemTime(new Date('2026-12-09T11:20:00.000Z'));
    await act(async () => {
      await result.current.finish(started);
    });

    expect(repo.finish.mock.calls.map((call) => call[0].finishedAt)).toEqual([
      '2026-12-09T11:00:00.000Z',
      '2026-12-09T11:20:00.000Z',
    ]);
  });

  it('al guardar bien pone el entreno como terminado en la caché, sin esperar a releer', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await result.current.finish(SESSION.startedAt);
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

  it('si el entreno no está en la caché, no inventa uno', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await result.current.finish(startedAgo(45));
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toBeUndefined();
  });

  it('si el entreno que había en la caché era «no existe» (null), sigue siendo null', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), null);
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await result.current.finish(startedAgo(45));
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toBeNull();
  });

  it('al terminar relee el entreno, los entrenos en curso, los recientes y el historial de la cuenta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await result.current.finish(startedAgo(45));
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: sessionKey('cli-1', 'log-1') });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: allOpenSessionsKey('cli-1') });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: allRecentWorkoutsKey('cli-1') });
    // Y el historial de Progreso: este entreno ya figura en él.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: workoutHistoryKey('cli-1') });
    // Y los días entrenados de la vista semanal y la adherencia (T5.9).
    expect(invalidate).toHaveBeenCalledWith({ queryKey: allCompletedDaysKey('cli-1') });
  });

  it('al terminar deja desactualizados los días entrenados de cualquier rango de la cuenta, y solo los suyos', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const mine = completedDaysKey('cli-1', '2026-12-02', '2026-12-09');
    const other = completedDaysKey('cli-2', '2026-12-02', '2026-12-09');
    client.setQueryData(mine, ['2026-12-07']);
    client.setQueryData(other, ['2026-12-07']);
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await result.current.finish(startedAgo(45));
    });

    expect(client.getQueryState(mine)?.isInvalidated).toBe(true);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  });

  it('un fallo lanza el AppError, deja la caché como estaba y relee igualmente', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    repo.finish.mockRejectedValue(new AppError('forbidden'));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.finish(SESSION.startedAt)).rejects.toMatchObject({
        code: 'forbidden',
      });
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toEqual(SESSION);
    // La primera escritura pudo llegar aunque se perdiera la respuesta: se vuelve a leer SIEMPRE.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: sessionKey('cli-1', 'log-1') });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: allOpenSessionsKey('cli-1') });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: allRecentWorkoutsKey('cli-1') });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: workoutHistoryKey('cli-1') });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: allCompletedDaysKey('cli-1') });
  });

  it('isPending dura hasta que se ha vuelto a leer el entreno, no solo hasta que se escribe', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.read.mockResolvedValueOnce(SESSION);
    const rendered = await renderHook(
      () => ({ session: useWorkoutSession('log-1'), finishing: useFinishSession('log-1') }),
      { wrapper },
    );
    await waitFor(() => {
      expect(rendered.result.current.session.data).toEqual(SESSION);
    });
    const reread = gate();
    repo.read.mockReturnValueOnce(reread.promise.then(() => ({ ...SESSION, status: 'completed' })));

    let finished: Promise<void> = Promise.resolve();
    await act(async () => {
      finished = rendered.result.current.finishing.finish(SESSION.startedAt);
    });
    await waitFor(() => {
      expect(repo.read).toHaveBeenCalledTimes(2);
    });

    // La escritura ya terminó; falta la relectura.
    expect(repo.finish).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(rendered.result.current.finishing.isPending).toBe(true);
    });
    await act(async () => {
      reread.open();
      await finished;
    });
    await waitFor(() => {
      expect(rendered.result.current.finishing.isPending).toBe(false);
    });
    expect(rendered.result.current.session.data?.status).toBe('completed');
  });

  it('sin red falla enseguida con el error de red: no se queda en pausa', async () => {
    onlineManager.setOnline(false);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.finish.mockRejectedValueOnce(new AppError('network'));
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.finish(startedAgo(45))).rejects.toMatchObject({
        code: 'network',
      });
    });

    expect(repo.finish).toHaveBeenCalledTimes(1);
  });

  it('sin sesión lanza un error de autenticación y no escribe nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useFinishSession('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.finish(startedAgo(45))).rejects.toMatchObject({ code: 'auth' });
    });
    expect(repo.finish).not.toHaveBeenCalled();
  });
});

describe('useDiscardSession', () => {
  it('borra el entreno por su id', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useDiscardSession('log-1'), { wrapper });

    await act(async () => {
      await result.current.discard();
    });

    expect(repo.discard).toHaveBeenCalledTimes(1);
    expect(repo.discard).toHaveBeenCalledWith('log-1');
  });

  it('al terminar relee los entrenos en curso, pero NO el propio entreno (ya no existe)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useDiscardSession('log-1'), { wrapper });

    await act(async () => {
      await result.current.discard();
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: allOpenSessionsKey('cli-1') });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: sessionKey('cli-1', 'log-1') });
    // Solo se descarta un entreno EN CURSO: nunca figuró en el historial de terminados.
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: workoutHistoryKey('cli-1') });
  });

  it('un fallo lanza el AppError', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.discard.mockRejectedValue(new AppError('network'));
    const { result } = await renderHook(() => useDiscardSession('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.discard()).rejects.toMatchObject({ code: 'network' });
    });
  });

  it('isPending se enciende mientras borra y se apaga al terminar', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const writing = gate();
    repo.discard.mockReturnValueOnce(writing.promise);
    const { result } = await renderHook(() => useDiscardSession('log-1'), { wrapper });
    expect(result.current.isPending).toBe(false);

    let discarded: Promise<void> = Promise.resolve();
    await act(async () => {
      discarded = result.current.discard();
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

  it('sin red falla enseguida con el error de red: no se queda en pausa', async () => {
    onlineManager.setOnline(false);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.discard.mockRejectedValueOnce(new AppError('network'));
    const { result } = await renderHook(() => useDiscardSession('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.discard()).rejects.toMatchObject({ code: 'network' });
    });

    expect(repo.discard).toHaveBeenCalledTimes(1);
  });

  it('sin sesión lanza un error de autenticación y no borra nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useDiscardSession('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.discard()).rejects.toMatchObject({ code: 'auth' });
    });
    expect(repo.discard).not.toHaveBeenCalled();
  });
});

describe('useIsSavingSets', () => {
  const INPUT = { id: 's2', routineExerciseId: 'e1', setIndex: 2, reps: 6, weightKg: 45, rpe: 8 };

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
      removed = result.current.sets.remove('s1');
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

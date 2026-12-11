import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { hasPendingSyncWrites } from '@/core/offline';
import type * as OfflineModule from '@/core/offline';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { toLocalDate } from '@/core/utils/local-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { workoutSessionsRepository } from '../../data/workout-sessions-repository';
import type { WorkoutSession } from '../../domain/session';
import { openSessionKey, saveSetKey, sessionKey, startSessionKey } from '../workout-keys';
import {
  useOpenSession,
  useSaveSet,
  useStartSession,
  useWorkoutSession,
} from '../use-workout-session';

// Lo único de la cola que usan estas lecturas es saber si queda algo por enviar.
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<typeof OfflineModule>('@/core/offline'),
  hasPendingSyncWrites: jest.fn(),
}));
const pendingWrites = jest.mocked(hasPendingSyncWrites);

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

const SESSION: WorkoutSession = {
  id: 'log-1',
  planDayId: 'day-1',
  localDate: '2026-12-09',
  status: 'in_progress',
  startedAt: '2026-12-09T10:30:00.000Z',
  finishedAt: null,
  sets: [{ id: 's1', routineExerciseId: 'e1', setIndex: 1, reps: 8, weightKg: 40, rpe: null }],
};

const NEW_SET = {
  id: 's2',
  routineExerciseId: 'e1',
  setIndex: 2,
  reps: 6,
  weightKg: 45,
  rpe: 8,
};

/** Una escritura que no termina hasta que se abre: para ver qué pasa MIENTRAS hay escrituras en curso. */
function gate() {
  let open: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open: () => open() };
}

afterEach(() => {
  onlineManager.setOnline(true);
});

beforeEach(() => {
  client = createTestQueryClient();
  repo.read.mockReset();
  repo.openFor.mockReset();
  repo.start.mockReset().mockResolvedValue(undefined);
  repo.saveSet.mockReset().mockResolvedValue(undefined);
  repo.removeSet.mockReset().mockResolvedValue(undefined);
  pendingWrites.mockReset().mockResolvedValue(false);
  useSessionStore.setState(LOADING_SESSION);
});

describe('claves', () => {
  it('llevan la familia y la cuenta: dos cuentas no comparten consulta', () => {
    expect(sessionKey('cli-1', 'log-1')).toEqual(['workouts', 'cli-1', 'session', 'log-1']);
    expect(sessionKey('cli-1', 'log-1')).not.toEqual(sessionKey('cli-2', 'log-1'));
    expect(openSessionKey('cli-1', 'day-1', '2026-12-09')).toEqual([
      'workouts',
      'cli-1',
      'open-session',
      'day-1',
      '2026-12-09',
    ]);
    expect(startSessionKey('cli-1')).toEqual(['workouts', 'cli-1', 'start-session']);
    expect(saveSetKey('cli-1')).toEqual(['workouts', 'cli-1', 'save-set']);
  });
});

describe('useWorkoutSession', () => {
  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => useWorkoutSession('log-1'), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(repo.read).not.toHaveBeenCalled();
  });

  it('pide el entreno de ESA cuenta y lo deja en su clave', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.read.mockResolvedValue(SESSION);

    const { result } = await renderHook(() => useWorkoutSession('log-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(SESSION);
    });
    expect(repo.read).toHaveBeenCalledWith('cli-1', 'log-1');
    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toEqual(SESSION);
  });

  it('un entreno que no existe es null (no «sin cargar»)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.read.mockResolvedValue(null);

    const { result } = await renderHook(() => useWorkoutSession('log-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBeNull();
  });

  it('con algo SIN ENVIAR en la cola y el entreno en la caché, no lo vuelve a leer: vale lo local', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    pendingWrites.mockResolvedValue(true);
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    // El servidor aún no tiene este entreno (o lo tiene a medias): leerlo diría «no existe» o pisaría las series.
    repo.read.mockResolvedValue(null);

    const { result } = await renderHook(() => useWorkoutSession('log-1'), { wrapper });

    await waitFor(() => {
      expect(pendingWrites).toHaveBeenCalledWith('cli-1');
    });
    await waitFor(() => {
      expect(client.isFetching({ queryKey: sessionKey('cli-1', 'log-1') })).toBe(0);
    });
    expect(repo.read).not.toHaveBeenCalled();
    expect(result.current.data).toEqual(SESSION);
    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toEqual(SESSION);
  });

  it('con algo sin enviar pero el entreno NO está en la caché, lo lee del servidor', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    pendingWrites.mockResolvedValue(true);
    repo.read.mockResolvedValue(SESSION);

    const { result } = await renderHook(() => useWorkoutSession('log-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(SESSION);
    });
    expect(repo.read).toHaveBeenCalledTimes(1);
  });

  it('con la cola VACÍA manda el servidor aunque la caché tenga otra cosa (ya no queda nada local que proteger)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    repo.read.mockResolvedValue({ ...SESSION, sets: [] });

    const { result } = await renderHook(() => useWorkoutSession('log-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data?.sets).toEqual([]);
    });
    expect(repo.read).toHaveBeenCalledTimes(1);
  });
});

describe('useOpenSession', () => {
  it('pide el entreno en curso de ese día de la rutina y ese día del calendario', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.openFor.mockResolvedValue('log-9');

    const { result } = await renderHook(() => useOpenSession('day-1', '2026-12-09'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toBe('log-9');
    });
    expect(repo.openFor).toHaveBeenCalledWith('cli-1', 'day-1', '2026-12-09');
  });

  it('cada día de la rutina y cada fecha tienen su propia consulta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.openFor.mockImplementation((_user, day, date) => Promise.resolve(`${day}@${date}`));

    type Props = { day: string; date: string };
    const initialProps: Props = { day: 'day-1', date: '2026-12-09' };
    const { result, rerender } = await renderHook(
      (props: Props) => useOpenSession(props.day, props.date),
      { wrapper, initialProps },
    );
    await waitFor(() => {
      expect(result.current.data).toBe('day-1@2026-12-09');
    });

    await rerender({ day: 'day-2', date: '2026-12-09' });
    await waitFor(() => {
      expect(result.current.data).toBe('day-2@2026-12-09');
    });

    await rerender({ day: 'day-2', date: '2026-12-10' });
    await waitFor(() => {
      expect(result.current.data).toBe('day-2@2026-12-10');
    });
    expect(repo.openFor).toHaveBeenCalledTimes(3);
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    await renderHook(() => useOpenSession('day-1', '2026-12-09'), { wrapper });

    expect(repo.openFor).not.toHaveBeenCalled();
  });

  it('con algo sin enviar y un entreno en curso en la caché no lo vuelve a leer (el servidor diría que no hay)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    pendingWrites.mockResolvedValue(true);
    client.setQueryData(openSessionKey('cli-1', 'day-1', '2026-12-09'), 'log-9');
    repo.openFor.mockResolvedValue(null);

    const { result } = await renderHook(() => useOpenSession('day-1', '2026-12-09'), { wrapper });

    await waitFor(() => {
      expect(pendingWrites).toHaveBeenCalledWith('cli-1');
    });
    await waitFor(() => {
      expect(client.isFetching({ queryKey: openSessionKey('cli-1', 'day-1', '2026-12-09') })).toBe(
        0,
      );
    });
    expect(repo.openFor).not.toHaveBeenCalled();
    expect(result.current.data).toBe('log-9');
  });

  it('un «no hay entreno en curso» de la caché (null) también vale mientras haya algo sin enviar', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    pendingWrites.mockResolvedValue(true);
    // Se terminó o se descartó: el servidor aún puede decir que sigue en curso.
    client.setQueryData(openSessionKey('cli-1', 'day-1', '2026-12-09'), null);
    repo.openFor.mockResolvedValue('log-9');

    const { result } = await renderHook(() => useOpenSession('day-1', '2026-12-09'), { wrapper });

    await waitFor(() => {
      expect(pendingWrites).toHaveBeenCalledWith('cli-1');
    });
    await waitFor(() => {
      expect(client.isFetching({ queryKey: openSessionKey('cli-1', 'day-1', '2026-12-09') })).toBe(
        0,
      );
    });
    expect(repo.openFor).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
  });

  it('con la cola vacía lee el servidor', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(openSessionKey('cli-1', 'day-1', '2026-12-09'), null);
    repo.openFor.mockResolvedValue('log-9');

    const { result } = await renderHook(() => useOpenSession('day-1', '2026-12-09'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toBe('log-9');
    });
  });
});

describe('useStartSession', () => {
  const REQUEST = { planDayId: 'day-1' };

  it('encola el entreno con el día y la hora del dispositivo y devuelve su id', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    let id = '';
    await act(async () => {
      id = await result.current.start(REQUEST);
    });

    expect(repo.start).toHaveBeenCalledTimes(1);
    const sent = repo.start.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      id,
      clientId: 'cli-1',
      planDayId: 'day-1',
      localDate: toLocalDate(),
    });
    expect(Object.keys(sent ?? {})).not.toContain('planId');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(sent?.startedAt).toBe(sent?.clientUpdatedAt);
  });

  it('al guardar pone el entreno en la caché (sin series) y lo marca como el entreno en curso de hoy', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    let id = '';
    await act(async () => {
      id = await result.current.start(REQUEST);
    });

    const sent = repo.start.mock.calls[0]?.[0];
    expect(client.getQueryData(sessionKey('cli-1', id))).toEqual({
      id,
      planDayId: 'day-1',
      localDate: toLocalDate(),
      status: 'in_progress',
      startedAt: sent?.startedAt,
      finishedAt: null,
      sets: [],
    });
    expect(client.getQueryData(openSessionKey('cli-1', 'day-1', toLocalDate()))).toBe(id);
  });

  it('NO relee al terminar: el servidor aún no tiene el entreno', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await result.current.start(REQUEST);
    });

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('una lectura del entreno en curso lanzada antes no pisa el entreno recién empezado', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    let release!: (value: string | null) => void;
    repo.openFor.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          release = resolve;
        }),
    );
    const key = openSessionKey('cli-1', 'day-1', toLocalDate());
    const open = await renderHook(() => useOpenSession('day-1', toLocalDate()), { wrapper });
    await waitFor(() => {
      expect(repo.openFor).toHaveBeenCalledTimes(1);
    });
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    let id = '';
    await act(async () => {
      id = await result.current.start(REQUEST);
    });
    // Llega la lectura vieja («no hay entreno»): no debe quitar el que acaba de empezar.
    await act(async () => {
      release(null);
    });
    await waitFor(() => {
      expect(client.isFetching({ queryKey: key })).toBe(0);
    });

    // Se mira la caché y no `result.current`: este se actualiza con retraso y daría por buena una caché ya pisada.
    expect(client.getQueryData(key)).toBe(id);
    // El observador se entera con retraso (las notificaciones de TanStack Query van por temporizador): se espera.
    await waitFor(() => {
      expect(open.result.current.data).toBe(id);
    });
  });

  it('si no se pudo guardar lanza el error y no deja nada en la caché', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.start.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await expect(result.current.start(REQUEST)).rejects.toMatchObject({
        code: 'local_storage',
      });
    });

    expect(client.getQueryData(openSessionKey('cli-1', 'day-1', toLocalDate()))).toBeUndefined();
    expect(client.getQueriesData({ queryKey: ['workouts', 'cli-1', 'session'] })).toEqual([]);
  });

  it('un reintento tras un fallo repite EXACTAMENTE lo mismo (mismo id y misma hora)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.start.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await expect(result.current.start(REQUEST)).rejects.toMatchObject({
        code: 'local_storage',
      });
    });
    await act(async () => {
      await result.current.start(REQUEST);
    });

    expect(repo.start).toHaveBeenCalledTimes(2);
    expect(repo.start.mock.calls[1]?.[0]).toEqual(repo.start.mock.calls[0]?.[0]);
  });

  it('tras empezar bien, el siguiente entreno es otro (otro id)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    let first = '';
    let second = '';
    await act(async () => {
      first = await result.current.start(REQUEST);
    });
    await act(async () => {
      second = await result.current.start(REQUEST);
    });

    expect(first).not.toBe(second);
  });

  it('otro día de la rutina no reutiliza el intento fallido de otro', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.start.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await expect(result.current.start(REQUEST)).rejects.toBeInstanceOf(AppError);
    });
    await act(async () => {
      await result.current.start({ planDayId: 'day-2' });
    });

    const [first, second] = repo.start.mock.calls.map((call) => call[0]);
    expect(second?.planDayId).toBe('day-2');
    expect(second?.id).not.toBe(first?.id);
  });

  it('otra cuenta no reutiliza el intento fallido de la anterior', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.start.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await expect(result.current.start(REQUEST)).rejects.toBeInstanceOf(AppError);
    });
    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-2'));
    });
    await act(async () => {
      await result.current.start(REQUEST);
    });

    const [first, second] = repo.start.mock.calls.map((call) => call[0]);
    expect(second?.clientId).toBe('cli-2');
    expect(second?.id).not.toBe(first?.id);
  });

  it('sin red guarda igualmente (es local) y no se queda en pausa', async () => {
    onlineManager.setOnline(false);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    let id = '';
    await act(async () => {
      id = await result.current.start(REQUEST);
    });

    expect(repo.start).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(openSessionKey('cli-1', 'day-1', toLocalDate()))).toBe(id);
  });

  it('sin sesión lanza un error de autenticación y no escribe nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await expect(result.current.start(REQUEST)).rejects.toMatchObject({ code: 'auth' });
    });
    expect(repo.start).not.toHaveBeenCalled();
  });
});

describe('useSaveSet', () => {
  const INPUT = { id: 's2', routineExerciseId: 'e1', setIndex: 2, reps: 6, weightKg: 45, rpe: 8 };
  const FIRST_SET = SESSION.sets[0] ?? NEW_SET;

  it('guarda la serie con el entreno, la cuenta y la hora', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });

    expect(repo.saveSet).toHaveBeenCalledTimes(1);
    expect(repo.saveSet.mock.calls[0]?.[0]).toMatchObject({
      ...INPUT,
      clientId: 'cli-1',
      workoutLogId: 'log-1',
    });
    // La hora del dispositivo al guardar (ISO 8601), no un texto cualquiera.
    const stamp = repo.saveSet.mock.calls[0]?.[0].clientUpdatedAt ?? '';
    expect(new Date(stamp).toISOString()).toBe(stamp);
    expect(Math.abs(Date.parse(stamp) - Date.now())).toBeLessThan(5000);
  });

  it('al guardar pone la serie en la caché del entreno sin esperar al servidor', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });

    const cached = client.getQueryData<WorkoutSession>(sessionKey('cli-1', 'log-1'));
    expect(cached?.sets.map((set) => set.id).sort()).toEqual(['s1', 's2']);
    expect(cached?.sets.find((set) => set.id === 's2')).toEqual(NEW_SET);
  });

  it('NO relee el entreno al terminar de guardar (el servidor aún no tiene la serie)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
      await result.current.remove(FIRST_SET);
    });

    expect(invalidate).not.toHaveBeenCalled();
    expect(repo.read).not.toHaveBeenCalled();
  });

  it('corregir una serie ya registrada la sustituye en la caché', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.save({ ...INPUT, id: 's1', setIndex: 1, reps: 10 });
    });

    const cached = client.getQueryData<WorkoutSession>(sessionKey('cli-1', 'log-1'));
    expect(cached?.sets).toHaveLength(1);
    expect(cached?.sets[0]).toMatchObject({ id: 's1', reps: 10 });
  });

  it('si el entreno no está en la caché, no inventa uno', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toBeUndefined();
  });

  it('una lectura del entreno en curso no pisa la serie recién guardada', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    let release!: (value: WorkoutSession | null) => void;
    repo.read.mockImplementationOnce(
      () =>
        new Promise<WorkoutSession | null>((resolve) => {
          release = resolve;
        }),
    );
    await renderHook(() => useWorkoutSession('log-1'), { wrapper });
    await waitFor(() => {
      expect(repo.read).toHaveBeenCalledTimes(1);
    });
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    // Llega la lectura vieja (sin la serie): no debe quitarla.
    await act(async () => {
      release(SESSION);
    });
    await waitFor(() => {
      expect(client.isFetching({ queryKey: sessionKey('cli-1', 'log-1') })).toBe(0);
    });

    // Se mira la caché y no `result.current`: este se actualiza con retraso y daría por buena una caché ya pisada.
    const cached = client.getQueryData<WorkoutSession>(sessionKey('cli-1', 'log-1'));
    expect(cached?.sets.map((set) => set.id).sort()).toEqual(['s1', 's2']);
  });

  it('un fallo al guardar lanza el AppError, deja la caché como estaba y no relee', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    repo.saveSet.mockRejectedValue(new AppError('local_storage'));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.save(INPUT)).rejects.toMatchObject({ code: 'local_storage' });
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toEqual(SESSION);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('borra una serie por su clave natural y la quita de la caché', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.remove(FIRST_SET);
    });

    expect(repo.removeSet).toHaveBeenCalledTimes(1);
    expect(repo.removeSet.mock.calls[0]?.[0]).toMatchObject({
      clientId: 'cli-1',
      workoutLogId: 'log-1',
      routineExerciseId: 'e1',
      setIndex: 1,
    });
    const stamp = repo.removeSet.mock.calls[0]?.[0].clientUpdatedAt ?? '';
    expect(new Date(stamp).toISOString()).toBe(stamp);
    expect(client.getQueryData<WorkoutSession>(sessionKey('cli-1', 'log-1'))?.sets).toEqual([]);
  });

  it('un fallo al borrar lanza el AppError y no toca la caché', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    repo.removeSet.mockRejectedValue(new AppError('local_storage'));
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.remove(FIRST_SET)).rejects.toMatchObject({
        code: 'local_storage',
      });
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toEqual(SESSION);
  });

  it('sin red guardar y borrar se hacen igualmente (son locales): no se quedan en pausa', async () => {
    onlineManager.setOnline(false);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
      await result.current.remove(FIRST_SET);
    });

    expect(repo.saveSet).toHaveBeenCalledTimes(1);
    expect(repo.removeSet).toHaveBeenCalledTimes(1);
  });

  it('isPending se enciende mientras guarda y mientras borra, y se apaga al terminar', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const saving = gate();
    const removing = gate();
    repo.saveSet.mockReturnValueOnce(saving.promise);
    repo.removeSet.mockReturnValueOnce(removing.promise);
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });
    expect(result.current.isPending).toBe(false);

    let saved: Promise<void> = Promise.resolve();
    await act(async () => {
      saved = result.current.save(INPUT);
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    await act(async () => {
      saving.open();
      await saved;
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(false);
    });

    let removed: Promise<void> = Promise.resolve();
    await act(async () => {
      removed = result.current.remove(FIRST_SET);
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    await act(async () => {
      removing.open();
      await removed;
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(false);
    });
  });

  it('sin sesión lanzan un error de autenticación y no escriben nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.save(INPUT)).rejects.toMatchObject({ code: 'auth' });
      await expect(result.current.remove(FIRST_SET)).rejects.toMatchObject({ code: 'auth' });
    });
    expect(repo.saveSet).not.toHaveBeenCalled();
    expect(repo.removeSet).not.toHaveBeenCalled();
  });
});

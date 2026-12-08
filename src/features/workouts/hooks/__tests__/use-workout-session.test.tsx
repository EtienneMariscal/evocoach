import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { toLocalDate } from '@/core/utils/local-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { workoutSessionsRepository } from '../../data/workout-sessions-repository';
import type { WorkoutSession } from '../../domain/session';
import {
  allOpenSessionsKey,
  openSessionKey,
  saveSetKey,
  sessionKey,
  startSessionKey,
} from '../workout-keys';
import {
  useOpenSession,
  useSaveSet,
  useStartSession,
  useWorkoutSession,
} from '../use-workout-session';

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
    expect(allOpenSessionsKey('cli-1')).toEqual(['workouts', 'cli-1', 'open-session']);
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
});

describe('useStartSession', () => {
  const REQUEST = { planId: 'plan-1', planDayId: 'day-1' };

  it('crea el entreno con el día y la hora del dispositivo y devuelve su id', async () => {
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
      planId: 'plan-1',
      planDayId: 'day-1',
      localDate: toLocalDate(),
    });
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(sent?.startedAt).toBe(sent?.clientUpdatedAt);
  });

  it('un reintento tras un fallo repite EXACTAMENTE lo mismo (mismo id y misma hora)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.start.mockRejectedValueOnce(new AppError('network'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await expect(result.current.start(REQUEST)).rejects.toMatchObject({ code: 'network' });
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
    repo.start.mockRejectedValueOnce(new AppError('network'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await expect(result.current.start(REQUEST)).rejects.toBeInstanceOf(AppError);
    });
    await act(async () => {
      await result.current.start({ planId: 'plan-1', planDayId: 'day-2' });
    });

    const [first, second] = repo.start.mock.calls.map((call) => call[0]);
    expect(second?.planDayId).toBe('day-2');
    expect(second?.id).not.toBe(first?.id);
  });

  it('otra rutina no reutiliza el intento fallido de otra', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.start.mockRejectedValueOnce(new AppError('network'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await expect(result.current.start(REQUEST)).rejects.toBeInstanceOf(AppError);
    });
    await act(async () => {
      await result.current.start({ planId: 'plan-2', planDayId: 'day-1' });
    });

    const [first, second] = repo.start.mock.calls.map((call) => call[0]);
    expect(second?.planId).toBe('plan-2');
    expect(second?.id).not.toBe(first?.id);
  });

  it('otra cuenta no reutiliza el intento fallido de la anterior', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.start.mockRejectedValueOnce(new AppError('network'));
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

  it('sin red falla enseguida con el error de red: no se queda en pausa', async () => {
    onlineManager.setOnline(false);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.start.mockRejectedValueOnce(new AppError('network'));
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await expect(result.current.start(REQUEST)).rejects.toMatchObject({ code: 'network' });
    });

    expect(repo.start).toHaveBeenCalledTimes(1);
  });

  it('al terminar relee el entreno en curso de la cuenta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useStartSession(), { wrapper });

    await act(async () => {
      await result.current.start(REQUEST);
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: allOpenSessionsKey('cli-1') });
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

  it('al guardar bien pone la serie en la caché del entreno sin esperar a releer', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    // La relectura final traería lo mismo que había: lo que se ve guardado viene de la escritura.
    repo.read.mockResolvedValue(SESSION);
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });

    const cached = client.getQueryData<WorkoutSession>(sessionKey('cli-1', 'log-1'));
    expect(cached?.sets.map((set) => set.id).sort()).toEqual(['s1', 's2']);
    expect(cached?.sets.find((set) => set.id === 's2')).toEqual(NEW_SET);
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

  it('un fallo lanza el AppError, deja la caché como estaba y relee el entreno', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    repo.saveSet.mockRejectedValue(new AppError('conflict'));
    repo.read.mockResolvedValue(SESSION);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.save(INPUT)).rejects.toMatchObject({ code: 'conflict' });
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toEqual(SESSION);
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: sessionKey('cli-1', 'log-1') });
    });
  });

  it('borra una serie y la quita de la caché', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    repo.read.mockResolvedValue({ ...SESSION, sets: [] });
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await result.current.remove('s1');
    });

    expect(repo.removeSet).toHaveBeenCalledWith('s1');
    expect(client.getQueryData<WorkoutSession>(sessionKey('cli-1', 'log-1'))?.sets).toEqual([]);
  });

  it('un fallo al borrar lanza el AppError y no toca la caché', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(sessionKey('cli-1', 'log-1'), SESSION);
    repo.removeSet.mockRejectedValue(new AppError('network'));
    repo.read.mockResolvedValue(SESSION);
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.remove('s1')).rejects.toMatchObject({ code: 'network' });
    });

    expect(client.getQueryData(sessionKey('cli-1', 'log-1'))).toEqual(SESSION);
  });

  it('sin red guardar y borrar fallan enseguida con el error de red: no se quedan en pausa', async () => {
    onlineManager.setOnline(false);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.saveSet.mockRejectedValueOnce(new AppError('network'));
    repo.removeSet.mockRejectedValueOnce(new AppError('network'));
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.save(INPUT)).rejects.toMatchObject({ code: 'network' });
      await expect(result.current.remove('s1')).rejects.toMatchObject({ code: 'network' });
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
      removed = result.current.remove('s1');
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

  describe('relectura del entreno abierto', () => {
    /** El entreno abierto (para que haya quien relea) junto a las escrituras de sus series. */
    async function renderOpenSession() {
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
      repo.read.mockResolvedValue(SESSION);
      const rendered = await renderHook(
        () => ({ session: useWorkoutSession('log-1'), sets: useSaveSet('log-1') }),
        { wrapper },
      );
      await waitFor(() => {
        expect(rendered.result.current.session.data).toEqual(SESSION);
      });
      expect(repo.read).toHaveBeenCalledTimes(1);
      return rendered;
    }

    it('con varias escrituras en curso relee SOLO cuando termina la última', async () => {
      const first = gate();
      const second = gate();
      repo.saveSet.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      const { result } = await renderOpenSession();

      let firstSave: Promise<void> = Promise.resolve();
      let secondSave: Promise<void> = Promise.resolve();
      await act(async () => {
        firstSave = result.current.sets.save(INPUT);
        secondSave = result.current.sets.save({ ...INPUT, id: 's3', setIndex: 3 });
      });

      await act(async () => {
        first.open();
        await firstSave;
      });
      // Leer ahora pisaría la serie que aún no ha llegado.
      expect(repo.read).toHaveBeenCalledTimes(1);

      await act(async () => {
        second.open();
        await secondSave;
      });
      await waitFor(() => {
        expect(repo.read).toHaveBeenCalledTimes(2);
      });
    });

    it('borrar también relee al terminar', async () => {
      const { result } = await renderOpenSession();

      await act(async () => {
        await result.current.sets.remove('s1');
      });

      await waitFor(() => {
        expect(repo.read).toHaveBeenCalledTimes(2);
      });
    });

    it('un borrado y un guardado a la vez releen cuando termina el último de los dos', async () => {
      const saving = gate();
      const removing = gate();
      repo.saveSet.mockReturnValueOnce(saving.promise);
      repo.removeSet.mockReturnValueOnce(removing.promise);
      const { result } = await renderOpenSession();

      let save: Promise<void> = Promise.resolve();
      let remove: Promise<void> = Promise.resolve();
      await act(async () => {
        save = result.current.sets.save(INPUT);
        remove = result.current.sets.remove('s1');
      });

      await act(async () => {
        removing.open();
        await remove;
      });
      expect(repo.read).toHaveBeenCalledTimes(1);

      await act(async () => {
        saving.open();
        await save;
      });
      await waitFor(() => {
        expect(repo.read).toHaveBeenCalledTimes(2);
      });
    });
  });

  it('sin sesión lanzan un error de autenticación y no escriben nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useSaveSet('log-1'), { wrapper });

    await act(async () => {
      await expect(result.current.save(INPUT)).rejects.toMatchObject({ code: 'auth' });
      await expect(result.current.remove('s1')).rejects.toMatchObject({ code: 'auth' });
    });
    expect(repo.saveSet).not.toHaveBeenCalled();
    expect(repo.removeSet).not.toHaveBeenCalled();
  });
});

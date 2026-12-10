import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { uuidv7 } from '@/core/utils/uuid';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { bodyMeasurementsRepository } from '../../data/body-measurements-repository';
import { sortWeightEntries, type WeightEntry } from '../../domain/weight';
import { saveWeightKey, weightHistoryKey } from '../tracking-keys';
import { useSaveWeight, useWeightHistory } from '../use-weight';

jest.mock('../../data/body-measurements-repository', () => ({
  bodyMeasurementsRepository: { weightHistory: jest.fn(), saveWeight: jest.fn() },
}));
jest.mock('@/core/utils/uuid', () => ({ uuidv7: jest.fn() }));

const repo = jest.mocked(bodyMeasurementsRepository);
const newId = jest.mocked(uuidv7);

const entry = (localDate: string, valueKg: number, id = `w-${localDate}`): WeightEntry => ({
  id,
  localDate,
  valueKg,
});

let client: QueryClient;
let server: readonly WeightEntry[];

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

/** El estado de la mutación se avisa al observador en un temporizador: se espera dentro de `waitFor` para que no caiga fuera de `act`. */
async function settled(result: { current: { isPending: boolean } }) {
  await waitFor(() => {
    expect(result.current.isPending).toBe(false);
  });
}

afterEach(() => {
  onlineManager.setOnline(true);
});

beforeEach(() => {
  client = createTestQueryClient();
  jest.resetAllMocks();
  server = [entry('2026-12-01', 73)];
  repo.weightHistory.mockImplementation(() => Promise.resolve(server));
  repo.saveWeight.mockImplementation((input) => {
    server = sortWeightEntries([
      ...server.filter((item) => item.localDate !== input.localDate),
      { id: input.id, localDate: input.localDate, valueKg: input.valueKg },
    ]);
    return Promise.resolve();
  });
  newId.mockReturnValue('uuid-1');
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
});

describe('las claves del seguimiento', () => {
  it('llevan la cuenta: dos cuentas no comparten el historial ni la escritura', () => {
    expect(weightHistoryKey('cli-1')).toEqual(['tracking', 'cli-1', 'weight']);
    expect(weightHistoryKey('cli-2')).not.toEqual(weightHistoryKey('cli-1'));
    expect(saveWeightKey('cli-1')).toEqual(['tracking', 'cli-1', 'save-weight']);
  });
});

describe('useWeightHistory', () => {
  it('lee el historial de la cuenta con sesión', async () => {
    const { result } = await renderHook(() => useWeightHistory(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual([entry('2026-12-01', 73)]);
    });
    expect(repo.weightHistory).toHaveBeenCalledWith('cli-1');
    expect(client.getQueryData(weightHistoryKey('cli-1'))).toEqual([entry('2026-12-01', 73)]);
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.setState(LOADING_SESSION);

    const { result } = await renderHook(() => useWeightHistory(), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(result.current.data).toBeUndefined();
    expect(repo.weightHistory).not.toHaveBeenCalled();
  });

  it('un fallo de lectura se queda como error del hook', async () => {
    repo.weightHistory.mockRejectedValue(new AppError('server'));

    const { result } = await renderHook(() => useWeightHistory(), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
  });
});

describe('useSaveWeight', () => {
  const INPUT = { valueKg: 72.5, localDate: '2026-12-07' };

  it('guarda con el cliente, un UUIDv7 nuevo y la hora del dispositivo', async () => {
    const before = Date.now();
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);

    expect(repo.saveWeight).toHaveBeenCalledTimes(1);
    const sent = repo.saveWeight.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      clientId: 'cli-1',
      id: 'uuid-1',
      localDate: '2026-12-07',
      valueKg: 72.5,
    });
    const at = Date.parse(sent?.clientUpdatedAt ?? '');
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  it('cuando la promesa termina, el historial ya lleva el peso nuevo', async () => {
    const history = await renderHook(() => useWeightHistory(), { wrapper });
    await waitFor(() => {
      expect(history.result.current.data).toEqual([entry('2026-12-01', 73)]);
    });
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);

    expect(client.getQueryData<readonly WeightEntry[]>(weightHistoryKey('cli-1'))).toEqual([
      entry('2026-12-07', 72.5, 'uuid-1'),
      entry('2026-12-01', 73),
    ]);
  });

  it('NO relee el historial al terminar de guardar: el servidor aún no tiene el peso y lo pisaría', async () => {
    const history = await renderHook(() => useWeightHistory(), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    repo.weightHistory.mockClear();
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);

    expect(repo.weightHistory).not.toHaveBeenCalled();
    expect(client.getQueryData(weightHistoryKey('cli-1'))).toEqual([
      entry('2026-12-07', 72.5, 'uuid-1'),
      entry('2026-12-01', 73),
    ]);
  });

  it('el peso está en el historial en cuanto se toca guardar, sin esperar a que la escritura termine', async () => {
    const history = await renderHook(() => useWeightHistory(), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    let release!: () => void;
    repo.saveWeight.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    let saved!: Promise<void>;
    await act(async () => {
      saved = result.current.save(INPUT);
    });

    await waitFor(() => {
      expect(client.getQueryData(weightHistoryKey('cli-1'))).toEqual([
        entry('2026-12-07', 72.5, 'uuid-1'),
        entry('2026-12-01', 73),
      ]);
    });
    await act(async () => {
      release();
      await saved;
    });
    await settled(result);
  });

  it('corregir un día que ya tenía peso sustituye el valor y conserva el id de esa fila (no deja dos)', async () => {
    const history = await renderHook(() => useWeightHistory(), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    await act(async () => {
      await result.current.save({ valueKg: 74, localDate: '2026-12-01' });
    });
    await settled(result);

    expect(client.getQueryData(weightHistoryKey('cli-1'))).toEqual([entry('2026-12-01', 74)]);
  });

  it('un peso con un día intermedio queda en su sitio, del día más reciente al más antiguo', async () => {
    server = [entry('2026-12-08', 72), entry('2026-12-01', 73)];
    const history = await renderHook(() => useWeightHistory(), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    await act(async () => {
      await result.current.save({ valueKg: 72.8, localDate: '2026-12-05' });
    });
    await settled(result);

    expect(
      client
        .getQueryData<readonly WeightEntry[]>(weightHistoryKey('cli-1'))
        ?.map((e) => e.localDate),
    ).toEqual(['2026-12-08', '2026-12-05', '2026-12-01']);
  });

  it('una lectura del historial en curso que trae lo anterior no pisa el peso recién guardado', async () => {
    const history = await renderHook(() => useWeightHistory(), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    let release!: (value: readonly WeightEntry[]) => void;
    repo.weightHistory.mockImplementationOnce(
      () =>
        new Promise<readonly WeightEntry[]>((resolve) => {
          release = resolve;
        }),
    );
    await act(async () => {
      void client.invalidateQueries({ queryKey: weightHistoryKey('cli-1') });
    });
    await waitFor(() => {
      expect(repo.weightHistory).toHaveBeenCalledTimes(2);
    });
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    // Llega la lectura vieja (sin el peso) cuando ya está guardado: no debe quitarlo.
    await act(async () => {
      release([entry('2026-12-01', 73)]);
    });
    await waitFor(() => {
      expect(client.isFetching({ queryKey: weightHistoryKey('cli-1') })).toBe(0);
    });

    // Se mira la caché y no `result.current`: este se actualiza con retraso y daría por buena una caché ya pisada.
    expect(client.getQueryData(weightHistoryKey('cli-1'))).toEqual([
      entry('2026-12-07', 72.5, 'uuid-1'),
      entry('2026-12-01', 73),
    ]);
  });

  it('está ocupado mientras la escritura va en curso', async () => {
    let release!: () => void;
    repo.saveWeight.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });
    expect(result.current.isPending).toBe(false);

    let saved!: Promise<void>;
    await act(async () => {
      saved = result.current.save(INPUT);
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });

    await act(async () => {
      release();
      await saved;
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(false);
    });
  });

  it('si no se pudo guardar, lanza el mismo error, el historial vuelve a como estaba y no se relee', async () => {
    const history = await renderHook(() => useWeightHistory(), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    repo.weightHistory.mockClear();
    const failure = new AppError('local_storage');
    repo.saveWeight.mockRejectedValueOnce(failure);
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    let caught: unknown;
    await act(async () => {
      caught = await result.current.save(INPUT).catch((error: unknown) => error);
    });
    await settled(result);

    expect(caught).toBe(failure);
    expect(client.getQueryData(weightHistoryKey('cli-1'))).toEqual([entry('2026-12-01', 73)]);
    expect(repo.weightHistory).not.toHaveBeenCalled();
  });

  it('si no se pudo corregir un día que ya tenía peso, vuelve el que tenía (no lo pierde)', async () => {
    const history = await renderHook(() => useWeightHistory(), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    repo.saveWeight.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    await act(async () => {
      await result.current.save({ valueKg: 74, localDate: '2026-12-01' }).catch(() => undefined);
    });
    await settled(result);

    expect(client.getQueryData(weightHistoryKey('cli-1'))).toEqual([entry('2026-12-01', 73)]);
  });

  it('con el historial sin leer no inventa uno: ni al guardar ni, si falla, al deshacer', async () => {
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });
    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);
    expect(client.getQueryData(weightHistoryKey('cli-1'))).toBeUndefined();

    repo.saveWeight.mockRejectedValueOnce(new AppError('local_storage'));
    await act(async () => {
      await result.current.save(INPUT).catch(() => undefined);
    });
    await settled(result);
    expect(client.getQueryData(weightHistoryKey('cli-1'))).toBeUndefined();
  });

  it('si el historial llega MIENTRAS se guarda y la escritura falla, no quita el peso del servidor de ese día', async () => {
    let fail!: (error: unknown) => void;
    repo.saveWeight.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject;
        }),
    );
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });
    let saved!: Promise<void>;
    await act(async () => {
      saved = result.current.save(INPUT).catch(() => undefined);
    });
    // El historial llega ahora (no estaba al guardar) con un peso de ese día que viene del servidor.
    await act(async () => {
      client.setQueryData(weightHistoryKey('cli-1'), [entry('2026-12-07', 71, 'del-servidor')]);
    });

    await act(async () => {
      fail(new AppError('local_storage'));
      await saved;
    });
    await settled(result);

    expect(client.getQueryData(weightHistoryKey('cli-1'))).toEqual([
      entry('2026-12-07', 71, 'del-servidor'),
    ]);
  });

  it('un fallo sin red sale enseguida (no queda en pausa) y no se reintenta solo', async () => {
    repo.saveWeight.mockRejectedValue(new AppError('network'));
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    let caught: unknown;
    await act(async () => {
      caught = await result.current.save(INPUT).catch((error: unknown) => error);
    });

    expect(caught).toMatchObject({ code: 'network' });
    expect(repo.saveWeight).toHaveBeenCalledTimes(1);
    await settled(result);
  });

  it('sin red la escritura se intenta igualmente (no queda en pausa esperando la conexión)', async () => {
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);

    expect(repo.saveWeight).toHaveBeenCalledTimes(1);
  });

  it('sin sesión lanza `auth` y no escribe nada', async () => {
    useSessionStore.setState(LOADING_SESSION);
    const { result } = await renderHook(() => useSaveWeight(), { wrapper });

    let caught: unknown;
    await act(async () => {
      caught = await result.current.save(INPUT).catch((error: unknown) => error);
    });

    expect(caught).toMatchObject({ code: 'auth' });
    expect(repo.saveWeight).not.toHaveBeenCalled();
  });
});

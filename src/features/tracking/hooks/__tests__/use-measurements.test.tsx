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
import {
  sortMeasurementEntries,
  type MeasurementEntry,
  type MeasurementType,
} from '../../domain/measurements';
import {
  measurementHistoryKey,
  measurementsKey,
  saveMeasurementKey,
  weightHistoryKey,
} from '../tracking-keys';
import { useMeasurementHistory, useSaveMeasurement } from '../use-measurements';

jest.mock('../../data/body-measurements-repository', () => ({
  bodyMeasurementsRepository: { measurementHistory: jest.fn(), saveMeasurement: jest.fn() },
}));
jest.mock('@/core/utils/uuid', () => ({ uuidv7: jest.fn() }));

const repo = jest.mocked(bodyMeasurementsRepository);
const newId = jest.mocked(uuidv7);

const entry = (
  type: MeasurementType,
  localDate: string,
  value: number,
  id = `${type}-${localDate}`,
): MeasurementEntry => ({ id, type, localDate, value });

let client: QueryClient;
let server: readonly MeasurementEntry[];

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
  server = [entry('waist', '2026-12-01', 82), entry('hip', '2026-12-01', 96)];
  repo.measurementHistory.mockImplementation((_userId, type) =>
    Promise.resolve(server.filter((item) => item.type === type)),
  );
  repo.saveMeasurement.mockImplementation((input) => {
    server = sortMeasurementEntries([
      ...server.filter((item) => !(item.type === input.type && item.localDate === input.localDate)),
      { id: input.id, type: input.type, localDate: input.localDate, value: input.value },
    ]);
    return Promise.resolve();
  });
  newId.mockReturnValue('uuid-1');
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
});

describe('las claves de las medidas', () => {
  it('llevan la cuenta y el tipo: ni dos cuentas ni dos tipos comparten el historial', () => {
    expect(measurementsKey('cli-1')).toEqual(['tracking', 'cli-1', 'measurements']);
    expect(measurementHistoryKey('cli-1', 'waist')).toEqual([
      'tracking',
      'cli-1',
      'measurements',
      'waist',
    ]);
    expect(measurementHistoryKey('cli-2', 'waist')).not.toEqual(
      measurementHistoryKey('cli-1', 'waist'),
    );
    expect(measurementHistoryKey('cli-1', 'hip')).not.toEqual(
      measurementHistoryKey('cli-1', 'waist'),
    );
    expect(saveMeasurementKey('cli-1')).toEqual(['tracking', 'cli-1', 'save-measurement']);
  });

  it('la familia de las medidas no es la del peso (invalidar una no relee la otra)', () => {
    expect(weightHistoryKey('cli-1')).not.toEqual(measurementsKey('cli-1'));
    expect(measurementHistoryKey('cli-1', 'waist').slice(0, 3)).toEqual(measurementsKey('cli-1'));
  });
});

describe('useMeasurementHistory', () => {
  it('lee el historial del tipo pedido, de la cuenta con sesión', async () => {
    const { result } = await renderHook(() => useMeasurementHistory('hip'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual([entry('hip', '2026-12-01', 96)]);
    });
    expect(repo.measurementHistory).toHaveBeenCalledWith('cli-1', 'hip');
    expect(client.getQueryData(measurementHistoryKey('cli-1', 'hip'))).toEqual([
      entry('hip', '2026-12-01', 96),
    ]);
  });

  it('cambiar de tipo lee el otro y no enseña el del anterior', async () => {
    const { result, rerender } = await renderHook(
      (props: { type: MeasurementType }) => useMeasurementHistory(props.type),
      { wrapper, initialProps: { type: 'waist' } },
    );
    await waitFor(() => {
      expect(result.current.data).toEqual([entry('waist', '2026-12-01', 82)]);
    });

    await rerender({ type: 'chest' });

    await waitFor(() => {
      expect(result.current.data).toEqual([]);
    });
    expect(repo.measurementHistory).toHaveBeenLastCalledWith('cli-1', 'chest');
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.setState(LOADING_SESSION);

    const { result } = await renderHook(() => useMeasurementHistory('waist'), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(result.current.data).toBeUndefined();
    expect(repo.measurementHistory).not.toHaveBeenCalled();
  });

  it('un fallo de lectura se queda como error del hook', async () => {
    repo.measurementHistory.mockRejectedValue(new AppError('server'));

    const { result } = await renderHook(() => useMeasurementHistory('waist'), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
  });
});

describe('useSaveMeasurement', () => {
  const INPUT = { type: 'waist', value: 81.5, localDate: '2026-12-07' } as const;

  it('guarda con el cliente, el tipo, un UUIDv7 nuevo y la hora del dispositivo', async () => {
    const before = Date.now();
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);

    expect(repo.saveMeasurement).toHaveBeenCalledTimes(1);
    const sent = repo.saveMeasurement.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      clientId: 'cli-1',
      id: 'uuid-1',
      type: 'waist',
      localDate: '2026-12-07',
      value: 81.5,
    });
    const at = Date.parse(sent?.clientUpdatedAt ?? '');
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  it('cuando la promesa termina, el historial de ESE tipo ya lleva la medida nueva', async () => {
    const history = await renderHook(() => useMeasurementHistory('waist'), { wrapper });
    await waitFor(() => {
      expect(history.result.current.data).toEqual([entry('waist', '2026-12-01', 82)]);
    });
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);

    expect(
      client.getQueryData<readonly MeasurementEntry[]>(measurementHistoryKey('cli-1', 'waist')),
    ).toEqual([entry('waist', '2026-12-07', 81.5, 'uuid-1'), entry('waist', '2026-12-01', 82)]);
  });

  it('guardar un tipo actualiza el historial de ESE tipo (no siempre el de la cintura)', async () => {
    const hip = await renderHook(() => useMeasurementHistory('hip'), { wrapper });
    await waitFor(() => {
      expect(hip.result.current.data).toEqual([entry('hip', '2026-12-01', 96)]);
    });
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    await act(async () => {
      await result.current.save({ type: 'hip', value: 95.5, localDate: '2026-12-07' });
    });
    await settled(result);

    expect(
      client.getQueryData<readonly MeasurementEntry[]>(measurementHistoryKey('cli-1', 'hip')),
    ).toEqual([entry('hip', '2026-12-07', 95.5, 'uuid-1'), entry('hip', '2026-12-01', 96)]);
  });

  it('guardar un tipo no lee ni toca el historial de otro', async () => {
    const hip = await renderHook(() => useMeasurementHistory('hip'), { wrapper });
    await waitFor(() => {
      expect(hip.result.current.isSuccess).toBe(true);
    });
    repo.measurementHistory.mockClear();
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);

    expect(repo.measurementHistory).not.toHaveBeenCalled();
  });

  it('NO relee el historial al terminar de guardar: el servidor aún no tiene la medida y la pisaría', async () => {
    const history = await renderHook(() => useMeasurementHistory('waist'), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    repo.measurementHistory.mockClear();
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);

    expect(repo.measurementHistory).not.toHaveBeenCalled();
    expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toEqual([
      entry('waist', '2026-12-07', 81.5, 'uuid-1'),
      entry('waist', '2026-12-01', 82),
    ]);
  });

  it('la medida está en el historial de su tipo en cuanto se toca guardar, sin esperar a la escritura', async () => {
    const history = await renderHook(() => useMeasurementHistory('waist'), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    let release!: () => void;
    repo.saveMeasurement.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    let saved!: Promise<void>;
    await act(async () => {
      saved = result.current.save(INPUT);
    });

    await waitFor(() => {
      expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toEqual([
        entry('waist', '2026-12-07', 81.5, 'uuid-1'),
        entry('waist', '2026-12-01', 82),
      ]);
    });
    await act(async () => {
      release();
      await saved;
    });
    await settled(result);
  });

  it('corregir un día que ya tenía esa medida sustituye el valor y conserva su id; las de otro tipo no se tocan', async () => {
    const waist = await renderHook(() => useMeasurementHistory('waist'), { wrapper });
    const hip = await renderHook(() => useMeasurementHistory('hip'), { wrapper });
    await waitFor(() => {
      expect(waist.result.current.isSuccess).toBe(true);
      expect(hip.result.current.isSuccess).toBe(true);
    });
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    await act(async () => {
      await result.current.save({ type: 'waist', value: 80, localDate: '2026-12-01' });
    });
    await settled(result);

    expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toEqual([
      entry('waist', '2026-12-01', 80),
    ]);
    expect(client.getQueryData(measurementHistoryKey('cli-1', 'hip'))).toEqual([
      entry('hip', '2026-12-01', 96),
    ]);
  });

  it('una lectura del historial en curso que trae lo anterior no pisa la medida recién guardada', async () => {
    const history = await renderHook(() => useMeasurementHistory('waist'), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    let release!: (value: readonly MeasurementEntry[]) => void;
    repo.measurementHistory.mockImplementationOnce(
      () =>
        new Promise<readonly MeasurementEntry[]>((resolve) => {
          release = resolve;
        }),
    );
    await act(async () => {
      void client.invalidateQueries({ queryKey: measurementHistoryKey('cli-1', 'waist') });
    });
    await waitFor(() => {
      expect(repo.measurementHistory).toHaveBeenCalledTimes(2);
    });
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await act(async () => {
      release([entry('waist', '2026-12-01', 82)]);
    });
    await waitFor(() => {
      expect(client.isFetching({ queryKey: measurementHistoryKey('cli-1', 'waist') })).toBe(0);
    });

    // Se mira la caché y no `result.current`: este se actualiza con retraso y daría por buena una caché ya pisada.
    expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toEqual([
      entry('waist', '2026-12-07', 81.5, 'uuid-1'),
      entry('waist', '2026-12-01', 82),
    ]);
  });

  it('está ocupado mientras la escritura va en curso', async () => {
    let release!: () => void;
    repo.saveMeasurement.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });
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

  it('si no se pudo guardar, lanza el mismo error, el historial de ese tipo vuelve a como estaba y no se relee', async () => {
    const history = await renderHook(() => useMeasurementHistory('waist'), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    repo.measurementHistory.mockClear();
    const failure = new AppError('local_storage');
    repo.saveMeasurement.mockRejectedValueOnce(failure);
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    let caught: unknown;
    await act(async () => {
      caught = await result.current.save(INPUT).catch((error: unknown) => error);
    });
    await settled(result);

    expect(caught).toBe(failure);
    expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toEqual([
      entry('waist', '2026-12-01', 82),
    ]);
    expect(repo.measurementHistory).not.toHaveBeenCalled();
  });

  it('si no se pudo corregir un día que ya tenía medida, vuelve la que tenía (no la pierde)', async () => {
    const history = await renderHook(() => useMeasurementHistory('waist'), { wrapper });
    await waitFor(() => {
      expect(history.result.current.isSuccess).toBe(true);
    });
    repo.saveMeasurement.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    await act(async () => {
      await result.current
        .save({ type: 'waist', value: 80, localDate: '2026-12-01' })
        .catch(() => undefined);
    });
    await settled(result);

    expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toEqual([
      entry('waist', '2026-12-01', 82),
    ]);
  });

  it('con el historial de ese tipo sin leer no inventa uno: ni al guardar ni, si falla, al deshacer', async () => {
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });
    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);
    expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toBeUndefined();

    repo.saveMeasurement.mockRejectedValueOnce(new AppError('local_storage'));
    await act(async () => {
      await result.current.save(INPUT).catch(() => undefined);
    });
    await settled(result);
    expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toBeUndefined();
  });

  it('si el historial llega MIENTRAS se guarda y la escritura falla, no quita la medida del servidor de ese día', async () => {
    let fail!: (error: unknown) => void;
    repo.saveMeasurement.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject;
        }),
    );
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });
    let saved!: Promise<void>;
    await act(async () => {
      saved = result.current.save(INPUT).catch(() => undefined);
    });
    await act(async () => {
      client.setQueryData(measurementHistoryKey('cli-1', 'waist'), [
        entry('waist', '2026-12-07', 80, 'del-servidor'),
      ]);
    });

    await act(async () => {
      fail(new AppError('local_storage'));
      await saved;
    });
    await settled(result);

    expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toEqual([
      entry('waist', '2026-12-07', 80, 'del-servidor'),
    ]);
  });

  it('un fallo sin red sale enseguida (no queda en pausa) y no se reintenta solo', async () => {
    repo.saveMeasurement.mockRejectedValue(new AppError('network'));
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    let caught: unknown;
    await act(async () => {
      caught = await result.current.save(INPUT).catch((error: unknown) => error);
    });

    expect(caught).toMatchObject({ code: 'network' });
    expect(repo.saveMeasurement).toHaveBeenCalledTimes(1);
    await settled(result);
  });

  it('sin red la escritura se intenta igualmente (no queda en pausa esperando la conexión)', async () => {
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    await act(async () => {
      await result.current.save(INPUT);
    });
    await settled(result);

    expect(repo.saveMeasurement).toHaveBeenCalledTimes(1);
  });

  it('sin sesión lanza `auth` y no escribe nada', async () => {
    useSessionStore.setState(LOADING_SESSION);
    const { result } = await renderHook(() => useSaveMeasurement(), { wrapper });

    let caught: unknown;
    await act(async () => {
      caught = await result.current.save(INPUT).catch((error: unknown) => error);
    });

    expect(caught).toMatchObject({ code: 'auth' });
    expect(repo.saveMeasurement).not.toHaveBeenCalled();
  });
});

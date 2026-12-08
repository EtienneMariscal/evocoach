import type { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { bodyMeasurementsRepository } from '../../data/body-measurements-repository';
import type { MeasurementEntry } from '../../domain/measurements';
import type { WeightEntry } from '../../domain/weight';
import {
  clientMeasurementHistoryKey,
  clientTrackingKey,
  clientWeightKey,
  measurementHistoryKey,
  weightHistoryKey,
} from '../tracking-keys';
import { useClientMeasurementHistory, useClientWeightHistory } from '../use-client-tracking';

jest.mock('../../data/body-measurements-repository', () => ({
  bodyMeasurementsRepository: { weightHistory: jest.fn(), measurementHistory: jest.fn() },
}));

const repo = jest.mocked(bodyMeasurementsRepository);

let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const WEIGHTS: readonly WeightEntry[] = [{ id: 'w1', localDate: '2026-12-08', valueKg: 72.4 }];
const WAISTS: readonly MeasurementEntry[] = [
  { id: 'm1', type: 'waist', localDate: '2026-12-08', value: 81.5 },
];

beforeEach(() => {
  client = createTestQueryClient();
  repo.weightHistory.mockReset();
  repo.measurementHistory.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('las claves del seguimiento que lee el profesional (T5.10)', () => {
  it('llevan la familia, la cuenta del PROFESIONAL y el cliente', () => {
    expect(clientTrackingKey('pro-1', 'cli-1')).toEqual(['tracking', 'pro-1', 'client', 'cli-1']);
    expect(clientWeightKey('pro-1', 'cli-1')).toEqual([
      'tracking',
      'pro-1',
      'client',
      'cli-1',
      'weight',
    ]);
    expect(clientMeasurementHistoryKey('pro-1', 'cli-1', 'hip')).toEqual([
      'tracking',
      'pro-1',
      'client',
      'cli-1',
      'measurements',
      'hip',
    ]);
  });

  it('dos clientes, dos profesionales o dos tipos no comparten consulta', () => {
    expect(clientWeightKey('pro-1', 'cli-1')).not.toEqual(clientWeightKey('pro-1', 'cli-2'));
    expect(clientWeightKey('pro-1', 'cli-1')).not.toEqual(clientWeightKey('pro-2', 'cli-1'));
    expect(clientMeasurementHistoryKey('pro-1', 'cli-1', 'hip')).not.toEqual(
      clientMeasurementHistoryKey('pro-1', 'cli-1', 'waist'),
    );
  });

  it('todas cuelgan del prefijo del cliente, y ninguna es una clave de las del propio cliente', () => {
    const prefix = clientTrackingKey('pro-1', 'cli-1');
    expect(clientWeightKey('pro-1', 'cli-1').slice(0, prefix.length)).toEqual(prefix);
    expect(clientMeasurementHistoryKey('pro-1', 'cli-1', 'arm').slice(0, prefix.length)).toEqual(
      prefix,
    );
    // Invalidar lo del propio cliente (`['tracking', cuenta, 'weight' | 'measurements']`) no toca lo que lee su profesional.
    expect(clientWeightKey('pro-1', 'cli-1').slice(0, 3)).not.toEqual(weightHistoryKey('pro-1'));
    expect(clientMeasurementHistoryKey('pro-1', 'cli-1', 'arm').slice(0, 3)).not.toEqual(
      measurementHistoryKey('pro-1', 'arm').slice(0, 3),
    );
  });
});

describe('useClientWeightHistory', () => {
  it('pide el peso del CLIENTE (no el de la sesión) y lo deja en la clave del profesional', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.weightHistory.mockResolvedValue(WEIGHTS);

    const { result } = await renderHook(() => useClientWeightHistory('cli-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(WEIGHTS);
    });
    expect(repo.weightHistory).toHaveBeenCalledWith('cli-1');
    expect(client.getQueryData(clientWeightKey('pro-1', 'cli-1'))).toEqual(WEIGHTS);
    // Nada en la clave del propio cliente: lo ajeno no se mezcla con lo propio.
    expect(client.getQueryData(weightHistoryKey('cli-1'))).toBeUndefined();
    expect(client.getQueryData(weightHistoryKey('pro-1'))).toBeUndefined();
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    await renderHook(() => useClientWeightHistory('cli-1'), { wrapper });

    expect(repo.weightHistory).not.toHaveBeenCalled();
  });

  it('el fallo de la lectura sale tal cual, sin datos', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    const failure = new Error('forbidden');
    repo.weightHistory.mockRejectedValue(failure);

    const { result } = await renderHook(() => useClientWeightHistory('cli-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.error).toBe(failure);
    });
    expect(result.current.data).toBeUndefined();
  });
});

describe('useClientMeasurementHistory', () => {
  it('pide ese tipo de medida del CLIENTE y lo deja en la clave del profesional', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.measurementHistory.mockResolvedValue(WAISTS);

    const { result } = await renderHook(() => useClientMeasurementHistory('cli-1', 'waist'), {
      wrapper,
    });

    await waitFor(() => {
      expect(result.current.data).toEqual(WAISTS);
    });
    expect(repo.measurementHistory).toHaveBeenCalledWith('cli-1', 'waist');
    expect(client.getQueryData(clientMeasurementHistoryKey('pro-1', 'cli-1', 'waist'))).toEqual(
      WAISTS,
    );
    expect(client.getQueryData(measurementHistoryKey('cli-1', 'waist'))).toBeUndefined();
  });

  it('cambiar de tipo es otra consulta, con su propia clave', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.measurementHistory.mockResolvedValue(WAISTS);
    const { result, rerender } = await renderHook(
      ({ type }: { type: 'waist' | 'hip' }) => useClientMeasurementHistory('cli-1', type),
      { wrapper, initialProps: { type: 'waist' } },
    );
    await waitFor(() => {
      expect(result.current.data).toEqual(WAISTS);
    });

    repo.measurementHistory.mockResolvedValue([]);
    await rerender({ type: 'hip' });

    await waitFor(() => {
      expect(repo.measurementHistory).toHaveBeenCalledWith('cli-1', 'hip');
    });
    expect(client.getQueryData(clientMeasurementHistoryKey('pro-1', 'cli-1', 'waist'))).toEqual(
      WAISTS,
    );
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    await renderHook(() => useClientMeasurementHistory('cli-1', 'waist'), { wrapper });

    expect(repo.measurementHistory).not.toHaveBeenCalled();
  });
});

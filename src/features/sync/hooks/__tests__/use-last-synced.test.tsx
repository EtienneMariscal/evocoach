import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import type { SnapshotMeta } from '../../domain/snapshot';
import { snapshotMetaKey } from '../prefetch-snapshot';
import { useLastSynced } from '../use-last-synced';

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const META: SnapshotMeta = {
  fetchedAt: '2026-12-11T16:34:00.000Z',
  from: '2026-12-04',
  to: '2026-12-18',
  plans: { diet: { id: 'd1', version: 1 }, routine: null },
};

beforeEach(() => {
  client = createTestQueryClient();
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
});

describe('useLastSynced', () => {
  it('sin nada guardado, null', async () => {
    const { result } = await renderHook(() => useLastSynced(), { wrapper });
    expect(result.current).toBeNull();
  });

  it('da el instante de la última lectura del snapshot de ESTA cuenta', async () => {
    client.setQueryData(snapshotMetaKey('cli-1'), META);
    client.setQueryData(snapshotMetaKey('cli-2'), {
      ...META,
      fetchedAt: '2026-01-01T00:00:00.000Z',
    });
    const { result } = await renderHook(() => useLastSynced(), { wrapper });
    expect(result.current?.toISOString()).toBe('2026-12-11T16:34:00.000Z');
  });

  it('mientras no cambia lo guardado, da la MISMA fecha en cada pintado (nadie recalcula por gusto)', async () => {
    client.setQueryData(snapshotMetaKey('cli-1'), META);
    const { result, rerender } = await renderHook(() => useLastSynced(), { wrapper });
    const before = result.current;
    expect(before).not.toBeNull();

    await rerender({});
    await rerender({});

    expect(result.current).toBe(before);
  });

  it('se actualiza cuando se lee un snapshot nuevo', async () => {
    const { result } = await renderHook(() => useLastSynced(), { wrapper });
    expect(result.current).toBeNull();

    await act(async () => {
      client.setQueryData(snapshotMetaKey('cli-1'), META);
    });
    await waitFor(() => {
      expect(result.current?.toISOString()).toBe('2026-12-11T16:34:00.000Z');
    });

    await act(async () => {
      client.setQueryData(snapshotMetaKey('cli-1'), {
        ...META,
        fetchedAt: '2026-12-12T08:00:00.000Z',
      });
    });
    await waitFor(() => {
      expect(result.current?.toISOString()).toBe('2026-12-12T08:00:00.000Z');
    });
  });

  it('lo guardado que no se entiende (otra versión, disco dañado) es como no tener nada', async () => {
    client.setQueryData(snapshotMetaKey('cli-1'), { fetchedAt: 123 });
    const { result } = await renderHook(() => useLastSynced(), { wrapper });
    expect(result.current).toBeNull();
  });

  it('una fecha que no es una fecha es como no tener nada', async () => {
    client.setQueryData(snapshotMetaKey('cli-1'), { ...META, fetchedAt: 'ayer' });
    const { result } = await renderHook(() => useLastSynced(), { wrapper });
    expect(result.current).toBeNull();
  });

  it('al invalidar las consultas de la cuenta (la cola se vacía) no intenta pedirla: conserva el dato', async () => {
    client.setQueryData(snapshotMetaKey('cli-1'), META);
    const { result } = await renderHook(() => useLastSynced(), { wrapper });

    await act(async () => {
      await client.invalidateQueries({ predicate: (query) => query.queryKey[1] === 'cli-1' });
    });

    expect(result.current?.toISOString()).toBe('2026-12-11T16:34:00.000Z');
    const query = client.getQueryCache().find({ queryKey: snapshotMetaKey('cli-1') });
    expect(query?.state.status).toBe('success');
    expect(query?.state.error).toBeNull();
    expect(query?.state.fetchStatus).toBe('idle');
  });

  it('sin cuenta con sesión, null', async () => {
    useSessionStore.getState().applySession(null);
    client.setQueryData(snapshotMetaKey('cli-1'), META);
    const { result } = await renderHook(() => useLastSynced(), { wrapper });
    expect(result.current).toBeNull();
  });
});

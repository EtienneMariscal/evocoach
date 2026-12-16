import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import snapshotSample from '@contracts/__tests__/fixtures/client-snapshot.json';
import { clientSnapshotSchema } from '@contracts/sync';

import { AppError } from '@/core/errors';
import { hasPendingSyncWrites } from '@/core/offline';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { clientCheckinRepository } from '../../data/client-checkin-repository';
import type { PendingCheckin } from '../../domain/pending-checkin';
import { pendingCheckinKey } from '../use-checkins';
import {
  seedPendingCheckin,
  usePendingCheckin,
  useRefreshPendingCheckinOnFocus,
} from '../use-pending-checkin';

jest.mock('@/core/offline', () => ({
  ...jest.requireActual<object>('@/core/offline'),
  hasPendingSyncWrites: jest.fn(),
}));
const pendingWrites = jest.mocked(hasPendingSyncWrites);

jest.mock('../../data/client-checkin-repository', () => ({
  clientCheckinRepository: { pending: jest.fn(), submit: jest.fn() },
}));
const repo = jest.mocked(clientCheckinRepository);

// `useFocusEffect` apunta su función en cada render: la prueba la llama a mano para simular que la pestaña recupera el foco.
const mockFocusCallbacks: (() => void)[] = [];
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void) => {
    mockFocusCallbacks.push(callback);
  },
}));
const focus = () => {
  mockFocusCallbacks[mockFocusCallbacks.length - 1]?.();
};

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const CHECKIN: PendingCheckin = {
  id: 'c-1',
  dueOn: '2026-12-14',
  templateId: 't-1',
  questions: [
    {
      id: 'q-1',
      templateId: 't-1',
      position: 0,
      type: 'scale',
      label: 'Energía',
      help: null,
      required: true,
      config: {},
    },
  ],
};

beforeEach(() => {
  client = createTestQueryClient();
  repo.pending.mockReset();
  pendingWrites.mockReset().mockResolvedValue(false);
  mockFocusCallbacks.length = 0;
  useSessionStore.setState(LOADING_SESSION);
});

afterEach(() => {
  onlineManager.setOnline(true);
  resetLogSinks();
});

describe('pendingCheckinKey', () => {
  it('cuelga de la familia de check-ins de la cuenta', () => {
    expect(pendingCheckinKey('cli-1')).toEqual(['checkins', 'cli-1', 'pending']);
    expect(pendingCheckinKey('cli-1')).not.toEqual(pendingCheckinKey('cli-2'));
  });
});

describe('usePendingCheckin', () => {
  it('sin sesión no pide nada', async () => {
    await renderHook(() => usePendingCheckin(), { wrapper });

    expect(repo.pending).not.toHaveBeenCalled();
  });

  it('lee el check-in pendiente del cliente', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.pending.mockResolvedValue(CHECKIN);

    const { result } = await renderHook(() => usePendingCheckin(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(CHECKIN);
    });
    expect(repo.pending).toHaveBeenCalledWith('cli-1');
    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toEqual(CHECKIN);
  });

  it('sin check-in pendiente el dato es `null`, no «sin datos»', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.pending.mockResolvedValue(null);

    const { result } = await renderHook(() => usePendingCheckin(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toBeNull();
    });
  });

  it('un fallo de la lectura llega como error de la consulta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.pending.mockRejectedValue(new AppError('server'));

    const { result } = await renderHook(() => usePendingCheckin(), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
  });

  describe('con escrituras sin enviar', () => {
    it('lo que ya está en la caché manda: no se vuelve a leer (el servidor aún lo tiene pendiente)', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
      client.setQueryData(pendingCheckinKey('cli-1'), null);
      pendingWrites.mockResolvedValue(true);
      repo.pending.mockResolvedValue(CHECKIN);

      const { result } = await renderHook(() => usePendingCheckin(), { wrapper });
      await waitFor(() => {
        expect(result.current.isFetching).toBe(false);
      });
      await act(async () => {
        await client.invalidateQueries({ queryKey: pendingCheckinKey('cli-1') });
        // El aviso a la pantalla se reparte en un temporizador de 0 ms: se deja pasar dentro del `act`.
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(pendingWrites).toHaveBeenCalledWith('cli-1');
      expect(repo.pending).not.toHaveBeenCalled();
      expect(client.getQueryData(pendingCheckinKey('cli-1'))).toBeNull();
    });

    it('sin nada en la caché se lee del servidor aunque haya algo pendiente', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
      pendingWrites.mockResolvedValue(true);
      repo.pending.mockResolvedValue(CHECKIN);

      const { result } = await renderHook(() => usePendingCheckin(), { wrapper });

      await waitFor(() => {
        expect(result.current.data).toEqual(CHECKIN);
      });
      expect(repo.pending).toHaveBeenCalledTimes(1);
    });
  });

  it('con la cola vacía se relee del servidor y manda lo que diga', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    client.setQueryData(pendingCheckinKey('cli-1'), CHECKIN);
    pendingWrites.mockResolvedValue(false);
    repo.pending.mockResolvedValue(null);

    const { result } = await renderHook(() => usePendingCheckin(), { wrapper });
    await waitFor(() => {
      expect(result.current.data).toBeNull();
    });
    expect(repo.pending).toHaveBeenCalledTimes(1);
  });
});

describe('useRefreshPendingCheckinOnFocus', () => {
  const useBoth = () => {
    const query = usePendingCheckin();
    useRefreshPendingCheckinOnFocus();
    return query;
  };

  it('al recuperar el foco vuelve a leer el check-in (el job pudo crear uno mientras tanto)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.pending.mockResolvedValue(null);
    const { result } = await renderHook(useBoth, { wrapper });
    await waitFor(() => {
      expect(result.current.data).toBeNull();
    });
    expect(repo.pending).toHaveBeenCalledTimes(1);

    repo.pending.mockResolvedValue(CHECKIN);
    await act(async () => {
      focus();
    });

    await waitFor(() => {
      expect(result.current.data).toEqual(CHECKIN);
    });
    expect(repo.pending).toHaveBeenCalledTimes(2);
  });

  it('si ya hay una lectura en curso (con datos en pantalla) no la reinicia', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.pending.mockResolvedValueOnce(CHECKIN);
    const { result } = await renderHook(useBoth, { wrapper });
    await waitFor(() => {
      expect(result.current.data).toEqual(CHECKIN);
    });
    let finish: (value: PendingCheckin | null) => void = () => undefined;
    repo.pending.mockReturnValue(
      new Promise<PendingCheckin | null>((resolve) => {
        finish = resolve;
      }),
    );

    // El primer foco empieza una lectura nueva y el segundo, con esa aún en curso, no la cancela ni empieza otra.
    await act(async () => {
      focus();
    });
    await act(async () => {
      focus();
    });
    await act(async () => {
      finish(null);
    });

    await waitFor(() => {
      expect(result.current.data).toBeNull();
    });
    expect(repo.pending).toHaveBeenCalledTimes(2);
  });

  it('sin sesión no lee nada', async () => {
    await renderHook(useBoth, { wrapper });

    await act(async () => {
      focus();
    });

    expect(repo.pending).not.toHaveBeenCalled();
  });
});

describe('seedPendingCheckin', () => {
  const snapshot = clientSnapshotSchema.parse(snapshotSample);

  it('pone en la caché el check-in del snapshot, con sus preguntas', () => {
    const seeded = seedPendingCheckin(client, 'cli-1', snapshot, Date.now() - 1000);

    expect(seeded).toBe(true);
    const data = client.getQueryData<PendingCheckin | null>(pendingCheckinKey('cli-1'));
    expect(data?.id).toBe(snapshot.checkin?.id);
    expect(data?.questions).toHaveLength(6);
  });

  it('un snapshot sin check-in pendiente siembra «ninguno» (`null`)', () => {
    client.setQueryData(pendingCheckinKey('cli-1'), CHECKIN);

    const seeded = seedPendingCheckin(client, 'cli-1', { checkin: null }, Date.now() + 1000);

    expect(seeded).toBe(true);
    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toBeNull();
  });

  it('no pisa una consulta leída después de empezar a pedir el snapshot', () => {
    client.setQueryData(pendingCheckinKey('cli-1'), CHECKIN);
    const readAfter = Date.now() - 1000;

    const seeded = seedPendingCheckin(client, 'cli-1', { checkin: null }, readAfter);

    expect(seeded).toBe(false);
    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toEqual(CHECKIN);
  });

  it('una lectura justo en el instante en que se empezó a pedir el snapshot tampoco se pisa', () => {
    client.setQueryData(pendingCheckinKey('cli-1'), CHECKIN, { updatedAt: 5_000 });

    const seeded = seedPendingCheckin(client, 'cli-1', { checkin: null }, 5_000);

    expect(seeded).toBe(false);
    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toEqual(CHECKIN);
  });

  it('sí pisa una lectura anterior al momento en que se pidió el snapshot', () => {
    client.setQueryData(pendingCheckinKey('cli-1'), CHECKIN, { updatedAt: Date.now() - 60_000 });

    const seeded = seedPendingCheckin(client, 'cli-1', { checkin: null }, Date.now());

    expect(seeded).toBe(true);
    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toBeNull();
  });

  it('un check-in que no se entiende no se siembra y se registra sin su contenido', () => {
    const records: LogRecord[] = [];
    addLogSink((record) => records.push(record));
    const broken = clientSnapshotSchema.parse({
      ...snapshotSample,
      checkin: {
        ...snapshotSample.checkin,
        questions: [{ ...snapshotSample.checkin.questions[1], config: { min: 'treinta' } }],
      },
    });

    const seeded = seedPendingCheckin(client, 'cli-1', broken, Date.now());

    expect(seeded).toBe(false);
    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toBeUndefined();
    expect(records.map((record) => record.event)).toEqual(['checkins.seed_failed']);
    expect(JSON.stringify(records)).not.toContain('treinta');
  });
});

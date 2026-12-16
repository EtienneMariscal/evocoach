import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { checkinRecordsRepository } from '../../data/checkin-records-repository';
import type { CheckinDetail, CheckinRecord, InboxItem } from '../../domain/records';
import {
  useCheckinInbox,
  useCheckinRecord,
  useClientCheckins,
  useMyCheckins,
  useRefreshMyCheckinsOnFocus,
  useReviewCheckin,
} from '../use-checkin-records';
import { checkinInboxKey, checkinRecordKey, checkinsKey, clientCheckinsKey } from '../use-checkins';

jest.mock('../../data/checkin-records-repository', () => ({
  checkinRecordsRepository: {
    inbox: jest.fn(),
    forClient: jest.fn(),
    read: jest.fn(),
    review: jest.fn(),
  },
}));
const repo = jest.mocked(checkinRecordsRepository);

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

const RECORD: CheckinRecord = {
  id: 'c-1',
  clientId: 'cli-1',
  dueOn: '2026-12-07',
  status: 'submitted',
  submittedAt: '2026-12-08T10:00:00+00:00',
  reviewedAt: null,
  feedback: null,
};
const ITEM: InboxItem = { ...RECORD, clientName: 'Eva' };
const DETAIL: CheckinDetail = { ...ITEM, answers: [] };

beforeEach(() => {
  client = createTestQueryClient();
  for (const fn of Object.values(repo)) {
    fn.mockReset();
  }
  mockFocusCallbacks.length = 0;
  useSessionStore.setState(LOADING_SESSION);
});

describe('las claves', () => {
  it('cuelgan de la familia de check-ins de la cuenta, así una invalidación los alcanza todos', () => {
    expect(checkinInboxKey('pro-1')).toEqual(['checkins', 'pro-1', 'inbox']);
    expect(clientCheckinsKey('pro-1', 'cli-1')).toEqual(['checkins', 'pro-1', 'records', 'cli-1']);
    expect(checkinRecordKey('pro-1', 'c-1')).toEqual(['checkins', 'pro-1', 'record', 'c-1']);
    for (const key of [
      checkinInboxKey('pro-1'),
      clientCheckinsKey('pro-1', 'cli-1'),
      checkinRecordKey('pro-1', 'c-1'),
    ]) {
      expect(key.slice(0, checkinsKey('pro-1').length)).toEqual([...checkinsKey('pro-1')]);
    }
  });

  it('no se mezclan entre cuentas ni entre clientes', () => {
    expect(checkinInboxKey('pro-1')).not.toEqual(checkinInboxKey('pro-2'));
    expect(clientCheckinsKey('pro-1', 'cli-1')).not.toEqual(clientCheckinsKey('pro-1', 'cli-2'));
    expect(checkinRecordKey('pro-1', 'c-1')).not.toEqual(checkinRecordKey('pro-1', 'c-2'));
  });
});

describe('useCheckinInbox', () => {
  it('sin sesión no pide nada', async () => {
    await renderHook(() => useCheckinInbox(), { wrapper });
    expect(repo.inbox).not.toHaveBeenCalled();
  });

  it('lee la bandeja del profesional', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.inbox.mockResolvedValue([ITEM]);

    const { result } = await renderHook(() => useCheckinInbox(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual([ITEM]);
    });
    expect(client.getQueryData(checkinInboxKey('pro-1'))).toEqual([ITEM]);
  });

  it('un fallo llega como error de la consulta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.inbox.mockRejectedValue(new AppError('server'));

    const { result } = await renderHook(() => useCheckinInbox(), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
  });
});

describe('useClientCheckins', () => {
  it('sin sesión no pide nada', async () => {
    await renderHook(() => useClientCheckins('cli-1'), { wrapper });
    expect(repo.forClient).not.toHaveBeenCalled();
  });

  it('lee los check-ins de ESE cliente, con su propia clave', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.forClient.mockResolvedValue([RECORD]);

    const { result } = await renderHook(() => useClientCheckins('cli-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual([RECORD]);
    });
    expect(repo.forClient).toHaveBeenCalledWith('cli-1');
    expect(client.getQueryData(clientCheckinsKey('pro-1', 'cli-1'))).toEqual([RECORD]);
    expect(client.getQueryData(clientCheckinsKey('pro-1', 'cli-2'))).toBeUndefined();
  });
});

describe('useMyCheckins', () => {
  it('sin sesión no pide nada', async () => {
    await renderHook(() => useMyCheckins(), { wrapper });
    expect(repo.forClient).not.toHaveBeenCalled();
  });

  it('lee los check-ins del propio cliente con su id', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.forClient.mockResolvedValue([RECORD]);

    const { result } = await renderHook(() => useMyCheckins(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual([RECORD]);
    });
    expect(repo.forClient).toHaveBeenCalledWith('cli-1');
    expect(client.getQueryData(clientCheckinsKey('cli-1', 'cli-1'))).toEqual([RECORD]);
  });
});

describe('useRefreshMyCheckinsOnFocus', () => {
  it('al recuperar el foco vuelve a leer el historial', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.forClient.mockResolvedValue([RECORD]);
    const { result } = await renderHook(
      () => {
        useRefreshMyCheckinsOnFocus();
        return useMyCheckins();
      },
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.data).toEqual([RECORD]);
    });
    expect(repo.forClient).toHaveBeenCalledTimes(1);

    repo.forClient.mockResolvedValue([{ ...RECORD, status: 'reviewed', feedback: 'Bien' }]);
    await act(async () => {
      focus();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await waitFor(() => {
      expect(result.current.data?.[0]?.feedback).toBe('Bien');
    });
    expect(repo.forClient).toHaveBeenCalledTimes(2);
  });

  it('con datos en pantalla, si ya hay una relectura en curso al recuperar el foco, no la reinicia', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.forClient.mockResolvedValueOnce([RECORD]);
    const { result } = await renderHook(
      () => {
        useRefreshMyCheckinsOnFocus();
        return useMyCheckins();
      },
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.data).toEqual([RECORD]);
    });
    expect(repo.forClient).toHaveBeenCalledTimes(1);

    // La relectura del primer foco se queda esperando: el segundo foco no debe lanzar otra.
    let resolveRead: (records: CheckinRecord[]) => void = () => undefined;
    repo.forClient.mockImplementation(
      () =>
        new Promise<CheckinRecord[]>((resolve) => {
          resolveRead = resolve;
        }),
    );
    await act(async () => {
      focus();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(repo.forClient).toHaveBeenCalledTimes(2);
    await act(async () => {
      focus();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(repo.forClient).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveRead([{ ...RECORD, status: 'reviewed', feedback: 'Bien' }]);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(result.current.data?.[0]?.feedback).toBe('Bien');
    });
    expect(repo.forClient).toHaveBeenCalledTimes(2);
  });

  it('sin sesión no hace nada', async () => {
    await renderHook(() => useRefreshMyCheckinsOnFocus(), { wrapper });
    await act(async () => {
      focus();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(repo.forClient).not.toHaveBeenCalled();
  });
});

describe('useCheckinRecord', () => {
  it('sin sesión no pide nada', async () => {
    await renderHook(() => useCheckinRecord('c-1'), { wrapper });
    expect(repo.read).not.toHaveBeenCalled();
  });

  it('lee un check-in con su propia clave', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.read.mockResolvedValue(DETAIL);

    const { result } = await renderHook(() => useCheckinRecord('c-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(DETAIL);
    });
    expect(repo.read).toHaveBeenCalledWith('c-1');
    expect(client.getQueryData(checkinRecordKey('pro-1', 'c-1'))).toEqual(DETAIL);
  });

  it('uno que ya no se ve es `null`, no «sin datos»', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.read.mockResolvedValue(null);

    const { result } = await renderHook(() => useCheckinRecord('c-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toBeNull();
    });
  });
});

describe('useReviewCheckin', () => {
  it('sin sesión falla con auth y no llama al repositorio', async () => {
    const { result } = await renderHook(() => useReviewCheckin('c-1'), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync('Bien')).rejects.toMatchObject({ code: 'auth' });
    });
    expect(repo.review).not.toHaveBeenCalled();
  });

  it('revisa con el comentario y relee todo lo de check-ins de la cuenta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.review.mockResolvedValue(undefined);
    repo.inbox.mockResolvedValue([ITEM]);
    const inbox = await renderHook(() => useCheckinInbox(), { wrapper });
    await waitFor(() => {
      expect(inbox.result.current.data).toEqual([ITEM]);
    });
    repo.inbox.mockResolvedValue([]);
    const { result } = await renderHook(() => useReviewCheckin('c-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync('Buen trabajo');
    });

    expect(repo.review).toHaveBeenCalledWith('c-1', 'Buen trabajo');
    await waitFor(() => {
      expect(inbox.result.current.data).toEqual([]);
    });
  });

  it('sin comentario manda null', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.review.mockResolvedValue(undefined);
    const { result } = await renderHook(() => useReviewCheckin('c-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(null);
    });

    expect(repo.review).toHaveBeenCalledWith('c-1', null);
  });

  it('si falla, el error llega a quien llama y también se relee (otro dispositivo pudo revisarlo antes)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.review.mockRejectedValue(new AppError('conflict'));
    repo.read.mockResolvedValue(DETAIL);
    const record = await renderHook(() => useCheckinRecord('c-1'), { wrapper });
    await waitFor(() => {
      expect(record.result.current.data).toEqual(DETAIL);
    });
    repo.read.mockResolvedValue({ ...DETAIL, status: 'reviewed', feedback: 'Ya' });
    const { result } = await renderHook(() => useReviewCheckin('c-1'), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync('Bien')).rejects.toMatchObject({ code: 'conflict' });
    });

    await waitFor(() => {
      expect(record.result.current.data?.status).toBe('reviewed');
    });
  });
});

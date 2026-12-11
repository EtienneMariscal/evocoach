import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Alert, type AlertButton } from 'react-native';

import '@/core/i18n';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { setActiveSyncSession } from '@/core/offline';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { failureOf } from '@/testing/outbox-fixtures';
import { startTestSyncSession, type TestSyncSession } from '@/testing/test-sync-session';

import { usePendingSyncActions } from '../use-pending-sync-actions';

const forbidden = failureOf('forbidden', { code: '42501', status: 403 });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const started: TestSyncSession[] = [];
async function openSession(): Promise<TestSyncSession> {
  const test = await startTestSyncSession();
  started.push(test);
  setActiveSyncSession(test.session);
  return test;
}

/** Una escritura rechazada para siempre, ya en la cola. */
async function withFailedRow(test: TestSyncSession, id = 'a'): Promise<void> {
  test.send.mockRejectedValue(forbidden);
  await test.session.enqueue(test.input(id));
  await waitFor(async () => {
    expect((await test.session.repository.get(id))?.status).toBe('failed');
  });
}

/** Responde a la confirmación del `Alert`: el botón que se pida (por su texto). */
function answerAlert(buttonText: string) {
  return jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.find((button: AlertButton) => button.text === buttonText)?.onPress?.();
  });
}

const toastKey = (): string | undefined => useToastStore.getState().toast?.messageKey;

const records: LogRecord[] = [];
beforeEach(() => {
  client = createTestQueryClient();
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  useToastStore.setState({ toast: null });
  records.length = 0;
  addLogSink((record) => records.push(record));
});
afterEach(async () => {
  jest.restoreAllMocks();
  resetLogSinks();
  setActiveSyncSession(null);
  await Promise.all(started.splice(0).map((test) => test.session.stop().catch(() => undefined)));
});

describe('sin sesión de sincronización', () => {
  it('cada acción avisa con local_storage y no hace nada más', async () => {
    const alert = answerAlert('Descartar');
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.syncNow();
    });
    expect(toastKey()).toBe('errors:local_storage');
    useToastStore.setState({ toast: null });

    await act(async () => {
      await result.current.retry('a');
    });
    expect(toastKey()).toBe('errors:local_storage');
    useToastStore.setState({ toast: null });

    await act(async () => {
      await result.current.discard('a');
    });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(toastKey()).toBe('errors:local_storage');
    expect(result.current.busy).toBeNull();
  });

  it('sin cuenta con sesión tampoco hace nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });
    await act(async () => {
      await result.current.syncNow();
    });
    expect(toastKey()).toBe('errors:local_storage');
  });
});

describe('retry', () => {
  it('devuelve la fila a la cola y la manda enviar', async () => {
    const test = await openSession();
    await withFailedRow(test);
    test.send.mockResolvedValue(undefined);
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.retry('a');
    });

    await waitFor(async () => {
      expect(await test.session.repository.list()).toEqual([]);
    });
    expect(toastKey()).toBeUndefined();
    expect(result.current.busy).toBeNull();
  });

  it('si la fila ya no está rechazada (o ya no existe) no avisa de nada: la lista se actualiza sola', async () => {
    const test = await openSession();
    test.send.mockRejectedValue(failureOf('network'));
    await test.session.enqueue(test.input('a'));
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.retry('a');
      await result.current.retry('nada');
    });

    expect(toastKey()).toBeUndefined();
    expect(await test.session.repository.get('a')).toMatchObject({ status: 'pending' });
  });

  it('si falla el disco avisa con el texto de su código y lo registra sin datos', async () => {
    const test = await openSession();
    await withFailedRow(test);
    jest.spyOn(test.session, 'retry').mockRejectedValue(failureOf('local_storage'));
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.retry('a');
    });

    expect(toastKey()).toBe('errors:local_storage');
    expect(records.some((record) => record.event === 'sync.pending_action_failed')).toBe(true);
    expect(result.current.busy).toBeNull();
  });
});

describe('syncNow', () => {
  it('con red envía lo que haya y no avisa de nada', async () => {
    const test = await openSession();
    test.send.mockRejectedValue(failureOf('server', { status: 500 }));
    await test.session.enqueue(test.input('a'));
    await waitFor(async () => {
      expect((await test.session.repository.get('a'))?.attempts).toBe(1);
    });
    test.send.mockResolvedValue(undefined);
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.syncNow();
    });

    expect(await test.session.repository.list()).toEqual([]);
    expect(toastKey()).toBeUndefined();
  });

  it('sin conexión avisa de que no hay red', async () => {
    const test = await openSession();
    test.send.mockRejectedValue(failureOf('network'));
    await test.session.enqueue(test.input('a'));
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.syncNow();
    });

    expect(toastKey()).toBe('errors:network');
  });

  it('si el motor no pudo con el almacenamiento local, avisa con local_storage', async () => {
    const test = await openSession();
    jest.spyOn(test.session, 'syncNow').mockResolvedValue({
      outcome: 'error',
      sent: 0,
      retried: 0,
      failed: 0,
    });
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.syncNow();
    });

    expect(toastKey()).toBe('errors:local_storage');
  });

  it('con la sesión caducada no avisa: la pantalla ya lo dice', async () => {
    const test = await openSession();
    jest.spyOn(test.session, 'syncNow').mockResolvedValue({
      outcome: 'paused',
      sent: 0,
      retried: 0,
      failed: 0,
    });
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.syncNow();
    });

    expect(toastKey()).toBeUndefined();
  });

  it('mientras envía está ocupado («sync») y no admite otra acción a la vez', async () => {
    const test = await openSession();
    let finish: () => void = () => undefined;
    const syncNow = jest.spyOn(test.session, 'syncNow').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => {
            resolve({ outcome: 'idle', sent: 0, retried: 0, failed: 0 });
          };
        }),
    );
    const retry = jest.spyOn(test.session, 'retry');
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    let first: Promise<void> = Promise.resolve();
    await act(async () => {
      first = result.current.syncNow();
    });
    expect(result.current.busy).toBe('sync');

    await act(async () => {
      await result.current.syncNow();
      await result.current.retry('a');
    });
    expect(syncNow).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();

    await act(async () => {
      finish();
      await first;
    });
    expect(result.current.busy).toBeNull();
  });
});

describe('una acción tras otra', () => {
  it('cuando una termina, la siguiente se hace (el cerrojo se suelta)', async () => {
    const test = await openSession();
    const syncNow = jest.spyOn(test.session, 'syncNow').mockResolvedValue({
      outcome: 'idle',
      sent: 0,
      retried: 0,
      failed: 0,
    });
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.syncNow();
    });
    await act(async () => {
      await result.current.syncNow();
    });

    expect(syncNow).toHaveBeenCalledTimes(2);
    expect(result.current.busy).toBeNull();
  });

  it('mientras reintenta una fila, la ocupada es ESA fila', async () => {
    const test = await openSession();
    let finish: () => void = () => undefined;
    jest.spyOn(test.session, 'retry').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => {
            resolve({ kind: 'missing' });
          };
        }),
    );
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.retry('fila-7');
    });
    expect(result.current.busy).toBe('fila-7');

    await act(async () => {
      finish();
      await pending;
    });
    expect(result.current.busy).toBeNull();
  });

  it('mientras descarta una fila, la ocupada es ESA fila', async () => {
    const test = await openSession();
    answerAlert('Descartar');
    let finish: () => void = () => undefined;
    jest.spyOn(test.session, 'discard').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => {
            resolve({ kind: 'missing' });
          };
        }),
    );
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.discard('fila-9');
    });
    expect(result.current.busy).toBe('fila-9');

    await act(async () => {
      finish();
      await pending;
    });
    expect(result.current.busy).toBeNull();
  });
});

describe('discard', () => {
  it('si la fila ya no existe no relee ni avisa', async () => {
    const test = await openSession();
    answerAlert('Descartar');
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.discard('nada');
    });

    expect(await test.session.repository.list()).toEqual([]);
    expect(invalidate).not.toHaveBeenCalled();
    expect(toastKey()).toBeUndefined();
  });

  it('pide confirmación con un texto claro y, si se cancela, no borra nada', async () => {
    const test = await openSession();
    await withFailedRow(test);
    const alert = answerAlert('Cancelar');
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.discard('a');
    });

    expect(alert).toHaveBeenCalledWith(
      '¿Descartar este registro?',
      'No se enviará al servidor y se perderá. No se puede deshacer.',
      expect.arrayContaining([
        expect.objectContaining({ text: 'Cancelar', style: 'cancel' }),
        expect.objectContaining({ text: 'Descartar', style: 'destructive' }),
      ]),
    );
    expect(await test.session.repository.get('a')).not.toBeNull();
    expect(result.current.busy).toBeNull();
  });

  it('al confirmar borra la fila y relee las consultas de la cuenta si no queda nada por enviar', async () => {
    const test = await openSession();
    await withFailedRow(test);
    answerAlert('Descartar');
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.discard('a');
    });

    expect(await test.session.repository.list()).toEqual([]);
    expect(invalidate).toHaveBeenCalledTimes(1);
    const filter = invalidate.mock.calls[0]?.[0];
    expect(filter?.predicate?.({ queryKey: ['today', 'cli-1', 'plan'] } as never)).toBe(true);
    expect(filter?.predicate?.({ queryKey: ['today', 'cli-2', 'plan'] } as never)).toBe(false);
  });

  it('si aún queda algo por enviar no relee: lo hará la cola al vaciarse', async () => {
    const test = await openSession();
    await withFailedRow(test);
    test.send.mockRejectedValue(failureOf('server', { status: 500 }));
    await test.session.enqueue(test.input('b'));
    await waitFor(async () => {
      expect((await test.session.repository.get('b'))?.attempts).toBe(1);
    });
    answerAlert('Descartar');
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.discard('a');
    });

    expect(await test.session.repository.get('a')).toBeNull();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('si la fila ya no se puede descartar (la está enviando el motor), no relee ni avisa', async () => {
    const test = await openSession();
    test.send.mockImplementation(() => new Promise(() => undefined));
    await test.session.enqueue(test.input('a'));
    await waitFor(async () => {
      expect((await test.session.repository.get('a'))?.status).toBe('sending');
    });
    answerAlert('Descartar');
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.discard('a');
    });

    expect(await test.session.repository.get('a')).not.toBeNull();
    expect(invalidate).not.toHaveBeenCalled();
    expect(toastKey()).toBeUndefined();
  });

  it('si falla el disco avisa con el texto de su código', async () => {
    const test = await openSession();
    await withFailedRow(test);
    answerAlert('Descartar');
    jest.spyOn(test.session, 'discard').mockRejectedValue(failureOf('local_storage'));
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.discard('a');
    });

    expect(toastKey()).toBe('errors:local_storage');
    expect(result.current.busy).toBeNull();
  });

  it('si no se pudo releer tras descartar, avisa del fallo (la fila sí se descartó)', async () => {
    const test = await openSession();
    await withFailedRow(test);
    answerAlert('Descartar');
    jest.spyOn(client, 'invalidateQueries').mockRejectedValue(failureOf('network'));
    const { result } = await renderHook(() => usePendingSyncActions(), { wrapper });

    await act(async () => {
      await result.current.discard('a');
    });

    expect(await test.session.repository.get('a')).toBeNull();
    expect(toastKey()).toBe('errors:network');
  });
});

describe('desmontar a mitad de una acción', () => {
  it('no actualiza nada después de desmontarse', async () => {
    const test = await openSession();
    let finish: () => void = () => undefined;
    jest.spyOn(test.session, 'syncNow').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => {
            resolve({ outcome: 'idle', sent: 0, retried: 0, failed: 0 });
          };
        }),
    );
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result, unmount } = await renderHook(() => usePendingSyncActions(), { wrapper });

    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.syncNow();
    });
    await unmount();
    await act(async () => {
      finish();
      await pending;
    });

    expect(error).not.toHaveBeenCalled();
  });
});

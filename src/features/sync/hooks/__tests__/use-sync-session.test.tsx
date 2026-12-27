import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { AppError } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import {
  enqueueSyncWrite,
  hasSyncSessionOpenFailed,
  reopenSyncSession,
  setActiveSyncSession,
  type SyncSession,
  type SyncState,
  type SyncWrite,
} from '@/core/offline';
import { startAppSyncSession } from '@/core/offline/runtime';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';

import { reconcileWhenDrained, useSyncSession } from '../use-sync-session';

const start = jest.mocked(startAppSyncSession);

const WRITE: SyncWrite = {
  entity: 'meal_completion',
  op: 'upsert',
  payload: {
    id: '0193c3a4-0000-7000-8000-000000000003',
    meal_id: '0193c3a4-0000-7000-8000-000000000001',
    local_date: '2026-12-09',
    status: 'done',
    client_updated_at: '2026-12-09T10:11:12.123Z',
  },
};

type Counts = { pending: number; sending: number; failed: number };

/** Una sesión de mentira: guarda lo encolado y deja disparar a mano los cambios de fase del motor. */
function fakeSession(
  userId: string,
  counts: () => Promise<Counts> = async () => ({ pending: 0, sending: 0, failed: 0 }),
) {
  let listener: ((state: SyncState) => void) | undefined;
  const unsubscribe = jest.fn();
  const enqueue = jest.fn(() => Promise.resolve({}));
  const stop = jest.fn(() => Promise.resolve());
  const session = {
    userId,
    enqueue,
    stop,
    engine: {
      subscribe: jest.fn((next: (state: SyncState) => void) => {
        listener = next;
        return unsubscribe;
      }),
    },
    repository: { counts: jest.fn(counts) },
  } as unknown as SyncSession;
  return {
    session,
    enqueue,
    stop,
    unsubscribe,
    phase: (p: SyncState['phase']) => listener?.({ phase: p }),
  };
}

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

async function writeCode(userId: string): Promise<string> {
  try {
    await enqueueSyncWrite(userId, WRITE);
  } catch (error) {
    return error instanceof AppError ? error.code : 'no es AppError';
  }
  return 'guardada';
}

beforeEach(() => {
  client = createTestQueryClient();
  start.mockReset();
  start.mockReturnValue(new Promise(() => undefined));
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
});

describe('useSyncSession', () => {
  it('con sesión arranca la sincronización de ESA cuenta y deja a los repositorios escribir en su cola', async () => {
    const fake = fakeSession('cli-1');
    start.mockResolvedValue(fake.session);

    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(start).toHaveBeenCalledWith('cli-1'));
    await waitFor(async () => expect(await writeCode('cli-1')).toBe('guardada'));
    expect(fake.enqueue).toHaveBeenCalledTimes(1);
  });

  it('sin sesión no arranca nada, y las escrituras fallan con local_storage', async () => {
    useSessionStore.getState().applySession(null);
    await renderHook(() => useSyncSession(), { wrapper });
    expect(start).not.toHaveBeenCalled();
    expect(await writeCode('cli-1')).toBe('local_storage');
  });

  it('al desmontarse para la sesión y la retira: lo pendiente se conserva en el dispositivo', async () => {
    const fake = fakeSession('cli-1');
    start.mockResolvedValue(fake.session);
    const { unmount } = await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(async () => expect(await writeCode('cli-1')).toBe('guardada'));

    await act(async () => {
      await unmount();
    });

    expect(fake.stop).toHaveBeenCalledTimes(1);
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    expect(await writeCode('cli-1')).toBe('local_storage');
  });

  it('al cerrar la sesión la cuenta se va: se para su sincronización', async () => {
    const fake = fakeSession('cli-1');
    start.mockResolvedValue(fake.session);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(async () => expect(await writeCode('cli-1')).toBe('guardada'));

    await act(async () => {
      useSessionStore.getState().applySession(null);
    });

    expect(fake.stop).toHaveBeenCalledTimes(1);
    expect(await writeCode('cli-1')).toBe('local_storage');
  });

  it('al cambiar de cuenta para la anterior y arranca la nueva (nunca escribe en la cola ajena)', async () => {
    const first = fakeSession('cli-1');
    const second = fakeSession('cli-2');
    start.mockResolvedValueOnce(first.session).mockResolvedValueOnce(second.session);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(async () => expect(await writeCode('cli-1')).toBe('guardada'));

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-2'));
    });

    await waitFor(() => expect(start).toHaveBeenLastCalledWith('cli-2'));
    expect(first.stop).toHaveBeenCalledTimes(1);
    await waitFor(async () => expect(await writeCode('cli-2')).toBe('guardada'));
    expect(await writeCode('cli-1')).toBe('local_storage');
    expect(first.enqueue).toHaveBeenCalledTimes(1);
  });

  it('si se desmonta antes de que acabe de arrancar, la sesión que llega tarde se para y no queda activa', async () => {
    const fake = fakeSession('cli-1');
    let finish!: (session: SyncSession) => void;
    start.mockReturnValue(new Promise<SyncSession>((resolve) => (finish = resolve)));
    const { unmount } = await renderHook(() => useSyncSession(), { wrapper });
    await act(async () => {
      await unmount();
    });

    await act(async () => {
      finish(fake.session);
    });

    expect(fake.stop).toHaveBeenCalledTimes(1);
    expect(fake.session.engine.subscribe).not.toHaveBeenCalled();
    expect(await writeCode('cli-1')).toBe('local_storage');
  });

  it('si no se pudo abrir la base no rompe la pantalla: cada escritura reintenta y, si sigue fallando, da local_storage', async () => {
    start.mockRejectedValue(new Error('SQLITE_CANTOPEN'));
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    expect(await writeCode('cli-1')).toBe('local_storage');
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('si no se pudo abrir consta como fallida; al reabrirla bien deja de constar', async () => {
    const fake = fakeSession('cli-1');
    start.mockRejectedValueOnce(new Error('SQLITE_CANTOPEN')).mockResolvedValueOnce(fake.session);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(hasSyncSessionOpenFailed('cli-1')).toBe(true));

    await act(async () => {
      await reopenSyncSession('cli-1');
    });

    expect(start).toHaveBeenCalledTimes(2);
    expect(hasSyncSessionOpenFailed('cli-1')).toBe(false);
    expect(await writeCode('cli-1')).toBe('guardada');
  });

  it('una apertura que falla cuando la cuenta ya se ha ido no consta (ni avisa)', async () => {
    useToastStore.setState({ toast: null });
    let fail!: (error: Error) => void;
    start.mockReturnValue(new Promise<SyncSession>((_resolve, reject) => (fail = reject)));
    const { unmount } = await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    await act(async () => {
      await unmount();
    });

    await act(async () => {
      fail(new Error('SQLITE_CANTOPEN'));
    });

    expect(hasSyncSessionOpenFailed('cli-1')).toBe(false);
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('si la apertura falló, la siguiente escritura la REINTENTA y se guarda (no queda rota hasta salir de la zona)', async () => {
    const fake = fakeSession('cli-1');
    start.mockRejectedValueOnce(new Error('SQLITE_CANTOPEN')).mockResolvedValueOnce(fake.session);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    expect(await writeCode('cli-1')).toBe('guardada');

    expect(start).toHaveBeenCalledTimes(2);
    expect(fake.enqueue).toHaveBeenCalledTimes(1);
    // Ya abierta, otra escritura no vuelve a abrir.
    expect(await writeCode('cli-1')).toBe('guardada');
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('con la sesión ya abierta no la abre otra vez aunque la activa se haya retirado por fuera (no duplica la relectura)', async () => {
    const fake = fakeSession('cli-1');
    start.mockResolvedValue(fake.session);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(async () => expect(await writeCode('cli-1')).toBe('guardada'));
    setActiveSyncSession(null);

    expect(await writeCode('cli-1')).toBe('local_storage');

    expect(start).toHaveBeenCalledTimes(1);
    expect(fake.session.engine.subscribe).toHaveBeenCalledTimes(1);
  });

  it('las escrituras hechas mientras se abre esperan y comparten UNA apertura', async () => {
    const fake = fakeSession('cli-1');
    let finish!: (session: SyncSession) => void;
    start.mockReturnValue(new Promise<SyncSession>((resolve) => (finish = resolve)));
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    const first = writeCode('cli-1');
    const second = writeCode('cli-1');
    await act(async () => {
      finish(fake.session);
    });

    expect(await first).toBe('guardada');
    expect(await second).toBe('guardada');
    expect(start).toHaveBeenCalledTimes(1);
    expect(fake.enqueue).toHaveBeenCalledTimes(2);
  });
});

describe('useSyncSession: si la base no abre o se pierde (T6.10)', () => {
  const toastKey = (): string | undefined => useToastStore.getState().toast?.messageKey;

  /** El `AppState` de mentira: guarda el oyente para disparar a mano los cambios y cuenta cuántas veces se quitó. */
  function fakeAppState() {
    let handler: ((status: AppStateStatus) => void) | undefined;
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      handler = listener as (status: AppStateStatus) => void;
      return { remove };
    });
    return { emit: (status: AppStateStatus) => handler?.(status), remove };
  }

  beforeEach(() => {
    useToastStore.setState({ toast: null });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('si no abre, se AVISA una vez con el texto de local_storage y la opción de reintentar', async () => {
    start.mockRejectedValue(new Error('SQLITE_CANTOPEN'));
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(toastKey()).toBe('errors:local_storage'));
    expect(useToastStore.getState().toast?.onRetry).toBeDefined();
  });

  it('«Reintentar» del aviso vuelve a abrir la sesión, y si abre queda activa', async () => {
    const fake = fakeSession('cli-1');
    start.mockRejectedValueOnce(new Error('SQLITE_CANTOPEN')).mockResolvedValueOnce(fake.session);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(toastKey()).toBe('errors:local_storage'));

    await act(async () => {
      useToastStore.getState().toast?.onRetry?.();
    });

    expect(start).toHaveBeenCalledTimes(2);
    await waitFor(async () => expect(await writeCode('cli-1')).toBe('guardada'));
  });

  it('si «Reintentar» también falla, se vuelve a avisar: quien lo pulsa espera una respuesta', async () => {
    start.mockRejectedValue(new Error('SQLITE_CANTOPEN'));
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(toastKey()).toBe('errors:local_storage'));
    const firstToast = useToastStore.getState().toast;
    useToastStore.setState({ toast: null });

    await act(async () => {
      firstToast?.onRetry?.();
    });

    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toastKey()).toBe('errors:local_storage'));
  });

  it('al volver la app a primer plano reintenta la apertura sin esperar a una escritura', async () => {
    const appState = fakeAppState();
    const fake = fakeSession('cli-1');
    start.mockRejectedValueOnce(new Error('SQLITE_CANTOPEN')).mockResolvedValueOnce(fake.session);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toastKey()).toBe('errors:local_storage'));

    await act(async () => {
      appState.emit('active');
    });

    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    await waitFor(async () => expect(await writeCode('cli-1')).toBe('guardada'));
  });

  it('pasar a segundo plano no reabre nada, y con la sesión ya abierta volver a primer plano tampoco', async () => {
    const appState = fakeAppState();
    const fake = fakeSession('cli-1');
    start.mockResolvedValue(fake.session);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(async () => expect(await writeCode('cli-1')).toBe('guardada'));

    await act(async () => {
      appState.emit('background');
      appState.emit('inactive');
      appState.emit('active');
    });

    expect(start).toHaveBeenCalledTimes(1);
  });

  it('si sigue sin abrir al volver a primer plano, no avisa otra vez en cada salto', async () => {
    const appState = fakeAppState();
    start.mockRejectedValue(new Error('SQLITE_CANTOPEN'));
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(toastKey()).toBe('errors:local_storage'));
    useToastStore.setState({ toast: null });

    await act(async () => {
      appState.emit('active');
    });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    expect(toastKey()).toBeUndefined();
  });

  it('pasar a segundo plano con la apertura fallida tampoco reintenta: solo el primer plano lo hace', async () => {
    const appState = fakeAppState();
    start.mockRejectedValue(new Error('SQLITE_CANTOPEN'));
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(toastKey()).toBe('errors:local_storage'));
    expect(start).toHaveBeenCalledTimes(1);

    await act(async () => {
      appState.emit('background');
      appState.emit('inactive');
    });

    expect(start).toHaveBeenCalledTimes(1);
  });

  it('si ya se desmontó cuando la apertura falla, no se avisa de nada', async () => {
    let fail!: (error: Error) => void;
    start.mockReturnValue(new Promise<SyncSession>((_resolve, reject) => (fail = reject)));
    const { unmount } = await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    await act(async () => {
      await unmount();
    });

    await act(async () => {
      fail(new Error('SQLITE_CANTOPEN'));
    });

    expect(toastKey()).toBeUndefined();
  });

  it('deja de escuchar el primer plano al desmontarse', async () => {
    const appState = fakeAppState();
    const { unmount } = await renderHook(() => useSyncSession(), { wrapper });
    expect(appState.remove).not.toHaveBeenCalled();

    await act(async () => {
      await unmount();
    });

    expect(appState.remove).toHaveBeenCalledTimes(1);
  });

  it('si hubo que empezar una base nueva (se perdió lo no enviado) se avisa con local_data_reset', async () => {
    const fake = fakeSession('cli-1');
    start.mockResolvedValue({ ...fake.session, recreated: true } as SyncSession);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(() => expect(toastKey()).toBe('errors:local_data_reset'));
    // No es un fallo que repetir: sin «Reintentar».
    expect(useToastStore.getState().toast?.onRetry).toBeUndefined();
  });

  it('una base abierta sin pérdida no avisa de nada', async () => {
    const fake = fakeSession('cli-1');
    start.mockResolvedValue({ ...fake.session, recreated: false } as SyncSession);
    await renderHook(() => useSyncSession(), { wrapper });
    await waitFor(async () => expect(await writeCode('cli-1')).toBe('guardada'));
    expect(toastKey()).toBeUndefined();
  });
});

describe('reconcileWhenDrained', () => {
  const key = (userId: string, ...rest: string[]) => ['today', userId, ...rest];

  async function setup(counts?: () => Promise<Counts>) {
    const fake = fakeSession('cli-1', counts);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const stop = reconcileWhenDrained(fake.session, client, 'cli-1');
    return { fake, invalidate, stop };
  }

  /** Qué consultas alcanzaría la relectura: las de la cuenta, de cualquier función, y ninguna de otra cuenta. */
  function reached(invalidate: jest.SpyInstance, queryKey: readonly string[]): boolean {
    const filters = invalidate.mock.calls[0]?.[0] as {
      predicate: (q: { queryKey: unknown[] }) => boolean;
    };
    return filters.predicate({ queryKey: [...queryKey] });
  }

  it('al terminar de enviar con la cola vacía relee las consultas de la cuenta (y solo las suyas)', async () => {
    const { fake, invalidate } = await setup();
    fake.phase('syncing');
    fake.phase('idle');
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
    expect(reached(invalidate, key('cli-1', 'meal-completions', '2026-12-09'))).toBe(true);
    expect(reached(invalidate, ['workouts', 'cli-1', 'session', 'x'])).toBe(true);
    expect(reached(invalidate, key('cli-2', 'meal-completions'))).toBe(false);
  });

  it('con filas todavía pendientes NO relee: pisaría lo que la persona acaba de hacer', async () => {
    const { fake, invalidate } = await setup(async () => ({ pending: 1, sending: 0, failed: 0 }));
    fake.phase('syncing');
    fake.phase('held');
    await waitFor(() => expect(fake.session.repository.counts).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('una fila enviándose cuenta como pendiente; una rechazada para siempre, no', async () => {
    const sending = await setup(async () => ({ pending: 0, sending: 1, failed: 0 }));
    sending.fake.phase('syncing');
    sending.fake.phase('idle');
    await waitFor(() => expect(sending.fake.session.repository.counts).toHaveBeenCalled());
    expect(sending.invalidate).not.toHaveBeenCalled();

    const failed = await setup(async () => ({ pending: 0, sending: 0, failed: 2 }));
    failed.fake.phase('syncing');
    failed.fake.phase('idle');
    await waitFor(() => expect(failed.invalidate).toHaveBeenCalledTimes(1));
  });

  it('sin haber enviado nada (idle sin pasar por syncing) no relee', async () => {
    const { fake, invalidate } = await setup();
    fake.phase('idle');
    fake.phase('held');
    fake.phase('idle');
    await Promise.resolve();
    expect(fake.session.repository.counts).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('si no se pueden contar las filas no lanza ni relee, y lo registra', async () => {
    const records: LogRecord[] = [];
    addLogSink((record) => records.push(record));
    try {
      const { fake, invalidate } = await setup(() => Promise.reject(new Error('SQLITE_BUSY')));
      fake.phase('syncing');
      fake.phase('idle');
      await waitFor(() => expect(fake.session.repository.counts).toHaveBeenCalled());
      await waitFor(() => {
        expect(records.some((record) => record.event === 'sync.reconcile_failed')).toBe(true);
      });
      expect(invalidate).not.toHaveBeenCalled();
    } finally {
      resetLogSinks();
    }
  });

  it('devuelve la función que deja de escuchar al motor', async () => {
    const { fake, stop } = await setup();
    stop();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });
});

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton, type AlertOptions } from 'react-native';

import '@/core/i18n';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { setActiveSyncSession } from '@/core/offline';
import { discardLocalQueue } from '@/core/offline/runtime';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { revokeRegisteredPushToken } from '@/features/notifications';
import { failureOf } from '@/testing/outbox-fixtures';
import { startTestSyncSession, type TestSyncSession } from '@/testing/test-sync-session';

import { useGuardedSignOut } from '../use-guarded-sign-out';

jest.mock('@/features/auth/data/auth-repository', () => ({
  authRepository: { signOut: jest.fn() },
}));

jest.mock('@/features/notifications', () => ({ revokeRegisteredPushToken: jest.fn() }));

const auth = jest.mocked(authRepository);
const revokePush = jest.mocked(revokeRegisteredPushToken);
const discard = jest.mocked(discardLocalQueue);
const forbidden = failureOf('forbidden', { code: '42501', status: 403 });

const started: TestSyncSession[] = [];
async function openSession(options: Parameters<typeof startTestSyncSession>[0] = {}) {
  const test = await startTestSyncSession(options);
  started.push(test);
  setActiveSyncSession(test.session);
  return test;
}

type AlertCall = {
  title: string;
  message: string;
  buttons: string[];
  /** El estilo de cada botón, por su texto (`undefined` = el normal). */
  styles: Record<string, AlertButton['style']>;
  options: AlertOptions | undefined;
};
const alerts: AlertCall[] = [];

/** Responde al aviso con el botón que se pida (por su texto) o, con `'dismiss'`, tocando fuera de él. */
function answer(...replies: string[]) {
  return jest
    .spyOn(Alert, 'alert')
    .mockImplementation((title, message, buttons, options?: AlertOptions) => {
      const texts = (buttons ?? []).map((button: AlertButton) => button.text ?? '');
      alerts.push({
        title: title ?? '',
        message: message ?? '',
        buttons: texts,
        styles: Object.fromEntries(
          (buttons ?? []).map((b: AlertButton) => [b.text ?? '', b.style]),
        ),
        options,
      });
      const reply = replies.shift() ?? 'Cancelar';
      if (reply === 'dismiss') {
        options?.onDismiss?.();
        return;
      }
      buttons?.find((button: AlertButton) => button.text === reply)?.onPress?.();
    });
}

const toastKey = (): string | undefined => useToastStore.getState().toast?.messageKey;

async function press(result: { current: ReturnType<typeof useGuardedSignOut> }) {
  await act(async () => {
    await result.current.run();
  });
}

const records: LogRecord[] = [];
beforeEach(() => {
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  useToastStore.setState({ toast: null });
  auth.signOut.mockReset().mockResolvedValue({ ok: true });
  discard.mockClear();
  revokePush.mockReset().mockResolvedValue(undefined);
  alerts.length = 0;
  records.length = 0;
  addLogSink((record) => records.push(record));
});
afterEach(async () => {
  jest.restoreAllMocks();
  resetLogSinks();
  setActiveSyncSession(null);
  await Promise.all(started.splice(0).map((test) => test.session.stop().catch(() => undefined)));
});

/** Dos escrituras que no pueden salir porque no hay red: la cola queda esperando. */
async function offlineWithTwoRows() {
  const test = await openSession();
  test.send.mockRejectedValue(failureOf('network'));
  await test.session.enqueue(test.input('a'));
  await test.session.enqueue(test.input('b'));
  await waitFor(() => {
    expect(test.session.engine.getState().phase).toBe('held');
  });
  return test;
}

async function pausedWithRow() {
  const test = await openSession({ refresh: () => Promise.resolve('expired') });
  test.send.mockRejectedValue(failureOf('auth', { status: 401 }));
  await test.session.enqueue(test.input('a'));
  await waitFor(() => {
    expect(test.session.engine.getState().phase).toBe('paused');
  });
  return test;
}

describe('sin cola que cuidar', () => {
  it('sin sesión de sincronización de la cuenta cierra la sesión tal cual: sin aviso y sin borrar nada', async () => {
    const alert = answer();
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(alert).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
  });

  it('sin cuenta con sesión también cierra tal cual', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(discard).not.toHaveBeenCalled();
  });

  it('la sesión de sincronización de OTRA cuenta no cuenta', async () => {
    await openSession({ userId: 'otra' });
    const test = started[0] as TestSyncSession;
    test.send.mockRejectedValue(failureOf('network'));
    await test.session.enqueue(test.input('a'));
    const alert = answer();
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alert).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(discard).not.toHaveBeenCalled();
  });

  it('con la cola vacía cierra sin preguntar y después borra la cola vacía de la cuenta', async () => {
    await openSession();
    const alert = answer();
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alert).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(discard).toHaveBeenCalledWith('cli-1');
  });

  it('si no se pueden contar las filas cierra sin borrar nada y lo registra', async () => {
    const test = await openSession();
    jest.spyOn(test.session.repository, 'counts').mockRejectedValue(new Error('disco roto'));
    const alert = answer();
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alert).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(discard).not.toHaveBeenCalled();
    expect(records.find((r) => r.event === 'sync.count_failed')?.level).toBe('warn');
  });
});

describe('el token de los avisos (T8.5)', () => {
  /** Anota el orden en que se revoca el token y se cierra la sesión. */
  function trackOrder(): string[] {
    const order: string[] = [];
    revokePush.mockImplementation(() => {
      order.push('revokePush');
      return Promise.resolve();
    });
    auth.signOut.mockImplementation(() => {
      order.push('signOut');
      return Promise.resolve({ ok: true });
    });
    return order;
  }

  it('sin cola de sincronización se revoca ANTES de cerrar la sesión', async () => {
    const order = trackOrder();
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(order).toEqual(['revokePush', 'signOut']);
  });

  it('sin cuenta con sesión también', async () => {
    useSessionStore.getState().applySession(null);
    const order = trackOrder();
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(order).toEqual(['revokePush', 'signOut']);
  });

  it('con la cola vacía se revoca antes de cerrar y la cola se borra después', async () => {
    await openSession();
    const order = trackOrder();
    discard.mockImplementation(() => {
      order.push('discard');
      return Promise.resolve();
    });
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(order).toEqual(['revokePush', 'signOut', 'discard']);
  });

  it('al descartar los registros sin enviar se revoca antes de cerrar', async () => {
    await offlineWithTwoRows();
    const order = trackOrder();
    answer('Descartar y cerrar sesión');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(order).toEqual(['revokePush', 'signOut']);
  });

  it('al conservar los registros (sesión caducada) también', async () => {
    await pausedWithRow();
    const order = trackOrder();
    answer('Cerrar sesión y conservar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(order).toEqual(['revokePush', 'signOut']);
  });

  it('si no se pueden contar las filas, también se revoca antes de cerrar', async () => {
    const test = await openSession();
    jest.spyOn(test.session.repository, 'counts').mockRejectedValue(new Error('disco'));
    const order = trackOrder();
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(order).toEqual(['revokePush', 'signOut']);
  });

  it('cancelar el aviso NO revoca nada: la sesión sigue abierta y los avisos activos', async () => {
    await offlineWithTwoRows();
    answer('Cancelar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(revokePush).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('enviar antes de cerrar tampoco revoca hasta que de verdad se cierra', async () => {
    const test = await offlineWithTwoRows();
    test.send.mockRejectedValue(failureOf('network'));
    answer('Enviar y cerrar sesión');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(revokePush).not.toHaveBeenCalled();
  });
});

describe('con registros sin enviar (sin red)', () => {
  it('avisa con cuántos son y ofrece cancelar, enviar o descartar (nada se cierra ni se borra hasta elegir)', async () => {
    await offlineWithTwoRows();
    const alert = answer('Cancelar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alerts[0]).toEqual(
      expect.objectContaining({
        title: 'Tienes registros sin enviar',
        message: expect.stringContaining('Hay 2 registros guardados en este dispositivo'),
        buttons: ['Cancelar', 'Enviar y cerrar sesión', 'Descartar y cerrar sesión'],
      }),
    );
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
  });

  it('con UN solo registro el texto va en singular', async () => {
    const test = await openSession();
    test.send.mockRejectedValue(failureOf('network'));
    await test.session.enqueue(test.input('a'));
    await waitFor(() => {
      expect(test.session.engine.getState().phase).toBe('held');
    });
    answer('Cancelar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alerts[0]?.message).toContain('Hay 1 registro guardado en este dispositivo');
    expect(alerts[0]?.message).toContain('se perderá');
  });

  it('cancelar deja todo como estaba: la sesión abierta y las filas en la cola', async () => {
    const test = await offlineWithTwoRows();
    answer('Cancelar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect((await test.session.repository.list()).map((row) => row.id)).toEqual(['a', 'b']);
    expect(result.current.pending).toBe(false);
  });

  it('tocar fuera del aviso (o atrás) es cancelar', async () => {
    await offlineWithTwoRows();
    answer('dismiss');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(auth.signOut).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
  });

  it('descartar cierra la sesión y DESPUÉS borra la cola de la cuenta', async () => {
    await offlineWithTwoRows();
    const order: string[] = [];
    auth.signOut.mockImplementation(() => {
      order.push('signOut');
      return Promise.resolve({ ok: true });
    });
    discard.mockImplementation(() => {
      order.push('discard');
      return Promise.resolve();
    });
    answer('Descartar y cerrar sesión');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(order).toEqual(['signOut', 'discard']);
    expect(discard).toHaveBeenCalledWith('cli-1');
  });

  it('si cerrar la sesión falla al descartar, NO se borra nada: lo guardado sigue ahí', async () => {
    const test = await offlineWithTwoRows();
    auth.signOut.mockResolvedValue({ ok: false, error: 'network' });
    answer('Descartar y cerrar sesión');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(toastKey()).toBe('errors:network');
    expect(discard).not.toHaveBeenCalled();
    expect((await test.session.repository.list()).map((row) => row.id)).toEqual(['a', 'b']);
  });

  it('enviar sin red lo avisa y no cierra la sesión ni borra nada', async () => {
    const test = await offlineWithTwoRows();
    const alert = answer('Enviar y cerrar sesión');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alert).toHaveBeenCalledTimes(1);
    expect(toastKey()).toBe('errors:network');
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
    expect((await test.session.repository.list()).map((row) => row.id)).toEqual(['a', 'b']);
  });

  it('enviar con red lo manda todo y entonces cierra la sesión y borra la cola, sin volver a preguntar', async () => {
    const test = await offlineWithTwoRows();
    test.send.mockResolvedValue(undefined);
    const alert = answer('Enviar y cerrar sesión');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alert).toHaveBeenCalledTimes(1);
    expect(await test.session.repository.list()).toEqual([]);
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(discard).toHaveBeenCalledWith('cli-1');
    expect(toastKey()).toBeUndefined();
  });

  it('un fallo del almacenamiento local al enviar se avisa con local_storage', async () => {
    const test = await offlineWithTwoRows();
    jest.spyOn(test.session, 'syncNow').mockResolvedValue({
      outcome: 'error',
      sent: 0,
      retried: 0,
      failed: 0,
    });
    answer('Enviar y cerrar sesión');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(toastKey()).toBe('errors:local_storage');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('el aviso se puede cerrar tocando fuera, y descartar es el botón destructivo y cancelar el de cancelar', async () => {
    await offlineWithTwoRows();
    answer('Cancelar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alerts[0]?.options?.cancelable).toBe(true);
    expect(alerts[0]?.styles).toEqual({
      Cancelar: 'cancel',
      'Enviar y cerrar sesión': undefined,
      'Descartar y cerrar sesión': 'destructive',
    });
  });

  it('tras enviar quedan filas que esperan su reintento: se vuelve a preguntar, ya sin la oferta de enviar', async () => {
    const test = await offlineWithTwoRows();
    // Con red otra vez, pero el servidor falla de forma pasajera: las filas siguen sin enviar, esperando su turno.
    test.send.mockRejectedValue(failureOf('server', { status: 503 }));
    answer('Enviar y cerrar sesión', 'Cancelar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alerts).toHaveLength(2);
    expect(alerts[0]?.buttons).toContain('Enviar y cerrar sesión');
    expect(alerts[1]?.buttons).toEqual(['Cancelar', 'Descartar y cerrar sesión']);
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});

describe('con registros rechazados por el servidor', () => {
  async function withRejectedRow() {
    const test = await openSession();
    test.send.mockRejectedValue(forbidden);
    await test.session.enqueue(test.input('a'));
    await waitFor(async () => {
      expect((await test.session.repository.get('a'))?.status).toBe('failed');
    });
    return test;
  }

  it('no hay nada que enviar: solo se ofrece cancelar o descartar', async () => {
    await withRejectedRow();
    answer('Cancelar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alerts[0]?.buttons).toEqual(['Cancelar', 'Descartar y cerrar sesión']);
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('descartar se las lleva con la cola', async () => {
    await withRejectedRow();
    answer('Descartar y cerrar sesión');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(discard).toHaveBeenCalledWith('cli-1');
  });

  it('tras enviar queda una rechazada: se vuelve a preguntar, ya sin la oferta de enviar', async () => {
    const test = await openSession();
    test.send.mockImplementation((row) =>
      row.id === 'bad' ? Promise.reject(forbidden) : Promise.reject(failureOf('network')),
    );
    await test.session.enqueue(test.input('bad'));
    await test.session.enqueue(test.input('good'));
    await waitFor(async () => {
      expect((await test.session.repository.get('bad'))?.status).toBe('failed');
    });
    test.send.mockImplementation((row) =>
      row.id === 'bad' ? Promise.reject(forbidden) : Promise.resolve(),
    );
    answer('Enviar y cerrar sesión', 'Cancelar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alerts).toHaveLength(2);
    expect(alerts[0]?.buttons).toContain('Enviar y cerrar sesión');
    expect(alerts[1]?.buttons).toEqual(['Cancelar', 'Descartar y cerrar sesión']);
    expect(alerts[1]?.message).toContain('Hay 1 registro guardado');
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});

describe('con la sesión caducada', () => {
  it('no se ofrece enviar sino conservar, y el texto lo explica', async () => {
    await pausedWithRow();
    answer('Cancelar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(alerts[0]?.buttons).toEqual([
      'Cancelar',
      'Cerrar sesión y conservar',
      'Descartar y cerrar sesión',
    ]);
    expect(alerts[0]?.message).toContain('tu sesión ha caducado');
  });

  it('conservar cierra la sesión SIN borrar la cola: saldrá al volver a entrar con la cuenta', async () => {
    const test = await pausedWithRow();
    answer('Cerrar sesión y conservar');
    const { result } = await renderHook(() => useGuardedSignOut());

    await press(result);

    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(discard).not.toHaveBeenCalled();
    expect((await test.session.repository.list()).map((row) => row.id)).toEqual(['a']);
  });
});

describe('mientras se decide', () => {
  it('el botón está ocupado hasta que se contesta y un segundo toque no abre otro aviso', async () => {
    const test = await openSession();
    test.send.mockRejectedValue(failureOf('network'));
    await test.session.enqueue(test.input('a'));
    await waitFor(() => {
      expect(test.session.engine.getState().phase).toBe('held');
    });
    let reply: () => void = () => undefined;
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      reply = () => buttons?.find((button) => button.text === 'Cancelar')?.onPress?.();
    });
    const { result } = await renderHook(() => useGuardedSignOut());

    let first: Promise<void> = Promise.resolve();
    await act(async () => {
      first = result.current.run();
      await waitFor(() => {
        expect(alert).toHaveBeenCalledTimes(1);
      });
    });
    expect(result.current.pending).toBe(true);

    await act(async () => {
      await result.current.run();
    });
    expect(alert).toHaveBeenCalledTimes(1);

    await act(async () => {
      reply();
      await first;
    });
    expect(result.current.pending).toBe(false);
  });
});

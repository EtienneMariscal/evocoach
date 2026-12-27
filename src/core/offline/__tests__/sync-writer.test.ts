import { AppError } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';

import type { SyncSession } from '../sync-session';
import {
  clearActiveSyncSession,
  clearSyncSessionOpener,
  enqueueSyncWrite,
  getActiveSyncSession,
  hasPendingSyncWrites,
  hasSyncSessionOpenFailed,
  mayHavePendingSyncWrites,
  reopenSyncSession,
  SESSION_OPEN_WAIT_MS,
  setActiveSyncSession,
  setSyncSessionOpenFailed,
  setSyncSessionOpener,
  subscribeActiveSyncSession,
} from '../sync-writer';
import type { SyncWrite } from '../sync-writes';

const MEAL = '0193c3a4-0000-7000-8000-000000000001';
const RECORD = '0193c3a4-0000-7000-8000-000000000003';

const WRITE: SyncWrite = {
  entity: 'meal_completion',
  op: 'upsert',
  payload: {
    id: RECORD,
    meal_id: MEAL,
    local_date: '2026-12-09',
    status: 'done',
    client_updated_at: '2026-12-09T10:11:12.123Z',
  },
};

function fakeSession(
  userId: string,
  enqueue: jest.Mock = jest.fn(() => Promise.resolve({})),
): SyncSession {
  return { userId, enqueue } as unknown as SyncSession;
}

async function codeOfRejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof AppError ? error.code : `no es AppError: ${String(error)}`;
  }
  return 'no rechazó';
}

afterEach(() => {
  jest.useRealTimers();
  setActiveSyncSession(null);
  setSyncSessionOpener(null);
});

describe('enqueueSyncWrite', () => {
  it('guarda la escritura en la cola de la sesión activa, con la cuenta y la clave de orden', async () => {
    const enqueue = jest.fn(() => Promise.resolve({}));
    setActiveSyncSession(fakeSession('user-1', enqueue));
    await enqueueSyncWrite('user-1', WRITE);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        entity: 'meal_completion',
        op: 'upsert',
        entityKey: `meal_completion:${MEAL}:2026-12-09`,
      }),
    );
  });

  it('la fila lleva un id de fila nuevo (UUIDv7) en cada escritura, distinto del id del registro', async () => {
    const enqueue = jest.fn((_entry: { id: string }) => Promise.resolve({}));
    setActiveSyncSession(fakeSession('user-1', enqueue));
    await enqueueSyncWrite('user-1', WRITE);
    await enqueueSyncWrite('user-1', WRITE);
    const [first, second] = enqueue.mock.calls.map(([entry]) => entry.id);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second).not.toBe(first);
    expect(first).not.toBe(RECORD);
  });

  it('en el MISMO milisegundo los ids de fila crecen en el orden de las escrituras (el desempate de la cola es por id)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-09T10:00:00.000Z'));
    const enqueue = jest.fn((_entry: { id: string }) => Promise.resolve({}));
    setActiveSyncSession(fakeSession('user-1', enqueue));
    // Con 40 ids al azar en el mismo milisegundo, que salieran ya ordenados sin ayuda sería 1 entre 40!.
    for (let count = 0; count < 40; count += 1) {
      await enqueueSyncWrite('user-1', WRITE);
    }
    const ids = enqueue.mock.calls.map(([entry]) => entry.id);
    for (let index = 1; index < ids.length; index += 1) {
      expect((ids[index] ?? '') > (ids[index - 1] ?? '')).toBe(true);
    }
  });

  it('sin sesión de sincronización lanza local_storage (no se manda nada al servidor)', async () => {
    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
  });

  it('la sesión de OTRA cuenta no vale (el cambio de cuenta no escribe en la cola ajena)', async () => {
    const enqueue = jest.fn(() => Promise.resolve({}));
    setActiveSyncSession(fakeSession('user-2', enqueue));
    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('retirar la sesión (null) deja de escribir', async () => {
    setActiveSyncSession(fakeSession('user-1'));
    setActiveSyncSession(null);
    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
  });

  it('retirar una sesión que YA no es la activa no quita la que la sustituyó', async () => {
    const old = fakeSession('user-1');
    const current = fakeSession('user-1');
    setActiveSyncSession(old);
    setActiveSyncSession(current);

    clearActiveSyncSession(old);

    await enqueueSyncWrite('user-1', WRITE);
    expect(current.enqueue).toHaveBeenCalledTimes(1);
    expect(old.enqueue).not.toHaveBeenCalled();
  });

  it('clearActiveSyncSession retira la sesión que sí es la activa', async () => {
    const session = fakeSession('user-1');
    setActiveSyncSession(session);

    clearActiveSyncSession(session);

    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
  });

  it('si la base falla lanza local_storage, sin repetir el error de la base', async () => {
    setActiveSyncSession(
      fakeSession(
        'user-1',
        jest.fn(() => Promise.reject(new Error('SQLITE_FULL: 72,5 kg'))),
      ),
    );
    try {
      await enqueueSyncWrite('user-1', WRITE);
      throw new Error('debía rechazar');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('local_storage');
      expect(JSON.stringify(error)).not.toContain('72,5');
    }
  });

  it('una escritura que no cumple el contrato da validation y no llega a la cola', async () => {
    const enqueue = jest.fn(() => Promise.resolve({}));
    setActiveSyncSession(fakeSession('user-1', enqueue));
    const bad = {
      ...WRITE,
      payload: { ...WRITE.payload, status: 'a_medias' },
    } as unknown as SyncWrite;
    expect(await codeOfRejection(enqueueSyncWrite('user-1', bad))).toBe('validation');
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('enqueueSyncWrite · la sesión aún se abre o falló al abrirse', () => {
  const opening = (userId: string, enqueue: jest.Mock) => {
    let finish!: () => void;
    const open = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            setActiveSyncSession(fakeSession(userId, enqueue));
            resolve();
          };
        }),
    );
    return { open, finish: () => finish() };
  };

  it('una escritura hecha mientras la sesión se abre ESPERA a que termine y se guarda', async () => {
    const enqueue = jest.fn(() => Promise.resolve({}));
    const { open, finish } = opening('user-1', enqueue);
    setSyncSessionOpener({ userId: 'user-1', open });

    const pending = enqueueSyncWrite('user-1', WRITE);
    await Promise.resolve();
    expect(enqueue).not.toHaveBeenCalled();
    finish();
    await pending;

    expect(open).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('si la apertura termina sin sesión (falló) la escritura da local_storage y no manda nada', async () => {
    setSyncSessionOpener({ userId: 'user-1', open: () => Promise.resolve() });
    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');

    setSyncSessionOpener({
      userId: 'user-1',
      open: () => Promise.reject(new Error('SQLITE_BUSY')),
    });
    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
  });

  it('con la sesión ya activa no llama al abridor', async () => {
    const open = jest.fn(() => Promise.resolve());
    setSyncSessionOpener({ userId: 'user-1', open });
    setActiveSyncSession(fakeSession('user-1'));

    await enqueueSyncWrite('user-1', WRITE);

    expect(open).not.toHaveBeenCalled();
  });

  it('el abridor de OTRA cuenta no se usa: no se abre ni se espera por ella', async () => {
    const open = jest.fn(() => Promise.resolve());
    setSyncSessionOpener({ userId: 'user-2', open });

    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
    expect(open).not.toHaveBeenCalled();
  });

  it('una apertura colgada no cuelga la escritura: pasado el tope da local_storage', async () => {
    jest.useFakeTimers();
    setSyncSessionOpener({ userId: 'user-1', open: () => new Promise<void>(() => undefined) });

    const result = codeOfRejection(enqueueSyncWrite('user-1', WRITE));
    await jest.advanceTimersByTimeAsync(SESSION_OPEN_WAIT_MS - 1);
    expect(jest.getTimerCount()).toBe(1);
    await jest.advanceTimersByTimeAsync(1);

    expect(await result).toBe('local_storage');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('si la sesión se abre antes del tope no deja el temporizador de espera vivo', async () => {
    jest.useFakeTimers();
    const enqueue = jest.fn(() => Promise.resolve({}));
    const { open, finish } = opening('user-1', enqueue);
    setSyncSessionOpener({ userId: 'user-1', open });

    const pending = enqueueSyncWrite('user-1', WRITE);
    await jest.advanceTimersByTimeAsync(0);
    expect(jest.getTimerCount()).toBe(1);
    finish();
    await pending;

    expect(jest.getTimerCount()).toBe(0);
  });

  it('retirar un abridor que YA no es el registrado no quita el que lo sustituyó', async () => {
    const enqueue = jest.fn(() => Promise.resolve({}));
    const old = { userId: 'user-1', open: jest.fn(() => Promise.resolve()) };
    const { open, finish } = opening('user-1', enqueue);
    const current = { userId: 'user-1', open };
    setSyncSessionOpener(old);
    setSyncSessionOpener(current);

    clearSyncSessionOpener(old);
    const pending = enqueueSyncWrite('user-1', WRITE);
    await Promise.resolve();
    finish();
    await pending;

    expect(open).toHaveBeenCalledTimes(1);
    expect(old.open).not.toHaveBeenCalled();
  });

  it('retirar el abridor registrado deja las escrituras sin sesión en local_storage', async () => {
    const open = jest.fn(() => Promise.resolve());
    const opener = { userId: 'user-1', open };
    setSyncSessionOpener(opener);

    clearSyncSessionOpener(opener);

    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
    expect(open).not.toHaveBeenCalled();
  });
});

describe('hasPendingSyncWrites', () => {
  const withCounts = (userId: string, counts: () => Promise<unknown>): SyncSession =>
    ({ userId, repository: { counts: jest.fn(counts) } }) as unknown as SyncSession;

  it('sí si queda alguna fila pendiente o enviándose, y no si solo hay rechazadas para siempre', async () => {
    setActiveSyncSession(withCounts('user-1', async () => ({ pending: 1, sending: 0, failed: 0 })));
    expect(await hasPendingSyncWrites('user-1')).toBe(true);
    setActiveSyncSession(withCounts('user-1', async () => ({ pending: 0, sending: 1, failed: 0 })));
    expect(await hasPendingSyncWrites('user-1')).toBe(true);
    setActiveSyncSession(withCounts('user-1', async () => ({ pending: 0, sending: 0, failed: 3 })));
    expect(await hasPendingSyncWrites('user-1')).toBe(false);
  });

  it('sin sesión, o con la de OTRA cuenta, dice que no sin contar nada', async () => {
    expect(await hasPendingSyncWrites('user-1')).toBe(false);
    const other = withCounts('user-2', async () => ({ pending: 5, sending: 0, failed: 0 }));
    setActiveSyncSession(other);
    expect(await hasPendingSyncWrites('user-1')).toBe(false);
    expect(other.repository.counts).not.toHaveBeenCalled();
  });

  it('si no se pueden contar dice que no (no bloquea la relectura) en vez de lanzar', async () => {
    setActiveSyncSession(withCounts('user-1', () => Promise.reject(new Error('SQLITE_BUSY'))));
    expect(await hasPendingSyncWrites('user-1')).toBe(false);
  });
});

describe('mayHavePendingSyncWrites', () => {
  const withCounts = (userId: string, counts: () => Promise<unknown>): SyncSession =>
    ({ userId, repository: { counts: jest.fn(counts) } }) as unknown as SyncSession;

  it('sí si queda alguna fila pendiente o enviándose, y no si solo hay rechazadas para siempre o nada', async () => {
    setActiveSyncSession(withCounts('user-1', async () => ({ pending: 1, sending: 0, failed: 0 })));
    expect(await mayHavePendingSyncWrites('user-1')).toBe(true);
    setActiveSyncSession(withCounts('user-1', async () => ({ pending: 0, sending: 1, failed: 0 })));
    expect(await mayHavePendingSyncWrites('user-1')).toBe(true);
    setActiveSyncSession(withCounts('user-1', async () => ({ pending: 0, sending: 0, failed: 3 })));
    expect(await mayHavePendingSyncWrites('user-1')).toBe(false);
    setActiveSyncSession(withCounts('user-1', async () => ({ pending: 0, sending: 0, failed: 0 })));
    expect(await mayHavePendingSyncWrites('user-1')).toBe(false);
  });

  it('ante la duda dice que sí: sin sesión de esa cuenta (ni quien la abra) o con la de OTRA', async () => {
    expect(await mayHavePendingSyncWrites('user-1')).toBe(true);
    const other = withCounts('user-2', async () => ({ pending: 0, sending: 0, failed: 0 }));
    setActiveSyncSession(other);
    expect(await mayHavePendingSyncWrites('user-1')).toBe(true);
    expect(other.repository.counts).not.toHaveBeenCalled();
  });

  it('ante la duda dice que sí: si no se pueden contar las filas', async () => {
    setActiveSyncSession(withCounts('user-1', () => Promise.reject(new Error('SQLITE_BUSY'))));
    expect(await mayHavePendingSyncWrites('user-1')).toBe(true);
  });

  it('espera a que la sesión se abra (como una escritura) y entonces cuenta', async () => {
    let finish: () => void = () => undefined;
    const open = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            setActiveSyncSession(
              withCounts('user-1', async () => ({ pending: 0, sending: 0, failed: 0 })),
            );
            resolve();
          };
        }),
    );
    setSyncSessionOpener({ userId: 'user-1', open });

    const answer = mayHavePendingSyncWrites('user-1');
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);
    finish();

    expect(await answer).toBe(false);
  });

  it('si la sesión no llega a abrirse (falló) dice que sí, sin lanzar', async () => {
    setSyncSessionOpener({
      userId: 'user-1',
      open: () => Promise.reject(new Error('SQLITE_BUSY')),
    });
    expect(await mayHavePendingSyncWrites('user-1')).toBe(true);
  });

  it('no espera más de SESSION_OPEN_WAIT_MS a una sesión que no termina de abrirse', async () => {
    jest.useFakeTimers();
    setSyncSessionOpener({ userId: 'user-1', open: () => new Promise<void>(() => undefined) });

    const answer = mayHavePendingSyncWrites('user-1');
    await jest.advanceTimersByTimeAsync(SESSION_OPEN_WAIT_MS);

    expect(await answer).toBe(true);
  });
});

describe('getActiveSyncSession y subscribeActiveSyncSession (T6.9)', () => {
  const stops: (() => void)[] = [];
  /** Suscribe y se acuerda de darse de baja: el aviso es un valor del módulo y no debe pasar a la prueba siguiente. */
  function listen(listener: () => void): () => void {
    const stop = subscribeActiveSyncSession(listener);
    stops.push(stop);
    return stop;
  }
  afterEach(() => {
    for (const stop of stops.splice(0)) {
      stop();
    }
  });

  it('da la sesión activa solo a la cuenta a la que pertenece', () => {
    const session = fakeSession('user-1');
    expect(getActiveSyncSession('user-1')).toBeNull();
    setActiveSyncSession(session);
    expect(getActiveSyncSession('user-1')).toBe(session);
    expect(getActiveSyncSession('user-2')).toBeNull();
    setActiveSyncSession(null);
    expect(getActiveSyncSession('user-1')).toBeNull();
  });

  it('avisa al fijar, al retirar y al sustituir la sesión activa', () => {
    const listener = jest.fn();
    listen(listener);
    const first = fakeSession('user-1');
    const second = fakeSession('user-2');

    setActiveSyncSession(first);
    expect(listener).toHaveBeenCalledTimes(1);
    setActiveSyncSession(second);
    expect(listener).toHaveBeenCalledTimes(2);
    clearActiveSyncSession(second);
    expect(listener).toHaveBeenCalledTimes(3);
    expect(getActiveSyncSession('user-2')).toBeNull();
  });

  it('no avisa si no cambia nada: fijar la misma sesión, retirar cuando ya no hay o retirar una que ya no es la activa', () => {
    const listener = jest.fn();
    const first = fakeSession('user-1');
    const second = fakeSession('user-1');
    setActiveSyncSession(second);
    listen(listener);

    setActiveSyncSession(second);
    clearActiveSyncSession(first); // La sustituyó otra: no se toca la nueva.
    expect(listener).not.toHaveBeenCalled();
    expect(getActiveSyncSession('user-1')).toBe(second);

    setActiveSyncSession(null);
    expect(listener).toHaveBeenCalledTimes(1);
    setActiveSyncSession(null);
    clearActiveSyncSession(second);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('quien deja de escuchar no recibe más avisos y los demás sí', () => {
    const first = jest.fn();
    const second = jest.fn();
    const stopFirst = listen(first);
    listen(second);
    setActiveSyncSession(fakeSession('user-1'));
    stopFirst();
    stopFirst();
    setActiveSyncSession(null);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  describe('un oyente que lanza', () => {
    const records: LogRecord[] = [];
    beforeEach(() => {
      records.length = 0;
      addLogSink((record) => records.push(record));
    });
    afterEach(() => {
      resetLogSinks();
    });

    it('se registra y no impide ni el cambio ni el aviso a los demás', () => {
      const after = jest.fn();
      listen(() => {
        throw new Error('oyente roto');
      });
      listen(after);
      const session = fakeSession('user-1');

      setActiveSyncSession(session);

      expect(getActiveSyncSession('user-1')).toBe(session);
      expect(after).toHaveBeenCalledTimes(1);
      expect(records.some((record) => record.event === 'sync.active_listener_failed')).toBe(true);
    });
  });
});

describe('la sesión que no se ha podido abrir (T10.3)', () => {
  const stops: (() => void)[] = [];
  const listen = () => {
    const listener = jest.fn();
    stops.push(subscribeActiveSyncSession(listener));
    return listener;
  };
  afterEach(() => {
    stops.splice(0).forEach((stop) => stop());
    setSyncSessionOpenFailed(null);
    setActiveSyncSession(null);
  });

  it('consta solo para ESA cuenta, y se avisa a quien escucha una vez por cambio', () => {
    const listener = listen();
    expect(hasSyncSessionOpenFailed('user-1')).toBe(false);

    setSyncSessionOpenFailed('user-1');
    setSyncSessionOpenFailed('user-1');

    expect(hasSyncSessionOpenFailed('user-1')).toBe(true);
    expect(hasSyncSessionOpenFailed('user-2')).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('deja de constar en cuanto se abre una sesión; cerrarla no cambia nada', () => {
    setSyncSessionOpenFailed('user-1');
    setActiveSyncSession(fakeSession('user-1'));
    expect(hasSyncSessionOpenFailed('user-1')).toBe(false);

    setSyncSessionOpenFailed('user-1');
    setActiveSyncSession(null);
    expect(hasSyncSessionOpenFailed('user-1')).toBe(true);
  });

  it('se olvida al retirar a quien la abría, pero no al retirar a otro anterior', () => {
    const previous = { userId: 'user-1', open: () => Promise.resolve() };
    const opener = { userId: 'user-1', open: () => Promise.resolve() };
    setSyncSessionOpener(opener);
    setSyncSessionOpenFailed('user-1');

    clearSyncSessionOpener(previous);
    expect(hasSyncSessionOpenFailed('user-1')).toBe(true);
    clearSyncSessionOpener(opener);
    expect(hasSyncSessionOpenFailed('user-1')).toBe(false);
  });

  it('`reopenSyncSession` la vuelve a abrir, y mientras tanto no consta como fallida', async () => {
    const seen: boolean[] = [];
    const opener = {
      userId: 'user-1',
      open: jest.fn(() => {
        seen.push(hasSyncSessionOpenFailed('user-1'));
        return Promise.resolve();
      }),
    };
    setSyncSessionOpener(opener);
    setSyncSessionOpenFailed('user-1');

    await reopenSyncSession('user-1');

    expect(opener.open).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([false]);
    clearSyncSessionOpener(opener);
  });

  it('sin quien la abra, o para otra cuenta, no toca nada', async () => {
    setSyncSessionOpenFailed('user-1');
    await reopenSyncSession('user-1');
    expect(hasSyncSessionOpenFailed('user-1')).toBe(true);

    const opener = { userId: 'user-2', open: jest.fn(() => Promise.resolve()) };
    setSyncSessionOpener(opener);
    await reopenSyncSession('user-1');
    expect(opener.open).not.toHaveBeenCalled();
    expect(hasSyncSessionOpenFailed('user-1')).toBe(true);
    clearSyncSessionOpener(opener);
  });
});

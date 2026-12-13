import { createFakeTriggerSources } from '@/testing/sync-sources';
import { createNodeSqliteConnection } from '@/testing/node-sqlite';
import { failureOf, NOW } from '@/testing/outbox-fixtures';

import { migrateDatabase } from '../database-schema';
import type { NewOutboxEntry } from '../domain';
import { createOutboxRepository, type OutboxRepository } from '../outbox-repository';
import { wrapConnection } from '../sql-database';
import type { OutboxSender, SessionRefresh } from '../sync-engine';
import { startSyncSession, type SyncSession, type SyncSessionDeps } from '../sync-session';

const USER = 'user-1';
/** Después de todas las filas que se encolan con `NOW`, para que ya les toque enviarse. */
const CLOCK = NOW + 1_000;

const input = (id: string, overrides: Partial<NewOutboxEntry> = {}): NewOutboxEntry => ({
  id,
  userId: USER,
  entity: 'weight',
  entityKey: `key-${id}`,
  op: 'upsert',
  payload: '{"valueKg":72.5}',
  ...overrides,
});

/** Lo que `native.ts` hace con SQLite, con SQL en memoria: una outbox por usuario mientras esté abierta. */
function createFakeOutboxStore(): {
  openOutbox: jest.Mock<ReturnType<SyncSessionDeps['openOutbox']>, [string]>;
  closeOutbox: jest.Mock<Promise<void>, [string]>;
  repositoryOf: (userId: string) => Promise<OutboxRepository>;
} {
  const open = new Map<string, OutboxRepository>();
  const create = async (userId: string): Promise<OutboxRepository> => {
    const existing = open.get(userId);
    if (existing !== undefined) {
      return existing;
    }
    const db = wrapConnection(createNodeSqliteConnection());
    await migrateDatabase(db);
    const repository = createOutboxRepository(db, userId);
    open.set(userId, repository);
    return repository;
  };
  return {
    openOutbox: jest.fn(async (userId: string) => ({
      repository: await create(userId),
      recreated: false,
    })),
    closeOutbox: jest.fn(async (userId: string) => {
      const repository = open.get(userId);
      open.delete(userId);
      await repository?.close();
    }),
    repositoryOf: create,
  };
}

const started: SyncSession[] = [];
afterEach(async () => {
  await Promise.all(started.splice(0).map((session) => session.stop().catch(() => undefined)));
});

function setup(overrides: Partial<SyncSessionDeps> = {}): {
  store: ReturnType<typeof createFakeOutboxStore>;
  fake: ReturnType<typeof createFakeTriggerSources>;
  send: jest.MockedFunction<OutboxSender>;
  refresh: jest.MockedFunction<() => Promise<SessionRefresh>>;
  deps: SyncSessionDeps;
  start: (override?: Partial<SyncSessionDeps>) => Promise<SyncSession>;
} {
  const store = createFakeOutboxStore();
  const fake = createFakeTriggerSources();
  const send = jest.fn<ReturnType<OutboxSender>, Parameters<OutboxSender>>(() => Promise.resolve());
  const refresh = jest.fn<Promise<SessionRefresh>, []>(() => Promise.resolve('renewed'));
  const deps: SyncSessionDeps = {
    userId: USER,
    openOutbox: store.openOutbox,
    closeOutbox: store.closeOutbox,
    send,
    refreshSession: refresh,
    sources: fake.sources,
    now: () => CLOCK,
    random: () => 0,
    ...overrides,
  };
  const start = async (override: Partial<SyncSessionDeps> = {}): Promise<SyncSession> => {
    const session = await startSyncSession({ ...deps, ...override });
    started.push(session);
    return session;
  };
  return { store, fake, send, refresh, deps, start };
}

/** Espera (con un tope) a que se cumpla algo que ocurre en segundo plano, como el envío que dispara un aviso. */
async function until(check: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if (await check()) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('until: the condition never became true');
}

const ids = (send: jest.MockedFunction<OutboxSender>): string[] =>
  send.mock.calls.map(([row]) => row.id);

describe('arranque y encolar', () => {
  it('abre la outbox del usuario y da su sesión', async () => {
    const { start, store } = setup();
    const session = await start();
    expect(session.userId).toBe(USER);
    expect(session.recreated).toBe(false);
    expect(store.openOutbox).toHaveBeenCalledWith(USER);
    expect(await session.repository.list()).toEqual([]);
  });

  it('avisa de que la base se recreó (se perdió lo no sincronizado)', async () => {
    const { start, store } = setup();
    store.openOutbox.mockImplementation(async () => ({
      repository: await store.repositoryOf(USER),
      recreated: true,
    }));
    expect((await start()).recreated).toBe(true);
  });

  it('al arrancar envía lo que quedó en la cola la vez anterior', async () => {
    const { start, send, store } = setup();
    const repository = await store.repositoryOf(USER);
    await repository.enqueue(input('left-1'), NOW);
    await repository.enqueue(input('left-2'), NOW + 1);

    await start();
    await until(async () => (await repository.list()).length === 0);

    expect(ids(send)).toEqual(['left-1', 'left-2']);
  });

  it('enqueue guarda la escritura con el reloj de la sesión y la manda ya', async () => {
    const { start, send } = setup();
    const session = await start();
    // El arranque ya despertó al motor con la cola vacía: lo que salga ahora lo manda `enqueue`, no el arranque.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await session.engine.run();

    const entry = await session.enqueue(input('a'));

    expect(entry).toMatchObject({ id: 'a', createdAt: CLOCK, status: 'pending', attempts: 0 });
    await until(async () => (await session.repository.list()).length === 0);
    expect(ids(send)).toEqual(['a']);
  });

  it('enqueue rechaza una escritura de otra cuenta y no despierta nada', async () => {
    const { start, send } = setup();
    const session = await start();
    await session.engine.run();
    const before = send.mock.calls.length;

    await expect(session.enqueue(input('x', { userId: 'someone-else' }))).rejects.toThrow(
      RangeError,
    );
    await session.engine.run();

    expect(send).toHaveBeenCalledTimes(before);
    expect(await session.repository.list()).toEqual([]);
  });
});

describe('reconectar vacía la cola', () => {
  it('sin red las escrituras esperan y al volver la conexión salen todas', async () => {
    const { start, send, fake } = setup();
    send.mockImplementation(() => Promise.reject(failureOf('network')));
    const session = await start();

    await session.enqueue(input('a'));
    await session.enqueue(input('b'));
    await session.enqueue(input('c'));
    await until(async () => session.engine.getState().phase === 'held');
    expect((await session.repository.list()).map((row) => row.id)).toEqual(['a', 'b', 'c']);

    send.mockImplementation(() => Promise.resolve());
    fake.online(true);
    await until(async () => (await session.repository.list()).length === 0);

    expect(session.engine.getState()).toEqual({ phase: 'idle' });
  });

  it('volver a la app también despierta la cola', async () => {
    const { start, send, fake } = setup();
    send.mockImplementation(() => Promise.reject(failureOf('network')));
    const session = await start();
    await session.enqueue(input('a'));
    await until(async () => session.engine.getState().phase === 'held');

    send.mockImplementation(() => Promise.resolve());
    fake.foreground();
    await until(async () => (await session.repository.list()).length === 0);
  });

  it('«Sincronizar ahora» da cómo acabó la tanda', async () => {
    const { start, send } = setup();
    send.mockImplementation(() => Promise.reject(failureOf('network')));
    const session = await start();
    await session.enqueue(input('a'));
    await until(async () => session.engine.getState().phase === 'held');

    send.mockImplementation(() => Promise.resolve());
    expect(await session.syncNow()).toMatchObject({ outcome: 'idle', sent: 1 });
  });

  it('con la sesión caducada la cola se pausa y «Sincronizar ahora» lo dice', async () => {
    const { start, send, refresh } = setup();
    send.mockImplementation(() => Promise.reject(failureOf('auth', { status: 401 })));
    refresh.mockResolvedValue('expired');
    const session = await start();
    await session.enqueue(input('a'));
    await until(async () => session.engine.getState().phase === 'paused');

    expect(await session.syncNow()).toMatchObject({ outcome: 'paused' });
    expect(await session.repository.get('a')).toMatchObject({ status: 'pending', attempts: 0 });
  });
});

describe('reintentar y descartar a mano (T6.9)', () => {
  const forbidden = failureOf('forbidden', { code: '42501', status: 403 });

  /** Una sesión con una escritura rechazada para siempre (`failed`). */
  async function withFailedRow(): Promise<ReturnType<typeof setup> & { session: SyncSession }> {
    const context = setup();
    context.send.mockImplementation(() => Promise.reject(forbidden));
    const session = await context.start();
    await session.enqueue(input('a'));
    await until(async () => (await session.repository.get('a'))?.status === 'failed');
    return { ...context, session };
  }

  it('retry deja la fila como nueva, con la hora de la sesión, y la manda enviar', async () => {
    const { session, send } = await withFailedRow();
    send.mockImplementation(() => Promise.resolve());

    const result = await session.retry('a');

    expect(result).toEqual({
      kind: 'updated',
      entry: expect.objectContaining({
        id: 'a',
        status: 'pending',
        attempts: 0,
        lastError: null,
        failedAt: null,
        nextAttemptAt: CLOCK,
      }),
    });
    await until(async () => (await session.repository.list()).length === 0);
    expect(ids(send)).toEqual(['a', 'a']);
  });

  it('retry de una fila que no está rechazada no cambia nada ni despierta al motor', async () => {
    const { start, send } = setup();
    send.mockImplementation(() => Promise.reject(failureOf('network')));
    const session = await start();
    await session.enqueue(input('a'));
    await until(async () => session.engine.getState().phase === 'held');
    const before = send.mock.calls.length;
    const run = jest.spyOn(session.engine, 'run');

    expect(await session.retry('a')).toEqual({ kind: 'invalid', reason: 'wrong_status' });
    expect(await session.retry('nada')).toEqual({ kind: 'missing' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(run).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(before);
    expect(await session.repository.get('a')).toMatchObject({ status: 'pending', attempts: 1 });
  });

  it('discard borra una fila rechazada y no se vuelve a enviar', async () => {
    const { session, send } = await withFailedRow();
    send.mockClear();

    expect(await session.discard('a')).toEqual({ kind: 'removed' });
    await session.syncNow();

    expect(await session.repository.list()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it('discard borra también una fila que espera su turno', async () => {
    const { start, send } = setup();
    send.mockImplementation(() => Promise.reject(failureOf('network')));
    const session = await start();
    await session.enqueue(input('a'));
    await until(async () => session.engine.getState().phase === 'held');

    expect(await session.discard('a')).toEqual({ kind: 'removed' });
    expect(await session.repository.list()).toEqual([]);
    expect(await session.discard('a')).toEqual({ kind: 'missing' });
  });

  it('discard de una fila que se está enviando no la borra: su resultado manda', async () => {
    const { start, send } = setup();
    let finish: () => void = () => undefined;
    send.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const session = await start();
    await session.enqueue(input('a'));
    await until(async () => (await session.repository.get('a'))?.status === 'sending');

    expect(await session.discard('a')).toEqual({ kind: 'invalid', reason: 'wrong_status' });
    expect(await session.repository.get('a')).toMatchObject({ status: 'sending' });

    finish();
    await until(async () => (await session.repository.list()).length === 0);
  });

  it('retry y discard avisan a quien mira la cola', async () => {
    const { session, send } = await withFailedRow();
    const listener = jest.fn();
    session.repository.subscribe(listener);
    send.mockImplementation(() => Promise.reject(forbidden));

    await session.retry('a');
    expect(listener).toHaveBeenCalled();
    await until(async () => (await session.repository.get('a'))?.status === 'failed');
    listener.mockClear();

    await session.discard('a');
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('lo que la sesión pasa al motor y a los disparadores', () => {
  it('el freno del primer plano usa el reloj de la sesión', async () => {
    let clock = CLOCK;
    const { start, fake } = setup({ now: () => clock });
    const session = await start();
    await until(async () => session.engine.getState().phase === 'idle');
    const wake = jest.spyOn(session.engine, 'wake');

    fake.foreground();
    clock += 10_000;
    fake.foreground();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(wake).toHaveBeenCalledTimes(2);
  });

  it('el tiempo máximo de un envío es el de la sesión', async () => {
    const { start, send } = setup({ sendTimeoutMs: 20 });
    send.mockImplementation(() => new Promise<void>(() => undefined));
    const session = await start();
    await session.enqueue(input('a'));
    await until(async () => session.engine.getState().phase === 'held');
    expect(await session.repository.get('a')).toMatchObject({ lastError: 'network' });
  });

  it('el azar del «jitter» es el de la sesión', async () => {
    const { start, send } = setup();
    send.mockImplementation(() => Promise.reject(failureOf('server', { status: 500 })));
    const session = await start();
    await session.enqueue(input('a'));
    await until(async () => (await session.repository.get('a'))?.attempts === 1);
    // Con `random() = 0` la espera es la mitad del techo: 1 s tras el primer fallo.
    expect(await session.repository.get('a')).toMatchObject({ nextAttemptAt: CLOCK + 1_000 });
  });
});

describe('la sesión del servidor', () => {
  it('con un 401 renueva con la función que se le da y reenvía sin gastar intento', async () => {
    const { start, send, refresh } = setup();
    send.mockImplementationOnce(() => Promise.reject(failureOf('auth', { status: 401 })));
    const session = await start();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await session.engine.run();

    await session.enqueue(input('a'));
    await until(async () => (await session.repository.list()).length === 0);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(ids(send)).toEqual(['a', 'a']);
  });

  describe('la cola pausada por sesión caducada se reanuda sola (T6.10)', () => {
    async function pausedSession() {
      const harness = setup();
      harness.send.mockImplementation(() => Promise.reject(failureOf('auth', { status: 401 })));
      harness.refresh.mockResolvedValue('expired');
      const session = await harness.start();
      await session.enqueue(input('a'));
      await until(async () => session.engine.getState().phase === 'paused');
      // Cuando la sesión vuelve a valer, el servidor acepta lo que antes rechazaba.
      harness.send.mockImplementation(() => Promise.resolve());
      return { ...harness, session };
    }

    it('al dar la autenticación una sesión válida a ESTA cuenta, la cola sale sin pulsar nada', async () => {
      const { session, fake } = await pausedSession();

      fake.renewed(USER);
      await until(async () => (await session.repository.list()).length === 0);

      expect(session.engine.getState()).toEqual({ phase: 'idle' });
    });

    it('la sesión de otra cuenta no la reanuda: sigue pausada con todas sus filas', async () => {
      const { session, fake } = await pausedSession();

      fake.renewed('otra-cuenta');
      await new Promise<void>((resolve) => setTimeout(resolve, 20));

      expect(session.engine.getState()).toEqual({ phase: 'paused' });
      expect((await session.repository.list()).map((row) => row.id)).toEqual(['a']);
    });

    it('«Sincronizar ahora» también la reanuda', async () => {
      const { session } = await pausedSession();

      expect(await session.syncNow()).toMatchObject({ outcome: 'idle', sent: 1 });
      expect(await session.repository.list()).toEqual([]);
    });
  });
});

describe('un solo motor por cuenta', () => {
  it('arrancar dos veces la misma cuenta da la misma sesión y abre la outbox una vez', async () => {
    const { start, store } = setup();
    const first = await start();
    const second = await start();
    expect(second).toBe(first);
    expect(store.openOutbox).toHaveBeenCalledTimes(1);
  });

  it('dos arranques a la vez también comparten sesión', async () => {
    const { start, store } = setup();
    const [first, second] = await Promise.all([start(), start()]);
    expect(second).toBe(first);
    expect(store.openOutbox).toHaveBeenCalledTimes(1);
  });

  it('cada cuenta tiene su sesión, su outbox y su motor', async () => {
    const { start, store } = setup();
    const one = await start();
    const two = await start({ userId: 'user-2' });
    expect(two).not.toBe(one);
    expect(two.engine).not.toBe(one.engine);
    expect(store.openOutbox.mock.calls.map(([userId]) => userId)).toEqual([USER, 'user-2']);

    await two.enqueue(input('b', { userId: 'user-2' }));
    expect(await one.repository.list()).toEqual([]);
  });
});

describe('parar', () => {
  it('deja de escuchar, para el motor y cierra la outbox de esa cuenta', async () => {
    const { start, store, fake } = setup();
    const session = await start();

    await session.stop();

    expect(fake.unsubscribed).toEqual({ connectivity: 1, foreground: 1, renewed: 1 });
    expect(session.engine.getState()).toEqual({ phase: 'idle' });
    expect(await session.engine.run()).toMatchObject({ outcome: 'stopped' });
    expect(store.closeOutbox).toHaveBeenCalledTimes(1);
    expect(store.closeOutbox).toHaveBeenCalledWith(USER);
  });

  it('desde entonces la red que vuelve no envía nada', async () => {
    const { start, send, fake } = setup();
    const session = await start();
    await session.stop();
    const calls = send.mock.calls.length;

    fake.online(true);
    fake.foreground();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(send).toHaveBeenCalledTimes(calls);
  });

  it('se puede llamar más de una vez: cierra una sola vez y es la misma promesa', async () => {
    const { start, store } = setup();
    const session = await start();
    const first = session.stop();
    const second = session.stop();
    expect(second).toBe(first);
    await first;
    await session.stop();
    expect(store.closeOutbox).toHaveBeenCalledTimes(1);
  });

  it('interrumpe el envío en curso: la fila vuelve a la cola sin gastar intento', async () => {
    const { start, send, store } = setup();
    send.mockImplementation(() => new Promise<void>(() => undefined));
    // La outbox no se cierra de verdad (la base es de memoria): así se puede mirar cómo quedó la fila.
    store.closeOutbox.mockImplementation(() => Promise.resolve());
    const session = await start();
    await session.enqueue(input('a'));
    await until(async () => (await session.repository.get('a'))?.status === 'sending');

    await session.stop();

    expect(await session.repository.get('a')).toMatchObject({ status: 'pending', attempts: 0 });
  });

  it('si cerrar la outbox falla, el cierre falla pero la cuenta se puede arrancar de nuevo', async () => {
    const { start, store } = setup();
    const session = await start();
    store.closeOutbox.mockRejectedValueOnce(new Error('disk gone'));

    await expect(session.stop()).rejects.toThrow('disk gone');

    const again = await start();
    expect(again).not.toBe(session);
  });
});

describe('arrancar de nuevo una cuenta', () => {
  it('tras parar, una sesión nueva con su propio motor', async () => {
    const { start, store } = setup();
    const first = await start();
    await first.stop();

    const second = await start();

    expect(second).not.toBe(first);
    expect(second.engine).not.toBe(first.engine);
    expect(store.openOutbox).toHaveBeenCalledTimes(2);
  });

  it('si se pide mientras se está cerrando, espera al cierre y abre una nueva (no devuelve la parada)', async () => {
    const { start, store } = setup();
    const first = await start();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const realClose = store.closeOutbox.getMockImplementation();
    store.closeOutbox.mockImplementationOnce(async (userId) => {
      await gate;
      await realClose?.(userId);
    });

    const stopping = first.stop();
    const restarting = start();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(store.openOutbox).toHaveBeenCalledTimes(1); // todavía no se abre: la base se está cerrando

    release();
    await stopping;
    const second = await restarting;

    expect(second).not.toBe(first);
    expect(store.openOutbox).toHaveBeenCalledTimes(2);
    expect(await second.engine.run()).not.toMatchObject({ outcome: 'stopped' });
  });
});

describe('fallos al abrir', () => {
  it('si la outbox no abre, el arranque falla y la siguiente llamada vuelve a probar', async () => {
    const { start, store } = setup();
    store.openOutbox.mockRejectedValueOnce(new Error('keystore locked'));

    await expect(start()).rejects.toThrow('keystore locked');
    const session = await start();

    expect(session.userId).toBe(USER);
    expect(store.openOutbox).toHaveBeenCalledTimes(2);
  });

  it('dos arranques a la vez que fallan fallan los dos, sin dejar nada registrado', async () => {
    const { start, store } = setup();
    store.openOutbox.mockRejectedValueOnce(new Error('keystore locked'));

    const results = await Promise.allSettled([start(), start()]);

    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    expect((await start()).userId).toBe(USER);
  });
});

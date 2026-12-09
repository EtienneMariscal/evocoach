import { AppError } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { failureOf, NOW } from '@/testing/outbox-fixtures';
import { createNodeSqliteConnection } from '@/testing/node-sqlite';

import { migrateDatabase } from '../database-schema';
import { BACKOFF_BASE_MS, FAILED_RETENTION_MS, selectNext, type NewOutboxEntry } from '../domain';
import { createOutboxRepository, type OutboxRepository } from '../outbox-repository';
import { wrapConnection } from '../sql-database';
import {
  SEND_TIMEOUT_MS,
  createSyncEngine,
  type OutboxSender,
  type SessionRefresh,
  type SyncEngine,
  type SyncEngineDeps,
} from '../sync-engine';

const USER = 'user-1';
/** Con `random() = 0` el «jitter» deja la espera en la mitad del techo: 1 s tras el primer fallo. */
const FIRST_BACKOFF = BACKOFF_BASE_MS / 2;
/** El reloj de las pruebas: después de todas las filas que se encolan (`NOW + n`), para que ya les toque enviarse. */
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

/** Los motores de la prueba en curso: se paran al acabar (un temporizador pendiente mantendría vivo el proceso de Jest). */
const engines: SyncEngine[] = [];

type Harness = {
  repository: OutboxRepository;
  engine: SyncEngine;
  sent: string[];
  send: jest.MockedFunction<OutboxSender>;
  refresh: jest.MockedFunction<() => Promise<SessionRefresh>>;
};

/** Un motor sobre una outbox de verdad (SQLite en memoria) y un reloj fijo, salvo que la prueba pase otro. */
async function setup(overrides: Partial<SyncEngineDeps> = {}): Promise<Harness> {
  const db = wrapConnection(createNodeSqliteConnection());
  await migrateDatabase(db);
  const repository = createOutboxRepository(db, USER);
  const sent: string[] = [];
  const send = jest.fn<ReturnType<OutboxSender>, Parameters<OutboxSender>>((entry) => {
    sent.push(entry.id);
    return Promise.resolve();
  });
  const refresh = jest.fn<Promise<SessionRefresh>, []>(() => Promise.resolve('renewed'));
  const engine = createSyncEngine({
    repository,
    send,
    refreshSession: refresh,
    now: () => CLOCK,
    random: () => 0,
    ...overrides,
  });
  engines.push(engine);
  return { repository, engine, sent, send, refresh };
}

const failWith = (error: unknown) => (): Promise<void> =>
  Promise.reject(error instanceof Error ? error : new Error(String(error)));

/** Los ids de las filas que se intentaron enviar, en orden (también las que fallaron, que `sent` no ve si el fallo lo pone un `mockImplementationOnce`). */
const calledIds = (send: Harness['send']): string[] => send.mock.calls.map(([row]) => row.id);

let records: LogRecord[] = [];
beforeEach(() => {
  records = [];
  addLogSink((record) => records.push(record));
});
afterEach(async () => {
  await Promise.all(engines.splice(0).map((engine) => engine.stop()));
  resetLogSinks();
  jest.useRealTimers();
});

describe('enviar la cola', () => {
  it('envía las filas por orden de creación y las borra al aceptarlas el servidor', async () => {
    const { repository, engine, sent } = await setup();
    await repository.enqueue(input('b'), NOW + 2);
    await repository.enqueue(input('a'), NOW + 1);
    await repository.enqueue(input('c'), NOW + 3);

    const result = await engine.run();

    expect(sent).toEqual(['a', 'b', 'c']);
    expect(result).toEqual({ outcome: 'idle', sent: 3, retried: 0, failed: 0 });
    expect(await repository.list()).toEqual([]);
  });

  it('con la cola vacía no envía nada, no avisa y deja el motor en reposo', async () => {
    const { engine, send } = await setup();
    expect(await engine.run()).toEqual({ outcome: 'idle', sent: 0, retried: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(records.filter((record) => record.event.startsWith('sync.'))).toEqual([]);
  });

  it('las filas de una misma clave salen una tras otra, por orden, aunque se encolen revueltas', async () => {
    const { repository, engine, sent } = await setup();
    await repository.enqueue(input('s2', { entityKey: 'log:1' }), NOW + 2);
    await repository.enqueue(input('s1', { entityKey: 'log:1' }), NOW + 1);
    await repository.enqueue(input('other', { entityKey: 'log:2' }), NOW + 3);
    await engine.run();
    expect(sent).toEqual(['s1', 's2', 'other']);
  });

  it('un envío cada vez: nunca hay dos en vuelo', async () => {
    const { repository, engine, send } = await setup();
    let inFlight = 0;
    let peak = 0;
    send.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
    });
    await repository.enqueue(input('a'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    await Promise.all([engine.run(), engine.run(), engine.run()]);
    expect(peak).toBe(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('varias peticiones a la vez comparten la misma tanda', async () => {
    const { repository, engine } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    const first = engine.run();
    const second = engine.run();
    expect(second).toBe(first);
    await first;
  });

  describe('una petición que llega justo al acabar la tanda', () => {
    /**
     * Hace que la lectura que cierra la primera tanda (la que ya no ve nada que enviar) encole `late` y pida otra vuelta, como
     * lo haría un disparador que llega entre esa lectura y el final de la tanda.
     */
    function requestAtTheEnd(h: Harness, late: [string, number][]): void {
      const realList = h.repository.list.bind(h.repository);
      let triggered = false;
      jest.spyOn(h.repository, 'list').mockImplementation(async () => {
        const rows = await realList();
        if (!triggered && selectNext(rows, CLOCK) === null) {
          triggered = true;
          for (const [id, at] of late) {
            await h.repository.enqueue(input(id), at);
          }
          void h.engine.run();
        }
        return rows;
      });
    }

    it('se atiende en la misma llamada: no se pierde el aviso', async () => {
      const h = await setup();
      await h.repository.enqueue(input('a'), NOW + 1);
      requestAtTheEnd(h, [['late', NOW + 2]]);

      const result = await h.engine.run();

      expect(calledIds(h.send)).toEqual(['a', 'late']);
      expect(result).toEqual({ outcome: 'idle', sent: 2, retried: 0, failed: 0 });
      expect(await h.repository.list()).toEqual([]);
    });

    it('suma lo que pasó en las dos vueltas y da cómo acabó la última', async () => {
      const h = await setup();
      await h.repository.enqueue(input('ok'), NOW + 1);
      await h.repository.enqueue(input('bad1'), NOW + 2);
      await h.repository.enqueue(input('slow1'), NOW + 3);
      requestAtTheEnd(h, [
        ['bad2', NOW + 4],
        ['slow2', NOW + 5],
        ['offline', NOW + 6],
      ]);
      h.send.mockImplementation((row) => {
        if (row.id.startsWith('bad')) {
          return failWith(failureOf('forbidden', { code: '42501', status: 403 }))();
        }
        if (row.id.startsWith('slow')) {
          return failWith(failureOf('server', { status: 500 }))();
        }
        return row.id === 'offline' ? failWith(failureOf('network'))() : Promise.resolve();
      });

      expect(await h.engine.run()).toEqual({ outcome: 'held', sent: 1, retried: 3, failed: 2 });
    });
  });

  it('tras acabar, una petición nueva abre otra tanda', async () => {
    const { repository, engine, sent } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    await engine.run();
    await repository.enqueue(input('b'), NOW + 2);
    await engine.run();
    expect(sent).toEqual(['a', 'b']);
  });

  it('el resumen cuenta lo enviado, lo que espera y lo definitivo', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('ok'), NOW + 1);
    await repository.enqueue(input('slow'), NOW + 2);
    await repository.enqueue(input('bad'), NOW + 3);
    send.mockImplementation((entry) =>
      entry.id === 'slow'
        ? failWith(failureOf('server', { status: 500 }))()
        : entry.id === 'bad'
          ? failWith(failureOf('forbidden', { code: '42501', status: 403 }))()
          : Promise.resolve(),
    );
    expect(await engine.run()).toEqual({ outcome: 'idle', sent: 1, retried: 1, failed: 1 });
  });
});

describe('un mensaje envenenado no bloquea a los demás', () => {
  it('una fila rechazada para siempre pasa a definitiva y las demás salen', async () => {
    const { repository, engine, send, sent } = await setup();
    await repository.enqueue(input('poison'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    await repository.enqueue(input('c'), NOW + 3);
    send.mockImplementation((entry) =>
      entry.id === 'poison'
        ? failWith(failureOf('validation', { code: '23514', status: 400 }))()
        : (sent.push(entry.id), Promise.resolve()),
    );

    await engine.run();

    expect(sent).toEqual(['b', 'c']);
    const left = await repository.list();
    expect(left.map((row) => [row.id, row.status, row.lastError])).toEqual([
      ['poison', 'failed', 'validation'],
    ]);
  });

  it('bloquea solo a las posteriores de SU clave, no a las de otras', async () => {
    const { repository, engine, send, sent } = await setup();
    await repository.enqueue(input('poison', { entityKey: 'log:1' }), NOW + 1);
    await repository.enqueue(input('behind', { entityKey: 'log:1' }), NOW + 2);
    await repository.enqueue(input('free', { entityKey: 'log:2' }), NOW + 3);
    send.mockImplementation((entry) =>
      entry.id === 'poison'
        ? failWith(failureOf('forbidden', { code: '42501', status: 403 }))()
        : (sent.push(entry.id), Promise.resolve()),
    );

    await engine.run();

    expect(sent).toEqual(['free']);
    expect((await repository.list()).map((row) => [row.id, row.status])).toEqual([
      ['poison', 'failed'],
      ['behind', 'pending'],
    ]);
  });

  it('un 5xx de una fila espera con «backoff» y no frena a las demás', async () => {
    const { repository, engine, send, sent } = await setup();
    await repository.enqueue(input('flaky'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    send.mockImplementation((entry) =>
      entry.id === 'flaky'
        ? failWith(failureOf('server', { status: 500 }))()
        : (sent.push(entry.id), Promise.resolve()),
    );

    const result = await engine.run();

    expect(result.outcome).toBe('idle');
    expect(sent).toEqual(['b']);
    expect(await repository.get('flaky')).toMatchObject({
      status: 'pending',
      attempts: 1,
      nextAttemptAt: CLOCK + FIRST_BACKOFF,
      lastError: 'server',
    });
  });

  it('un éxito idempotente (23505) saca la fila de la cola y cuenta como enviada', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('dup'), NOW + 1);
    send.mockImplementation(failWith(failureOf('conflict', { code: '23505', status: 409 })));
    expect(await engine.run()).toEqual({ outcome: 'idle', sent: 1, retried: 0, failed: 0 });
    expect(await repository.list()).toEqual([]);
    expect(records.filter((record) => record.event === 'sync.send_failed')).toEqual([]);
  });

  it('un error que no es de la app se traduce y se reintenta unas veces antes de darlo por definitivo', async () => {
    let clock = NOW;
    const { repository, engine, send } = await setup({ now: () => clock });
    await repository.enqueue(input('odd'), NOW);
    send.mockImplementation(failWith(new Error('algo raro')));

    for (let round = 1; round <= 3; round += 1) {
      await engine.run();
      const row = await repository.get('odd');
      expect(row).toMatchObject({ attempts: round, lastError: 'unknown' });
      clock = (row?.nextAttemptAt ?? clock) + 1;
    }
    expect(await repository.get('odd')).toMatchObject({ status: 'failed', attempts: 3 });
  });
});

describe('espera entre intentos', () => {
  it('reenvía sola cuando llega la hora de la fila que esperaba', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine, send } = await setup({ now: undefined });
    await repository.enqueue(input('flaky'), NOW);
    send.mockImplementationOnce(failWith(failureOf('server', { status: 500 })));

    await engine.run();
    expect(calledIds(send)).toEqual(['flaky']);
    expect((await repository.get('flaky'))?.status).toBe('pending');

    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF - 1);
    expect(send).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await repository.list()).toEqual([]);
    await engine.stop();
  });

  it('sin filas esperando no deja ningún temporizador', async () => {
    jest.useFakeTimers();
    const { repository, engine } = await setup({ now: undefined });
    await repository.enqueue(input('a'), Date.now());
    await engine.run();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('un único temporizador: el último plan sustituye al anterior', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine, send } = await setup({ now: undefined });
    await repository.enqueue(input('a'), NOW);
    await repository.enqueue(input('b'), NOW + 1);
    send.mockImplementation(failWith(failureOf('server', { status: 500 })));
    await engine.run();
    await engine.run();
    expect(jest.getTimerCount()).toBe(1);
    await engine.stop();
  });
});

describe('sin red', () => {
  it('el primer fallo de red corta la tanda: las demás filas ni se prueban', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    await repository.enqueue(input('c'), NOW + 3);
    send.mockImplementation(failWith(failureOf('network')));

    const result = await engine.run();

    expect(result).toEqual({ outcome: 'held', sent: 0, retried: 1, failed: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect((await repository.list()).map((row) => [row.id, row.attempts])).toEqual([
      ['a', 1],
      ['b', 0],
      ['c', 0],
    ]);
    expect(engine.getState()).toEqual({ phase: 'held' });
  });

  it('el límite de peticiones (429) también corta la tanda', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    send.mockImplementation(failWith(failureOf('rate_limited', { status: 429 })));
    expect((await engine.run()).outcome).toBe('held');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('mientras dura la espera global no se envía nada, ni siquiera lo recién encolado', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    send.mockImplementationOnce(failWith(failureOf('network')));
    await engine.run();

    await repository.enqueue(input('fresh'), NOW + 2);
    expect(await engine.run()).toEqual({ outcome: 'held', sent: 0, retried: 0, failed: 0 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('pasada la espera sondea con la fila más antigua y, si sale bien, sigue con todas', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine, send } = await setup({ now: undefined });
    await repository.enqueue(input('a'), NOW);
    await repository.enqueue(input('b'), NOW + 1);
    send.mockImplementationOnce(failWith(failureOf('network')));
    await engine.run();
    expect(calledIds(send)).toEqual(['a']);

    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF);

    expect(calledIds(send)).toEqual(['a', 'a', 'b']);
    expect(await repository.list()).toEqual([]);
    expect(engine.getState()).toEqual({ phase: 'idle' });
    await engine.stop();
  });

  it('la espera global crece con los fallos seguidos aunque haya otras filas que ya tocan, y wake la reinicia', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine, send } = await setup({ now: undefined });
    await repository.enqueue(input('a'), NOW);
    await repository.enqueue(input('b'), NOW + 1);
    send.mockImplementation(failWith(failureOf('network')));

    await engine.run(); // a falla: espera global de 1 s
    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF); // el sondeo (a) falla: 2 s
    expect(calledIds(send)).toEqual(['a', 'a']);
    // b ya toca, pero la espera global no ha acabado: no se prueba otra fila para ver si hay red.
    await jest.advanceTimersByTimeAsync(2 * FIRST_BACKOFF - 1);
    expect(calledIds(send)).toEqual(['a', 'a']);
    await jest.advanceTimersByTimeAsync(1); // tercer fallo: 4 s
    expect(calledIds(send)).toEqual(['a', 'a', 'a']);

    await engine.wake(); // la red vuelve (o «Sincronizar ahora»): se prueba ya y la cuenta empieza de cero
    expect(calledIds(send)).toEqual(['a', 'a', 'a', 'a']);
    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF - 1);
    expect(calledIds(send)).toHaveLength(4);
    // 1 s, no 8 s: `a` espera por su cuenta (lleva 4 intentos) y el sondeo se hace con la otra fila.
    await jest.advanceTimersByTimeAsync(1);
    expect(calledIds(send)).toEqual(['a', 'a', 'a', 'a', 'b']);
    await engine.stop();
  });

  it('si el temporizador salta un instante antes de tiempo para el reloj, vuelve a armarse y no deja la cola parada', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    let skewMs = 0;
    const { repository, engine, send } = await setup({ now: () => Date.now() - skewMs });
    await repository.enqueue(input('a'), NOW);
    send.mockImplementationOnce(failWith(failureOf('network')));
    await engine.run(); // espera 1 s

    skewMs = 1; // el reloj va 1 ms por detrás del temporizador
    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF);
    expect(send).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(1);

    await jest.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await repository.list()).toEqual([]);
    await engine.stop();
  });

  it('un envío que sale bien reinicia la espera global', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine, send } = await setup({ now: undefined });
    await repository.enqueue(input('a'), NOW);
    send.mockImplementation(failWith(failureOf('network')));
    await engine.run(); // espera 1 s
    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF); // el sondeo falla: espera 2 s
    send.mockImplementation(() => Promise.resolve());
    await jest.advanceTimersByTimeAsync(2 * FIRST_BACKOFF);
    expect(calledIds(send)).toEqual(['a', 'a', 'a']);
    expect(await repository.list()).toEqual([]);

    await repository.enqueue(input('b'), Date.now());
    send.mockImplementationOnce(failWith(failureOf('network')));
    await engine.run();
    // De nuevo 1 s, no 4 s: el éxito reinició la cuenta.
    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF);
    expect(calledIds(send)).toEqual(['a', 'a', 'a', 'b', 'b']);
    await engine.stop();
  });

  it('un éxito idempotente también reinicia la espera global', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine, send } = await setup({ now: undefined });
    await repository.enqueue(input('a'), NOW);
    send.mockImplementationOnce(failWith(failureOf('network')));
    send.mockImplementationOnce(failWith(failureOf('conflict', { code: '23505', status: 409 })));
    await engine.run(); // sin red: espera 1 s
    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF); // el servidor ya la tenía: éxito
    expect(await repository.list()).toEqual([]);

    await repository.enqueue(input('b'), Date.now());
    send.mockImplementationOnce(failWith(failureOf('network')));
    await engine.run();
    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF); // otra vez 1 s, no 2 s
    expect(send).toHaveBeenCalledTimes(4);
    await engine.stop();
  });

  it('wake quita la espera, adelanta las filas y envía ya', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    send.mockImplementationOnce(failWith(failureOf('network')));
    await engine.run();
    expect((await repository.get('a'))?.nextAttemptAt).toBe(CLOCK + FIRST_BACKOFF);

    const result = await engine.wake();

    expect(result).toEqual({ outcome: 'idle', sent: 2, retried: 0, failed: 0 });
    expect(calledIds(send)).toEqual(['a', 'a', 'b']);
    expect(engine.getState()).toEqual({ phase: 'idle' });
  });

  it('un envío que no acaba en el tiempo dado cuenta como fallo de red y aborta la señal', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine, send } = await setup({ now: undefined });
    await repository.enqueue(input('hung'), NOW);
    let signal: AbortSignal | undefined;
    send.mockImplementation((_entry, context) => {
      signal = context.signal;
      return new Promise<void>(() => undefined);
    });

    const running = engine.run();
    await jest.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);
    const result = await running;

    expect(signal?.aborted).toBe(true);
    expect(result.outcome).toBe('held');
    expect(await repository.get('hung')).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastError: 'network',
    });
    await engine.stop();
  });

  it('el tiempo máximo del envío se puede cambiar', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine, send } = await setup({ now: undefined, sendTimeoutMs: 50 });
    await repository.enqueue(input('hung'), NOW);
    send.mockImplementation(() => new Promise<void>(() => undefined));
    const running = engine.run();
    await jest.advanceTimersByTimeAsync(50);
    expect((await running).outcome).toBe('held');
    await engine.stop();
  });

  it('un envío que acaba a tiempo no deja temporizadores colgados', async () => {
    jest.useFakeTimers();
    const { repository, engine } = await setup({ now: undefined });
    await repository.enqueue(input('a'), Date.now());
    await engine.run();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('un envío que lanza al instante, sin ser async, también es un fallo de la fila', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW);
    send.mockImplementation(() => {
      throw failureOf('forbidden', { code: '42501', status: 403 });
    });
    expect(await engine.run()).toEqual({ outcome: 'idle', sent: 0, retried: 0, failed: 1 });
  });
});

describe('sesión caducada', () => {
  const expired = (): Promise<void> => failWith(failureOf('auth', { status: 401 }))();

  it('renueva la sesión y reenvía ya, sin gastar un intento', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('a'), NOW);
    send.mockImplementationOnce(expired);

    const result = await engine.run();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calledIds(send)).toEqual(['a', 'a']);
    expect(result).toEqual({ outcome: 'idle', sent: 1, retried: 0, failed: 0 });
    expect(await repository.list()).toEqual([]);
  });

  it('si la renovación se rechaza, pausa la cola: conserva la fila y no vuelve a enviar', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('a'), NOW);
    await repository.enqueue(input('b'), NOW + 1);
    send.mockImplementation(expired);
    refresh.mockResolvedValue('expired');

    const result = await engine.run();

    expect(result).toEqual({ outcome: 'paused', sent: 0, retried: 0, failed: 0 });
    expect(engine.getState()).toEqual({ phase: 'paused' });
    expect(await repository.get('a')).toMatchObject({
      status: 'pending',
      attempts: 0,
      lastError: 'auth',
    });
    expect(await repository.get('b')).toMatchObject({ status: 'pending', attempts: 0 });
    expect(send).toHaveBeenCalledTimes(1);

    expect((await engine.run()).outcome).toBe('paused');
    expect((await engine.wake()).outcome).toBe('paused');
    expect(send).toHaveBeenCalledTimes(1);
    expect(records.find((record) => record.event === 'sync.paused')?.fields).toEqual({
      reason: 'session_expired',
    });
  });

  it('resume tras iniciar sesión quita la pausa y envía lo pendiente', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('a'), NOW);
    send.mockImplementationOnce(expired);
    refresh.mockResolvedValueOnce('expired');
    await engine.run();

    const result = await engine.resume();

    expect(result).toEqual({ outcome: 'idle', sent: 1, retried: 0, failed: 0 });
    expect(calledIds(send)).toEqual(['a', 'a']);
    expect(engine.getState()).toEqual({ phase: 'idle' });
  });

  it('resume también adelanta las filas que esperaban su turno (hace lo que wake)', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('waiting'), NOW + 1);
    await repository.enqueue(input('stale'), NOW + 2);
    send.mockImplementation((row) =>
      row.id === 'waiting' ? failWith(failureOf('server', { status: 500 }))() : expired(),
    );
    refresh.mockResolvedValue('expired');
    await engine.run();
    expect(engine.getState()).toEqual({ phase: 'paused' });
    expect((await repository.get('waiting'))?.nextAttemptAt).toBeGreaterThan(CLOCK);

    send.mockImplementation(() => Promise.resolve());
    const result = await engine.resume();

    expect(result).toEqual({ outcome: 'idle', sent: 2, retried: 0, failed: 0 });
    expect(await repository.list()).toEqual([]);
  });

  it('si la sesión renovada tampoco vale, pausa en vez de repetir para siempre', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('a'), NOW);
    send.mockImplementation(expired);

    const result = await engine.run();

    expect(result.outcome).toBe('paused');
    expect(send).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(await repository.get('a')).toMatchObject({ status: 'pending', attempts: 0 });
    expect(records.find((record) => record.event === 'sync.paused')?.fields).toEqual({
      reason: 'session_rejected',
    });
  });

  it('un envío que sale bien entre dos 401 permite renovar otra vez', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    send
      .mockImplementationOnce(expired) // a: 401 → renueva
      .mockImplementationOnce(() => Promise.resolve()) // a: bien
      .mockImplementationOnce(expired); // b: 401 → renueva de nuevo
    expect((await engine.run()).outcome).toBe('idle');
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(await repository.list()).toEqual([]);
  });

  it('un rechazo definitivo entre dos 401 también reinicia la cuenta (el servidor aceptó la sesión)', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    send
      .mockImplementationOnce(expired) // a: 401 → renueva
      .mockImplementationOnce(failWith(failureOf('forbidden', { code: '42501', status: 403 })))
      .mockImplementationOnce(expired) // b: 401 → renueva
      .mockImplementationOnce(() => Promise.resolve());
    expect((await engine.run()).outcome).toBe('idle');
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('si no se puede ni preguntar por la sesión (sin red) se espera, no se pide iniciar sesión', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('a'), NOW);
    send.mockImplementation(expired);
    refresh.mockResolvedValue('offline');

    const result = await engine.run();

    expect(result.outcome).toBe('held');
    expect(engine.getState()).toEqual({ phase: 'held' });
    expect(await repository.get('a')).toMatchObject({ status: 'pending', attempts: 0 });
  });

  it('si la renovación lanza, se trata como «sin red» y se avisa solo del tipo de fallo', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('a'), NOW);
    send.mockImplementation(expired);
    refresh.mockRejectedValue(new Error('token abc123 de ana@example.com'));

    expect((await engine.run()).outcome).toBe('held');
    const record = records.find((entry) => entry.event === 'sync.refresh_failed');
    expect(record).toBeDefined();
    expect(JSON.stringify(record?.fields)).not.toMatch(/abc123|ana@/);
  });

  it('un 42501 sin 401 es la RLS, no la sesión: definitiva y sin renovar', async () => {
    const { repository, engine, send, refresh } = await setup();
    await repository.enqueue(input('a'), NOW);
    send.mockImplementation(failWith(failureOf('auth', { code: '42501', status: 403 })));
    expect(await engine.run()).toEqual({ outcome: 'idle', sent: 0, retried: 0, failed: 1 });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('al empezar la tanda', () => {
  it('las filas que se quedaron enviando (la app se cerró) vuelven a la cola y se envían', async () => {
    const { repository, engine, sent } = await setup();
    await repository.enqueue(input('a'), NOW);
    await repository.apply('a', { type: 'claim' }, { now: NOW });
    expect((await repository.get('a'))?.status).toBe('sending');

    await engine.run();

    expect(sent).toEqual(['a']);
    expect(await repository.list()).toEqual([]);
  });

  it('borra las definitivas que llevan 30 días', async () => {
    let clock = NOW;
    const { repository, engine, send } = await setup({ now: () => clock });
    await repository.enqueue(input('old'), NOW);
    send.mockImplementationOnce(failWith(failureOf('forbidden', { code: '42501', status: 403 })));
    await engine.run();
    expect((await repository.get('old'))?.status).toBe('failed');

    clock = NOW + FAILED_RETENTION_MS;
    await engine.run();

    expect(await repository.get('old')).toBeNull();
  });
});

describe('fallos del almacenamiento local', () => {
  it('no lanza: da `error`, lo registra sin datos y la siguiente tanda funciona', async () => {
    const { repository, engine, sent } = await setup();
    await repository.enqueue(input('a'), NOW);
    const list = jest.spyOn(repository, 'list').mockRejectedValueOnce(new Error('disk full'));

    const result = await engine.run();

    expect(result).toEqual({ outcome: 'error', sent: 0, retried: 0, failed: 0 });
    expect(records.find((record) => record.event === 'sync.run_failed')?.level).toBe('error');
    list.mockRestore();
    expect((await engine.run()).outcome).toBe('idle');
    expect(sent).toEqual(['a']);
  });

  it('si no se puede guardar el resultado de un envío, la fila se recupera en la tanda siguiente', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW);
    const realApply = repository.apply.bind(repository);
    jest.spyOn(repository, 'apply').mockImplementation((id, event, ctx) => {
      if (event.type === 'succeed') {
        return Promise.reject(new Error('disk full'));
      }
      return realApply(id, event, ctx);
    });

    expect((await engine.run()).outcome).toBe('error');
    expect((await repository.get('a'))?.status).toBe('sending');

    jest.restoreAllMocks();
    expect((await engine.run()).outcome).toBe('idle');
    expect(send).toHaveBeenCalledTimes(2);
    expect(await repository.list()).toEqual([]);
  });

  it('si wakeAll falla, wake da `error` sin lanzar', async () => {
    const { repository, engine } = await setup();
    jest.spyOn(repository, 'wakeAll').mockRejectedValueOnce(new Error('locked'));
    expect(await engine.wake()).toEqual({ outcome: 'error', sent: 0, retried: 0, failed: 0 });
    expect(records.find((record) => record.event === 'sync.wake_failed')).toBeDefined();
  });

  it('una fila que desaparece entre mirarla y cogerla (se vació la cola) se salta', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    const realApply = repository.apply.bind(repository);
    jest.spyOn(repository, 'apply').mockImplementation(async (id, event, ctx) => {
      if (id === 'a' && event.type === 'claim') {
        await realApply('a', { type: 'discard' }, ctx);
      }
      return realApply(id, event, ctx);
    });

    const result = await engine.run();

    expect(result.sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(['succeed', 'fail'] as const)(
    'un «%s» que el dominio rechaza corta la tanda en vez de dar vueltas',
    async (type) => {
      const { repository, engine, send } = await setup();
      await repository.enqueue(input('a'), NOW);
      const realApply = repository.apply.bind(repository);
      jest
        .spyOn(repository, 'apply')
        .mockImplementation((id, event, ctx) =>
          event.type === type
            ? Promise.resolve({ kind: 'invalid', reason: 'wrong_status' })
            : realApply(id, event, ctx),
        );
      send.mockImplementation(
        type === 'fail' ? failWith(failureOf('server', { status: 500 })) : () => Promise.resolve(),
      );

      expect((await engine.run()).outcome).toBe('error');
      expect(send).toHaveBeenCalledTimes(1);
      expect(records.find((record) => record.event === 'sync.apply_rejected')?.fields).toEqual({
        reason: 'wrong_status',
      });
    },
  );

  it('un hecho que el dominio no admite al coger la fila corta la tanda en vez de dar vueltas', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW);
    jest.spyOn(repository, 'apply').mockResolvedValue({ kind: 'invalid', reason: 'not_due' });

    expect((await engine.run()).outcome).toBe('error');
    expect(send).not.toHaveBeenCalled();
    expect(records.find((record) => record.event === 'sync.apply_rejected')?.fields).toEqual({
      reason: 'not_due',
    });
  });
});

describe('estado y avisos', () => {
  it('pasa por «enviando» solo cuando envía de verdad y vuelve a reposo', async () => {
    const { repository, engine } = await setup();
    const phases: string[] = [];
    engine.subscribe((state) => phases.push(state.phase));

    await engine.run();
    expect(phases).toEqual([]);

    await repository.enqueue(input('a'), NOW);
    await engine.run();
    expect(phases).toEqual(['syncing', 'idle']);
  });

  it('getState da el mismo objeto mientras no cambie la fase', async () => {
    const { engine } = await setup();
    const first = engine.getState();
    await engine.run();
    expect(engine.getState()).toBe(first);
  });

  it('el aviso se puede quitar y un oyente roto no rompe la cola ni a los demás', async () => {
    const { repository, engine, sent } = await setup();
    const quiet = jest.fn();
    const heard = jest.fn();
    const off = engine.subscribe(quiet);
    engine.subscribe(() => {
      throw new Error('ui rota');
    });
    engine.subscribe(heard);
    off();

    await repository.enqueue(input('a'), NOW);
    await engine.run();

    expect(quiet).not.toHaveBeenCalled();
    expect(heard).toHaveBeenCalledWith({ phase: 'syncing' });
    expect(sent).toEqual(['a']);
  });
});

describe('parar el motor', () => {
  it('interrumpe el envío en curso: la fila vuelve a la cola sin gastar intento', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW);
    let signal: AbortSignal | undefined;
    let started!: () => void;
    const hasStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    send.mockImplementation(
      (_entry, context) =>
        new Promise<void>((_resolve, reject) => {
          signal = context.signal;
          context.signal.addEventListener('abort', () => reject(new Error('aborted')));
          started();
        }),
    );

    const running = engine.run();
    await hasStarted;
    await engine.stop();
    // Cuando `stop` acaba, la fila ya está de vuelta en la cola: no hay que esperar a la tanda por otro lado.
    expect(await repository.get('a')).toMatchObject({ status: 'pending', attempts: 0 });
    const result = await running;

    expect(signal?.aborted).toBe(true);
    expect(result.outcome).toBe('stopped');
    expect(engine.getState()).toEqual({ phase: 'idle' });
  });

  it('si se para entre dos envíos, termina el guardado de la fila enviada y no coge otra', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW + 1);
    await repository.enqueue(input('b'), NOW + 2);
    const realApply = repository.apply.bind(repository);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reached!: () => void;
    const hasReached = new Promise<void>((resolve) => {
      reached = resolve;
    });
    jest.spyOn(repository, 'apply').mockImplementation(async (id, event, ctx) => {
      if (event.type === 'succeed') {
        reached();
        await gate;
      }
      return realApply(id, event, ctx);
    });

    const running = engine.run();
    await hasReached; // `a` ya se envió y se está guardando su resultado
    const stopping = engine.stop();
    release();
    await stopping;

    expect(await running).toMatchObject({ outcome: 'stopped', sent: 1 });
    expect(calledIds(send)).toEqual(['a']);
    expect(await repository.get('a')).toBeNull();
    expect(await repository.get('b')).toMatchObject({ status: 'pending', attempts: 0 });
  });

  it('no espera a un envío que ignora la señal: la fila vuelve a la cola y stop acaba', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW);
    let started!: () => void;
    const hasStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    send.mockImplementation(() => {
      started();
      return new Promise<void>(() => undefined); // no mira la señal y no acaba nunca
    });

    const running = engine.run();
    await hasStarted;
    await engine.stop();

    expect(await running).toMatchObject({ outcome: 'stopped', sent: 0 });
    expect(await repository.get('a')).toMatchObject({ status: 'pending', attempts: 0 });
  });

  it('quita el temporizador y desde entonces ni run, wake ni resume hacen nada', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine, send } = await setup({ now: undefined });
    await repository.enqueue(input('a'), NOW);
    send.mockImplementationOnce(failWith(failureOf('server', { status: 500 })));
    await engine.run();
    expect(jest.getTimerCount()).toBe(1);

    await engine.stop();

    expect(jest.getTimerCount()).toBe(0);
    // Tras parar, la base puede estar cerrándose: ni siquiera se lee.
    const touched = [
      jest.spyOn(repository, 'list'),
      jest.spyOn(repository, 'recoverInterrupted'),
      jest.spyOn(repository, 'purgeExpired'),
      jest.spyOn(repository, 'wakeAll'),
    ];
    const stopped = { outcome: 'stopped', sent: 0, retried: 0, failed: 0 };
    expect(await engine.run()).toEqual(stopped);
    expect(await engine.wake()).toEqual(stopped);
    expect(await engine.resume()).toEqual(stopped);
    expect(send).toHaveBeenCalledTimes(1);
    for (const spy of touched) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('un plan de despertar pedido justo mientras se para no deja ningún temporizador', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(CLOCK);
    const { repository, engine } = await setup({ now: undefined });
    await repository.enqueue(input('waiting'), NOW);
    await repository.apply('waiting', { type: 'claim' }, { now: CLOCK });
    await repository.apply(
      'waiting',
      { type: 'fail', failure: failureOf('server', { status: 500 }) },
      { now: CLOCK, random: () => 0 },
    );
    const realList = repository.list.bind(repository);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    jest.spyOn(repository, 'list').mockImplementation(async () => {
      await gate;
      return realList();
    });

    const running = engine.run();
    await jest.advanceTimersByTimeAsync(0);
    const stopping = engine.stop();
    release();
    await stopping;
    await running;

    expect(jest.getTimerCount()).toBe(0);
  });

  it('parar sin nada en marcha acaba al instante', async () => {
    const { engine } = await setup();
    await expect(engine.stop()).resolves.toBeUndefined();
  });
});

describe('lo que se registra', () => {
  it('un fallo de envío deja el código y el tipo, nunca el mensaje ni el contenido de la fila', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a', { payload: '{"note":"me duele la rodilla"}' }), NOW);
    send.mockImplementation(
      failWith(new AppError('forbidden', { source: 'postgrest', code: '42501', status: 403 })),
    );

    await engine.run();

    const record = records.find((entry) => entry.event === 'sync.send_failed');
    expect(record?.level).toBe('warn');
    expect(record?.fields).toMatchObject({ code: 'forbidden', kind: 'forbidden', attempt: 1 });
    expect(JSON.stringify(records.map((entry) => entry.fields))).not.toMatch(/rodilla/);
  });

  it('un error ajeno con un mensaje con datos solo deja su clase y su código', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW);
    send.mockImplementation(failWith(new TypeError('peso 72,5 kg de Ana')));
    await engine.run();
    expect(JSON.stringify(records.map((entry) => entry.fields))).not.toMatch(/Ana|72,5/);
  });

  it('también avisa cuando no salió ninguna pero hubo fallos', async () => {
    const { repository, engine, send } = await setup();
    await repository.enqueue(input('a'), NOW);
    send.mockImplementation(failWith(failureOf('forbidden', { code: '42501', status: 403 })));
    await engine.run();
    expect(records.find((record) => record.event === 'sync.run_finished')).toMatchObject({
      fields: { count: 0 },
    });
  });

  it('al acabar una tanda con trabajo avisa de cuántas salieron', async () => {
    const { repository, engine } = await setup();
    await repository.enqueue(input('a'), NOW);
    await repository.enqueue(input('b'), NOW + 1);
    await engine.run();
    expect(records.find((record) => record.event === 'sync.run_finished')).toMatchObject({
      level: 'info',
      fields: { count: 2 },
    });
  });
});

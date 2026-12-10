import { createFakeTriggerSources } from '@/testing/sync-sources';
import { createNodeSqliteConnection } from '@/testing/node-sqlite';
import { NOW } from '@/testing/outbox-fixtures';

import { migrateDatabase } from '../database-schema';
import { createOutboxRepository, type OutboxRepository } from '../outbox-repository';
import { createRpcSender, type RpcClient } from '../rpc-sender';
import { wrapConnection } from '../sql-database';
import { startSyncSession, type SyncSession } from '../sync-session';
import { enqueueSyncWrite, setActiveSyncSession } from '../sync-writer';
import type { SyncWrite } from '../sync-writes';

/**
 * La aceptación de T6.6 de punta a punta, sin móvil: una escritura del cliente SIN RED se guarda en una outbox de SQL real, y al
 * volver la conexión el motor real la manda por el emisor real a la RPC (de mentira) y la cola se vacía. Lo que NO prueba es la
 * red, SQLCipher ni el servidor: eso es de un móvil y de la migración 022 (pgTAP).
 */
const USER = 'user-1';
const CLOCK = NOW + 1_000;
const DAY = '2026-12-09';
const MEAL_A = '0193c3a4-0000-7000-8000-00000000000a';
const MEAL_B = '0193c3a4-0000-7000-8000-00000000000b';
const rec = (n: number): string =>
  `0193c3a4-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`;
const at = (second: number): string => `2026-12-09T10:00:${String(second).padStart(2, '0')}.000Z`;

const mark = (meal: string, n: number, second: number): SyncWrite => ({
  entity: 'meal_completion',
  op: 'upsert',
  payload: {
    id: rec(n),
    meal_id: meal,
    local_date: DAY,
    status: 'done',
    client_updated_at: at(second),
  },
});
const measure = (
  n: number,
  value: number,
  second: number,
  type: 'weight' | 'waist' = 'weight',
): SyncWrite => ({
  entity: 'measurement',
  op: 'upsert',
  payload: { id: rec(n), type, local_date: DAY, value, client_updated_at: at(second) },
});
const unmark = (meal: string, second: number): SyncWrite => ({
  entity: 'meal_completion',
  op: 'delete',
  payload: { meal_id: meal, local_date: DAY, client_updated_at: at(second) },
});

type Reply = { data: unknown; error: unknown };
const OK: Reply = { data: null, error: null };
const rejected = (message: string): Reply => ({
  data: null,
  error: { code: 'P0001', message, details: null, hint: null },
});

/** Un servidor de mentira: guarda las llamadas en orden y contesta lo que diga `behave` (por defecto, bien). */
function fakeServer() {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  let behave: (name: string, args: Record<string, unknown>) => Promise<Reply> = () =>
    Promise.resolve(OK);
  const client: RpcClient = {
    upsert_meal_completion: (args) => {
      calls.push({ name: 'upsert_meal_completion', args: { ...args } });
      return behave('upsert_meal_completion', { ...args });
    },
    delete_meal_completion: (args) => {
      calls.push({ name: 'delete_meal_completion', args: { ...args } });
      return behave('delete_meal_completion', { ...args });
    },
    upsert_measurement: (args) => {
      calls.push({ name: 'upsert_measurement', args: { ...args } });
      return behave('upsert_measurement', { ...args });
    },
  };
  return {
    client,
    calls,
    behaves: (next: typeof behave) => {
      behave = next;
    },
  };
}

async function until(check: () => Promise<boolean> | boolean): Promise<void> {
  for (let i = 0; i < 300; i += 1) {
    if (await check()) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('until: the condition never became true');
}

let session: SyncSession | undefined;
afterEach(async () => {
  setActiveSyncSession(null);
  await session?.stop().catch(() => undefined);
  session = undefined;
});

async function setup() {
  const db = wrapConnection(createNodeSqliteConnection());
  await migrateDatabase(db);
  const repository: OutboxRepository = createOutboxRepository(db, USER);
  const fake = createFakeTriggerSources();
  const server = fakeServer();
  session = await startSyncSession({
    userId: USER,
    openOutbox: () => Promise.resolve({ repository, recreated: false }),
    closeOutbox: () => Promise.resolve(),
    send: createRpcSender(server.client),
    refreshSession: () => Promise.resolve('renewed'),
    sources: fake.sources,
    now: () => CLOCK,
    random: () => 0,
  });
  setActiveSyncSession(session);
  return { repository, fake, server };
}

const noPending = (repository: OutboxRepository) => async (): Promise<boolean> => {
  const counts = await repository.counts();
  return counts.pending + counts.sending === 0;
};

describe('escribir sin red y sincronizar al volver', () => {
  it('sin red la escritura queda guardada y espera; al volver la red llega UNA vez y la cola queda vacía', async () => {
    const { repository, fake, server } = await setup();
    server.behaves(() => Promise.reject(new TypeError('Network request failed')));

    await enqueueSyncWrite(USER, mark(MEAL_A, 1, 1));
    await until(() => server.calls.length === 1);
    await until(() => session?.engine.getState().phase === 'held');
    expect(await repository.counts()).toEqual({ pending: 1, sending: 0, failed: 0 });

    server.behaves(() => Promise.resolve(OK));
    fake.online(true);
    await until(noPending(repository));

    expect(server.calls.map((call) => call.name)).toEqual([
      'upsert_meal_completion',
      'upsert_meal_completion',
    ]);
    expect(server.calls[1]?.args).toEqual({
      p_id: rec(1),
      p_meal_id: MEAL_A,
      p_local_date: DAY,
      p_status: 'done',
      p_client_updated_at: at(1),
    });
    expect(await repository.counts()).toEqual({ pending: 0, sending: 0, failed: 0 });
  });

  it('si la respuesta se pierde pero la RPC sí llegó, el reenvío manda lo mismo y no cambia nada (idempotente)', async () => {
    const { repository, fake, server } = await setup();
    let first = true;
    server.behaves(() => {
      if (first) {
        first = false;
        return Promise.reject(new TypeError('Network request failed'));
      }
      return Promise.resolve(OK);
    });
    await enqueueSyncWrite(USER, mark(MEAL_A, 1, 1));
    await until(() => session?.engine.getState().phase === 'held');
    fake.online(true);
    await until(noPending(repository));
    expect(server.calls).toHaveLength(2);
    expect(server.calls[1]).toEqual(server.calls[0]);
  });

  it('marcar, desmarcar y volver a marcar la misma comida sin red salen EN ORDEN', async () => {
    const { repository, fake, server } = await setup();
    server.behaves(() => Promise.reject(new TypeError('Network request failed')));
    await enqueueSyncWrite(USER, mark(MEAL_A, 1, 1));
    await until(() => session?.engine.getState().phase === 'held');
    await enqueueSyncWrite(USER, unmark(MEAL_A, 2));
    await enqueueSyncWrite(USER, mark(MEAL_A, 3, 3));
    server.calls.length = 0;

    server.behaves(() => Promise.resolve(OK));
    fake.online(true);
    await until(noPending(repository));
    expect(server.calls.map((call) => [call.name, call.args.p_client_updated_at])).toEqual([
      ['upsert_meal_completion', at(1)],
      ['delete_meal_completion', at(2)],
      ['upsert_meal_completion', at(3)],
    ]);
  });

  it('un rechazo definitivo deja esa fila a la vista y no frena a las demás comidas, solo a las posteriores de SU clave', async () => {
    const { repository, server } = await setup();
    server.behaves((_name, args) =>
      Promise.resolve(args.p_meal_id === MEAL_A ? rejected('plan_archived') : OK),
    );

    await enqueueSyncWrite(USER, mark(MEAL_A, 1, 1));
    await enqueueSyncWrite(USER, mark(MEAL_B, 2, 2));
    await enqueueSyncWrite(USER, unmark(MEAL_A, 3));
    await until(async () => (await repository.counts()).failed === 1);
    await until(() => server.calls.some((call) => call.args.p_meal_id === MEAL_B));

    expect(await repository.counts()).toEqual({ pending: 1, sending: 0, failed: 1 });
    const rows = await repository.list();
    const failed = rows.find((row) => row.status === 'failed');
    expect(failed?.lastError).toBe('plan_archived');
    expect(failed?.payload).toContain(MEAL_A);
    // La desmarca de la comida rechazada espera detrás de ella: no salió.
    expect(server.calls.filter((call) => call.name === 'delete_meal_completion')).toHaveLength(0);
  });

  it('el motor guarda como último error solo el código, nunca el mensaje del servidor', async () => {
    const { repository, server } = await setup();
    server.behaves(() =>
      Promise.resolve({
        data: null,
        error: {
          code: '23514',
          message: 'new row violates check constraint',
          details: 'Failing row contains (72,5 kg)',
          hint: null,
        },
      }),
    );
    await enqueueSyncWrite(USER, mark(MEAL_A, 1, 1));
    await until(async () => (await repository.counts()).failed === 1);
    const [row] = await repository.list();
    expect(row?.lastError).toBe('validation');
    expect(JSON.stringify(row)).not.toContain('72,5');
  });
});

describe('el peso y las medidas por la cola', () => {
  it('el peso guardado sin red espera; al volver la red llega UNA vez con su tipo y valor y la cola queda vacía', async () => {
    const { repository, fake, server } = await setup();
    server.behaves(() => Promise.reject(new TypeError('Network request failed')));

    await enqueueSyncWrite(USER, measure(1, 72.5, 1));
    await until(() => session?.engine.getState().phase === 'held');
    expect(await repository.counts()).toEqual({ pending: 1, sending: 0, failed: 0 });

    server.behaves(() => Promise.resolve(OK));
    fake.online(true);
    await until(noPending(repository));

    const last = server.calls[server.calls.length - 1];
    expect(last).toEqual({
      name: 'upsert_measurement',
      args: {
        p_id: rec(1),
        p_type: 'weight',
        p_local_date: DAY,
        p_value: 72.5,
        p_client_updated_at: at(1),
      },
    });
    expect(await repository.counts()).toEqual({ pending: 0, sending: 0, failed: 0 });
  });

  it('corregir el peso del mismo día sin red: salen los dos EN ORDEN y el valor que queda es el último', async () => {
    const { repository, fake, server } = await setup();
    server.behaves(() => Promise.reject(new TypeError('Network request failed')));
    await enqueueSyncWrite(USER, measure(1, 72, 1));
    await until(() => session?.engine.getState().phase === 'held');
    await enqueueSyncWrite(USER, measure(2, 72.5, 2));
    server.calls.length = 0;

    server.behaves(() => Promise.resolve(OK));
    fake.online(true);
    await until(noPending(repository));

    expect(server.calls.map((call) => call.args.p_value)).toEqual([72, 72.5]);
  });

  it('un peso rechazado para siempre queda a la vista y no frena otra medida ni una comida', async () => {
    const { repository, server } = await setup();
    server.behaves((name, args) =>
      Promise.resolve(
        name === 'upsert_measurement' && args.p_type === 'weight' ? rejected('validation') : OK,
      ),
    );

    await enqueueSyncWrite(USER, measure(1, 72, 1));
    await enqueueSyncWrite(USER, measure(2, 81, 2, 'waist'));
    await enqueueSyncWrite(USER, mark(MEAL_A, 3, 3));
    await until(async () => (await repository.counts()).failed === 1);
    await until(noPending(repository));

    const rows = await repository.list();
    expect(rows.filter((row) => row.status === 'failed').map((row) => row.entityKey)).toEqual([
      `measurement:weight:${DAY}`,
    ]);
    expect(server.calls.map((call) => call.name)).toContain('upsert_meal_completion');
    expect(server.calls.some((call) => call.args.p_type === 'waist')).toBe(true);
  });
});

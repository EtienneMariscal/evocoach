import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { failureOf, NOW } from '@/testing/outbox-fixtures';
import { createNodeSqliteConnection } from '@/testing/node-sqlite';

import { migrateDatabase } from '../database-schema';
import {
  FAILED_RETENTION_MS,
  createEntry,
  selectNext,
  type NewOutboxEntry,
  type OutboxEntry,
} from '../domain';
import { createOutboxRepository, type OutboxRepository } from '../outbox-repository';
import { wrapConnection, type SqlDatabase } from '../sql-database';

const USER = 'user-1';
const ctx = { now: NOW, random: () => 0 };
const DAY_MS = 24 * 60 * 60 * 1000;

const input = (overrides: Partial<NewOutboxEntry> = {}): NewOutboxEntry => ({
  id: 'row-1',
  userId: USER,
  entity: 'weight',
  entityKey: 'weight:2026-12-08',
  op: 'upsert',
  payload: '{"valueKg":72.5}',
  ...overrides,
});

async function newDatabase(): Promise<SqlDatabase> {
  const db = wrapConnection(createNodeSqliteConnection());
  await migrateDatabase(db);
  return db;
}

async function setup(): Promise<{ db: SqlDatabase; repository: OutboxRepository }> {
  const db = await newDatabase();
  return { db, repository: createOutboxRepository(db, USER) };
}

const forbidden = failureOf('forbidden', { code: '42501', status: 403 });

describe('enqueue, list y get', () => {
  it('guarda la fila tal como la crea el dominio y la devuelve con list y get', async () => {
    const { repository } = await setup();
    const entry = await repository.enqueue(input(), NOW);
    expect(entry).toEqual(createEntry(input(), NOW));
    expect(await repository.list()).toEqual([entry]);
    expect(await repository.get('row-1')).toEqual(entry);
  });

  it('get de una fila que no existe da null', async () => {
    const { repository } = await setup();
    expect(await repository.get('nada')).toBeNull();
  });

  it('list va de la más antigua a la más reciente, y a igualdad por id', async () => {
    const { repository } = await setup();
    await repository.enqueue(input({ id: 'c' }), NOW + 20);
    await repository.enqueue(input({ id: 'b' }), NOW + 10);
    await repository.enqueue(input({ id: 'a' }), NOW + 10);
    await repository.enqueue(input({ id: 'd' }), NOW);
    expect((await repository.list()).map((entry) => entry.id)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('no encola una fila de otra cuenta, y no escribe nada', async () => {
    const { repository } = await setup();
    await expect(repository.enqueue(input({ userId: 'user-2' }), NOW)).rejects.toThrow(RangeError);
    expect(await repository.list()).toEqual([]);
  });

  it('el repositorio de un usuario vacío no encola nada (no se podría leer)', async () => {
    const { db } = await setup();
    const repository = createOutboxRepository(db, '');
    await expect(repository.enqueue(input({ userId: '' }), NOW)).rejects.toThrow(RangeError);
  });

  it('no encola una fila que luego no se podría leer', async () => {
    const { repository } = await setup();
    await expect(repository.enqueue(input({ entity: '' }), NOW)).rejects.toThrow(RangeError);
    await expect(repository.enqueue(input({ entityKey: '' }), NOW)).rejects.toThrow(RangeError);
    await expect(repository.enqueue(input({ op: '' }), NOW)).rejects.toThrow(RangeError);
    await expect(repository.enqueue(input({ id: '' }), NOW)).rejects.toThrow(RangeError);
    await expect(repository.enqueue(input(), NOW + 0.5)).rejects.toThrow(RangeError);
    await expect(repository.enqueue(input(), -1)).rejects.toThrow(RangeError);
    expect(await repository.list()).toEqual([]);
  });

  it('el mismo id no se encola dos veces y la primera fila se queda como estaba', async () => {
    const { repository } = await setup();
    const first = await repository.enqueue(input({ payload: '{"a":1}' }), NOW);
    await expect(repository.enqueue(input({ payload: '{"a":2}' }), NOW + 1)).rejects.toThrow();
    expect(await repository.list()).toEqual([first]);
  });

  it('guarda cargas con comillas, saltos de línea y caracteres no latinos tal cual', async () => {
    const { repository } = await setup();
    const payload = JSON.stringify({ note: 'it\'s "fine"\nñá ✓ \';--' });
    await repository.enqueue(input({ payload }), NOW);
    expect((await repository.get('row-1'))?.payload).toBe(payload);
  });
});

describe('apply', () => {
  it('una fila que no existe da «missing»', async () => {
    const { repository } = await setup();
    expect(await repository.apply('nada', { type: 'claim' }, ctx)).toEqual({ kind: 'missing' });
  });

  it('claim: la fila pasa a «enviando» y queda así en disco', async () => {
    const { repository } = await setup();
    const entry = await repository.enqueue(input(), NOW);
    const result = await repository.apply('row-1', { type: 'claim' }, ctx);
    expect(result).toEqual({ kind: 'updated', entry: { ...entry, status: 'sending' } });
    expect(await repository.get('row-1')).toEqual({ ...entry, status: 'sending' });
  });

  it('un hecho que no vale en ese estado no toca la fila', async () => {
    const { repository } = await setup();
    const entry = await repository.enqueue(input(), NOW);
    expect(await repository.apply('row-1', { type: 'succeed' }, ctx)).toEqual({
      kind: 'invalid',
      reason: 'wrong_status',
    });
    expect(await repository.apply('row-1', { type: 'claim' }, { now: NOW - 1 })).toEqual({
      kind: 'invalid',
      reason: 'not_due',
    });
    expect(await repository.get('row-1')).toEqual(entry);
  });

  it('succeed borra la fila', async () => {
    const { repository } = await setup();
    await repository.enqueue(input(), NOW);
    await repository.apply('row-1', { type: 'claim' }, ctx);
    expect(await repository.apply('row-1', { type: 'succeed' }, ctx)).toEqual({ kind: 'removed' });
    expect(await repository.get('row-1')).toBeNull();
    expect(await repository.list()).toEqual([]);
  });

  it('un fallo pasajero guarda el intento, el código y cuándo volver a probar', async () => {
    const { repository } = await setup();
    await repository.enqueue(input(), NOW);
    await repository.apply('row-1', { type: 'claim' }, ctx);
    const result = await repository.apply(
      'row-1',
      { type: 'fail', failure: failureOf('network') },
      ctx,
    );
    expect(result.kind).toBe('updated');
    expect(await repository.get('row-1')).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastError: 'network',
      nextAttemptAt: NOW + 1_000,
      failedAt: null,
    });
  });

  it('un fallo definitivo guarda el código y la hora, y retry la deja como nueva', async () => {
    const { repository } = await setup();
    await repository.enqueue(input(), NOW);
    await repository.apply('row-1', { type: 'claim' }, ctx);
    await repository.apply('row-1', { type: 'fail', failure: forbidden }, ctx);
    expect(await repository.get('row-1')).toMatchObject({
      status: 'failed',
      attempts: 1,
      lastError: 'forbidden',
      failedAt: NOW,
    });

    await repository.apply('row-1', { type: 'retry' }, { now: NOW + 5_000 });
    expect(await repository.get('row-1')).toMatchObject({
      status: 'pending',
      attempts: 0,
      lastError: null,
      failedAt: null,
      nextAttemptAt: NOW + 5_000,
    });
  });

  it('un fallo de clave única es éxito y borra la fila', async () => {
    const { repository } = await setup();
    await repository.enqueue(input(), NOW);
    await repository.apply('row-1', { type: 'claim' }, ctx);
    const duplicate = failureOf('conflict', { code: '23505', status: 409 });
    expect(await repository.apply('row-1', { type: 'fail', failure: duplicate }, ctx)).toEqual({
      kind: 'removed',
    });
    expect(await repository.list()).toEqual([]);
  });

  it('discard borra una pendiente', async () => {
    const { repository } = await setup();
    await repository.enqueue(input(), NOW);
    expect(await repository.apply('row-1', { type: 'discard' }, ctx)).toEqual({ kind: 'removed' });
    expect(await repository.list()).toEqual([]);
  });

  it('solo cambian el estado, los intentos, la espera, el error y la fecha de fallo; la identidad no', async () => {
    const { repository } = await setup();
    const entry = await repository.enqueue(input({ payload: '{"valueKg":72.5}' }), NOW);
    await repository.apply('row-1', { type: 'claim' }, ctx);
    await repository.apply('row-1', { type: 'fail', failure: failureOf('network') }, ctx);
    const stored = await repository.get('row-1');
    expect(stored).toMatchObject({
      id: entry.id,
      userId: entry.userId,
      entity: entry.entity,
      entityKey: entry.entityKey,
      op: entry.op,
      payload: entry.payload,
      createdAt: entry.createdAt,
    });
  });

  it('si la fila desaparece entre leerla y escribirla, lanza y no da por hecho el cambio', async () => {
    const { db } = await setup();
    const seeding = createOutboxRepository(db, USER);
    await seeding.enqueue(input(), NOW);
    const lossy: SqlDatabase = {
      ...db,
      run: (sql, params) =>
        sql.startsWith('update outbox') ? Promise.resolve({ changes: 0 }) : db.run(sql, params),
    };
    await expect(
      createOutboxRepository(lossy, USER).apply('row-1', { type: 'claim' }, ctx),
    ).rejects.toThrow(/disappeared/);
    expect((await seeding.get('row-1'))?.status).toBe('pending');
  });

  it('no toca las demás filas', async () => {
    const { repository } = await setup();
    const other = await repository.enqueue(input({ id: 'other', entityKey: 'meal:1' }), NOW);
    await repository.enqueue(input(), NOW + 1);
    await repository.apply('row-1', { type: 'claim' }, { now: NOW + 1 });
    expect(await repository.get('other')).toEqual(other);
  });

  it('dos hechos a la vez sobre la misma fila se ejecutan uno tras otro: solo uno coge la fila', async () => {
    const { repository } = await setup();
    await repository.enqueue(input(), NOW);
    const results = await Promise.all([
      repository.apply('row-1', { type: 'claim' }, ctx),
      repository.apply('row-1', { type: 'claim' }, ctx),
    ]);
    expect(results.map((result) => result.kind).sort()).toEqual(['invalid', 'updated']);
  });

  it('muchas escrituras a la vez no se pierden ni se mezclan', async () => {
    const { repository } = await setup();
    const ids = Array.from({ length: 25 }, (_, index) => `row-${index}`);
    await Promise.all(
      ids.map((id, index) =>
        repository.enqueue(input({ id, entityKey: `k:${index}` }), NOW + index),
      ),
    );
    expect((await repository.list()).map((entry) => entry.id)).toEqual(ids);
  });
});

describe('recoverInterrupted y wakeAll', () => {
  async function seed(repository: OutboxRepository): Promise<void> {
    await repository.enqueue(input({ id: 'pending', entityKey: 'a' }), NOW - 40);
    await repository.enqueue(input({ id: 'sending-1', entityKey: 'b' }), NOW - 30);
    await repository.enqueue(input({ id: 'sending-2', entityKey: 'c' }), NOW - 20);
    await repository.enqueue(input({ id: 'failed', entityKey: 'd' }), NOW - 10);
    await repository.apply('sending-1', { type: 'claim' }, ctx);
    await repository.apply('sending-2', { type: 'claim' }, ctx);
    await repository.apply('failed', { type: 'claim' }, ctx);
    await repository.apply('failed', { type: 'fail', failure: forbidden }, ctx);
  }

  it('recoverInterrupted devuelve a la cola solo las que se estaban enviando', async () => {
    const { repository } = await setup();
    await seed(repository);
    expect(await repository.recoverInterrupted({ now: NOW + 100 })).toBe(2);
    const byId = Object.fromEntries((await repository.list()).map((e) => [e.id, e]));
    expect(byId['sending-1']).toMatchObject({ status: 'pending', nextAttemptAt: NOW + 100 });
    expect(byId['sending-2']).toMatchObject({ status: 'pending', nextAttemptAt: NOW + 100 });
    expect(byId['pending']?.status).toBe('pending');
    expect(byId['failed']?.status).toBe('failed');
  });

  it('recoverInterrupted no gasta un intento y, sin nada enviándose, da 0', async () => {
    const { repository } = await setup();
    expect(await repository.recoverInterrupted(ctx)).toBe(0);
    await repository.enqueue(input(), NOW);
    await repository.apply('row-1', { type: 'claim' }, ctx);
    await repository.recoverInterrupted(ctx);
    expect((await repository.get('row-1'))?.attempts).toBe(0);
  });

  it('wakeAll adelanta solo las pendientes que esperan', async () => {
    const { repository } = await setup();
    await repository.enqueue(input({ id: 'waiting', entityKey: 'a' }), NOW - 50);
    await repository.enqueue(input({ id: 'due', entityKey: 'b' }), NOW - 40);
    await repository.enqueue(input({ id: 'sending', entityKey: 'c' }), NOW - 30);
    await repository.apply('waiting', { type: 'claim' }, ctx);
    await repository.apply('waiting', { type: 'fail', failure: failureOf('network') }, ctx);
    await repository.apply('sending', { type: 'claim' }, ctx);

    expect(await repository.wakeAll(ctx)).toBe(1);
    expect((await repository.get('waiting'))?.nextAttemptAt).toBe(NOW);
    expect((await repository.get('due'))?.nextAttemptAt).toBe(NOW - 40);
    expect((await repository.get('sending'))?.status).toBe('sending');
  });

  it('wakeAll deja las filas ya adelantadas como están: repetirlo no cuenta nada', async () => {
    const { repository } = await setup();
    await repository.enqueue(input(), NOW);
    await repository.apply('row-1', { type: 'claim' }, ctx);
    await repository.apply('row-1', { type: 'fail', failure: failureOf('network') }, ctx);
    expect(await repository.wakeAll(ctx)).toBe(1);
    expect(await repository.wakeAll(ctx)).toBe(0);
  });

  it('wakeAll no toca las definitivas', async () => {
    const { repository } = await setup();
    await seed(repository);
    const before = await repository.get('failed');
    await repository.wakeAll({ now: NOW + 10_000 });
    expect(await repository.get('failed')).toEqual(before);
  });

  it('es todo o nada: si falla a medias, no queda ninguna recuperada', async () => {
    const { db } = await setup();
    const seeding = createOutboxRepository(db, USER);
    await seeding.enqueue(input({ id: 'a', entityKey: 'a' }), NOW);
    await seeding.enqueue(input({ id: 'b', entityKey: 'b' }), NOW + 1);
    await seeding.apply('a', { type: 'claim' }, ctx);
    await seeding.apply('b', { type: 'claim' }, { now: NOW + 1 });

    let updates = 0;
    const failing: SqlDatabase = {
      ...db,
      run: (sql, params) => {
        if (sql.startsWith('update outbox')) {
          updates += 1;
          if (updates === 2) {
            return Promise.reject(new Error('disco lleno'));
          }
        }
        return db.run(sql, params);
      },
    };
    await expect(createOutboxRepository(failing, USER).recoverInterrupted(ctx)).rejects.toThrow(
      'disco lleno',
    );
    expect((await seeding.list()).map((entry) => entry.status)).toEqual(['sending', 'sending']);
  });
});

describe('purgeExpired, counts y clear', () => {
  async function failedAt(repository: OutboxRepository, id: string, key: string, at: number) {
    await repository.enqueue(input({ id, entityKey: key }), at - 1);
    await repository.apply(id, { type: 'claim' }, { now: at });
    await repository.apply(id, { type: 'fail', failure: forbidden }, { now: at });
  }

  it('purgeExpired borra las definitivas de 30 días o más y deja el resto', async () => {
    const { repository } = await setup();
    await failedAt(repository, 'old', 'a', NOW - FAILED_RETENTION_MS - DAY_MS);
    await failedAt(repository, 'exact', 'b', NOW - FAILED_RETENTION_MS);
    await failedAt(repository, 'recent', 'c', NOW - DAY_MS);
    await repository.enqueue(input({ id: 'pending', entityKey: 'd' }), NOW - 40 * DAY_MS);

    expect(await repository.purgeExpired(NOW)).toBe(2);
    expect((await repository.list()).map((entry) => entry.id).sort()).toEqual([
      'pending',
      'recent',
    ]);
  });

  it('purgeExpired sin nada caducado da 0', async () => {
    const { repository } = await setup();
    await repository.enqueue(input(), NOW);
    expect(await repository.purgeExpired(NOW)).toBe(0);
    expect(await repository.list()).toHaveLength(1);
  });

  it('counts cuenta por estado, con 0 en los que no hay', async () => {
    const { repository } = await setup();
    expect(await repository.counts()).toEqual({ pending: 0, sending: 0, failed: 0 });
    await repository.enqueue(input({ id: 'a', entityKey: 'a' }), NOW);
    await repository.enqueue(input({ id: 'b', entityKey: 'b' }), NOW + 1);
    await repository.enqueue(input({ id: 'c', entityKey: 'c' }), NOW + 2);
    await repository.enqueue(input({ id: 'd', entityKey: 'd' }), NOW + 3);
    await repository.apply('b', { type: 'claim' }, { now: NOW + 3 });
    await repository.apply('c', { type: 'claim' }, { now: NOW + 3 });
    await repository.apply('c', { type: 'fail', failure: forbidden }, { now: NOW + 3 });
    expect(await repository.counts()).toEqual({ pending: 2, sending: 1, failed: 1 });
  });

  it('clear vacía la cola', async () => {
    const { repository } = await setup();
    await repository.enqueue(input({ id: 'a' }), NOW);
    await repository.enqueue(input({ id: 'b' }), NOW + 1);
    await repository.clear();
    expect(await repository.list()).toEqual([]);
    expect(await repository.counts()).toEqual({ pending: 0, sending: 0, failed: 0 });
  });
});

describe('filas que no cumplen el esquema', () => {
  const records: LogRecord[] = [];
  beforeEach(() => {
    records.length = 0;
    addLogSink((record) => records.push(record));
  });
  afterEach(() => {
    resetLogSinks();
  });

  const BAD_ROW = `insert into outbox
    (id, user_id, entity, entity_key, op, payload, created_at, attempts, next_attempt_at, status, last_error, failed_at)
    values ('bad', 'user-1', 'weight', 'weight:1', 'upsert', '{}', 'ayer', 0, 1, 'pending', null, null)`;

  it('list las salta, las cuenta en el registro y devuelve las buenas', async () => {
    const { db, repository } = await setup();
    const good = await repository.enqueue(input(), NOW);
    await db.exec(BAD_ROW);
    expect(await repository.list()).toEqual([good]);
    const warning = records.find((record) => record.event === 'outbox.rows_invalid');
    expect(warning).toMatchObject({ level: 'warn', fields: { count: 1 } });
  });

  it('avisa cuando cambia cuántas hay, no en cada lectura', async () => {
    const { db, repository } = await setup();
    await repository.enqueue(input(), NOW);
    const warnings = () => records.filter((record) => record.event === 'outbox.rows_invalid');

    await repository.list();
    expect(warnings()).toHaveLength(0);

    await db.exec(BAD_ROW);
    await repository.list();
    await repository.list();
    await repository.counts();
    expect(warnings()).toHaveLength(1);

    await db.exec(BAD_ROW.replace("'bad'", "'bad-2'"));
    await repository.list();
    await repository.list();
    expect(warnings().map((record) => record.fields.count)).toEqual([1, 2]);

    await db.exec("delete from outbox where id like 'bad%'");
    await repository.list();
    expect(warnings()).toHaveLength(2);

    await db.exec(BAD_ROW);
    await repository.list();
    expect(warnings().map((record) => record.fields.count)).toEqual([1, 2, 1]);
  });

  it('el registro no lleva datos de la fila', async () => {
    const { db, repository } = await setup();
    await repository.enqueue(input({ payload: '{"valueKg":72.5}' }), NOW);
    await db.exec(BAD_ROW);
    await repository.list();
    expect(JSON.stringify(records)).not.toMatch(/72\.5|valueKg|weight/);
  });

  it('get y apply tratan una fila inválida como si no existiera', async () => {
    const { db, repository } = await setup();
    await db.exec(BAD_ROW);
    expect(await repository.get('bad')).toBeNull();
    expect(await repository.apply('bad', { type: 'claim' }, ctx)).toEqual({ kind: 'missing' });
  });

  it.each([
    ['intentos con decimales', 'attempts = 1.5'],
    ['espera con decimales', 'next_attempt_at = 1.5'],
    ['creación negativa', 'created_at = -1'],
    ['creación con decimales', 'created_at = 1.5'],
    ['identificador vacío', "id = ''"],
    ['usuario vacío', "user_id = ''"],
    ['entidad vacía', "entity = ''"],
    ['clave vacía', "entity_key = ''"],
    ['operación vacía', "op = ''"],
  ])('una fila con %s se descarta al leerla', async (_name, assignment) => {
    const { db, repository } = await setup();
    await repository.enqueue(input(), NOW);
    await db.exec(`update outbox set ${assignment}`);
    expect(await repository.list()).toEqual([]);
    expect(records.find((record) => record.event === 'outbox.rows_invalid')).toBeDefined();
  });

  it('una fila definitiva con la fecha de fallo con decimales se descarta', async () => {
    const { db, repository } = await setup();
    await repository.enqueue(input(), NOW);
    await db.exec("update outbox set status = 'failed', failed_at = 1.5");
    expect(await repository.list()).toEqual([]);
  });

  it('un código de error que esta versión no conoce se lee como «unknown», sin perder la fila', async () => {
    const { db, repository } = await setup();
    await repository.enqueue(input(), NOW);
    await db.run("update outbox set last_error = 'codigo_de_otra_version' where id = 'row-1'");
    expect((await repository.get('row-1'))?.lastError).toBe('unknown');
    expect((await repository.list())[0]?.lastError).toBe('unknown');
    expect(records.filter((record) => record.event === 'outbox.rows_invalid')).toEqual([]);
  });
});

describe('lecturas durante una transacción', () => {
  it('no ven lo que una transacción aún no ha confirmado (y que luego se deshace)', async () => {
    const { db } = await setup();
    const repository = createOutboxRepository(db, USER);
    await repository.enqueue(input(), NOW);

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow: SqlDatabase = {
      ...db,
      run: async (sql, params) => {
        const result = await db.run(sql, params);
        if (sql.startsWith('update outbox')) {
          // La fila ya está cambiada en la conexión, sin confirmar; se espera y se deshace.
          await gate;
          throw new Error('se corta');
        }
        return result;
      },
    };
    const guarded = createOutboxRepository(slow, USER);

    const applying = Promise.allSettled([guarded.apply('row-1', { type: 'claim' }, ctx)]);
    // La transacción ya cambió la fila y espera: es ahora cuando las lecturas podrían verla sin confirmar.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const reads = Promise.all([guarded.list(), guarded.get('row-1'), guarded.counts()]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();

    expect((await applying)[0]?.status).toBe('rejected');
    const [list, one, counts] = await reads;
    expect(list.map((entry) => entry.status)).toEqual(['pending']);
    expect(one?.status).toBe('pending');
    expect(counts).toEqual({ pending: 1, sending: 0, failed: 0 });
  });
});

describe('close', () => {
  it('espera a las operaciones en curso antes de cerrar', async () => {
    const { repository } = await setup();
    const pending = repository.enqueue(input(), NOW);
    await repository.close();
    await expect(pending).resolves.toMatchObject({ id: 'row-1' });
  });

  it('con la base cerrada las operaciones fallan', async () => {
    const { repository } = await setup();
    await repository.close();
    await expect(repository.list()).rejects.toThrow();
  });
});

describe('el repositorio con el dominio: la cola en disco', () => {
  /** Un procesador mínimo sobre el repositorio: coge la siguiente fila, la «envía» y aplica el resultado. */
  async function drain(
    repository: OutboxRepository,
    outcomeOf: (entry: OutboxEntry) => 'ok' | typeof forbidden,
  ): Promise<string[]> {
    const sent: string[] = [];
    for (let step = 0; step < 100; step += 1) {
      const next = selectNext(await repository.list(), NOW);
      if (next === null) {
        break;
      }
      await repository.apply(next.id, { type: 'claim' }, ctx);
      const outcome = outcomeOf(next);
      await repository.apply(
        next.id,
        outcome === 'ok' ? { type: 'succeed' } : { type: 'fail', failure: outcome },
        ctx,
      );
      sent.push(next.id);
    }
    return sent;
  }

  it('una fila envenenada queda definitiva, bloquea a las de su clave y no a las demás', async () => {
    const { repository } = await setup();
    await repository.enqueue(input({ id: 'set-1', entityKey: 'workout' }), NOW - 40);
    await repository.enqueue(input({ id: 'set-2', entityKey: 'workout' }), NOW - 30);
    await repository.enqueue(input({ id: 'weight', entityKey: 'weight' }), NOW - 20);
    await repository.enqueue(input({ id: 'meal', entityKey: 'meal' }), NOW - 10);

    const sent = await drain(repository, (entry) => (entry.id === 'set-1' ? forbidden : 'ok'));
    expect(sent).toEqual(['set-1', 'weight', 'meal']);
    const left = await repository.list();
    expect(left.map((entry) => [entry.id, entry.status])).toEqual([
      ['set-1', 'failed'],
      ['set-2', 'pending'],
    ]);
  });

  it('tras arrancar de nuevo (otro repositorio sobre la misma base) la cola sigue ahí y se recupera', async () => {
    const { db, repository } = await setup();
    await repository.enqueue(input({ id: 'a', entityKey: 'a' }), NOW - 10);
    await repository.enqueue(input({ id: 'b', entityKey: 'b' }), NOW - 5);
    await repository.apply('a', { type: 'claim' }, ctx);

    const afterRestart = createOutboxRepository(db, USER);
    expect(await afterRestart.recoverInterrupted(ctx)).toBe(1);
    expect(await drain(afterRestart, () => 'ok')).toEqual(['a', 'b']);
    expect(await afterRestart.list()).toEqual([]);
  });
});

describe('subscribe: aviso de que la cola cambió (T6.9)', () => {
  const records: LogRecord[] = [];
  beforeEach(() => {
    records.length = 0;
    addLogSink((record) => records.push(record));
  });
  afterEach(() => {
    resetLogSinks();
  });

  async function watch(repository: OutboxRepository): Promise<jest.Mock> {
    const listener = jest.fn();
    repository.subscribe(listener);
    await repository.counts(); // Deja pasar lo que ya estuviera en marcha: la cuenta parte de cero.
    return listener;
  }

  it('avisa una vez por cada fila encolada, con la fila ya guardada', async () => {
    const { repository } = await setup();
    const seen: Promise<OutboxEntry[]>[] = [];
    repository.subscribe(() => seen.push(repository.list()));
    await repository.enqueue(input({ id: 'a', entityKey: 'a' }), NOW);
    await repository.enqueue(input({ id: 'b', entityKey: 'b' }), NOW + 1);
    expect((await Promise.all(seen)).map((entries) => entries.length)).toEqual([1, 2]);
  });

  it('una fila que no se pudo encolar no avisa', async () => {
    const { repository } = await setup();
    const listener = await watch(repository);
    await expect(repository.enqueue(input({ userId: 'user-2' }), NOW)).rejects.toThrow(RangeError);
    await expect(repository.enqueue(input({ entity: '' }), NOW)).rejects.toThrow(RangeError);
    await repository.enqueue(input(), NOW);
    await expect(repository.enqueue(input(), NOW + 1)).rejects.toThrow();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('avisa cuando un hecho cambia o borra una fila, y no cuando no vale o la fila no existe', async () => {
    const { repository } = await setup();
    await repository.enqueue(input(), NOW);
    const listener = await watch(repository);

    await repository.apply('row-1', { type: 'claim' }, ctx);
    expect(listener).toHaveBeenCalledTimes(1);
    await repository.apply('row-1', { type: 'discard' }, ctx); // Una fila que se está enviando no se descarta.
    await repository.apply('nada', { type: 'claim' }, ctx);
    expect(listener).toHaveBeenCalledTimes(1);

    await repository.apply('row-1', { type: 'succeed' }, ctx);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('recoverInterrupted, wakeAll y purgeExpired avisan solo si cambiaron algo', async () => {
    const { repository } = await setup();
    await repository.enqueue(input({ id: 'a', entityKey: 'a' }), NOW - 10);
    await repository.enqueue(input({ id: 'b', entityKey: 'b' }), NOW - 20);
    const listener = await watch(repository);

    expect(await repository.recoverInterrupted(ctx)).toBe(0);
    expect(await repository.wakeAll(ctx)).toBe(0);
    expect(await repository.purgeExpired(NOW)).toBe(0);
    expect(listener).not.toHaveBeenCalled();

    await repository.apply('a', { type: 'claim' }, ctx);
    listener.mockClear();
    expect(await repository.recoverInterrupted(ctx)).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);

    await repository.apply('b', { type: 'claim' }, ctx);
    await repository.apply('b', { type: 'fail', failure: failureOf('network') }, ctx);
    listener.mockClear();
    expect(await repository.wakeAll(ctx)).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);

    await repository.apply('a', { type: 'claim' }, ctx);
    await repository.apply('a', { type: 'fail', failure: forbidden }, ctx);
    listener.mockClear();
    expect(await repository.purgeExpired(NOW + FAILED_RETENTION_MS + DAY_MS)).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('clear avisa, aunque la cola ya estuviera vacía', async () => {
    const { repository } = await setup();
    const listener = await watch(repository);
    await repository.clear();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('una operación que falla no avisa', async () => {
    const { db } = await setup();
    const seeding = createOutboxRepository(db, USER);
    await seeding.enqueue(input({ id: 'a', entityKey: 'a' }), NOW);
    const failing: SqlDatabase = {
      ...db,
      run: (sql, params) =>
        sql.startsWith('update outbox')
          ? Promise.reject(new Error('disco lleno'))
          : db.run(sql, params),
    };
    const repository = createOutboxRepository(failing, USER);
    const listener = await watch(repository);
    await expect(repository.apply('a', { type: 'claim' }, ctx)).rejects.toThrow('disco lleno');
    expect(listener).not.toHaveBeenCalled();
  });

  it('quien deja de escuchar no recibe más avisos, y los demás sí', async () => {
    const { repository } = await setup();
    const first = jest.fn();
    const second = jest.fn();
    const stopFirst = repository.subscribe(first);
    repository.subscribe(second);
    await repository.enqueue(input({ id: 'a', entityKey: 'a' }), NOW);
    stopFirst();
    stopFirst();
    await repository.enqueue(input({ id: 'b', entityKey: 'b' }), NOW + 1);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('un oyente que lanza se registra y no impide el aviso a los demás ni la operación', async () => {
    const { repository } = await setup();
    const after = jest.fn();
    repository.subscribe(() => {
      throw new Error('con datos: 72,5 kg');
    });
    repository.subscribe(after);
    const entry = await repository.enqueue(input(), NOW);
    expect(entry.id).toBe('row-1');
    expect(after).toHaveBeenCalledTimes(1);
    const warning = records.find((record) => record.event === 'outbox.listener_failed');
    expect(warning).toBeDefined();
    expect(JSON.stringify(warning)).not.toContain('72,5');
  });

  it('un oyente que lee la cola desde el aviso no se queda esperando a sí mismo', async () => {
    const { repository } = await setup();
    let counts: Promise<unknown> = Promise.resolve();
    repository.subscribe(() => {
      counts = repository.counts();
    });
    await repository.enqueue(input(), NOW);
    await expect(counts).resolves.toEqual({ pending: 1, sending: 0, failed: 0 });
  });
});

import { entry, failureOf, NOW } from '@/testing/outbox-fixtures';

import type { OutboxFailure } from '../failure';
import type { OutboxEntry } from '../outbox-entry';
import { expiredFailedIds, FAILED_RETENTION_MS, isBlocked, nextDueAt, selectNext } from '../queue';
import { transition } from '../transitions';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Una fila de la clave `key`, creada hace `age` ms (cuanto mayor, más antigua). */
function row(
  id: string,
  key: string,
  age: number,
  overrides: Partial<OutboxEntry> = {},
): OutboxEntry {
  return entry({
    id,
    entityKey: key,
    createdAt: NOW - age,
    nextAttemptAt: NOW - age,
    ...overrides,
  });
}

const ids = (entries: readonly (OutboxEntry | null)[]): (string | undefined)[] =>
  entries.map((e) => e?.id);

describe('isBlocked', () => {
  it('una fila sola no está bloqueada', () => {
    const only = row('a', 'k', 10);
    expect(isBlocked(only, [only])).toBe(false);
  });

  it('la bloquea otra más antigua con su misma clave, sea cual sea su estado', () => {
    const older = row('a', 'k', 20);
    const newer = row('b', 'k', 10);
    for (const status of ['pending', 'sending', 'failed'] as const) {
      expect(isBlocked(newer, [{ ...older, status }, newer])).toBe(true);
    }
  });

  it('no la bloquea una más reciente de su clave', () => {
    const older = row('a', 'k', 20);
    const newer = row('b', 'k', 10);
    expect(isBlocked(older, [older, newer])).toBe(false);
  });

  it('no la bloquea una más antigua de OTRA clave (el orden es por entidad, no global)', () => {
    const other = row('a', 'x', 20);
    const mine = row('b', 'y', 10);
    expect(isBlocked(mine, [other, mine])).toBe(false);
  });

  it('con la misma milésima de creación decide el id', () => {
    const first = row('a', 'k', 10);
    const second = row('b', 'k', 10);
    expect(isBlocked(second, [first, second])).toBe(true);
    expect(isBlocked(first, [first, second])).toBe(false);
  });
});

describe('selectNext', () => {
  it('con la cola vacía no hay nada que enviar', () => {
    expect(selectNext([], NOW)).toBeNull();
  });

  it('da la fila pendiente que ya toca', () => {
    expect(selectNext([row('a', 'k', 10)], NOW)?.id).toBe('a');
  });

  it('una que justo toca ahora sale; una que falta un milisegundo, no', () => {
    expect(selectNext([row('a', 'k', 0)], NOW)?.id).toBe('a');
    expect(selectNext([row('a', 'k', 0, { nextAttemptAt: NOW + 1 })], NOW)).toBeNull();
  });

  it('single-flight: mientras haya una enviándose no sale ninguna', () => {
    const sending = row('a', 'x', 20, { status: 'sending' });
    expect(selectNext([sending, row('b', 'y', 10)], NOW)).toBeNull();
  });

  it('de las que pueden salir, la más antigua', () => {
    const entries = [row('b', 'y', 10), row('a', 'x', 30), row('c', 'z', 20)];
    expect(selectNext(entries, NOW)?.id).toBe('a');
  });

  it('no depende del orden en que vengan las filas', () => {
    const entries = [row('a', 'x', 30), row('b', 'y', 20), row('c', 'x', 10)];
    expect(selectNext([...entries].reverse(), NOW)?.id).toBe('a');
  });

  it('dentro de una clave solo sale la primera: la segunda espera aunque ya toque', () => {
    const entries = [row('a', 'k', 20, { nextAttemptAt: NOW + 60_000 }), row('b', 'k', 10)];
    expect(selectNext(entries, NOW)).toBeNull();
  });

  it('una definitiva bloquea las posteriores de SU clave, no las de las demás', () => {
    const poisoned = row('a', 'k', 30, { status: 'failed', failedAt: NOW - 1_000 });
    const blocked = row('b', 'k', 20);
    const free = row('c', 'other', 10);
    expect(selectNext([poisoned, blocked, free], NOW)?.id).toBe('c');
    expect(selectNext([poisoned, blocked], NOW)).toBeNull();
  });

  it('si la más antigua aún espera, sale otra clave que ya toca', () => {
    const waiting = row('a', 'x', 30, { nextAttemptAt: NOW + 5_000 });
    const due = row('b', 'y', 10);
    expect(selectNext([waiting, due], NOW)?.id).toBe('b');
  });

  it('mismo instante de creación: sale la de menor id', () => {
    expect(selectNext([row('b', 'y', 10), row('a', 'x', 10)], NOW)?.id).toBe('a');
  });

  it('no cambia la lista que recibe', () => {
    const entries = Object.freeze([row('b', 'y', 10), row('a', 'x', 30)]);
    expect(() => selectNext(entries, NOW)).not.toThrow();
    expect(ids(entries)).toEqual(['b', 'a']);
  });
});

describe('nextDueAt', () => {
  it('sin filas o con todas listas no hay nada que esperar', () => {
    expect(nextDueAt([], NOW)).toBeNull();
    expect(nextDueAt([row('a', 'k', 10)], NOW)).toBeNull();
  });

  it('da el instante más próximo en que una fila podrá salir', () => {
    const entries = [
      row('a', 'x', 30, { nextAttemptAt: NOW + 9_000 }),
      row('b', 'y', 20, { nextAttemptAt: NOW + 4_000 }),
    ];
    expect(nextDueAt(entries, NOW)).toBe(NOW + 4_000);
  });

  it('una que justo toca ahora no cuenta como espera (esa se envía ya)', () => {
    const entries = [row('a', 'x', 30, { nextAttemptAt: NOW }), row('b', 'y', 20)];
    expect(nextDueAt(entries, NOW)).toBeNull();
    const later = [...entries, row('c', 'z', 10, { nextAttemptAt: NOW + 3_000 })];
    expect(nextDueAt(later, NOW)).toBe(NOW + 3_000);
  });

  it('solo cuentan las primeras de cada clave: una bloqueada no despierta nada', () => {
    const entries = [
      row('a', 'k', 30, { nextAttemptAt: NOW + 10_000 }),
      row('b', 'k', 20, { nextAttemptAt: NOW + 2_000 }),
    ];
    expect(nextDueAt(entries, NOW)).toBe(NOW + 10_000);
  });

  it('una definitiva no despierta al procesador', () => {
    const failed = row('a', 'x', 30, {
      status: 'failed',
      nextAttemptAt: NOW + 8_000,
      failedAt: NOW - 5,
    });
    expect(nextDueAt([failed], NOW)).toBeNull();
  });

  it('con una enviándose no se programa nada: al acabar se vuelve a mirar', () => {
    const entries = [
      row('a', 'x', 30, { status: 'sending' }),
      row('b', 'y', 20, { nextAttemptAt: NOW + 4_000 }),
    ];
    expect(nextDueAt(entries, NOW)).toBeNull();
  });
});

describe('expiredFailedIds', () => {
  const failedAgo = (id: string, ago: number): OutboxEntry =>
    row(id, id, 10, { status: 'failed', lastError: 'forbidden', failedAt: NOW - ago });

  it('se guardan 30 días', () => {
    expect(FAILED_RETENTION_MS).toBe(30 * DAY_MS);
  });

  it('caducan las definitivas de 30 días o más, justo a los 30 también', () => {
    const entries = [
      failedAgo('old', 31 * DAY_MS),
      failedAgo('exact', 30 * DAY_MS),
      failedAgo('almost', 30 * DAY_MS - 1),
      failedAgo('new', DAY_MS),
    ];
    expect(expiredFailedIds(entries, NOW)).toEqual(['old', 'exact']);
  });

  it('solo se borran las definitivas, no las pendientes ni las que se están enviando', () => {
    const entries = [
      row('p', 'p', 40 * DAY_MS),
      row('s', 's', 40 * DAY_MS, { status: 'sending' }),
      failedAgo('f', 40 * DAY_MS),
    ];
    expect(expiredFailedIds(entries, NOW)).toEqual(['f']);
  });

  it('el estado manda: una fila que ya no es definitiva no caduca aunque conserve una fecha de fallo vieja', () => {
    const entries = [
      row('retried', 'retried', 10, { status: 'pending', failedAt: NOW - 40 * DAY_MS }),
      row('sending', 'sending', 10, { status: 'sending', failedAt: NOW - 40 * DAY_MS }),
    ];
    expect(expiredFailedIds(entries, NOW)).toEqual([]);
  });

  it('una definitiva sin fecha de fallo se conserva (no se sabe cuánto lleva)', () => {
    const noDate = row('x', 'x', 10, { status: 'failed', failedAt: null });
    expect(expiredFailedIds([noDate], NOW)).toEqual([]);
  });
});

describe('el procesador con selectNext y transition', () => {
  type Outcome = 'ok' | OutboxFailure;

  /** Un procesador mínimo: coge la siguiente, la envía con el resultado que dicte `outcomeOf` y repite hasta que no quede nada. */
  function drain(
    start: readonly OutboxEntry[],
    outcomeOf: (sent: OutboxEntry) => Outcome,
    now = NOW,
  ): { left: OutboxEntry[]; sent: string[] } {
    let entries = [...start];
    const sent: string[] = [];
    for (let step = 0; step < 200; step += 1) {
      const next = selectNext(entries, now);
      if (next === null) {
        break;
      }
      const claimed = transition(next, { type: 'claim' }, { now });
      if (claimed.kind !== 'update') {
        throw new Error('selectNext dio una fila que no se puede coger');
      }
      const outcome = outcomeOf(next);
      const result =
        outcome === 'ok'
          ? transition(claimed.entry, { type: 'succeed' }, { now })
          : transition(claimed.entry, { type: 'fail', failure: outcome }, { now, random: () => 0 });
      sent.push(next.id);
      entries = entries.flatMap((current) => {
        if (current.id !== next.id) {
          return [current];
        }
        if (result.kind === 'update') {
          return [result.entry];
        }
        return [];
      });
    }
    return { left: entries, sent };
  }

  it('vacía la cola respetando el orden dentro de cada clave', () => {
    const entries = [
      row('weight-2', 'weight', 10),
      row('meal-1', 'meal', 40),
      row('weight-1', 'weight', 30),
      row('meal-2', 'meal', 20),
    ];
    const { left, sent } = drain(entries, () => 'ok');
    expect(left).toEqual([]);
    expect(sent.indexOf('weight-1')).toBeLessThan(sent.indexOf('weight-2'));
    expect(sent.indexOf('meal-1')).toBeLessThan(sent.indexOf('meal-2'));
    expect(sent).toEqual(['meal-1', 'weight-1', 'meal-2', 'weight-2']);
  });

  it('una fila envenenada no bloquea a las demás claves, y sus posteriores esperan', () => {
    const entries = [
      row('set-1', 'workout', 40),
      row('set-2', 'workout', 30),
      row('weight', 'weight', 20),
      row('meal', 'meal', 10),
    ];
    const { left, sent } = drain(entries, (sent) =>
      sent.id === 'set-1' ? failureOf('forbidden', { code: '42501', status: 403 }) : 'ok',
    );
    expect(sent).toEqual(['set-1', 'weight', 'meal']);
    expect(ids(left)).toEqual(['set-1', 'set-2']);
    expect(left.map((e) => e.status)).toEqual(['failed', 'pending']);
  });

  it('un fallo pasajero espera su turno y no se repite hasta que toca', () => {
    const entries = [row('a', 'k', 10)];
    const { left, sent } = drain(entries, () => failureOf('network'));
    expect(sent).toEqual(['a']);
    expect(left[0]).toMatchObject({ status: 'pending', attempts: 1, nextAttemptAt: NOW + 1_000 });
  });

  it('un duplicado cuenta como enviado y deja pasar a la siguiente de su clave', () => {
    const entries = [row('a', 'k', 20), row('b', 'k', 10)];
    const { left, sent } = drain(entries, (current) =>
      current.id === 'a' ? failureOf('conflict', { code: '23505', status: 409 }) : 'ok',
    );
    expect(sent).toEqual(['a', 'b']);
    expect(left).toEqual([]);
  });
});

import { entry, NOW } from '@/testing/outbox-fixtures';

import { compareEntries, createEntry, OUTBOX_STATUSES } from '../outbox-entry';

describe('OUTBOX_STATUSES', () => {
  it('una fila solo puede estar pendiente, enviándose o definitivamente fallida', () => {
    expect([...OUTBOX_STATUSES]).toEqual(['pending', 'sending', 'failed']);
  });
});

describe('createEntry', () => {
  const input = {
    id: 'row-1',
    userId: 'user-1',
    entity: 'weight',
    entityKey: 'weight:2026-12-08',
    op: 'upsert',
    payload: '{"valueKg":72.5}',
  };

  it('nace pendiente, sin intentos ni error, y lista para enviarse ya', () => {
    expect(createEntry(input, NOW)).toEqual({
      ...input,
      createdAt: NOW,
      attempts: 0,
      nextAttemptAt: NOW,
      status: 'pending',
      lastError: null,
      failedAt: null,
    });
  });

  it('el instante de creación y el de primer envío son el que se le pasa', () => {
    const created = createEntry(input, 1_234);
    expect(created.createdAt).toBe(1_234);
    expect(created.nextAttemptAt).toBe(1_234);
  });

  it('copia solo los campos de la fila: lo que sobre en la entrada no se cuela', () => {
    const created = createEntry({ ...input, secret: 'no' } as typeof input, NOW);
    expect(Object.keys(created).sort()).toEqual(
      [
        'attempts',
        'createdAt',
        'entity',
        'entityKey',
        'failedAt',
        'id',
        'lastError',
        'nextAttemptAt',
        'op',
        'payload',
        'status',
        'userId',
      ].sort(),
    );
  });
});

describe('compareEntries', () => {
  const at = (id: string, createdAt: number) => entry({ id, createdAt });

  it('ordena por instante de creación: la más antigua primero', () => {
    expect(compareEntries(at('b', 10), at('a', 20))).toBeLessThan(0);
    expect(compareEntries(at('a', 20), at('b', 10))).toBeGreaterThan(0);
  });

  it('el instante manda sobre el id', () => {
    expect(compareEntries(at('z', 10), at('a', 20))).toBeLessThan(0);
  });

  it('con el mismo instante decide el id (UUIDv7: también por creación)', () => {
    expect(compareEntries(at('a', 10), at('b', 10))).toBeLessThan(0);
    expect(compareEntries(at('b', 10), at('a', 10))).toBeGreaterThan(0);
  });

  it('una fila comparada consigo misma es igual', () => {
    expect(compareEntries(at('a', 10), at('a', 10))).toBe(0);
  });

  it('sirve para ordenar una lista', () => {
    const sorted = [at('c', 30), at('b', 10), at('a', 10), at('d', 20)].sort(compareEntries);
    expect(sorted.map((e) => e.id)).toEqual(['a', 'b', 'd', 'c']);
  });
});

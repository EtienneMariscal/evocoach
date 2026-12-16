import {
  canResolve,
  describeEntry,
  entryProgress,
  lastSyncedAt,
  orderForDisplay,
  type QueueEntryLike,
} from '../queue-entry';

const row = (overrides: Partial<QueueEntryLike> = {}): QueueEntryLike => ({
  id: 'a',
  entity: 'meal_completion',
  op: 'upsert',
  payload: '{"local_date":"2026-12-09"}',
  createdAt: 1_000,
  attempts: 0,
  status: 'pending',
  lastError: null,
  ...overrides,
});

describe('describeEntry', () => {
  it('reconoce cada entidad y operación que la app encola', () => {
    const titleOf = (entity: string, op: string, payload = '{}') =>
      describeEntry({ entity, op, payload }).title;
    expect(titleOf('meal_completion', 'upsert')).toBe('meal_done');
    expect(titleOf('meal_completion', 'delete')).toBe('meal_undone');
    expect(titleOf('measurement', 'upsert', '{"type":"waist"}')).toBe('measurement');
    expect(titleOf('workout', 'upsert')).toBe('workout');
    expect(titleOf('workout', 'delete')).toBe('workout_discarded');
    expect(titleOf('workout_set', 'upsert')).toBe('workout_set');
    expect(titleOf('workout_set', 'delete')).toBe('workout_set_removed');
    expect(titleOf('checkin', 'submit')).toBe('checkin');
  });

  it('el peso es una medida de tipo «weight» y las demás medidas, medidas', () => {
    const payload = (type: string) => JSON.stringify({ type, local_date: '2026-12-09' });
    expect(
      describeEntry({ entity: 'measurement', op: 'upsert', payload: payload('weight') }).title,
    ).toBe('weight');
    for (const type of ['waist', 'hip', 'chest', 'arm', 'thigh', 'body_fat_pct']) {
      expect(
        describeEntry({ entity: 'measurement', op: 'upsert', payload: payload(type) }).title,
      ).toBe('measurement');
    }
  });

  it('una medida sin tipo legible es una medida', () => {
    expect(describeEntry({ entity: 'measurement', op: 'upsert', payload: '{}' }).title).toBe(
      'measurement',
    );
    expect(
      describeEntry({ entity: 'measurement', op: 'upsert', payload: 'no es json' }).title,
    ).toBe('measurement');
  });

  it('lo que esta versión no conoce es «unknown»', () => {
    expect(describeEntry({ entity: 'photo', op: 'upsert', payload: '{}' }).title).toBe('unknown');
    expect(describeEntry({ entity: 'meal_completion', op: 'merge', payload: '{}' }).title).toBe(
      'unknown',
    );
    expect(describeEntry({ entity: 'measurement', op: 'delete', payload: '{}' }).title).toBe(
      'unknown',
    );
    expect(describeEntry({ entity: 'workout', op: 'merge', payload: '{}' }).title).toBe('unknown');
    expect(describeEntry({ entity: 'workout_set', op: 'merge', payload: '{}' }).title).toBe(
      'unknown',
    );
    expect(describeEntry({ entity: 'checkin', op: 'upsert', payload: '{}' }).title).toBe('unknown');
    expect(describeEntry({ entity: 'checkin', op: 'delete', payload: '{}' }).title).toBe('unknown');
    expect(describeEntry({ entity: '', op: '', payload: '' }).title).toBe('unknown');
  });

  it('da el día al que se refiere el registro si la fila lo lleva y es un día que existe', () => {
    expect(describeEntry(row()).localDate).toBe('2026-12-09');
    expect(describeEntry(row({ payload: '{"local_date":"2028-02-29"}' })).localDate).toBe(
      '2028-02-29',
    );
  });

  it('sin día legible da null: sin campo, con otro tipo, un día que no existe o una carga dañada', () => {
    for (const payload of [
      '{}',
      '{"local_date":20261209}',
      '{"local_date":["2026-12-09"]}',
      '{"local_date":"2026-02-30"}',
      '{"local_date":"mañana"}',
      '{"local_date":null}',
      'no es json',
      '[]',
      'null',
      '"2026-12-09"',
      '',
    ]) {
      expect(describeEntry(row({ payload })).localDate).toBeNull();
    }
  });

  it('no lanza con una carga que no se puede leer y aun así describe la fila', () => {
    expect(describeEntry(row({ payload: '{{{' }))).toEqual({ title: 'meal_done', localDate: null });
  });

  it('no repite nada de la carga más allá del día', () => {
    const description = describeEntry(
      row({
        entity: 'measurement',
        payload: '{"type":"weight","value":72.5,"local_date":"2026-12-09","note":"mal día"}',
      }),
    );
    expect(JSON.stringify(description)).not.toContain('72.5');
    expect(JSON.stringify(description)).not.toContain('mal día');
  });
});

describe('entryProgress', () => {
  it('distingue rechazada, enviándose, reintentando y en cola', () => {
    expect(entryProgress({ status: 'failed', lastError: 'forbidden' })).toBe('failed');
    expect(entryProgress({ status: 'failed', lastError: null })).toBe('failed');
    expect(entryProgress({ status: 'sending', lastError: null })).toBe('sending');
    expect(entryProgress({ status: 'sending', lastError: 'network' })).toBe('sending');
    expect(entryProgress({ status: 'pending', lastError: 'network' })).toBe('retrying');
    expect(entryProgress({ status: 'pending', lastError: null })).toBe('queued');
  });
});

describe('canResolve', () => {
  it('solo las rechazadas se pueden reintentar o descartar a mano', () => {
    expect(canResolve({ status: 'failed' })).toBe(true);
    expect(canResolve({ status: 'pending' })).toBe(false);
    expect(canResolve({ status: 'sending' })).toBe(false);
  });
});

describe('orderForDisplay', () => {
  it('pone primero las rechazadas y luego el resto, cada grupo por antigüedad', () => {
    const entries = [
      row({ id: 'p1', createdAt: 10 }),
      row({ id: 'f2', createdAt: 30, status: 'failed' }),
      row({ id: 's1', createdAt: 20, status: 'sending' }),
      row({ id: 'f1', createdAt: 5, status: 'failed' }),
      row({ id: 'p0', createdAt: 1 }),
    ];
    expect(orderForDisplay(entries).map((entry) => entry.id)).toEqual([
      'f1',
      'f2',
      'p0',
      'p1',
      's1',
    ]);
  });

  it('a igualdad de hora, por id, y no cambia la lista de entrada', () => {
    const entries = [
      row({ id: 'b', createdAt: 1 }),
      row({ id: 'a', createdAt: 1 }),
      row({ id: 'c', createdAt: 1 }),
    ];
    const snapshot = [...entries];
    expect(orderForDisplay(entries).map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(entries).toEqual(snapshot);
  });

  it('una lista vacía da una lista vacía', () => {
    expect(orderForDisplay([])).toEqual([]);
  });

  it('dos filas idénticas en hora e id se quedan como están', () => {
    const entries = [
      row({ id: 'a', createdAt: 1, attempts: 1 }),
      row({ id: 'a', createdAt: 1, attempts: 2 }),
    ];
    expect(orderForDisplay(entries).map((entry) => entry.attempts)).toEqual([1, 2]);
  });
});

describe('lastSyncedAt', () => {
  it('lee un instante ISO', () => {
    expect(lastSyncedAt('2026-12-11T16:34:00.000Z')?.toISOString()).toBe(
      '2026-12-11T16:34:00.000Z',
    );
  });

  it('sin dato o con un texto que no es una fecha da null', () => {
    expect(lastSyncedAt(null)).toBeNull();
    expect(lastSyncedAt(undefined)).toBeNull();
    expect(lastSyncedAt('')).toBeNull();
    expect(lastSyncedAt('ayer')).toBeNull();
  });
});

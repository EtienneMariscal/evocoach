import { AppError } from '@/core/errors';

import { entityKeyOf, parseSyncWrite, toNewEntry, type SyncWrite } from '../sync-writes';

const MEAL = '0193c3a4-0000-7000-8000-000000000001';
const OTHER_MEAL = '0193c3a4-0000-7000-8000-000000000002';
const RECORD = '0193c3a4-0000-7000-8000-000000000003';
const ROW = '0193c3a4-0000-7000-8000-000000000004';
const DAY = '2026-12-09';
const AT = '2026-12-09T10:11:12.123Z';

const upsert = (overrides: Record<string, unknown> = {}): SyncWrite =>
  ({
    entity: 'meal_completion',
    op: 'upsert',
    payload: {
      id: RECORD,
      meal_id: MEAL,
      local_date: DAY,
      status: 'done',
      client_updated_at: AT,
      ...overrides,
    },
  }) as SyncWrite;

const measure = (overrides: Record<string, unknown> = {}): SyncWrite =>
  ({
    entity: 'measurement',
    op: 'upsert',
    payload: {
      id: RECORD,
      type: 'weight',
      local_date: DAY,
      value: 72.5,
      client_updated_at: AT,
      ...overrides,
    },
  }) as SyncWrite;

const remove = (overrides: Record<string, unknown> = {}): SyncWrite =>
  ({
    entity: 'meal_completion',
    op: 'delete',
    payload: { meal_id: MEAL, local_date: DAY, client_updated_at: AT, ...overrides },
  }) as SyncWrite;

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    return error instanceof AppError ? error.code : 'not-an-app-error';
  }
  return undefined;
}

describe('toNewEntry', () => {
  it('da la fila de la cola: entidad, operación, clave de orden y el payload en JSON', () => {
    const entry = toNewEntry('user-1', upsert(), ROW);
    expect(entry).toEqual({
      id: ROW,
      userId: 'user-1',
      entity: 'meal_completion',
      entityKey: `meal_completion:${MEAL}:${DAY}`,
      op: 'upsert',
      payload: JSON.stringify({
        id: RECORD,
        meal_id: MEAL,
        local_date: DAY,
        status: 'done',
        client_updated_at: AT,
      }),
    });
  });

  it('marcar y desmarcar la misma comida y día comparten clave (van en orden); otra comida u otro día, no', () => {
    const key = (write: SyncWrite): string => toNewEntry('user-1', write, ROW).entityKey;
    expect(key(remove())).toBe(key(upsert()));
    expect(key(upsert({ meal_id: OTHER_MEAL }))).not.toBe(key(upsert()));
    expect(key(upsert({ local_date: '2026-12-10' }))).not.toBe(key(upsert()));
    expect(entityKeyOf(upsert())).toBe(`meal_completion:${MEAL}:${DAY}`);
  });

  it('quita lo que el contrato no conoce: solo viaja el estado de la fila', () => {
    const entry = toNewEntry('user-1', upsert({ plan_id: 'no-viaja', client_id: 'tampoco' }), ROW);
    expect(JSON.parse(entry.payload)).not.toHaveProperty('plan_id');
    expect(JSON.parse(entry.payload)).not.toHaveProperty('client_id');
  });

  it.each([
    ['un id que no es un UUID', upsert({ id: 'x' })],
    ['un estado desconocido', upsert({ status: 'a_medias' })],
    ['una fecha inexistente', upsert({ local_date: '2026-02-30' })],
    ['una hora sin zona', upsert({ client_updated_at: '2026-12-09T10:11:12' })],
    ['un borrado sin hora', remove({ client_updated_at: undefined })],
  ])('lanza validation con %s, sin repetir el contenido', (_caso, write) => {
    expect(codeOf(() => toNewEntry('user-1', write, ROW))).toBe('validation');
  });
});

describe('parseSyncWrite', () => {
  const rowOf = (write: SyncWrite) => {
    const { entity, op, payload } = toNewEntry('user-1', write, ROW);
    return { entity, op, payload };
  };

  it('devuelve lo que se encoló (ida y vuelta)', () => {
    expect(parseSyncWrite(rowOf(upsert()))).toEqual(upsert());
    expect(parseSyncWrite(rowOf(remove()))).toEqual(remove());
  });

  it.each([
    ['una entidad que no se conoce', { entity: 'weight', op: 'upsert', payload: '{}' }],
    ['una operación que no se conoce', { entity: 'meal_completion', op: 'merge', payload: '{}' }],
    [
      'una operación que no se conoce con la carga válida de un borrado',
      { ...rowOf(remove()), op: 'merge' },
    ],
    ['un JSON que no se lee', { entity: 'meal_completion', op: 'upsert', payload: '{no' }],
    [
      'un payload que no cumple el contrato',
      { entity: 'meal_completion', op: 'upsert', payload: '{}' },
    ],
    [
      'un borrado con el payload de un alta',
      { ...rowOf(upsert()), op: 'delete', payload: JSON.stringify({ meal_id: 'no-uuid' }) },
    ],
  ])('lanza validation (rechazo definitivo) con %s', (_caso, row) => {
    expect(codeOf(() => parseSyncWrite(row))).toBe('validation');
  });

  it('el error no lleva el contenido de la fila (datos de salud)', () => {
    try {
      parseSyncWrite({ entity: 'meal_completion', op: 'upsert', payload: '{"secreto":"72,5 kg"}' });
      throw new Error('debía lanzar');
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain('72,5');
      expect((error as Error).message).toBe('validation');
    }
  });
});

describe('medidas (el peso incluido)', () => {
  const rowOf = (write: SyncWrite) => {
    const { entity, op, payload } = toNewEntry('user-1', write, ROW);
    return { entity, op, payload };
  };

  it('da la fila de la cola con la clave natural: tipo y día', () => {
    expect(toNewEntry('user-1', measure(), ROW)).toEqual({
      id: ROW,
      userId: 'user-1',
      entity: 'measurement',
      entityKey: `measurement:weight:${DAY}`,
      op: 'upsert',
      payload: JSON.stringify({
        id: RECORD,
        type: 'weight',
        local_date: DAY,
        value: 72.5,
        client_updated_at: AT,
      }),
    });
  });

  it('corregir el mismo tipo y día comparte clave (van en orden); otro tipo u otro día, no; y no se cruza con una comida', () => {
    const key = (write: SyncWrite): string => toNewEntry('user-1', write, ROW).entityKey;
    expect(key(measure({ value: 73 }))).toBe(key(measure()));
    expect(key(measure({ type: 'waist' }))).not.toBe(key(measure()));
    expect(key(measure({ local_date: '2026-12-08' }))).not.toBe(key(measure()));
    expect(key(measure())).not.toBe(key(upsert()));
  });

  it('solo viaja lo del contrato (una clave de más no llega a la cola) y la nota solo si la hay', () => {
    const stored = JSON.parse(
      toNewEntry('user-1', measure({ client_id: 'no-viaja', note: 'x' }), ROW).payload,
    );
    expect(Object.keys(stored).sort()).toEqual(
      ['client_updated_at', 'id', 'local_date', 'note', 'type', 'value'].sort(),
    );
  });

  it.each([
    ['un valor que no es un número', { value: '72' }],
    ['un tipo que no existe', { type: 'calf' }],
    ['un día mal escrito', { local_date: '9/12/2026' }],
    ['un id que no es un UUID', { id: 'no-uuid' }],
    ['una nota de más de 200 caracteres', { note: 'x'.repeat(201) }],
  ])('lanza validation con %s', (_caso, overrides) => {
    expect(codeOf(() => toNewEntry('user-1', measure(overrides), ROW))).toBe('validation');
  });

  it('devuelve lo que se encoló (ida y vuelta), y un borrado de medida no existe (rechazo definitivo)', () => {
    expect(parseSyncWrite(rowOf(measure()))).toEqual(measure());
    expect(codeOf(() => parseSyncWrite({ ...rowOf(measure()), op: 'delete' }))).toBe('validation');
    // El payload de una comida no vale como medida, ni al revés.
    expect(codeOf(() => parseSyncWrite({ ...rowOf(upsert()), entity: 'measurement' }))).toBe(
      'validation',
    );
    expect(codeOf(() => parseSyncWrite({ ...rowOf(measure()), entity: 'meal_completion' }))).toBe(
      'validation',
    );
  });
});

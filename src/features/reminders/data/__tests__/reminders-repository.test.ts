import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import type { ReminderInput } from '../../domain/reminder';
import { remindersRepository } from '../reminders-repository';

jest.unmock('@/features/reminders/data/reminders-repository');
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

const COLUMNS = 'id, kind, local_time, weekdays, enabled';
const ROW = { id: 'r1', kind: 'workout', local_time: '18:30:00', weekdays: [5, 1], enabled: true };
const REMINDER = { id: 'r1', kind: 'workout', time: '18:30', weekdays: [1, 5], enabled: true };
const INPUT: ReminderInput = { kind: 'workout', time: '18:30', weekdays: [1, 5], enabled: true };

let reply: Reply;
/** Lo que se le pidió al cliente, en orden: `['from', 'reminders']`, `['select', …]`… */
let calls: unknown[][];

/** Un constructor de consultas que apunta cada llamada y se resuelve con `reply` cuando se espera. */
function builder(): unknown {
  return new Proxy(
    {},
    {
      get(_target, name) {
        if (name === 'then') {
          return (resolve: (value: Reply) => void) => {
            resolve(reply);
          };
        }
        return (...args: unknown[]) => {
          calls.push([name, ...args]);
          return builder();
        };
      },
    },
  );
}

beforeEach(() => {
  calls = [];
  reply = { data: ROW, error: null };
  jest
    .mocked(getSupabase)
    .mockReset()
    .mockReturnValue(builder() as ReturnType<typeof getSupabase>);
});

describe('remindersRepository.list', () => {
  it('lee los propios, con la hora corta y los días en orden', async () => {
    reply = { data: [ROW, { ...ROW, id: 'r2', weekdays: null }], error: null };
    await expect(remindersRepository.list('u-1')).resolves.toEqual([
      REMINDER,
      { ...REMINDER, id: 'r2', weekdays: null },
    ]);
    expect(calls).toEqual([
      ['from', 'reminders'],
      ['select', COLUMNS],
      ['eq', 'user_id', 'u-1'],
    ]);
  });

  it.each([
    ['null', null],
    ['un tipo desconocido', [{ ...ROW, kind: 'otro' }]],
    ['una hora con otra forma', [{ ...ROW, local_time: 'tarde' }]],
    ['un día que no existe', [{ ...ROW, weekdays: [8] }]],
  ])('una respuesta rara (%s) es «unknown»', async (_name, data) => {
    reply = { data, error: null };
    await expect(remindersRepository.list('u-1')).rejects.toMatchObject({ code: 'unknown' });
  });
});

describe('remindersRepository.create y update', () => {
  it('crea el de la cuenta y devuelve el guardado', async () => {
    await expect(remindersRepository.create('u-1', INPUT)).resolves.toEqual(REMINDER);
    expect(calls).toEqual([
      ['from', 'reminders'],
      [
        'insert',
        {
          user_id: 'u-1',
          kind: 'workout',
          local_time: '18:30',
          weekdays: [1, 5],
          enabled: true,
        },
      ],
      ['select', COLUMNS],
      ['single'],
    ]);
  });

  it('cambia solo ese, sin tocar de quién es', async () => {
    await remindersRepository.update('r1', { ...INPUT, weekdays: null, enabled: false });
    expect(calls).toEqual([
      ['from', 'reminders'],
      ['update', { kind: 'workout', local_time: '18:30', weekdays: null, enabled: false }],
      ['eq', 'id', 'r1'],
      ['select', COLUMNS],
      ['maybeSingle'],
    ]);
  });

  it('cambiar uno que ya no está es «not_found»', async () => {
    reply = { data: null, error: null };
    await expect(remindersRepository.update('r1', INPUT)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('un fallo sale como AppError, sin el mensaje del servidor', async () => {
    reply = { data: null, error: { code: '23514', message: 'Failing row contains (Ana Pérez)' } };
    const error: unknown = await remindersRepository
      .create('u-1', INPUT)
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'validation' });
    expect(String(error)).not.toContain('Ana');
  });
});

describe('remindersRepository.remove', () => {
  it('borra solo ese', async () => {
    reply = { data: null, error: null };
    await expect(remindersRepository.remove('r1')).resolves.toBeUndefined();
    expect(calls).toEqual([['from', 'reminders'], ['delete'], ['eq', 'id', 'r1']]);
  });
});

describe('remindersRepository.checkinWeekday', () => {
  it.each([
    ['el del vínculo activo', { checkin_weekday: 4 }, 4],
    ['sin cuestionario asignado', { checkin_weekday: null }, null],
    ['sin vínculo', null, null],
  ])('%s', async (_name, data, expected) => {
    reply = { data, error: null };
    await expect(remindersRepository.checkinWeekday('u-1')).resolves.toBe(expected);
    expect(calls).toEqual([
      ['from', 'client_links'],
      ['select', 'checkin_weekday'],
      ['eq', 'client_id', 'u-1'],
      ['eq', 'status', 'active'],
      ['maybeSingle'],
    ]);
  });

  it('un día que no existe es «unknown»', async () => {
    reply = { data: { checkin_weekday: 0 }, error: null };
    await expect(remindersRepository.checkinWeekday('u-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });
});

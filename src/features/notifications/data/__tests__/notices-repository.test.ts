import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { noticesRepository } from '../notices-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

const ROW = { kind: 'checkin_due', payload: { checkin_id: 'c-1' } };

let reply: Reply;
let from: jest.Mock;
let select: jest.Mock;
let filters: [string, string][];

beforeEach(() => {
  reply = { data: ROW, error: null };
  filters = [];
  const query = {
    eq: (column: string, value: string) => {
      filters.push([column, value]);
      return query;
    },
    maybeSingle: () => Promise.resolve(reply),
  };
  select = jest.fn(() => query);
  from = jest.fn(() => ({ select }));
  jest
    .mocked(getSupabase)
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

describe('noticesRepository.read', () => {
  it('lee el tipo y los identificadores del aviso, solo si es de la cuenta', async () => {
    await expect(noticesRepository.read('u-1', 'n-1')).resolves.toEqual(ROW);

    expect(from).toHaveBeenCalledWith('notifications');
    expect(select).toHaveBeenCalledWith('kind, payload');
    expect(filters).toEqual([
      ['id', 'n-1'],
      ['user_id', 'u-1'],
    ]);
  });

  it('un aviso que no existe o es de otra cuenta es `null`', async () => {
    reply = { data: null, error: null };
    await expect(noticesRepository.read('u-1', 'n-1')).resolves.toBeNull();
  });

  it('un tipo desconocido no es un error', async () => {
    reply = { data: { kind: 'chat_message', payload: {} }, error: null };
    await expect(noticesRepository.read('u-1', 'n-1')).resolves.toEqual({
      kind: 'chat_message',
      payload: {},
    });
  });

  it.each([
    ['sin tipo', { payload: {} }],
    ['con los identificadores en una lista', { kind: 'checkin_due', payload: ['c-1'] }],
    ['sin identificadores', { kind: 'checkin_due', payload: null }],
  ])('una fila rara (%s) es «unknown»', async (_name, data) => {
    reply = { data, error: null };
    await expect(noticesRepository.read('u-1', 'n-1')).rejects.toEqual(new AppError('unknown'));
  });

  it('un fallo del servidor sale traducido, sin su mensaje', async () => {
    reply = {
      data: null,
      error: { code: '42501', message: 'permission denied for table notifications' },
    };
    const error = await noticesRepository.read('u-1', 'n-1').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('auth');
    expect(JSON.stringify(error)).not.toContain('permission denied');
  });
});

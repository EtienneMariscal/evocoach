import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { accountDeletionRepository } from '../account-deletion-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

let reply: Reply;
const rpc = jest.fn(() => Promise.resolve(reply));

beforeEach(() => {
  rpc.mockClear();
  jest
    .mocked(getSupabase)
    .mockReset()
    .mockReturnValue({ rpc } as unknown as ReturnType<typeof getSupabase>);
});

describe('accountDeletionRepository', () => {
  it('pedirlo devuelve cuándo se borrará', async () => {
    reply = { data: '2027-01-06T10:00:00+00:00', error: null };

    await expect(accountDeletionRepository.request()).resolves.toBe('2027-01-06T10:00:00+00:00');
    expect(rpc.mock.calls).toEqual([['request_account_deletion']]);
  });

  it.each([null, '', 7])('una respuesta sin fecha (%p) es un fallo', async (data) => {
    reply = { data, error: null };

    await expect(accountDeletionRepository.request()).rejects.toMatchObject({ code: 'unknown' });
  });

  it('cancelarlo no devuelve nada', async () => {
    reply = { data: null, error: null };

    await expect(accountDeletionRepository.cancel()).resolves.toBeUndefined();
    expect(rpc.mock.calls).toEqual([['cancel_account_deletion']]);
  });

  it('si el borrado ya ha empezado lo dice con su código', async () => {
    reply = { data: null, error: { code: 'P0001', message: 'deletion_started' } };

    const failure = accountDeletionRepository.cancel();
    await expect(failure).rejects.toBeInstanceOf(AppError);
    await expect(failure).rejects.toMatchObject({ code: 'deletion_started', retryable: false });
  });
});

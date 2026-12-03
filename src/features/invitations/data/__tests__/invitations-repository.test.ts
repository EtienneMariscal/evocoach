import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { INVITATION_LIST_LIMIT, invitationsRepository } from '../invitations-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

let listReply: Reply;
let rpcReply: Reply;
let rpc: jest.Mock;
let from: jest.Mock;
let select: jest.Mock;
let order: jest.Mock;
let limit: jest.Mock;

const ROW = {
  id: 'inv-1',
  code: '7K3M9Q2X',
  status: 'pending',
  created_at: '2026-12-01T10:00:00Z',
  expires_at: '2026-12-08T10:00:00Z',
  redeemed_at: null,
};

const INVITATION = {
  id: 'inv-1',
  code: '7K3M9Q2X',
  status: 'pending',
  createdAt: '2026-12-01T10:00:00Z',
  expiresAt: '2026-12-08T10:00:00Z',
  redeemedAt: null,
};

beforeEach(() => {
  listReply = { data: [], error: null };
  rpcReply = { data: ROW, error: null };
  limit = jest.fn(() => Promise.resolve(listReply));
  order = jest.fn(() => ({ limit }));
  select = jest.fn(() => ({ order }));
  from = jest.fn(() => ({ select }));
  rpc = jest.fn(() => Promise.resolve(rpcReply));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from, rpc } as unknown as ReturnType<typeof getSupabase>);
});

/** Lo que una excepción de PostgreSQL con datos de la persona dentro dejaría ver, si se repitiera. */
const LEAKY_ERROR = {
  code: '23514',
  message: 'new row for relation "invitations" violates check constraint (Ana Pérez)',
  details: 'Failing row contains (Ana Pérez)',
};

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

describe('invitationsRepository.list', () => {
  it('pide las columnas necesarias, las más recientes primero y con tope', async () => {
    listReply = { data: [ROW], error: null };

    const result = await invitationsRepository.list();

    expect(from).toHaveBeenCalledWith('invitations');
    expect(select).toHaveBeenCalledWith('id, code, status, created_at, expires_at, redeemed_at');
    expect(order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(limit).toHaveBeenCalledWith(INVITATION_LIST_LIMIT);
    expect(result).toEqual([INVITATION]);
  });

  it('sin invitaciones devuelve una lista vacía', async () => {
    await expect(invitationsRepository.list()).resolves.toEqual([]);
  });

  it('una fila con una forma inesperada es un AppError «unknown», no una lista a medias', async () => {
    listReply = { data: [ROW, { ...ROW, status: 'archived' }], error: null };

    const error = await rejection(invitationsRepository.list());

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'unknown' });
  });

  it('un fallo del servidor es un AppError con el código del catálogo y sin su mensaje', async () => {
    listReply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(invitationsRepository.list());

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toContain('Ana');
    expect((error as AppError).message).not.toContain('Ana');
  });

  it('sin red es un AppError «network»', async () => {
    limit.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(rejection(invitationsRepository.list())).resolves.toMatchObject({
      code: 'network',
    });
  });
});

describe('invitationsRepository.create', () => {
  it('llama a la RPC sin argumentos y devuelve la invitación', async () => {
    await expect(invitationsRepository.create()).resolves.toEqual(INVITATION);
    expect(rpc).toHaveBeenCalledWith('create_invitation');
  });

  // Los tres fallos de `create_invitation`: 50 activas, 20 por hora y sin el rol de profesional.
  it.each(['too_many_invitations', 'rate_limited', 'forbidden'] as const)(
    '«%s» llega como AppError con ese código',
    async (code) => {
      rpcReply = {
        data: null,
        error: { code: code === 'forbidden' ? '42501' : 'P0001', message: code },
      };

      await expect(rejection(invitationsRepository.create())).resolves.toMatchObject({ code });
    },
  );

  it('una respuesta sin forma de invitación es un AppError «unknown»', async () => {
    rpcReply = { data: { id: 'inv-1' }, error: null };

    await expect(rejection(invitationsRepository.create())).resolves.toMatchObject({
      code: 'unknown',
    });
  });
});

describe('invitationsRepository.revoke', () => {
  it('llama a la RPC con el id y devuelve la invitación revocada', async () => {
    rpcReply = { data: { ...ROW, status: 'revoked' }, error: null };

    await expect(invitationsRepository.revoke('inv-1')).resolves.toEqual({
      ...INVITATION,
      status: 'revoked',
    });
    expect(rpc).toHaveBeenCalledWith('revoke_invitation', { p_id: 'inv-1' });
  });

  it('una ya canjeada da invalid_invitation_state', async () => {
    rpcReply = { data: null, error: { code: 'P0001', message: 'invalid_invitation_state' } };

    await expect(rejection(invitationsRepository.revoke('inv-1'))).resolves.toMatchObject({
      code: 'invalid_invitation_state',
    });
  });

  it('una restricción incumplida no repite el mensaje del servidor', async () => {
    rpcReply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(invitationsRepository.revoke('inv-1'));

    expect(JSON.stringify(error)).not.toContain('Ana');
  });
});

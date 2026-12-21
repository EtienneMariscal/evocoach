import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { pushTokensRepository } from '../push-tokens-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';
const ROW_ID = '8d0f6f0c-0c6b-4f4e-9a52-1d6e2d6f7a10';

let rpcReply: Reply;
let updateReply: Reply;
let rpc: jest.Mock;
let update: jest.Mock;
let eq: jest.Mock;
let from: jest.Mock;

beforeEach(() => {
  rpcReply = { data: ROW_ID, error: null };
  updateReply = { data: null, error: null };
  rpc = jest.fn(() => Promise.resolve(rpcReply));
  eq = jest.fn(() => Promise.resolve(updateReply));
  update = jest.fn(() => ({ eq }));
  from = jest.fn(() => ({ update }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ rpc, from } as unknown as ReturnType<typeof getSupabase>);
});

/** Un fallo con datos de una persona dentro, que no debe llegar a ningún mensaje. */
const LEAKY_ERROR = {
  code: 'P0001',
  message: 'unexpected state for token of Ana Pérez',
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

describe('pushTokensRepository.register', () => {
  it('llama a la RPC con el token y la plataforma (y nada más: la etiqueta del dispositivo no se manda)', async () => {
    await pushTokensRepository.register({ token: TOKEN, platform: 'android' });

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('register_push_token', {
      p_expo_token: TOKEN,
      p_platform: 'android',
    });
  });

  it('manda la plataforma «ios» tal cual', async () => {
    await pushTokensRepository.register({ token: TOKEN, platform: 'ios' });

    expect(rpc).toHaveBeenCalledWith('register_push_token', {
      p_expo_token: TOKEN,
      p_platform: 'ios',
    });
  });

  it('devuelve el id de la fila', async () => {
    await expect(
      pushTokensRepository.register({ token: TOKEN, platform: 'android' }),
    ).resolves.toBe(ROW_ID);
  });

  it.each([
    ['nulo', null],
    ['un número', 7],
    ['un texto que no es un uuid', 'abc'],
    ['una lista', [ROW_ID]],
  ])('una respuesta con %s es «unknown»', async (_name, data) => {
    rpcReply = { data, error: null };

    const error = await rejection(
      pushTokensRepository.register({ token: TOKEN, platform: 'android' }),
    );

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('unknown');
  });

  it('un fallo del servidor sale como AppError, sin su mensaje', async () => {
    rpcReply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(
      pushTokensRepository.register({ token: TOKEN, platform: 'android' }),
    );

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toMatch(/Ana/);
    expect(JSON.stringify((error as AppError).cause)).not.toMatch(/Ana/);
  });

  it('«validation» del servidor llega con su código', async () => {
    rpcReply = { data: null, error: { code: '22023', message: 'validation' } };

    const error = await rejection(
      pushTokensRepository.register({ token: TOKEN, platform: 'android' }),
    );

    expect((error as AppError).code).toBe('validation');
  });

  it('si la petición lanza (sin red), sale como AppError', async () => {
    rpc.mockRejectedValue(new TypeError('Network request failed'));

    const error = await rejection(
      pushTokensRepository.register({ token: TOKEN, platform: 'android' }),
    );

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('network');
  });
});

describe('pushTokensRepository.revoke', () => {
  it('marca la fila de ese token como revocada ahora, bajo RLS (solo toca las propias)', async () => {
    const before = Date.now();

    await pushTokensRepository.revoke(TOKEN);

    expect(from).toHaveBeenCalledWith('push_tokens');
    expect(eq).toHaveBeenCalledWith('expo_token', TOKEN);
    const payload = update.mock.calls[0]?.[0] as { revoked_at: string };
    expect(Object.keys(payload)).toEqual(['revoked_at']);
    expect(new Date(payload.revoked_at).getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(payload.revoked_at).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('que no haya fila (ya borrada, o de otra cuenta) NO es un error', async () => {
    updateReply = { data: [], error: null };

    await expect(pushTokensRepository.revoke(TOKEN)).resolves.toBeUndefined();
  });

  it('un fallo del servidor sale como AppError, sin su mensaje', async () => {
    updateReply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(pushTokensRepository.revoke(TOKEN));

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toMatch(/Ana/);
  });

  it('si la petición lanza (sin red), sale como AppError «network»', async () => {
    eq.mockRejectedValue(new TypeError('Network request failed'));

    const error = await rejection(pushTokensRepository.revoke(TOKEN));

    expect((error as AppError).code).toBe('network');
  });
});

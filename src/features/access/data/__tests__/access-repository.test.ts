import { getSupabase } from '@/core/supabase';

import { accessRepository } from '../access-repository';

jest.unmock('../access-repository');
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
let reply: Reply;
const rpc = jest.fn(() => Promise.resolve(reply));

const ROW = { id: 7, at: '2026-12-26T10:00:00+00:00', action: 'view_photo', actor_name: 'Luis' };

beforeEach(() => {
  reply = { data: null, error: null };
  rpc.mockClear();
  jest.mocked(getSupabase).mockReturnValue({ rpc } as unknown as ReturnType<typeof getSupabase>);
});

describe('list', () => {
  it('los da en el orden del servidor, también uno sin nombre o de algo desconocido', async () => {
    reply.data = [ROW, { ...ROW, id: 9, action: 'view_plans', actor_name: null }];

    await expect(accessRepository.list()).resolves.toEqual([
      { id: 7, at: ROW.at, kind: 'view_photo', actorName: 'Luis' },
      { id: 9, at: ROW.at, kind: 'other', actorName: null },
    ]);
    expect(rpc.mock.calls).toEqual([['my_access_logs']]);
  });

  it.each([null, [{ ...ROW, id: '7' }], [{ ...ROW, at: null }]])(
    'otra forma de respuesta no se da por buena',
    async (data) => {
      reply.data = data;
      await expect(accessRepository.list()).rejects.toMatchObject({ code: 'unknown' });
    },
  );

  it('un error llega con su código', async () => {
    reply.error = { code: '42501', message: 'forbidden' };
    await expect(accessRepository.list()).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('log', () => {
  it.each(['view_client', 'view_measurements'] as const)('%s, de qué cliente', async (action) => {
    await accessRepository.log({ action, clientId: 'cli-1' });
    expect(rpc.mock.calls).toEqual([
      ['log_client_access', { p_client_id: 'cli-1', p_action: action }],
    ]);
  });

  it('de un check-in, también cuál', async () => {
    await accessRepository.log({ action: 'view_checkin', clientId: 'cli-1', checkinId: 'c-1' });
    expect(rpc.mock.calls).toEqual([
      [
        'log_client_access',
        { p_client_id: 'cli-1', p_action: 'view_checkin', p_resource_id: 'c-1' },
      ],
    ]);
  });

  it('un error llega con su código', async () => {
    reply.error = { code: '42501', message: 'forbidden' };
    await expect(
      accessRepository.log({ action: 'view_client', clientId: 'cli-1' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

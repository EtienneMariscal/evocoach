import { getSupabase } from '@/core/supabase';

import { reportsRepository } from '../reports-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

let reply: { data: unknown; error: { code?: string; message?: string } | null };
const rpc = jest.fn(() => Promise.resolve(reply));

beforeEach(() => {
  reply = { data: null, error: null };
  rpc.mockClear();
  jest.mocked(getSupabase).mockReturnValue({ rpc } as unknown as ReturnType<typeof getSupabase>);
});

it('el cliente manda el motivo y el texto: a quién, lo sabe la base', async () => {
  await reportsRepository.send({
    reason: 'danger',
    details: 'El plan',
    clientId: null,
    photoId: null,
  });

  expect(rpc.mock.calls).toEqual([
    ['report_content', { p_reason: 'danger', p_details: 'El plan' }],
  ]);
});

it('el profesional dice a qué cliente y qué foto', async () => {
  await reportsRepository.send({
    reason: 'minor',
    details: null,
    clientId: 'cli-1',
    photoId: 'p-1',
  });

  expect(rpc.mock.calls).toEqual([
    ['report_content', { p_reason: 'minor', p_client_id: 'cli-1', p_photo_id: 'p-1' }],
  ]);
});

it('un fallo llega con su código', async () => {
  reply.error = { code: 'P0001', message: 'rate_limited' };

  await expect(
    reportsRepository.send({ reason: 'other', details: 'x', clientId: null, photoId: null }),
  ).rejects.toMatchObject({ code: 'rate_limited' });
});

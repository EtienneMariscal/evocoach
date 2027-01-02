import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { announcementsRepository } from '../announcements-repository';

jest.unmock('@/features/announcements/data/announcements-repository');

let reply: { data: unknown; error: unknown };
const rpc = jest.fn((_name: string, _args?: unknown) => Promise.resolve(reply));
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const row = { id: 'a-1', title: 'Cambian los términos', body: 'Desde marzo.', link: 'terms' };

beforeEach(() => {
  rpc.mockClear();
  jest.mocked(getSupabase).mockReturnValue({ rpc } as unknown as ReturnType<typeof getSupabase>);
  reply = { data: [], error: null };
});

describe('announcementsRepository', () => {
  it('lee los avisos sin leer, en el orden en que llegan', async () => {
    const plain = { ...row, id: 'a-2', link: null };
    reply = { data: [row, plain], error: null };

    await expect(announcementsRepository.unread()).resolves.toEqual([row, plain]);
    expect(rpc.mock.calls).toEqual([['my_announcements']]);
  });

  it('una página que esta versión no conoce no impide leer el aviso', async () => {
    reply = { data: [{ ...row, link: 'pagos' }], error: null };

    await expect(announcementsRepository.unread()).resolves.toEqual([{ ...row, link: null }]);
  });

  it('un aviso sin texto es un fallo, no un hueco en la pantalla', async () => {
    reply = { data: [{ ...row, body: null }], error: null };

    await expect(announcementsRepository.unread()).rejects.toMatchObject({ code: 'unknown' });
  });

  it('marca uno como leído', async () => {
    reply = { data: null, error: null };

    await announcementsRepository.markRead('a-1');

    expect(rpc.mock.calls).toEqual([['read_announcement', { p_id: 'a-1' }]]);
  });

  it('un fallo de la base es un AppError con su código', async () => {
    reply = { data: null, error: { code: '42501', message: 'forbidden' } };

    await expect(announcementsRepository.markRead('a-1')).rejects.toBeInstanceOf(AppError);
    await expect(announcementsRepository.unread()).rejects.toMatchObject({ code: 'forbidden' });
  });
});

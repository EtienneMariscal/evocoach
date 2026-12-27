import { getSupabase } from '@/core/supabase';

import { dataExportRepository } from '../data-export-repository';

jest.unmock('@/features/privacy/data/data-export-repository');
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

type Reply = { data: unknown; error: unknown };

const EXPIRES = '2026-12-28T10:00:00.123456+00:00';
let reply: Reply;
const invoke = jest.fn((_name: string, _options: unknown) => Promise.resolve(reply));
const chain: string[] = [];
/** Una consulta que apunta cada paso y, al esperarla, da la respuesta. */
const query: Record<string, unknown> = {
  then: (resolve: (value: Reply) => unknown) => Promise.resolve(reply).then(resolve),
};
for (const step of ['from', 'select', 'gt', 'order', 'limit']) {
  query[step] = (...args: unknown[]) => {
    chain.push(`${step} ${JSON.stringify(args)}`);
    return query;
  };
}

beforeEach(() => {
  invoke.mockClear();
  chain.length = 0;
  jest.useFakeTimers({ now: new Date('2026-12-27T10:00:00Z') });
  jest
    .mocked(getSupabase)
    .mockReset()
    .mockReturnValue({ from: query['from'], functions: { invoke } } as unknown as ReturnType<
      typeof getSupabase
    >);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('dataExportRepository', () => {
  it('ready: la última que no ha caducado, sin pedir que se prepare', async () => {
    reply = { data: [{ files: 3, expires_at: EXPIRES }], error: null };

    await expect(dataExportRepository.ready()).resolves.toEqual({ files: 3, expiresAt: EXPIRES });
    expect(chain).toEqual([
      'from ["data_exports"]',
      'select ["files,expires_at"]',
      'gt ["expires_at","2026-12-27T10:00:00.000Z"]',
      'order ["ready_at",{"ascending":false}]',
      'limit [1]',
    ]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('ready: sin ninguna, null', async () => {
    reply = { data: [], error: null };
    await expect(dataExportRepository.ready()).resolves.toBeNull();
  });

  it('prepare: un archivo más, con lo que dice la función', async () => {
    reply = { data: { files: 1, expiresAt: null }, error: null };

    await expect(dataExportRepository.prepare()).resolves.toEqual({ files: 1, expiresAt: null });
    expect(invoke.mock.calls).toEqual([['export-my-data', { body: { action: 'prepare' } }]]);
  });

  it('downloadUrl: la dirección de ese archivo', async () => {
    reply = { data: { url: 'https://abc.test/x.zip', expiresInSeconds: 300 }, error: null };

    await expect(dataExportRepository.downloadUrl(2)).resolves.toBe('https://abc.test/x.zip');
    expect(invoke.mock.calls).toEqual([
      ['export-my-data', { body: { action: 'download', file: 2 } }],
    ]);
  });

  it.each([
    ['ready', () => dataExportRepository.ready(), [{ files: 1, expires_at: null }]],
    ['prepare', () => dataExportRepository.prepare(), { files: 1 }],
    ['downloadUrl', () => dataExportRepository.downloadUrl(1), { url: 'no es una dirección' }],
  ])('%s: una respuesta con otra forma es un fallo', async (_name, run, data) => {
    reply = { data, error: null };
    await expect(run()).rejects.toMatchObject({ code: 'unknown' });
  });

  it.each([
    ['ready', () => dataExportRepository.ready()],
    ['prepare', () => dataExportRepository.prepare()],
    ['downloadUrl', () => dataExportRepository.downloadUrl(1)],
  ])('%s: un fallo del servidor sale con su código', async (_name, run) => {
    reply = { data: null, error: { code: 'P0001', message: 'rate_limited' } };
    await expect(run()).rejects.toMatchObject({ code: 'rate_limited' });
  });
});

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { CONSENT_VERSIONS } from '@/features/onboarding';

import { consentsRepository } from '../consents-repository';

jest.unmock('@/features/privacy/data/consents-repository');
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

const AT = '2026-12-01T10:00:00+00:00';
const row = (purpose: string, granted: unknown) => ({ purpose, granted, granted_at: AT });

let reply: Reply;
let rpc: jest.Mock;
let calls: unknown[][];

beforeEach(() => {
  reply = { data: [], error: null };
  calls = [];
  rpc = jest.fn(() => Promise.resolve(reply));
  const builder = {
    select: (...args: unknown[]) => (calls.push(['select', ...args]), builder),
    eq: (...args: unknown[]) => (calls.push(['eq', ...args]), builder),
    in: (...args: unknown[]) => (calls.push(['in', ...args]), Promise.resolve(reply)),
  };
  mockGetSupabase.mockReset().mockReturnValue({
    rpc,
    from: (table: string) => (calls.push(['from', table]), builder),
  } as unknown as ReturnType<typeof getSupabase>);
});

async function failure(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

describe('consentsRepository.current', () => {
  it('lee lo vigente de la propia cuenta, solo de las finalidades que la app pide', async () => {
    reply = { data: [row('health_data', true), row('progress_photos', false)], error: null };

    await expect(consentsRepository.current('u-1')).resolves.toEqual([
      { purpose: 'health_data', granted: true, at: AT },
      { purpose: 'progress_photos', granted: false, at: AT },
    ]);
    expect(calls).toEqual([
      ['from', 'current_consents'],
      ['select', 'purpose, granted, granted_at'],
      ['eq', 'user_id', 'u-1'],
      ['in', 'purpose', ['terms', 'privacy_policy', 'health_data', 'progress_photos']],
    ]);
  });

  it('un fallo de la base es un AppError con su código', async () => {
    reply = { data: null, error: { code: '42501', message: 'forbidden' } };

    expect((await failure(consentsRepository.current('u-1'))).code).toBe('forbidden');
  });

  it.each([
    ['algo que no es una lista', { purpose: 'terms' }],
    ['una respuesta que no es sí o no', [row('health_data', 'true')]],
    ['una fila sin fecha', [{ purpose: 'health_data', granted: true }]],
  ])('%s es «unknown», nunca un permiso inventado', async (_name, data) => {
    reply = { data, error: null };

    expect((await failure(consentsRepository.current('u-1'))).code).toBe('unknown');
  });
});

describe('consentsRepository.record', () => {
  it.each([
    ['health_data', false, 'settings'],
    ['progress_photos', true, 'settings'],
    ['progress_photos', false, 'app'],
    ['terms', true, 'app'],
  ] as const)(
    'manda %s = %s, la versión del texto y de dónde viene (%s)',
    async (purpose, granted, source) => {
      reply = { data: { ...row(purpose, granted), id: 7, source }, error: null };

      await expect(consentsRepository.record(purpose, granted, source)).resolves.toEqual({
        purpose,
        granted,
        at: AT,
      });
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('record_consent', {
        p_purpose: purpose,
        p_granted: granted,
        p_policy_version: CONSENT_VERSIONS[purpose],
        p_source: source,
      });
    },
  );

  it('un fallo de la base es un AppError con su código', async () => {
    reply = { data: null, error: { code: 'P0001', message: 'rate_limited' } };

    expect(
      (await failure(consentsRepository.record('progress_photos', true, 'settings'))).code,
    ).toBe('rate_limited');
  });

  it.each([
    ['otra respuesta', row('health_data', true)],
    ['otra finalidad', row('progress_photos', false)],
    ['nada', null],
  ])('si la base devuelve %s, no se da por retirado', async (_name, data) => {
    reply = { data, error: null };

    expect((await failure(consentsRepository.record('health_data', false, 'settings'))).code).toBe(
      'unknown',
    );
  });
});

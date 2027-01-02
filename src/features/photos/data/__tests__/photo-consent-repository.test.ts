import { getSupabase } from '@/core/supabase';

import { photoConsentRepository } from '../photo-consent-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));
jest.mock('@/features/onboarding', () => ({
  CONSENT_VERSIONS: { progress_photos: '0.1' },
}));

const supabase = jest.mocked(getSupabase);

const maybeSingle = jest.fn();
const eq = jest.fn();
const select = jest.fn();
const from = jest.fn();
const rpc = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  const chain = { eq, maybeSingle };
  eq.mockReturnValue(chain);
  select.mockReturnValue(chain);
  from.mockReturnValue({ select });
  supabase.mockReturnValue({ from, rpc } as never);
});

describe('photoConsentRepository.isGranted', () => {
  it('lee el consentimiento vigente de las fotos de esa persona', async () => {
    maybeSingle.mockResolvedValue({ data: { granted: true }, error: null });

    await expect(photoConsentRepository.isGranted('cli-1')).resolves.toBe(true);

    expect(from).toHaveBeenCalledWith('current_consents');
    expect(select).toHaveBeenCalledWith('granted');
    expect(eq).toHaveBeenCalledWith('user_id', 'cli-1');
    expect(eq).toHaveBeenCalledWith('purpose', 'progress_photos');
  });

  it('un consentimiento retirado no es un permiso', async () => {
    maybeSingle.mockResolvedValue({ data: { granted: false }, error: null });

    await expect(photoConsentRepository.isGranted('cli-1')).resolves.toBe(false);
  });

  it('sin ningún consentimiento registrado, no hay permiso', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(photoConsentRepository.isGranted('cli-1')).resolves.toBe(false);
  });

  it('si la lectura falla, lanza el error traducido', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { code: 'PGRST301', message: 'jwt' } });

    await expect(photoConsentRepository.isGranted('cli-1')).rejects.toMatchObject({ code: 'auth' });
  });

  it('una respuesta con otra forma no se da por buena', async () => {
    maybeSingle.mockResolvedValue({ data: { granted: 'yes' }, error: null });

    await expect(photoConsentRepository.isGranted('cli-1')).rejects.toThrow();
  });
});

describe('photoConsentRepository.grant', () => {
  it('registra el consentimiento de las fotos con la versión de los textos y su origen', async () => {
    rpc.mockResolvedValue({ data: {}, error: null });

    await photoConsentRepository.grant();

    expect(rpc).toHaveBeenCalledWith('record_consent', {
      p_purpose: 'progress_photos',
      p_granted: true,
      p_policy_version: '0.1',
      p_source: 'app',
    });
  });

  it('si falla, lanza el error traducido', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'rate_limited' } });

    await expect(photoConsentRepository.grant()).rejects.toMatchObject({ code: 'rate_limited' });
  });
});

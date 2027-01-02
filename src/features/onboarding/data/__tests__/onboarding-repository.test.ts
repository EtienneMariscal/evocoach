import { getSupabase } from '@/core/supabase';

import { AppError } from '@/core/errors';
import { onboardingRepository } from '../onboarding-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = {
  data: unknown;
  error: { code?: string; message?: string; details?: string } | null;
};

let rpcReply: Reply;
let rowReply: Reply;
let rpc: jest.Mock;
let maybeSingle: jest.Mock;
let select: jest.Mock;
let eq: jest.Mock;
let is: jest.Mock;
let from: jest.Mock;

beforeEach(() => {
  rpcReply = { data: null, error: null };
  rowReply = { data: null, error: null };
  rpc = jest.fn(() => Promise.resolve(rpcReply));
  maybeSingle = jest.fn(() => Promise.resolve(rowReply));
  const filtered = { is: jest.fn(), maybeSingle };
  is = filtered.is.mockReturnValue(filtered);
  eq = jest.fn(() => filtered);
  select = jest.fn(() => ({ eq }));
  from = jest.fn(() => ({ select }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ rpc, from } as unknown as ReturnType<typeof getSupabase>);
});

/** Lo que una excepción de PostgreSQL con una fila de la persona dentro dejaría ver, si se repitiera. */
const LEAKY_ERROR = {
  code: '23514',
  message: 'new row for relation "profiles" violates check constraint (Ana Pérez, 1234)',
  details: 'Failing row contains (Ana Pérez)',
};

describe('onboardingRepository.readState', () => {
  it('lee el rol y la fecha de fin del alta del perfil de la persona', async () => {
    rowReply = {
      data: {
        role: 'client',
        onboarding_completed_at: '2026-12-01T10:00:00Z',
        full_name: 'Ana Pérez',
        deletion_requests: [],
        current_consents: [
          { purpose: 'terms', granted: true, policy_version: '1.0' },
          { purpose: 'analytics', granted: false, policy_version: '0.1' },
        ],
      },
      error: null,
    };

    await expect(onboardingRepository.readState('u-1')).resolves.toEqual({
      completed: true,
      role: 'client',
      deletesAt: null,
      fullName: 'Ana Pérez',
      // También lo que la app ya no pide: no puede impedir que la persona entre.
      consents: [
        { purpose: 'terms', granted: true, version: '1.0' },
        { purpose: 'analytics', granted: false, version: '0.1' },
      ],
    });

    expect(from).toHaveBeenCalledWith('profiles');
    expect(select).toHaveBeenCalledWith(
      'role, onboarding_completed_at, full_name, deletion_requests(execute_after), current_consents(purpose, granted, policy_version)',
    );
    expect(eq).toHaveBeenCalledWith('id', 'u-1');
  });

  it('con el borrado pedido dice cuándo será, sin contar los que se cancelaron ni los terminados', async () => {
    rowReply = {
      data: {
        role: 'client',
        onboarding_completed_at: '2026-12-01T10:00:00Z',
        full_name: 'Ana Pérez',
        deletion_requests: [{ execute_after: '2027-01-06T10:00:00Z' }],
        current_consents: [],
      },
      error: null,
    };

    await expect(onboardingRepository.readState('u-1')).resolves.toEqual({
      completed: true,
      role: 'client',
      deletesAt: '2027-01-06T10:00:00Z',
      fullName: 'Ana Pérez',
      consents: [],
    });
    expect(is.mock.calls).toEqual([
      ['deletion_requests.cancelled_at', null],
      ['deletion_requests.completed_at', null],
    ]);
  });

  it('sin rol (alta pendiente) no está completa', async () => {
    rowReply = {
      data: {
        role: null,
        onboarding_completed_at: null,
        full_name: null,
        deletion_requests: [],
        current_consents: [],
      },
      error: null,
    };

    await expect(onboardingRepository.readState('u-1')).resolves.toEqual({
      completed: false,
      role: null,
      deletesAt: null,
      fullName: null,
      consents: [],
    });
  });

  it('con rol pero sin fecha de fin no está completa', async () => {
    rowReply = {
      data: {
        role: 'professional',
        onboarding_completed_at: null,
        full_name: null,
        deletion_requests: [],
        current_consents: [],
      },
      error: null,
    };

    await expect(onboardingRepository.readState('u-1')).resolves.toEqual({
      completed: false,
      role: 'professional',
      deletesAt: null,
      fullName: null,
      consents: [],
    });
  });

  it('un perfil que no existe es un fallo, no un alta pendiente', async () => {
    rowReply = { data: null, error: null };

    await expect(onboardingRepository.readState('u-1')).rejects.toMatchObject({ code: 'unknown' });
  });

  it('un rol desconocido es un fallo', async () => {
    rowReply = {
      data: {
        role: 'admin',
        onboarding_completed_at: null,
        full_name: null,
        deletion_requests: [],
        current_consents: [],
      },
      error: null,
    };

    await expect(onboardingRepository.readState('u-1')).rejects.toMatchObject({ code: 'unknown' });
  });

  it('sin red lanza AppError con el código network', async () => {
    rowReply = { data: null, error: { code: '', message: 'TypeError: fetch failed' } };

    const failure = onboardingRepository.readState('u-1');

    await expect(failure).rejects.toBeInstanceOf(AppError);
    await expect(failure).rejects.toMatchObject({ code: 'network' });
  });

  it('una excepción inesperada del cliente se convierte en unknown', async () => {
    maybeSingle.mockRejectedValue(new Error('detalle interno'));

    const failure = onboardingRepository.readState('u-1');

    await expect(failure).rejects.toMatchObject({ code: 'unknown', message: 'unknown' });
  });
});

describe('onboardingRepository.previewInvitation', () => {
  it('pide la vista previa con el código y devuelve quién invita', async () => {
    rpcReply = {
      data: {
        ok: true,
        professional: { full_name: 'Ana Pérez', business_name: null, specialties: ['nutrition'] },
      },
      error: null,
    };

    await expect(onboardingRepository.previewInvitation('ABCD2345')).resolves.toEqual({
      ok: true,
      professional: { fullName: 'Ana Pérez', businessName: null, specialties: ['nutrition'] },
    });

    expect(rpc).toHaveBeenCalledWith('preview_invitation', { p_code: 'ABCD2345' });
  });

  it.each(['invitation_invalid', 'invitation_expired', 'already_linked'] as const)(
    'traduce el resultado «%s»',
    async (error) => {
      rpcReply = { data: { ok: false, error }, error: null };

      await expect(onboardingRepository.previewInvitation('ABCD2345')).resolves.toEqual({
        ok: false,
        error,
      });
    },
  );

  it('un resultado fallido con un código nuevo es unknown', async () => {
    rpcReply = { data: { ok: false, error: 'algo_nuevo' }, error: null };

    await expect(onboardingRepository.previewInvitation('ABCD2345')).resolves.toEqual({
      ok: false,
      error: 'unknown',
    });
  });

  it('una respuesta con otra forma es unknown', async () => {
    rpcReply = { data: { hola: 1 }, error: null };

    await expect(onboardingRepository.previewInvitation('ABCD2345')).resolves.toEqual({
      ok: false,
      error: 'unknown',
    });
  });

  it('una especialidad desconocida invalida la respuesta entera', async () => {
    rpcReply = {
      data: {
        ok: true,
        professional: { full_name: 'Ana', business_name: null, specialties: ['yoga'] },
      },
      error: null,
    };

    await expect(onboardingRepository.previewInvitation('ABCD2345')).resolves.toEqual({
      ok: false,
      error: 'unknown',
    });
  });

  it('el límite de intentos es rate_limited', async () => {
    rpcReply = { data: null, error: { code: 'P0001', message: 'rate_limited' } };

    await expect(onboardingRepository.previewInvitation('ABCD2345')).resolves.toEqual({
      ok: false,
      error: 'rate_limited',
    });
  });
});

describe('onboardingRepository.completeOnboarding', () => {
  it('el profesional manda rol, nombre, especialidades y zona horaria', async () => {
    rpcReply = { data: { ok: true, role: 'professional' }, error: null };

    await expect(
      onboardingRepository.completeOnboarding({
        role: 'professional',
        fullName: 'Ana Pérez',
        specialties: ['nutrition', 'training'],
        timeZone: 'Europe/Madrid',
      }),
    ).resolves.toEqual({ ok: true, role: 'professional' });

    expect(rpc).toHaveBeenCalledWith('complete_onboarding', {
      p_role: 'professional',
      p_full_name: 'Ana Pérez',
      p_specialties: ['nutrition', 'training'],
      p_timezone: 'Europe/Madrid',
    });
  });

  it('el cliente manda el código y OMITE lo que no hay (no pasa undefined)', async () => {
    rpcReply = { data: { ok: true, role: 'client' }, error: null };

    await onboardingRepository.completeOnboarding({
      role: 'client',
      fullName: 'Luis',
      invitationCode: 'ABCD2345',
    });

    const args = rpc.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(args).toEqual({ p_role: 'client', p_full_name: 'Luis', p_invitation_code: 'ABCD2345' });
    expect(Object.keys(args)).not.toContain('p_specialties');
    expect(Object.keys(args)).not.toContain('p_timezone');
  });

  it.each(['invitation_invalid', 'invitation_expired', 'already_linked', 'forbidden'] as const)(
    'traduce el resultado «%s»',
    async (error) => {
      rpcReply = { data: { ok: false, error }, error: null };

      await expect(
        onboardingRepository.completeOnboarding({ role: 'client', fullName: 'Luis' }),
      ).resolves.toEqual({ ok: false, error });
    },
  );

  it('«already_onboarded» llega como excepción de PostgREST', async () => {
    rpcReply = { data: null, error: { code: 'P0001', message: 'already_onboarded' } };

    await expect(
      onboardingRepository.completeOnboarding({ role: 'client', fullName: 'Luis' }),
    ).resolves.toEqual({ ok: false, error: 'already_onboarded' });
  });

  it('una restricción incumplida es invalid_onboarding y NO repite el mensaje del servidor', async () => {
    rpcReply = { data: null, error: LEAKY_ERROR };

    const result = await onboardingRepository.completeOnboarding({
      role: 'professional',
      fullName: 'Ana Pérez',
      specialties: ['nutrition'],
    });

    expect(result).toEqual({ ok: false, error: 'invalid_onboarding' });
    expect(JSON.stringify(result)).not.toContain('Ana');
  });

  it('sin red es network', async () => {
    rpcReply = { data: null, error: { code: '', message: 'TypeError: fetch failed' } };

    await expect(
      onboardingRepository.completeOnboarding({ role: 'client', fullName: 'Luis' }),
    ).resolves.toEqual({ ok: false, error: 'network' });
  });

  it('una excepción del cliente es unknown (nunca se propaga)', async () => {
    rpc.mockRejectedValue(new Error('Ana Pérez'));

    const result = await onboardingRepository.completeOnboarding({
      role: 'client',
      fullName: 'Ana Pérez',
    });

    expect(result).toEqual({ ok: false, error: 'unknown' });
  });

  it('un `fetch` roto que lanza es network, y no repite su mensaje', async () => {
    rpc.mockRejectedValue(new TypeError('Network request failed: Ana Pérez'));

    const result = await onboardingRepository.completeOnboarding({
      role: 'client',
      fullName: 'Ana Pérez',
    });

    expect(result).toEqual({ ok: false, error: 'network' });
  });

  it('un fallo del servidor es server (se puede reintentar)', async () => {
    rpcReply = {
      data: null,
      error: { code: 'PGRST003', message: 'Timed out acquiring connection' },
    };

    await expect(
      onboardingRepository.completeOnboarding({ role: 'client', fullName: 'Luis' }),
    ).resolves.toEqual({ ok: false, error: 'server' });
  });

  it('una respuesta con otra forma es unknown', async () => {
    rpcReply = { data: { ok: true, role: 'admin' }, error: null };

    await expect(
      onboardingRepository.completeOnboarding({ role: 'client', fullName: 'Luis' }),
    ).resolves.toEqual({ ok: false, error: 'unknown' });
  });
});

describe('onboardingRepository.recordConsent', () => {
  it('registra la finalidad con la versión vigente de los textos y el origen', async () => {
    await expect(onboardingRepository.recordConsent('health_data', true)).resolves.toEqual({
      ok: true,
    });

    expect(rpc).toHaveBeenCalledWith('record_consent', {
      p_purpose: 'health_data',
      p_granted: true,
      p_policy_version: '0.1',
      p_source: 'onboarding',
    });
  });

  it('también registra un «no»', async () => {
    await onboardingRepository.recordConsent('progress_photos', false);

    expect(rpc).toHaveBeenCalledWith(
      'record_consent',
      expect.objectContaining({ p_purpose: 'progress_photos', p_granted: false }),
    );
  });

  it('el límite de 30 por hora es rate_limited', async () => {
    rpcReply = { data: null, error: { code: 'P0001', message: 'rate_limited' } };

    await expect(onboardingRepository.recordConsent('terms', true)).resolves.toEqual({
      ok: false,
      error: 'rate_limited',
    });
  });

  it('sin sesión es auth', async () => {
    rpcReply = {
      data: null,
      error: { code: '42501', message: 'permission denied for function record_consent' },
    };

    await expect(onboardingRepository.recordConsent('terms', true)).resolves.toEqual({
      ok: false,
      error: 'auth',
    });
  });
});

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { linksRepository } from '../links-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

let reply: Reply;
let rpc: jest.Mock;

const LINK = {
  link_id: 'link-1',
  started_at: '2026-12-01T10:00:00+00:00',
  professional: {
    full_name: 'Ana Pérez',
    business_name: 'Nutrición Ana',
    specialties: ['nutrition'],
  },
};

beforeEach(() => {
  reply = { data: LINK, error: null };
  rpc = jest.fn(() => Promise.resolve(reply));
  mockGetSupabase.mockReset().mockReturnValue({ rpc } as unknown as ReturnType<typeof getSupabase>);
});

/** Lo que una excepción de PostgreSQL con datos de la persona dentro dejaría ver, si se repitiera. */
const LEAKY_ERROR = {
  code: '23514',
  message: 'new row for relation "client_links" violates check constraint (Ana Pérez)',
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

describe('linksRepository.myProfessional', () => {
  it('llama a la RPC sin argumentos y devuelve el profesional', async () => {
    await expect(linksRepository.myProfessional()).resolves.toEqual({
      linkId: 'link-1',
      startedAt: '2026-12-01T10:00:00+00:00',
      fullName: 'Ana Pérez',
      businessName: 'Nutrición Ana',
    });
    expect(rpc).toHaveBeenCalledWith('my_professional');
  });

  it('un profesional sin negocio llega con businessName nulo', async () => {
    reply = {
      data: { ...LINK, professional: { ...LINK.professional, business_name: null } },
      error: null,
    };

    await expect(linksRepository.myProfessional()).resolves.toMatchObject({ businessName: null });
  });

  it('sin profesional (la RPC devuelve null) es null, no un error', async () => {
    reply = { data: null, error: null };

    await expect(linksRepository.myProfessional()).resolves.toBeNull();
  });

  it('una respuesta sin forma de vínculo es un AppError «unknown», no un vínculo a medias', async () => {
    reply = { data: { link_id: 'link-1' }, error: null };

    await expect(rejection(linksRepository.myProfessional())).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it.each([
    ['sin el bloque del profesional', { link_id: 'link-1', started_at: LINK.started_at }],
    ['sin el nombre', { ...LINK, professional: { business_name: null } }],
    ['con el profesional de otro tipo', { ...LINK, professional: 'Ana Pérez' }],
  ])('un vínculo %s es un AppError «unknown»', async (_name, data) => {
    reply = { data, error: null };

    await expect(rejection(linksRepository.myProfessional())).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo del servidor es un AppError con el código del catálogo y sin su mensaje', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(linksRepository.myProfessional());

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toContain('Ana');
    expect((error as AppError).message).not.toContain('Ana');
  });

  it('sin red es un AppError «network»', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(rejection(linksRepository.myProfessional())).resolves.toMatchObject({
      code: 'network',
    });
  });
});

describe('linksRepository.redeem', () => {
  it('llama a la RPC con el código y no devuelve nada si sale bien', async () => {
    reply = { data: { ok: true, link_id: 'link-1', professional_id: 'pro-1' }, error: null };

    await expect(linksRepository.redeem('7K3M9Q2X')).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledWith('redeem_invitation', { p_code: '7K3M9Q2X' });
  });

  // Los fallos que dependen del código llegan en el resultado (así el intento cuenta en el limitador) y aquí se lanzan.
  it.each(['invitation_invalid', 'invitation_expired', 'already_linked', 'forbidden'] as const)(
    '«%s» en el resultado llega como AppError con ese código',
    async (code) => {
      reply = { data: { ok: false, error: code }, error: null };

      const error = await rejection(linksRepository.redeem('7K3M9Q2X'));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code });
    },
  );

  it('un código de error desconocido es «unknown»', async () => {
    reply = { data: { ok: false, error: 'algo_que_no_existe' }, error: null };

    await expect(rejection(linksRepository.redeem('7K3M9Q2X'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('el límite de intentos (10 por hora) llega como AppError «rate_limited»', async () => {
    reply = { data: null, error: { code: 'P0001', message: 'rate_limited' } };

    await expect(rejection(linksRepository.redeem('7K3M9Q2X'))).resolves.toMatchObject({
      code: 'rate_limited',
    });
  });

  it('una respuesta sin forma de resultado es un AppError «unknown»', async () => {
    reply = { data: { link_id: 'link-1' }, error: null };

    await expect(rejection(linksRepository.redeem('7K3M9Q2X'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('una restricción incumplida no repite el mensaje del servidor', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(linksRepository.redeem('7K3M9Q2X'));

    expect(JSON.stringify(error)).not.toContain('Ana');
  });
});

describe('linksRepository.endLink', () => {
  const ENDED = {
    id: 'link-1',
    professional_id: 'pro-1',
    client_id: 'cli-1',
    status: 'ended',
    ended_at: '2026-12-03T10:00:00+00:00',
  };

  it('llama a la RPC con el vínculo y no devuelve nada si queda terminado', async () => {
    reply = { data: ENDED, error: null };

    await expect(linksRepository.endLink('link-1')).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledWith('end_link', { p_link_id: 'link-1' });
  });

  // Un vínculo que sigue abierto (u otra forma de respuesta) no se da por terminado: el profesional seguiría con acceso.
  it.each([
    ['activo', { ...ENDED, status: 'active' }],
    ['pendiente', { ...ENDED, status: 'pending' }],
    ['sin estado', { id: 'link-1' }],
    ['nulo', null],
  ])('un vínculo %s en la respuesta es un AppError «unknown»', async (_name, data) => {
    reply = { data, error: null };

    await expect(rejection(linksRepository.endLink('link-1'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('un vínculo que no es suyo (o no existe) llega como AppError «forbidden»', async () => {
    reply = { data: null, error: { code: '42501', message: 'forbidden' } };

    const error = await rejection(linksRepository.endLink('link-1'));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'forbidden' });
  });

  it('un fallo del servidor no repite su mensaje', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(linksRepository.endLink('link-1'));

    expect(JSON.stringify(error)).not.toContain('Ana');
    expect((error as AppError).message).not.toContain('Ana');
  });

  it('sin red es un AppError «network»', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(rejection(linksRepository.endLink('link-1'))).resolves.toMatchObject({
      code: 'network',
    });
  });
});

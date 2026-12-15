import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { photoAccessRepository } from '../photo-access-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const supabase = jest.mocked(getSupabase);
const invoke = jest.fn();

const PHOTO_ID = '01990000-0000-7000-8000-00000000000b';
const URL_OK =
  'https://project.supabase.co/storage/v1/object/sign/progress-photos/x.jpg?token=prueba';

/** Lo que devuelve `functions.invoke` cuando la función respondió con un estado que no es 2xx. */
function httpError(status: number) {
  return {
    name: 'FunctionsHttpError',
    message: 'Edge Function returned a non-2xx status code',
    context: { status },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  supabase.mockReturnValue({ functions: { invoke } } as never);
  invoke.mockResolvedValue({ data: { url: URL_OK, expiresInSeconds: 60 }, error: null });
});

describe('photoAccessRepository.signedUrl · lo que pide', () => {
  it('llama a «photo-access» con SOLO el id de la foto y devuelve la URL', async () => {
    await expect(photoAccessRepository.signedUrl(PHOTO_ID)).resolves.toBe(URL_OK);

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('photo-access', { body: { photoId: PHOTO_ID } });
  });

  it('la ruta del archivo no viaja nunca en la petición', async () => {
    await photoAccessRepository.signedUrl(PHOTO_ID);

    const [, options] = invoke.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(Object.keys(options.body)).toEqual(['photoId']);
  });
});

describe('photoAccessRepository.signedUrl · lo que responde la función', () => {
  it.each([
    ['sin sesión o con una que no vale', 401, 'auth'],
    ['la foto no se comparte con quien la pide', 403, 'forbidden'],
    ['el archivo no está', 404, 'not_found'],
    ['demasiadas firmas seguidas', 429, 'rate_limited'],
    ['una petición mal formada', 400, 'validation'],
    ['un fallo de la función', 500, 'server'],
  ])('%s (%i) es el código «%s», sin el mensaje del servidor', async (_caso, status, code) => {
    invoke.mockResolvedValue({ data: null, error: httpError(status) });

    const failure = await photoAccessRepository
      .signedUrl(PHOTO_ID)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code });
    expect(String((failure as Error).message)).not.toContain('non-2xx');
  });

  it('una petición que se cae sin respuesta es un fallo de red', async () => {
    invoke.mockResolvedValue({
      data: null,
      error: {
        name: 'FunctionsFetchError',
        message: 'Failed to send a request to the Edge Function',
      },
    });

    await expect(photoAccessRepository.signedUrl(PHOTO_ID)).rejects.toMatchObject({
      code: 'network',
    });
  });

  it('si `invoke` lanza, también llega un AppError', async () => {
    invoke.mockRejectedValue(new TypeError('Network request failed'));

    await expect(photoAccessRepository.signedUrl(PHOTO_ID)).rejects.toMatchObject({
      code: 'network',
    });
  });
});

describe('photoAccessRepository.signedUrl · una respuesta que no es la del contrato', () => {
  it.each([
    ['sin cuerpo', null],
    ['sin la URL', { expiresInSeconds: 60 }],
    ['con una URL que no lo es', { url: 'no-es-una-url', expiresInSeconds: 60 }],
    ['sin cuánto dura', { url: URL_OK }],
    ['con una vigencia que no es un número', { url: URL_OK, expiresInSeconds: '60' }],
    ['con una URL que no es texto', { url: 7, expiresInSeconds: 60 }],
  ])('%s es un error desconocido, no una URL a medias', async (_caso, data) => {
    invoke.mockResolvedValue({ data, error: null });

    await expect(photoAccessRepository.signedUrl(PHOTO_ID)).rejects.toMatchObject({
      code: 'unknown',
    });
  });
});

import { File, UploadType } from 'expo-file-system';

import { getEnv } from '@/core/config';
import { AppError } from '@/core/errors';

import { getSupabase } from '../client';
import { uploadToStorage, UploadCancelledError } from '../storage-upload';

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  UploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
}));
jest.mock('@/core/config', () => ({ getEnv: jest.fn() }));
jest.mock('../client', () => ({ getSupabase: jest.fn() }));

const FileMock = jest.mocked(File);
const env = jest.mocked(getEnv);
const supabase = jest.mocked(getSupabase);

type Reply = { status: number; body: string };
const upload = jest.fn();

function useFile(options: { exists?: boolean } = {}) {
  FileMock.mockImplementation(
    () => ({ exists: options.exists ?? true, upload }) as unknown as File,
  );
}

function useSession(session: { access_token: string } | null, error: unknown = null) {
  supabase.mockReturnValue({
    auth: { getSession: jest.fn(() => Promise.resolve({ data: { session }, error })) },
  } as never);
}

const REQUEST = {
  bucket: 'progress-photos',
  path: '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg',
  fileUri: 'file:///cache/ImageManipulator/a.jpg',
  contentType: 'image/jpeg',
};

const reply = (status: number, body = ''): Reply => ({ status, body });

beforeEach(() => {
  jest.clearAllMocks();
  env.mockReturnValue({
    EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_key',
  } as never);
  useFile();
  useSession({ access_token: 'jwt-token' });
  upload.mockResolvedValue(reply(200, '{"Key":"progress-photos/x"}'));
});

describe('uploadToStorage · la petición', () => {
  it('sube el archivo tal cual (binario, POST) a la API de Storage del proyecto, con la sesión y el tipo', async () => {
    await expect(uploadToStorage(REQUEST)).resolves.toBe('uploaded');

    expect(FileMock).toHaveBeenCalledWith(REQUEST.fileUri);
    expect(upload).toHaveBeenCalledTimes(1);
    const [url, options] = upload.mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe(`https://abc.supabase.co/storage/v1/object/progress-photos/${REQUEST.path}`);
    expect(options).toMatchObject({
      httpMethod: 'POST',
      uploadType: UploadType.BINARY_CONTENT,
      headers: {
        apikey: 'sb_publishable_key',
        Authorization: 'Bearer jwt-token',
        'Content-Type': 'image/jpeg',
      },
    });
  });

  it('no manda `x-upsert`: la ruta es de un solo uso y no se pisa un archivo', async () => {
    await uploadToStorage(REQUEST);

    const [, options] = upload.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(Object.keys(options.headers).map((key) => key.toLowerCase())).not.toContain('x-upsert');
  });

  it('una URL de proyecto con barra final no duplica la barra', async () => {
    env.mockReturnValue({
      EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co/',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'k',
    } as never);

    await uploadToStorage(REQUEST);

    expect((upload.mock.calls[0] as [string])[0]).toBe(
      `https://abc.supabase.co/storage/v1/object/progress-photos/${REQUEST.path}`,
    );
  });

  it('codifica cada trozo de la ruta sin tocar las barras', async () => {
    await uploadToStorage({ ...REQUEST, bucket: 'b', path: 'a b/c?d.jpg' });

    expect((upload.mock.calls[0] as [string])[0]).toBe(
      'https://abc.supabase.co/storage/v1/object/b/a%20b/c%3Fd.jpg',
    );
  });

  it('codifica también el nombre del bucket', async () => {
    await uploadToStorage({ ...REQUEST, bucket: 'mi bucket', path: 'a.jpg' });

    expect((upload.mock.calls[0] as [string])[0]).toBe(
      'https://abc.supabase.co/storage/v1/object/mi%20bucket/a.jpg',
    );
  });

  it('traduce el progreso del archivo y no lo pide si nadie lo escucha', async () => {
    const onProgress = jest.fn();
    upload.mockImplementation((_url: string, options: { onProgress?: (p: unknown) => void }) => {
      options.onProgress?.({ bytesSent: 250, totalBytes: 1000 });
      options.onProgress?.({ bytesSent: 1000, totalBytes: 1000 });
      return Promise.resolve(reply(200));
    });

    await uploadToStorage({ ...REQUEST, onProgress });

    expect(onProgress.mock.calls).toEqual([
      [{ sentBytes: 250, totalBytes: 1000 }],
      [{ sentBytes: 1000, totalBytes: 1000 }],
    ]);

    upload.mockClear().mockResolvedValue(reply(200));
    await uploadToStorage(REQUEST);
    expect(upload.mock.calls[0]?.[1]).not.toHaveProperty('onProgress');
  });

  it('pasa la señal de cancelación solo si hay', async () => {
    const controller = new AbortController();

    await uploadToStorage({ ...REQUEST, signal: controller.signal });
    expect(upload.mock.calls[0]?.[1]).toMatchObject({ signal: controller.signal });

    upload.mockClear();
    await uploadToStorage(REQUEST);
    expect(upload.mock.calls[0]?.[1]).not.toHaveProperty('signal');
  });
});

describe('uploadToStorage · antes de subir', () => {
  it('sin sesión es `auth` y no sube nada', async () => {
    useSession(null);

    await expect(uploadToStorage(REQUEST)).rejects.toMatchObject({ code: 'auth' });
    expect(upload).not.toHaveBeenCalled();
  });

  it('si leer la sesión falla, lo traduce', async () => {
    useSession(null, { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' });

    const error = await uploadToStorage(REQUEST).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect(upload).not.toHaveBeenCalled();
  });

  it('si el archivo ya no está, es `not_found` y no sube nada', async () => {
    useFile({ exists: false });

    await expect(uploadToStorage(REQUEST)).rejects.toMatchObject({ code: 'not_found' });
    expect(upload).not.toHaveBeenCalled();
  });
});

describe('uploadToStorage · la respuesta', () => {
  it.each([200, 201, 204, 299])('un %i es subido', async (status) => {
    upload.mockResolvedValue(reply(status));

    await expect(uploadToStorage(REQUEST)).resolves.toBe('uploaded');
  });

  it('un 409 es «ya existía»', async () => {
    upload.mockResolvedValue(reply(409, ''));

    await expect(uploadToStorage(REQUEST)).resolves.toBe('already_exists');
  });

  it.each([
    [
      'statusCode como texto',
      '{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}',
    ],
    ['statusCode como número', '{"statusCode":409,"message":"x"}'],
    ['el nombre del error', '{"error":"Duplicate"}'],
    ['el código nuevo', '{"code":"ResourceAlreadyExists","message":"x"}'],
    ['el otro código nuevo', '{"code":"KeyAlreadyExists"}'],
  ])('un 400 que dice «ya existe» (%s) es «ya existía»', async (_name, body) => {
    upload.mockResolvedValue(reply(400, body));

    await expect(uploadToStorage(REQUEST)).resolves.toBe('already_exists');
  });

  it.each([
    ['un cuerpo que no es JSON', 'Bad Request'],
    ['un JSON de otro error sin estado', '{"error":"InvalidMimeType"}'],
    ['un JSON que no es un objeto', '"Duplicate"'],
    ['un cuerpo vacío', ''],
    ['un estado en el cuerpo que no es de error', '{"statusCode":"200"}'],
    ['un estado en el cuerpo que no es un número', '{"statusCode":"nope"}'],
    ['un estado en el cuerpo que no es entero', '{"statusCode":"403.5"}'],
    ['un estado en el cuerpo fuera de rango', '{"statusCode":"700"}'],
  ])('un 400 con %s es un fallo de validación, no «ya existía»', async (_name, body) => {
    upload.mockResolvedValue(reply(400, body));

    await expect(uploadToStorage(REQUEST)).rejects.toMatchObject({ code: 'validation' });
  });

  it.each([
    [
      '403 como texto',
      '{"statusCode":"403","error":"Unauthorized","message":"row-level security"}',
      'forbidden',
    ],
    ['403 como número', '{"statusCode":403}', 'forbidden'],
    ['413', '{"statusCode":"413","error":"Payload too large"}', 'validation'],
    ['401', '{"statusCode":"401"}', 'auth'],
    ['429', '{"statusCode":"429"}', 'rate_limited'],
    ['500', '{"statusCode":"500"}', 'server'],
  ])(
    'un 400 que lleva el estado %s en el cuerpo se trata con ese estado',
    async (_name, body, code) => {
      upload.mockResolvedValue(reply(400, body));

      await expect(uploadToStorage(REQUEST)).rejects.toMatchObject({ code });
    },
  );

  it('el cuerpo solo cuenta en un 400: en otro estado manda el estado', async () => {
    upload.mockResolvedValue(reply(500, '{"error":"Duplicate","statusCode":"409"}'));
    await expect(uploadToStorage(REQUEST)).rejects.toMatchObject({ code: 'server' });

    upload.mockResolvedValue(reply(403, '{"statusCode":"409"}'));
    await expect(uploadToStorage(REQUEST)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it.each([
    [401, 'auth'],
    [403, 'forbidden'],
    [413, 'validation'],
    [429, 'rate_limited'],
    [500, 'server'],
    [503, 'server'],
  ])('un %i es el error `%s`', async (status, code) => {
    upload.mockResolvedValue(reply(status, '{"message":"fila con datos de salud"}'));

    const error = await uploadToStorage(REQUEST).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
    // Nunca se conserva lo que dijo el servidor.
    expect(JSON.stringify((error as AppError).cause)).not.toContain('salud');
    expect((error as AppError).cause?.source).toBe('storage');
  });
});

describe('uploadToStorage · fallos de la petición', () => {
  it('si la petición no llega, es `network` y solo guarda la clase del error', async () => {
    const failure = new Error('failed to /data/user/0/secreto');
    failure.name = 'UnableToUploadException';
    upload.mockRejectedValue(failure);

    const error = await uploadToStorage(REQUEST).catch((caught: unknown) => caught);

    expect((error as AppError).code).toBe('network');
    expect((error as AppError).cause).toEqual({
      source: 'network',
      name: 'UnableToUploadException',
    });
  });

  it('un rechazo que no es un `Error` también es `network`', async () => {
    upload.mockRejectedValue('boom');

    await expect(uploadToStorage(REQUEST)).rejects.toMatchObject({ code: 'network' });
  });

  it('si se canceló con la señal, lanza `UploadCancelledError` y no un fallo', async () => {
    const controller = new AbortController();
    upload.mockImplementation(() => {
      controller.abort();
      return Promise.reject(new Error('cancelled'));
    });

    const error = await uploadToStorage({ ...REQUEST, signal: controller.signal }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(UploadCancelledError);
    expect(error).not.toBeInstanceOf(AppError);
  });

  it('un rechazo con una señal que NO se canceló sigue siendo `network`', async () => {
    const controller = new AbortController();
    upload.mockRejectedValue(new Error('offline'));

    await expect(uploadToStorage({ ...REQUEST, signal: controller.signal })).rejects.toMatchObject({
      code: 'network',
    });
  });
});
